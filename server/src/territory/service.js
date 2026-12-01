'use strict';
const {HTTP_STATUS}=require('../http/status');
const h3=require('h3-js');
const {Prisma}=require('@prisma/client');
const {currentAccount,publicError,TX_TIMEOUT_MS}=require('../profile/common');
const {canView,homeCentre,inHomeArea}=require('../profile/privacy');
const {coveringRanges}=require('./bbox');
const {toCell,toIndex}=require('./cells');
const {regionOfHex}=require('./regions');
const {planRoute,PlanError}=require('./plan');
const {databaseNow}=require('../auth/session-core');
const MAX_SPAN_DEG=0.1,MAX_MAP_CELLS=5000,LIVE_LOOKBACK_MS=6*3600000,RUN_MAX_MS=86400000;
const fail=(status,code,message)=>{throw publicError(status,code,message);};
/**
 * Map reads (cells in a bounding box, my territory, cell detail), route planning and restricted zones.
 * @param {{prisma:object}} deps Dependencies.
 * @returns {object} Service; boxes larger than MAX_SPAN_DEG or MAX_MAP_CELLS are refused with 400.
 */
function createTerritoryService({prisma}){
  const read=(actor,task)=>prisma.$transaction(async tx=>task(tx,await currentAccount(tx,actor)),{timeout:TX_TIMEOUT_MS});
  // Counts are derived from hex_ownership at read time; no counter is stored.
  const mine=(actor,input)=>read(actor,async(tx,user)=>{
    let cursor=null;
    if(input.cursor){try{const raw=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));cursor={h3:BigInt(raw.h3)};}catch{fail(HTTP_STATUS.BAD_REQUEST,'INVALID_CURSOR','Refresh your territory and try again.');}}
    // Paged by h3_index: claimed_at has microsecond precision that a JSON cursor would truncate.
    const where={ownerId:user.id,...(cursor?{h3Index:{lt:cursor.h3}}:{})};
    const [count,rows]=await Promise.all([tx.hexOwnership.count({where:{ownerId:user.id}}),
      tx.hexOwnership.findMany({where,orderBy:{h3Index:'desc'},take:input.limit+1})]);
    const page=rows.slice(0,input.limit),last=page.at(-1),now=Date.now();
    return {count,hexes:page.map(r=>({h3:toCell(r.h3Index),claimedAt:r.claimedAt,cooldownUntil:r.cooldownUntil,onCooldown:+r.cooldownUntil>now})),
      nextCursor:rows.length>input.limit?Buffer.from(JSON.stringify({h3:last.h3Index.toString()})).toString('base64url'):null};
  });
  const inBox=(h,box)=>{const [lat,lng]=h3.cellToLatLng(h);return lat>=box.minLat&&lat<=box.maxLat&&lng>=box.minLng&&lng<=box.maxLng;};
  const map=(actor,box)=>read(actor,async(tx,user)=>{
    if(box.minLat>=box.maxLat||box.minLng>=box.maxLng||box.maxLat-box.minLat>MAX_SPAN_DEG||box.maxLng-box.minLng>MAX_SPAN_DEG)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_BOUNDS','Zoom in: the map area is too large.');
    const ranges=coveringRanges(box),clauses=ranges.map(r=>Prisma.sql`(h.h3_index BETWEEN ${r.min.toString()}::bigint AND ${r.max.toString()}::bigint)`);
    const rows=await tx.$queryRaw`
      SELECT h.h3_index::text AS h3, h.owner_id::text AS owner_id, h.claimed_at, h.cooldown_until, u.display_name, u.deletion_at, u.suspended_at,
        p.profile_visibility, p.home_hex::text AS home_hex, p.hide_radius_m
      FROM hex_ownership h JOIN users u ON u.id=h.owner_id LEFT JOIN user_privacy_settings p ON p.user_id=h.owner_id
      WHERE ${Prisma.join(clauses,' OR ')} ORDER BY h.h3_index LIMIT ${MAX_MAP_CELLS*3}`;
    const now=Date.now(),hexes=[],homes=new Map();let truncated=false;
    for(const r of rows){
      const cell=BigInt(r.h3).toString(16);if(!inBox(cell,box))continue;
      const own=r.owner_id===user.id;
      if(!own&&r.home_hex){// owners may hide territory around their home from everyone else
        const hk=r.home_hex+':'+r.hide_radius_m;let home=homes.get(hk);if(home===undefined){home=homeCentre({homeHex:r.home_hex,hideRadiusM:r.hide_radius_m});homes.set(hk,home);}
        const [lat,lng]=h3.cellToLatLng(cell);if(inHomeArea(home,{lat,lng}))continue;
      }
      if(hexes.length>=MAX_MAP_CELLS){truncated=true;break;}
      const target={id:r.owner_id,displayName:r.display_name,deletionAt:r.deletion_at,suspendedAt:r.suspended_at,privacy:{profileVisibility:r.profile_visibility||'PRIVATE'}};
      const visible=own||canView(user,target);
      hexes.push({h3:cell,owner:own?{kind:'me'}:{kind:'other',ownerId:visible?r.owner_id:null,displayName:visible?r.display_name:'Runner'},
        claimedAt:r.claimed_at,cooldownUntil:r.cooldown_until,onCooldown:+r.cooldown_until>now});
    }
    // Active restricted-zone cells in view: informational only, claiming there is refused.
    const zoneRows=await tx.$queryRaw`
      SELECT DISTINCT z.h3_index::text AS h3 FROM restricted_zone_hexes z JOIN restricted_zones rz ON rz.id=z.zone_id
      WHERE rz.active AND (${Prisma.join(ranges.map(r=>Prisma.sql`(z.h3_index BETWEEN ${r.min.toString()}::bigint AND ${r.max.toString()}::bigint)`),' OR ')}) LIMIT ${MAX_MAP_CELLS}`;
    return {hexes,truncated,restricted:zoneRows.map(r=>BigInt(r.h3).toString(16)).filter(c=>inBox(c,box))};
  });
  const claim=(actor,runId)=>read(actor,async(tx,user)=>{
    const run=await tx.run.findFirst({where:{id:runId,userId:user.id,deletedAt:null},select:{id:true,status:true,distanceM:true,runSignals:true}});
    if(!run)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This run was not found.');
    const grouped=await tx.runHex.groupBy({by:['outcome'],where:{runId},_count:{_all:true}}),count=o=>grouped.find(g=>g.outcome===o)?._count._all||0;
    const [fromOthers]=await tx.$queryRaw`SELECT count(*)::int AS n FROM run_hexes WHERE run_id=${runId}::uuid AND outcome='CAPTURED' AND prev_owner_id IS NOT NULL AND prev_owner_id<>${user.id}::uuid`;
    // "Lost": cells this run took that someone else holds now (derived, never stored).
    const [lost]=await tx.$queryRaw`SELECT count(*)::int AS n FROM run_hexes r JOIN hex_ownership h ON h.h3_index=r.h3_index WHERE r.run_id=${runId}::uuid AND r.outcome IN ('CAPTURED','REFRESHED') AND h.owner_id<>${user.id}::uuid`;
    const flags=await tx.runFlag.findMany({where:{runId},select:{reason:true,status:true},orderBy:{createdAt:'asc'}});
    const claimed=count('CAPTURED')+count('REFRESHED'),codes=Array.isArray(run.runSignals?.summary?.badges)?run.runSignals.summary.badges.filter(c=>typeof c==='string').slice(0,10):[];
    return {runId,status:run.status,distanceM:run.distanceM,claim:{claimed,captured:count('CAPTURED'),capturedFromOthers:fromOthers.n,refreshed:count('REFRESHED'),
      onCooldown:count('ON_COOLDOWN'),restricted:count('RESTRICTED'),lost:lost.n,heldNow:claimed-lost.n},
      reasons:run.runSignals?.summary?.validation?.reasons||[],flags,
      badges:codes.length?(await tx.badge.findMany({where:{code:{in:codes}},select:{code:true,name:true,description:true}})):[]};
  });
  // Cells other runners captured from me since `since` (capped at 6 h back). Counts and a region name only:
  // never who took them. The run window bound lets the partial VALID index on runs.started_at do the work
  // (run_hexes has no prev_owner_id index and the schema is frozen). Polled by the Run screen while recording.
  const liveLosses=(actor,{since})=>read(actor,async(tx,user)=>{
    const now=await databaseNow(tx);
    if(+since>+now+60000)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_INPUT','Check the supplied time.');
    const from=new Date(Math.max(+since,+now-LIVE_LOOKBACK_MS));
    const [row]=await tx.$queryRaw`
      SELECT count(*)::int AS lost, max(rh.created_at) AS latest, min(rh.h3_index)::text AS cell
      FROM runs r JOIN run_hexes rh ON rh.run_id=r.id
      WHERE r.status='VALID' AND r.deleted_at IS NULL AND r.started_at>${new Date(+from-RUN_MAX_MS)} AND r.user_id<>${user.id}::uuid
        AND rh.prev_owner_id=${user.id}::uuid AND rh.outcome='CAPTURED' AND rh.created_at>${from}`;
    const prefs=await tx.notificationPreference.findUnique({where:{userId:user.id},select:{hexLost:true}});
    const region=row.lost?await regionOfHex(tx,row.cell):null;
    // cell: one of the runner's own lost hexes (lowest index) for the Run screen mini-map; never the capturer.
    return {lost:row.lost,region:region?.name||null,cell:row.lost?toCell(row.cell):null,latestAt:row.latest||null,since:from,serverTime:now,muted:prefs?.hexLost===false};
  });
  // Straight-line planner: the ordered cell chain plus whether each cell is yours, another runner's, free or
  // restricted right now (owners are never named; the map already shows the same status to any runner).
  const routePlan=(actor,input)=>read(actor,async(tx,user)=>{
    let route;
    try{route=planRoute(input.waypoints);}catch(e){if(e instanceof PlanError)fail(HTTP_STATUS.BAD_REQUEST,e.code,e.message);throw e;}
    const ids=route.cells.map(c=>toIndex(c).toString()),status=new Map();
    for(let i=0;i<ids.length;i+=1000){
      const chunk=ids.slice(i,i+1000);
      const owned=await tx.$queryRaw`SELECT h3_index::text AS h3, owner_id::text AS owner FROM hex_ownership WHERE h3_index = ANY(${chunk}::bigint[])`;
      for(const o of owned)status.set(o.h3,o.owner===user.id?'mine':'other');
      const zones=await tx.$queryRaw`SELECT DISTINCT z.h3_index::text AS h3 FROM restricted_zone_hexes z JOIN restricted_zones rz ON rz.id=z.zone_id WHERE rz.active AND z.h3_index = ANY(${chunk}::bigint[])`;
      for(const z of zones)status.set(z.h3,'restricted');
    }
    const summary={mine:0,other:0,free:0,restricted:0},cells=route.cells.map((h3Cell,i)=>{const s=status.get(ids[i])||'free';summary[s]+=1;return {h3:h3Cell,status:s};});
    return {cells,distanceM:route.distanceM,summary};
  });
  return {mine,map,claim,liveLosses,routePlan};
}
module.exports={createTerritoryService,MAX_SPAN_DEG,MAX_MAP_CELLS};
