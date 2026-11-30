'use strict';
const {Prisma}=require('@prisma/client');
const {currentAccount,lockAccountWork,publicError}=require('../profile/common');
const {databaseNow}=require('../auth/session-core');
const {notify}=require('../notifications/service');
const {marker}=require('../notifications/refs');
const fail=(status,code,message)=>{throw publicError(status,code,message);};
const DAY=86400000;

const VALID_RUN=Prisma.sql`status='VALID' AND deleted_at IS NULL AND ended_at IS NOT NULL`;

// Local midnight in the owner's timezone: start of the local day containing `now`.
function localDayStart(now,offsetMin){
  const localMs=+now+offsetMin*60000;
  const local=new Date(localMs);
  return new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate()));
}
// Period start and end (UTC Date objects) derived from the owner's local clock. YEAR = local calendar year.
function periodBounds(period,now,offsetMin){
  const start=localDayStart(now,offsetMin);
  if(period==='WEEK'){const d=(start.getUTCDay()+6)%7;const monday=new Date(+start-d*DAY);return [new Date(Date.UTC(monday.getUTCFullYear(),monday.getUTCMonth(),monday.getUTCDate())),new Date(Date.UTC(monday.getUTCFullYear(),monday.getUTCMonth(),monday.getUTCDate())+7*DAY)];}
  if(period==='MONTH'){return [new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1)),new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,1))];}
  return [new Date(Date.UTC(start.getUTCFullYear(),0,1)),new Date(Date.UTC(start.getUTCFullYear()+1,0,1))];
}
function metricSql(metric){
  if(metric==='DISTANCE')return Prisma.sql`SUM(r.distance_m)`;
  if(metric==='RUNS')return Prisma.sql`COUNT(*)`;
  return Prisma.sql`COUNT(DISTINCT h.h3_index)`;
}
// Progress for one goal in the current period, derived from VALID runs (HEXES = distinct captured/refreshed cells).
async function progressOf(tx,userId,g,now,offset){
  const [from,to]=periodBounds(g.period,now,offset);
  if(g.metric==='HEXES'){
    const [h]=await tx.$queryRaw`SELECT COUNT(DISTINCT h.h3_index)::bigint AS n FROM run_hexes h JOIN runs r ON r.id=h.run_id WHERE r.user_id=${userId}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND h.outcome IN ('CAPTURED','REFRESHED') AND r.started_at>=${from} AND r.started_at<${to}`;
    return Number(h?.n??0);
  }
  const [g2]=await tx.$queryRaw`SELECT ${metricSql(g.metric)} AS n FROM runs r WHERE r.user_id=${userId}::uuid AND ${VALID_RUN} AND r.started_at>=${from} AND r.started_at<${to}`;
  return Number(g2?.n??0);
}
function dto(row,progress){return {id:row.id,metric:row.metric,period:row.period,targetValue:row.targetValue,progress,completed:progress!==null&&progress>=row.targetValue,archivedAt:row.archivedAt,createdAt:row.createdAt};}

function createGoalsService({prisma,config}){
  const writeLimit=config.goalWriteLimit??config.profileWriteLimit;
  async function transaction(req,task){return prisma.$transaction(async tx=>{await lockAccountWork(tx,req.authUser.id);const user=await currentAccount(tx,req);return task(tx,user,await databaseNow(tx));},{timeout:30000,maxWait:15000});}
  async function create(req,input){return transaction(req,async(tx,user,now)=>{
    const prefs=await tx.notificationPreference.findUnique({where:{userId:user.id},select:{utcOffsetMin:true}});
    const offset=prefs?.utcOffsetMin??330;
    const already=await tx.goal.findFirst({where:{userId:user.id,metric:input.metric,period:input.period,archivedAt:null},select:{id:true}});
    if(already)fail(409,'GOAL_EXISTS','You already have an active goal for this metric and period.');
    const [row]=await tx.$queryRaw`INSERT INTO "goals" (user_id,metric,period,target_value,created_at) VALUES (${user.id}::uuid,${input.metric}::"GoalMetric",${input.period}::"GoalPeriod",${input.targetValue},${now}) RETURNING id,metric,period,target_value,archived_at,created_at`;
    return {goal:dto({id:row.id,metric:row.metric,period:row.period,targetValue:row.target_value,archivedAt:row.archived_at,createdAt:row.created_at},await progressOf(tx,user.id,{metric:input.metric,period:input.period},now,offset))};
  });}
  async function list(req){return transaction(req,async(tx,user,now)=>{
    let cursor=null;if(req.queryInput.cursor){try{cursor=JSON.parse(Buffer.from(req.queryInput.cursor,'base64url').toString('utf8'));if(!/^[0-9a-f-]{36}$/.test(cursor.id)||Number.isNaN(+new Date(cursor.createdAt)))throw Error();}catch{fail(400,'INVALID_CURSOR','Refresh your goals and try again.');}}
    const where={userId:user.id,archivedAt:null,...(cursor?{OR:[{createdAt:{lt:new Date(cursor.createdAt)}},{createdAt:new Date(cursor.createdAt),id:{lt:cursor.id}}]}:{})};
    const rows=await tx.goal.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],take:req.queryInput.limit+1});
    const more=rows.length>req.queryInput.limit;const page=rows.slice(0,req.queryInput.limit);const last=page.at(-1);
    if(!page.length)return {goals:[],nextCursor:null};
    const prefs=await tx.notificationPreference.findUnique({where:{userId:user.id},select:{utcOffsetMin:true}});
    const offset=prefs?.utcOffsetMin??330;
    const results=[];
    for(const row of page)results.push(dto(row,await progressOf(tx,user.id,row,now,offset)));
    return {goals:results,nextCursor:more?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null};
  });}
  async function archive(req,id){return transaction(req,async(tx,user,now)=>{
    const row=await tx.goal.findFirst({where:{id,userId:user.id},select:{id:true,archivedAt:true}});
    if(!row)fail(404,'NOT_FOUND','This goal was not found.');
    if(row.archivedAt)return {goal:{id:row.id,archived:true}};
    await tx.goal.update({where:{id},data:{archivedAt:now}});
    return {goal:{id:row.id,archived:true}};
  });}
  return {create,list,archive};
}
// Called inside the run finish transaction after the final run status is written. Derives each active goal's
// progress from VALID runs in the current period using the owner's utc_offset. Sends at most one GOAL
// notification per goal (idempotent): checks the notification body marker before creating.
async function checkGoalCompletion(tx,userId,now){
  const prefs=await tx.notificationPreference.findUnique({where:{userId:userId},select:{goal:true,utcOffsetMin:true}});
  if(prefs?.goal===false)return;
  const offset=prefs?.utcOffsetMin??330;
  const goals=await tx.goal.findMany({where:{userId,archivedAt:null},select:{id:true,metric:true,period:true,targetValue:true}});
  for(const g of goals){
    const progress=await progressOf(tx,userId,g,now,offset);
    if(progress!==null&&progress>=g.targetValue){
      const ref=marker({kind:'goal',id:g.id});
      const existing=await tx.notification.findFirst({where:{userId:userId,type:'GOAL',body:{endsWith:ref}},select:{id:true}});
      if(existing)continue;
      await notify(tx,userId,{type:'GOAL',title:'Goal reached',body:'You reached your goal.',ref:{kind:'goal',id:g.id}});
    }
  }
}
module.exports={createGoalsService,checkGoalCompletion,VALID_RUN,periodBounds};
