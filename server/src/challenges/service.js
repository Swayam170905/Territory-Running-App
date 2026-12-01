'use strict';
const {HTTP_STATUS}=require('../http/status');
const {decodeCursor,pageOf}=require('../http/pagination');
const {Prisma}=require('@prisma/client');
const {currentAccount,lockAccountWork,publicError,TX_TIMEOUT_MS,WRITE_TX_TIMEOUT_MS,TX_MAX_WAIT_MS}=require('../profile/common');
const {canView}=require('../profile/privacy');
const {databaseNow}=require('../auth/session-core');
const {notify}=require('../notifications/service');
const {blockedSql}=require('../social/access');
const fail=(status,code,message)=>{throw publicError(status,code,message);};
const MS_PER_HOUR=3600000;
const GRACE_MS=48*MS_PER_HOUR; // a run that started inside the window may still finish and upload afterwards

// Progress is always derived from the runner's VALID runs that started inside the challenge window.
function valueSql(metric,userCol,from,to){
  if(metric==='HEXES')return Prisma.sql`(SELECT COUNT(DISTINCT h.h3_index) FROM run_hexes h JOIN runs r ON r.id=h.run_id WHERE r.user_id=${userCol} AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND h.outcome IN ('CAPTURED','REFRESHED') AND r.started_at>=${from} AND r.started_at<${to})::bigint`;
  const agg=metric==='DISTANCE'?Prisma.sql`COALESCE(SUM(r.distance_m),0)`:Prisma.sql`COUNT(*)`;
  return Prisma.sql`(SELECT ${agg} FROM runs r WHERE r.user_id=${userCol} AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND r.started_at>=${from} AND r.started_at<${to})::bigint`;
}
async function progressOf(tx,userId,c){
  const [row]=await tx.$queryRaw`SELECT ${valueSql(c.metric,Prisma.sql`${userId}::uuid`,c.startsAt,c.endsAt)} AS n`;
  return Number(row?.n??0);
}
const statusOf=(c,now)=>now<c.startsAt?'UPCOMING':now<c.endsAt?'ACTIVE':'ENDED';

// Called inside the run-finish transaction. Marks each reached challenge complete exactly once
// (UPDATE ... WHERE completed_at IS NULL) and sends one CHALLENGE notification. Never names another runner.
/**
 * Marks challenges completed when the user's progress reaches the target (called after a run is claimed).
 * @param {object} tx Prisma transaction.
 * @param {string} userId User id.
 * @param {Date} now Current time.
 * @returns {Promise<void>} Each completion notifies once.
 */
async function checkChallengeCompletion(tx,userId,now){
  const rows=await tx.challengeParticipant.findMany({where:{userId,completedAt:null,challenge:{startsAt:{lte:now},endsAt:{gt:new Date(+now-GRACE_MS)}}},
    select:{challengeId:true,challenge:{select:{id:true,title:true,metric:true,targetValue:true,startsAt:true,endsAt:true}}}});
  for(const p of rows){
    const c=p.challenge;
    if(await progressOf(tx,userId,c)<c.targetValue)continue;
    const done=await tx.challengeParticipant.updateMany({where:{challengeId:c.id,userId,completedAt:null},data:{completedAt:now}});
    if(done.count===1)await notify(tx,userId,{type:'CHALLENGE',title:'Challenge complete',body:`You finished "${c.title}".`,ref:{kind:'challenge',id:c.id}});
  }
}

/**
 * Challenges: list, create (team or public), join, leave and progress.
 * @param {{prisma:object}} deps Dependencies.
 * @returns {object} Service; team-only challenges are 404 to non-members.
 */
function createChallengesService({prisma}){
  const read=(actor,task)=>prisma.$transaction(async tx=>task(tx,await currentAccount(tx,actor),await databaseNow(tx)),{timeout:TX_TIMEOUT_MS});
  const write=(actor,task)=>prisma.$transaction(async tx=>{await lockAccountWork(tx,actor.authUser.id);const user=await currentAccount(tx,actor);return task(tx,user,await databaseNow(tx));},{timeout:WRITE_TX_TIMEOUT_MS,maxWait:TX_MAX_WAIT_MS});
  const myTeam=async(tx,user)=>(await tx.teamMember.findUnique({where:{userId:user.id},select:{teamId:true}}))?.teamId??null;
  // Team-only challenges do not exist for non-members: 404, never 403.
  async function visible(tx,user,id){
    const c=await tx.challenge.findUnique({where:{id},include:{team:{select:{name:true}}}});
    if(!c)return null;
    if(c.teamId&&c.teamId!==await myTeam(tx,user))return null;
    return c;
  }
  const must=async(tx,user,id)=>(await visible(tx,user,id))||fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This challenge was not found.');
  async function dto(tx,user,c,now){
    const part=await tx.challengeParticipant.findUnique({where:{challengeId_userId:{challengeId:c.id,userId:user.id}}});
    const [{n}]=await tx.$queryRaw`SELECT count(*)::int AS n FROM challenge_participants cp JOIN users u ON u.id=cp.user_id
      WHERE cp.challenge_id=${c.id}::uuid AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND (cp.user_id=${user.id}::uuid OR NOT ${blockedSql(user.id,Prisma.sql`cp.user_id`)})`;
    const progress=part?await progressOf(tx,user.id,c):null;
    return {id:c.id,title:c.title,description:c.description,metric:c.metric,targetValue:c.targetValue,startsAt:c.startsAt,endsAt:c.endsAt,
      status:statusOf(c,now),teamOnly:c.teamId!==null,teamName:c.teamId?c.team?.name??null:null,participantCount:n,
      joined:Boolean(part),progress,completed:Boolean(part?.completedAt),completedAt:part?.completedAt??null,joinedAt:part?.joinedAt??null};
  }

  const list=(actor,q)=>read(actor,async(tx,user,now)=>{
    const teamId=await myTeam(tx,user);
    const scope=[{teamId:null},...(teamId?[{teamId}]:[])];
    const past=q.status==='past',after=decodeCursor(q.cursor);
    // Keyset: past = (endsAt DESC, id ASC); current = (startsAt ASC, id ASC).
    const keyset=!after?[]:past?[{OR:[{endsAt:{lt:after.t}},{endsAt:after.t,id:{gt:after.id}}]}]:[{OR:[{startsAt:{gt:after.t}},{startsAt:after.t,id:{gt:after.id}}]}];
    const where={AND:[past?{endsAt:{lte:now},participants:{some:{userId:user.id}}}:{endsAt:{gt:now}},{OR:scope},...keyset]};
    const rows=await tx.challenge.findMany({where,include:{team:{select:{name:true}}},
      orderBy:past?[{endsAt:'desc'},{id:'asc'}]:[{startsAt:'asc'},{id:'asc'}],take:q.limit+1});
    const {items,nextCursor}=pageOf(rows,q.limit,c=>({t:past?c.endsAt:c.startsAt,id:c.id}));
    const challenges=[];for(const c of items)challenges.push(await dto(tx,user,c,now));
    // Running challenges first, upcoming ones after, for the "current" tab.
    if(q.status==='current')challenges.sort((a,b)=>(a.status==='ACTIVE'?0:1)-(b.status==='ACTIVE'?0:1));
    return {challenges,nextCursor};
  });
  const detail=(actor,id)=>read(actor,async(tx,user,now)=>({challenge:await dto(tx,user,await must(tx,user,id),now)}));

  const join=(actor,id)=>write(actor,async(tx,user,now)=>{
    const c=await must(tx,user,id);
    if(now>=c.endsAt)fail(HTTP_STATUS.CONFLICT,'CHALLENGE_ENDED','This challenge has ended.');
    const added=await tx.challengeParticipant.createMany({data:[{challengeId:c.id,userId:user.id,joinedAt:now}],skipDuplicates:true});
    if(added.count===1)await checkChallengeCompletion(tx,user.id,now);
    return {challenge:await dto(tx,user,c,now)};
  });
  const leave=(actor,id)=>write(actor,async(tx,user,now)=>{
    const c=await must(tx,user,id);
    const part=await tx.challengeParticipant.findUnique({where:{challengeId_userId:{challengeId:c.id,userId:user.id}}});
    if(!part)return {challenge:await dto(tx,user,c,now)};
    if(now>=c.endsAt)fail(HTTP_STATUS.CONFLICT,'CHALLENGE_ENDED','This challenge has ended.');
    if(part.completedAt)fail(HTTP_STATUS.CONFLICT,'ALREADY_COMPLETED','You already finished this challenge.');
    await tx.challengeParticipant.delete({where:{challengeId_userId:{challengeId:c.id,userId:user.id}}});
    return {challenge:await dto(tx,user,c,now)};
  });

  // Only runners who switched "appear on leaderboards" on are listed; PRIVATE profiles and blocked pairs appear as an
  // anonymous "Runner" exactly like the community boards. Team-only boards list current team members only.
  const leaderboard=(actor,id,q)=>read(actor,async(tx,user,now)=>{
    const c=await must(tx,user,id);
    const teamSql=c.teamId?Prisma.sql`AND EXISTS(SELECT 1 FROM team_members tm WHERE tm.user_id=u.id AND tm.team_id=${c.teamId}::uuid)`:Prisma.empty;
    const base=Prisma.sql`WITH v AS (
        SELECT u.id,u.display_name,u.avatar_id,u.avatar_color,p.profile_visibility,cp.completed_at,${valueSql(c.metric,Prisma.sql`u.id`,c.startsAt,c.endsAt)} AS value,
          EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
          ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked
        FROM challenge_participants cp JOIN users u ON u.id=cp.user_id JOIN user_privacy_settings p ON p.user_id=u.id
        WHERE cp.challenge_id=${c.id}::uuid AND p.appear_on_leaderboards AND u.deletion_at IS NULL AND u.suspended_at IS NULL ${teamSql}),
      board AS (SELECT v.*,RANK() OVER (ORDER BY value DESC) AS rank FROM v)`;
    const rows=await tx.$queryRaw`${base} SELECT *,(SELECT count(*) FROM board)::int AS total FROM board ORDER BY value DESC,id ASC LIMIT ${q.limit} OFFSET ${q.offset}`;
    const mine=await tx.$queryRaw`${base} SELECT value::text,rank::int FROM board WHERE id=${user.id}::uuid`;
    const total=rows[0]?.total??(q.offset>0?(await tx.$queryRaw`${base} SELECT count(*)::int AS n FROM board`)[0].n:0);
    const entries=rows.map(r=>{
      const shown=r.id===user.id||(!r.blocked&&canView(user,{id:r.id,deletionAt:null,suspendedAt:null,privacy:{profileVisibility:r.profile_visibility}},{isFollower:r.is_follower_of}));
      return {rank:Number(r.rank),value:Number(r.value),isMe:r.id===user.id,completed:r.completed_at!==null,id:shown?r.id:null,displayName:shown?r.display_name:'Runner',
        avatarId:shown?r.avatar_id:0,avatarColor:shown?r.avatar_color:'#5A5F58',canOpen:shown};
    });
    const privacy=await tx.userPrivacySetting.findUnique({where:{userId:user.id},select:{appearOnLeaderboards:true}});
    return {challengeId:c.id,metric:c.metric,targetValue:c.targetValue,status:statusOf(c,now),entries,total,
      me:mine[0]?{rank:mine[0].rank,value:Number(mine[0].value)}:null,optedIn:privacy?.appearOnLeaderboards===true,limit:q.limit,offset:q.offset};
  });
  return {list,detail,join,leave,leaderboard};
}
module.exports={createChallengesService,checkChallengeCompletion};
