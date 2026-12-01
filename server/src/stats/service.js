'use strict';
const {HTTP_STATUS}=require('../http/status');
const {Prisma}=require('@prisma/client');
const {currentAccount,lockAccountWork,publicError,TX_TIMEOUT_MS,WRITE_TX_TIMEOUT_MS,TX_MAX_WAIT_MS}=require('../profile/common');
const {databaseNow}=require('../auth/session-core');
const {computeSplits}=require('./splits');
const {progressValues,UNITS}=require('../notifications/badges');
const DAY=86400000,MAX_SPLIT_POINTS=60000;
const METERS_PER_KM=1000,METERS_PER_MILE=1609.344,HALF_MARATHON_M=21097;
const num=v=>v===null||v===undefined?0:Number(v);
const RANGES={week:{bucket:'day',count:7},month:{bucket:'day',count:30},year:{bucket:'month',count:12}};
/**
 * Start times of the day/month buckets for a stats range, ending with the current bucket.
 * @param {Date} now Current time.
 * @param {'day'|'month'} bucket Bucket size.
 * @param {number} count Number of buckets.
 * @returns {Date[]} Bucket starts (UTC), oldest first.
 */
function bucketStarts(now,bucket,count){
  const out=[];
  if(bucket==='day'){const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());for(let i=count-1;i>=0;i--)out.push(new Date(today-i*DAY));}
  else for(let i=count-1;i>=0;i--)out.push(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-i,1)));
  return out;
}
const dayKey=d=>new Date(d).toISOString().slice(0,10);
// Streaks are derived from the VALID, undeleted runs (distinct UTC days, one row per day), so a deleted or
// flagged run can never keep a streak alive. Current is 0 unless the latest day is today or yesterday.
/**
 * Consecutive-day running streak ending today or yesterday.
 * @param {string[]} days Distinct YYYY-MM-DD run days, any order.
 * @param {Date} now Current time.
 * @returns {number} Streak length; 0 when the last run was before yesterday.
 */
function streakFromDays(days,now){
  const today=Date.parse(dayKey(now));let best=0,current=0,lastRunOn=null,run=0,prev=null;
  for(const d of days){const t=Date.parse(d);run=prev!==null&&t-prev===DAY?run+1:1;prev=t;if(run>best)best=run;lastRunOn=d;current=run;}
  if(prev===null||today-prev>DAY)current=0;
  return {current,best,lastRunOn:lastRunOn?new Date(lastRunOn).toISOString():null};
}
const RECORD_KINDS=[['fastest1k',1000],['fastest5k',5000],['fastest10k',10000]];
/**
 * Personal stats: summary series, personal records, badges, and per-run splits.
 * @param {{prisma:object}} deps Dependencies.
 * @returns {object} Service.
 */
function createStatsService({prisma}){
  async function transaction(actor,task){return prisma.$transaction(async tx=>{await lockAccountWork(tx,actor.authUser.id);const user=await currentAccount(tx,actor);return task(tx,user,await databaseNow(tx));},{timeout:WRITE_TX_TIMEOUT_MS,maxWait:TX_MAX_WAIT_MS});}
  const completed=Prisma.sql`status='VALID' AND deleted_at IS NULL AND duration_s IS NOT NULL`;
  async function streakInfo(tx,userId,now){
    const rows=await tx.$queryRaw`SELECT DISTINCT to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS d FROM runs WHERE user_id=${userId}::uuid AND ${completed} ORDER BY 1`;
    return streakFromDays(rows.map(r=>r.d),now);
  }
  async function overview(actor,{range}){return transaction(actor,async(tx,user,now)=>{
    const {bucket,count}=RANGES[range],starts=bucketStarts(now,bucket,count),from=starts[0];
    const rows=await tx.$queryRaw`SELECT date_trunc(${bucket},started_at AT TIME ZONE 'UTC') AS b,COUNT(*)::int AS runs,COALESCE(SUM(distance_m),0)::bigint AS dist,COALESCE(SUM(duration_s),0)::bigint AS dur
      FROM runs WHERE user_id=${user.id}::uuid AND ${completed} AND started_at>=${from} GROUP BY 1`;
    const map=new Map(rows.map(r=>[new Date(`${r.b.toISOString().slice(0,19)}Z`).toISOString(),r]));
    const series=starts.map(s=>{const r=map.get(s.toISOString());return {start:s.toISOString(),runs:r?r.runs:0,distanceM:r?num(r.dist):0,durationS:r?num(r.dur):0};});
    const totals=series.reduce((a,s)=>({runs:a.runs+s.runs,distanceM:a.distanceM+s.distanceM,durationS:a.durationS+s.durationS}),{runs:0,distanceM:0,durationS:0});
    const [life]=await tx.$queryRaw`SELECT COUNT(*)::int AS runs,COALESCE(SUM(distance_m),0)::bigint AS dist,COALESCE(SUM(duration_s),0)::bigint AS dur FROM runs WHERE user_id=${user.id}::uuid AND ${completed}`;
    const streak=await streakInfo(tx,user.id,now);
    return {range,bucket,series,totals:{...totals,paceSecondsPerKm:totals.distanceM>0?Math.round(totals.durationS*1000/totals.distanceM):null},
      lifetime:{runs:life.runs,distanceM:num(life.dist),durationS:num(life.dur)},streak};
  });}
  async function records(actor){return transaction(actor,async(tx,user,now)=>{
    const pick=async(order,extra=Prisma.empty)=>(await tx.$queryRaw`SELECT id,started_at,distance_m,duration_s FROM runs WHERE user_id=${user.id}::uuid AND ${completed} AND distance_m>0 ${extra} ORDER BY ${order},started_at ASC,id ASC LIMIT 1`)[0]||null;
    const shape=r=>r&&{runId:r.id,startedAt:r.started_at,distanceM:r.distance_m,durationS:r.duration_s,paceSecondsPerKm:Math.round(r.duration_s*1000/r.distance_m)};
    const longest=await pick(Prisma.sql`distance_m DESC`),longestTime=await pick(Prisma.sql`duration_s DESC`);
    const fastest={};
    // "Fastest" is the best average pace among runs of at least that distance (run-level, not a mid-run split).
    for(const [key,min] of [['1k',METERS_PER_KM],['5k',5*METERS_PER_KM],['10k',10*METERS_PER_KM],['half',HALF_MARATHON_M]])fastest[key]=shape(await pick(Prisma.sql`(duration_s::float/distance_m) ASC`,Prisma.sql`AND distance_m>=${min}`));
    const [week]=await tx.$queryRaw`SELECT date_trunc('week',started_at AT TIME ZONE 'UTC') AS b,SUM(distance_m)::bigint AS dist FROM runs WHERE user_id=${user.id}::uuid AND ${completed} GROUP BY 1 ORDER BY 2 DESC,1 DESC LIMIT 1`;
    const [hex]=await tx.$queryRaw`SELECT r.id,r.started_at,COUNT(*)::int AS n FROM runs r JOIN run_hexes h ON h.run_id=r.id WHERE r.user_id=${user.id}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND h.outcome IN ('CAPTURED','REFRESHED') GROUP BY r.id ORDER BY n DESC,r.started_at ASC,r.id ASC LIMIT 1`;
    const streak=await streakInfo(tx,user.id,now);
    return {longestDistance:shape(longest),longestDuration:shape(longestTime),fastest,
      bestWeek:week?{weekStart:week.b.toISOString(),distanceM:num(week.dist)}:null,
      mostCellsInRun:hex?{runId:hex.id,startedAt:hex.started_at,cells:hex.n}:null,bestStreakDays:streak.best,currentStreakDays:streak.current};
  });}
  // Records a finished run set: strictly better than every VALID run before it (ties never count).
  async function runRecords(actor,id){return transaction(actor,async(tx,user)=>{
    const [run]=await tx.$queryRaw`SELECT id,started_at,distance_m,duration_s FROM runs WHERE id=${id}::uuid AND user_id=${user.id}::uuid AND ${completed} AND distance_m>0`;
    if(!run)return {runId:id,firstRun:false,records:[]};
    const before=Prisma.sql`user_id=${user.id}::uuid AND ${completed} AND distance_m>0 AND id<>${id}::uuid AND (started_at,id)<(${run.started_at},${id}::uuid)`;
    const [prior]=await tx.$queryRaw`SELECT COUNT(*)::int AS n,MAX(distance_m) AS longest,
      MIN(duration_s::float/distance_m) FILTER (WHERE distance_m>=1000) AS p1,MIN(duration_s::float/distance_m) FILTER (WHERE distance_m>=5000) AS p5,MIN(duration_s::float/distance_m) FILTER (WHERE distance_m>=10000) AS p10 FROM runs WHERE ${before}`;
    if(!prior.n)return {runId:id,firstRun:true,records:[]};
    const pace=run.duration_s/run.distance_m,priorPace={fastest1k:prior.p1,fastest5k:prior.p5,fastest10k:prior.p10},records=[];
    if(run.distance_m>(prior.longest??0))records.push({kind:'longest',distanceM:run.distance_m,first:false});
    for(const [kind,min] of RECORD_KINDS){if(run.distance_m<min)continue;const p=priorPace[kind];
      if(p===null||p===undefined)records.push({kind,distanceM:run.distance_m,durationS:run.duration_s,paceSecondsPerKm:Math.round(pace*1000),first:true});
      else if(pace<p)records.push({kind,distanceM:run.distance_m,durationS:run.duration_s,paceSecondsPerKm:Math.round(pace*1000),first:false});}
    const [mine]=await tx.$queryRaw`SELECT COUNT(*)::int AS n FROM run_hexes WHERE run_id=${id}::uuid AND outcome IN ('CAPTURED','REFRESHED')`;
    if(mine.n>0){const [top]=await tx.$queryRaw`SELECT COALESCE(MAX(n),0)::int AS n FROM (SELECT COUNT(*) AS n FROM runs r JOIN run_hexes h ON h.run_id=r.id WHERE r.user_id=${user.id}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND r.id<>${id}::uuid AND (r.started_at,r.id)<(${run.started_at},${id}::uuid) AND h.outcome IN ('CAPTURED','REFRESHED') GROUP BY r.id) t`;
      if(mine.n>top.n)records.push({kind:'mostCells',cells:mine.n,first:false});}
    return {runId:id,firstRun:false,records};
  });}
  async function achievements(actor){return transaction(actor,async(tx,user)=>{
    const [badges,earned,value]=await Promise.all([tx.badge.findMany({orderBy:[{criteria:'asc'},{threshold:'asc'}]}),tx.userBadge.findMany({where:{userId:user.id}}),progressValues(tx,user.id)]);
    const awarded=new Map(earned.map(e=>[e.badgeId,e.awardedAt]));
    // Distance thresholds are stored in metres; the API reports kilometres.
    return {badges:badges.map(b=>{const km=b.criteria==='TOTAL_DISTANCE',div=km?METERS_PER_KM:1,progress=Math.floor(value[b.criteria]/div),threshold=Math.floor(b.threshold/div);return {id:b.id,code:b.code,name:b.name,description:b.description,criteria:b.criteria,unit:UNITS[b.criteria],threshold,
      progress:Math.min(progress,threshold),earned:value[b.criteria]>=b.threshold||awarded.has(b.id),awardedAt:awarded.get(b.id)||null};})};
  });}
  async function splits(actor,id,{unit}){return transaction(actor,async(tx,user)=>{
    const run=await tx.run.findFirst({where:{id,userId:user.id,deletedAt:null},select:{id:true,status:true}});
    if(!run||run.status==='ACTIVE')throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This run was not found.');
    const points=await tx.runPoint.findMany({where:{runId:id},orderBy:{seq:'asc'},take:MAX_SPLIT_POINTS,select:{lat:true,lng:true,recordedAt:true,accuracyM:true}});
    const unitM=unit==='mi'?METERS_PER_MILE:METERS_PER_KM;
    return {unit,...computeSplits(points,unitM)};
  });}
  // Recap: week = last 7 UTC days ending today, year = the current UTC calendar year so far. All derived at read time.
  async function recap(actor,{period}){return transaction(actor,async(tx,user,now)=>{
    const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
    const from=new Date(period==='week'?today-6*DAY:Date.UTC(now.getUTCFullYear(),0,1)),to=new Date(today+DAY);
    const mine=Prisma.sql`user_id=${user.id}::uuid AND ${completed} AND started_at>=${from} AND started_at<${to}`;
    const [tot]=await tx.$queryRaw`SELECT COUNT(*)::int AS runs,COALESCE(SUM(distance_m),0)::bigint AS dist,COALESCE(SUM(duration_s),0)::bigint AS dur FROM runs WHERE ${mine}`;
    const days=(await tx.$queryRaw`SELECT DISTINCT to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS d FROM runs WHERE ${mine} ORDER BY 1`).map(r=>r.d);
    const [best]=await tx.$queryRaw`SELECT id,started_at,distance_m,duration_s FROM runs WHERE ${mine} AND distance_m>0 ORDER BY distance_m DESC,started_at ASC,id ASC LIMIT 1`;
    const [hex]=await tx.$queryRaw`SELECT COUNT(*) FILTER (WHERE h.outcome='CAPTURED')::int AS captured,COUNT(DISTINCT h.h3_index) FILTER (WHERE h.outcome IN ('CAPTURED','REFRESHED'))::int AS cells
      FROM run_hexes h JOIN runs r ON r.id=h.run_id WHERE r.user_id=${user.id}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND r.duration_s IS NOT NULL AND r.started_at>=${from} AND r.started_at<${to}`;
    const inPeriod=streakFromDays(days,now),distanceM=num(tot.dist),durationS=num(tot.dur);
    return {period,from:from.toISOString(),to:to.toISOString(),runs:tot.runs,distanceM,durationS,activeDays:days.length,
      paceSecondsPerKm:distanceM>0?Math.round(durationS*1000/distanceM):null,hexesCaptured:hex.captured,hexesTouched:hex.cells,bestStreakDays:inPeriod.best,
      bestRun:best?{runId:best.id,startedAt:best.started_at,distanceM:best.distance_m,durationS:best.duration_s}:null};
  });}
  return {overview,records,runRecords,achievements,splits,recap};
}
module.exports={createStatsService,bucketStarts,streakFromDays};
