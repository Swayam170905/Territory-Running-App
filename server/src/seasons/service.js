'use strict';
// Season end. closeSeason() moves one ACTIVE season to ENDED in a single transaction, freezes season_scores
// (its documented purpose: the end-of-season snapshot) and sends one SEASON_ENDED notification to every
// runner placed in the top TOP_N of any season board. Boards: territory (cells held at close that were
// claimed during the season), distance and runs (VALID runs started in the season window), each ranked
// overall and inside the runner's home region (users.home_region_id; teams have no region column).
// Only runners who appear on leaderboards and are active take part. Ties share a rank (1, 2, 2, 4), so a
// tie at 10th place makes every tied runner eligible. A repeat close is a no-op: no duplicate notices.
const {currentAccount,publicError}=require('../profile/common');
const {databaseNow}=require('../auth/session-core');
const {notify}=require('../notifications/service');
const TOP_N=10,METRICS=[['hexes','hexes'],['distance','distanceM'],['runs','runs']];
const LABEL={hexes:'territory',distance:'distance',runs:'runs'};
const fail=(status,code,message)=>{throw publicError(status,code,message);};

// Competition ranking of one group on one metric; zero values are not ranked.
function rankGroup(rows,key){
  const sorted=rows.filter(r=>r[key]>0).sort((a,b)=>b[key]-a[key]||(a.userId<b.userId?-1:a.userId>b.userId?1:0));
  let rank=0,prev=null;
  return sorted.map((row,i)=>{if(row[key]!==prev){rank=i+1;prev=row[key];}return {row,rank};});
}
// rows: [{userId, regionId|null, hexes, distanceM, runs}]; regionNames: Map(regionId -> name).
// Returns Map(userId -> placements[]), each {metric, scope:'global'|'region', regionName, rank, value}, rank <= TOP_N.
function seasonPlacements(rows,regionNames=new Map(),topN=TOP_N){
  const out=new Map(),push=(userId,p)=>{if(!out.has(userId))out.set(userId,[]);out.get(userId).push(p);};
  const byRegion=new Map();
  for(const r of rows)if(r.regionId){if(!byRegion.has(r.regionId))byRegion.set(r.regionId,[]);byRegion.get(r.regionId).push(r);}
  for(const [metric,key] of METRICS){
    for(const {row,rank} of rankGroup(rows,key))if(rank<=topN)push(row.userId,{metric,scope:'global',regionName:null,rank,value:row[key]});
    for(const [regionId,group] of byRegion)for(const {row,rank} of rankGroup(group,key))
      if(rank<=topN)push(row.userId,{metric,scope:'region',regionName:regionNames.get(regionId)||'your region',rank,value:row[key]});
  }
  return out;
}
// Best placement first: lowest rank, overall before region, then territory, distance, runs.
const metricOrder=m=>METRICS.findIndex(([name])=>name===m);
const sortPlacements=list=>[...list].sort((a,b)=>a.rank-b.rank||(a.scope===b.scope?0:a.scope==='global'?-1:1)||metricOrder(a.metric)-metricOrder(b.metric));
function noticeText(season,placements){
  const best=sortPlacements(placements)[0],where=best.scope==='global'?'overall':`in ${best.regionName}`;
  const more=placements.length>1?` You placed on ${placements.length} leaderboards.`:'';
  return {title:`${season.name} has ended`,body:`You finished #${best.rank} for ${LABEL[best.metric]} ${where}.${more} Open your season card.`};
}
// Competition rank on (hexes desc, distance desc) for season_scores.final_rank.
function finalRanks(rows){
  const sorted=[...rows].sort((a,b)=>b.hexes-a.hexes||b.distanceM-a.distanceM||(a.userId<b.userId?-1:1));
  const ranks=new Map();let rank=0,prev=null;
  sorted.forEach((r,i)=>{const key=`${r.hexes}:${r.distanceM}`;if(key!==prev){rank=i+1;prev=key;}ranks.set(r.userId,rank);});
  return ranks;
}
const windowOf=season=>({start:season.startsAt,end:season.endsAt});
async function regionNamesFor(tx,rows){
  const ids=[...new Set(rows.map(r=>r.regionId).filter(Boolean))];
  if(!ids.length)return new Map();
  return new Map((await tx.region.findMany({where:{id:{in:ids}},select:{id:true,name:true}})).map(r=>[r.id,r.name]));
}
// Live values for the participants at close time.
async function liveRows(tx,{start,end}){
  const rows=await tx.$queryRaw`
    WITH w AS (SELECT user_id, COALESCE(sum(distance_m),0)::bigint AS dist, count(*)::int AS runs FROM runs
      WHERE status='VALID' AND deleted_at IS NULL AND started_at>=${start} AND started_at<${end} GROUP BY user_id),
    h AS (SELECT owner_id AS user_id, count(*)::int AS hexes FROM hex_ownership WHERE claimed_at>=${start} AND claimed_at<${end} GROUP BY owner_id)
    SELECT u.id::text AS user_id, u.home_region_id::text AS region_id, COALESCE(h.hexes,0)::int AS hexes, COALESCE(w.dist,0)::text AS dist, COALESCE(w.runs,0)::int AS runs
    FROM users u JOIN user_privacy_settings p ON p.user_id=u.id AND p.appear_on_leaderboards
    LEFT JOIN h ON h.user_id=u.id LEFT JOIN w ON w.user_id=u.id
    WHERE u.deletion_at IS NULL AND u.suspended_at IS NULL AND (COALESCE(h.hexes,0)>0 OR COALESCE(w.runs,0)>0)`;
  return rows.map(r=>({userId:r.user_id,regionId:r.region_id,hexes:r.hexes,distanceM:Number(r.dist),runs:r.runs}));
}
// Frozen values: season_scores plus the run count in the (closed) window.
async function snapshotRows(tx,season){
  const {start,end}=windowOf(season);
  const rows=await tx.$queryRaw`
    SELECT s.user_id::text AS user_id, u.home_region_id::text AS region_id, s.hexes_held AS hexes, s.distance_m::text AS dist, s.final_rank,
      (SELECT count(*)::int FROM runs r WHERE r.user_id=s.user_id AND r.status='VALID' AND r.deleted_at IS NULL AND r.started_at>=${start} AND r.started_at<${end}) AS runs
    FROM season_scores s JOIN users u ON u.id=s.user_id WHERE s.season_id=${season.id}::uuid ORDER BY s.user_id`;
  return rows.map(r=>({userId:r.user_id,regionId:r.region_id,hexes:r.hexes,distanceM:Number(r.dist),runs:r.runs,finalRank:r.final_rank}));
}

// Transitions an ACTIVE season to ENDED. Returns {season, alreadyEnded, participants, notified}.
async function closeSeason(prisma,{seasonId}){
  return prisma.$transaction(async tx=>{
    const [locked]=await tx.$queryRaw`SELECT id FROM seasons WHERE id=${seasonId}::uuid FOR UPDATE`;
    if(!locked)throw Object.assign(new Error('Season not found.'),{code:'NOT_FOUND'});
    let season=await tx.season.findUnique({where:{id:seasonId}});
    if(season.status==='ENDED')return {season,alreadyEnded:true,participants:0,notified:0};
    if(season.status!=='ACTIVE')throw Object.assign(new Error('Only an ACTIVE season can end.'),{code:'NOT_ACTIVE'});
    const now=await databaseNow(tx);
    // Ending early closes the window now, so the snapshot and later reads use the same window.
    const endsAt=+now<+season.endsAt&&+now>+season.startsAt?now:season.endsAt;
    season=await tx.season.update({where:{id:seasonId},data:{status:'ENDED',endsAt}});
    const rows=await liveRows(tx,windowOf(season)),ranks=finalRanks(rows);
    if(rows.length)await tx.seasonScore.createMany({skipDuplicates:true,data:rows.map(r=>({seasonId,userId:r.userId,hexesHeld:r.hexes,distanceM:BigInt(r.distanceM),finalRank:ranks.get(r.userId)}))});
    const frozen=await snapshotRows(tx,season),placements=seasonPlacements(frozen,await regionNamesFor(tx,frozen));
    let notified=0;
    for(const [userId,list] of [...placements].sort(([a],[b])=>a<b?-1:1)){
      const text=noticeText(season,list);
      if(await notify(tx,userId,{type:'SEASON_ENDED',...text,ref:{kind:'season',id:season.id}}))notified+=1;
    }
    return {season,alreadyEnded:false,participants:rows.length,notified};
  },{timeout:120000,maxWait:15000});
}

function createSeasonService({prisma}){
  const read=(req,task)=>prisma.$transaction(async tx=>task(tx,await currentAccount(tx,req)),{timeout:20000});
  // The signed-in runner's own result for an ENDED season (other runners' results are never returned here).
  const result=(req,seasonId)=>read(req,async(tx,user)=>{
    const season=await tx.season.findUnique({where:{id:seasonId},select:{id:true,name:true,startsAt:true,endsAt:true,status:true}});
    if(!season||season.status!=='ENDED')fail(404,'NOT_FOUND','This season result is not available.');
    const rows=await snapshotRows(tx,season),mine=rows.find(r=>r.userId===user.id);
    const dto={season:{id:season.id,name:season.name,startsAt:season.startsAt,endsAt:season.endsAt},participants:rows.length};
    if(!mine)return {...dto,me:null,placements:[]};
    const placements=sortPlacements(seasonPlacements(rows,await regionNamesFor(tx,rows)).get(user.id)||[]);
    return {...dto,me:{hexesHeld:mine.hexes,distanceM:mine.distanceM,runs:mine.runs,finalRank:mine.finalRank},placements};
  });
  // Ended seasons, newest first, with the caller's final rank when they took part.
  const list=req=>read(req,async(tx,user)=>{
    const seasons=await tx.season.findMany({where:{status:'ENDED'},orderBy:[{endsAt:'desc'},{id:'asc'}],take:10,select:{id:true,name:true,startsAt:true,endsAt:true}});
    const scores=seasons.length?await tx.seasonScore.findMany({where:{userId:user.id,seasonId:{in:seasons.map(s=>s.id)}},select:{seasonId:true,finalRank:true}}):[];
    const rank=new Map(scores.map(s=>[s.seasonId,s.finalRank]));
    return {seasons:seasons.map(s=>({...s,finalRank:rank.get(s.id)??null}))};
  });
  return {result,list};
}
module.exports={closeSeason,createSeasonService,seasonPlacements,finalRanks,noticeText,sortPlacements,TOP_N};
