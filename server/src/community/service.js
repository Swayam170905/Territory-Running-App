'use strict';
const {HTTP_STATUS}=require('../http/status');
const {buildRoutePreview}=require('../runs/preview');
const crypto=require('node:crypto');
const {Prisma}=require('@prisma/client');
const {currentAccount,publicError,TX_TIMEOUT_MS}=require('../profile/common');
const {canView,leaderboardIdentity}=require('../profile/privacy');
const {notify}=require('../notifications/service');

const MAX_TEAM_MEMBERS=50,MAX_FOLLOWING=500,MAX_PAGE=50;
const MS_PER_DAY=86400000,INVITE_CODE_LENGTH=10;
const CODE_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const fail=(status,code,message)=>{throw publicError(status,code,message);};
const newInviteCode=()=>Array.from(crypto.randomBytes(INVITE_CODE_LENGTH),b=>CODE_ALPHABET[b%CODE_ALPHABET.length]).join('');
const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
function decode(cursor){
  if(!cursor)return null;
  try{const raw=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));
    if(typeof raw.t!=='string'||!/^[0-9a-f-]{36}$/.test(raw.id)||Number.isNaN(Date.parse(raw.t)))throw Error('bad');return raw;}
  catch{return fail(HTTP_STATUS.BAD_REQUEST,'INVALID_CURSOR','Refresh and try again.');}
}
const targetOf=row=>({id:row.id,displayName:row.display_name,deletionAt:row.deletion_at,suspendedAt:row.suspended_at,
  privacy:{profileVisibility:row.profile_visibility||'PRIVATE',appearOnLeaderboards:row.appear_on_leaderboards===true}});
const person=(viewer,row,isFollower)=>{
  const visible=viewer.id===row.id||(!row.blocked&&canView(viewer,targetOf(row),{isFollower}));
  return {id:visible?row.id:null,displayName:visible?row.display_name:'Runner',avatarId:visible?row.avatar_id:0,avatarColor:visible?row.avatar_color:'#5A5F58',canOpen:visible};
};

// True when either runner has blocked the other (rows are then masked or removed).
const blockedSql=(viewerId,col)=>Prisma.sql`EXISTS(SELECT 1 FROM user_blocks bl WHERE (bl.blocker_id=${viewerId}::uuid AND bl.blocked_id=${col}) OR (bl.blocker_id=${col} AND bl.blocked_id=${viewerId}::uuid))`;

// Kudos/comment counters and whether the viewer gave kudos, as extra columns of a run query (alias r). Blocked runners' kudos and comments are not counted for the viewer.
const kudosColumns=viewerId=>Prisma.sql`(SELECT count(*)::int FROM run_kudos k WHERE k.run_id=r.id AND NOT ${blockedSql(viewerId,Prisma.sql`k.user_id`)}) AS kudos_count,
  EXISTS(SELECT 1 FROM run_kudos k WHERE k.run_id=r.id AND k.user_id=${viewerId}::uuid) AS gave_kudos,
  (SELECT count(*)::int FROM run_comments c WHERE c.run_id=r.id AND c.deleted_at IS NULL AND NOT ${blockedSql(viewerId,Prisma.sql`c.user_id`)}) AS comment_count`;
const kudosDto=r=>({social:{kudosCount:r.kudos_count,gaveKudos:r.gave_kudos,commentCount:r.comment_count}});
async function isBlocked(tx,a,b){
  return Boolean(await tx.userBlock.findFirst({where:{OR:[{blockerId:a,blockedId:b},{blockerId:b,blockedId:a}]},select:{blockerId:true}}));
}

/**
 * Leaderboards, feed, search, follows and teams. Privacy and blocks are applied in SQL; hidden users are omitted or anonymised.
 * @param {{prisma:object,clock?:()=>Date,hooks?:object}} deps Dependencies.
 * @returns {object} Service.
 */
function createCommunityService({prisma,clock=()=>new Date(),hooks={}}){
  const hook=(name,...args)=>hooks[name]?.(...args);
  const read=(actor,task)=>prisma.$transaction(async tx=>task(tx,await currentAccount(tx,actor)),{timeout:TX_TIMEOUT_MS});
  const lockTeam=(tx,teamId)=>tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'team:'+teamId},0))`;
  const lockFollows=(tx,userId)=>tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'follows:'+userId},0))`;

  // Team notices name a runner only when their profile is not PRIVATE (same rule as follow notices).
  async function noticeName(tx,user){
    const vis=(await tx.userPrivacySetting.findUnique({where:{userId:user.id},select:{profileVisibility:true}}))?.profileVisibility||'PRIVATE';
    return vis==='PRIVATE'?'A runner':user.displayName;
  }
  async function activeSeason(tx){
    const now=clock();
    return tx.season.findFirst({where:{status:'ACTIVE',startsAt:{lte:now},endsAt:{gt:now}},orderBy:{startsAt:'desc'}});
  }
  const seasonDto=(s,now)=>s&&{id:s.id,name:s.name,startsAt:s.startsAt,endsAt:s.endsAt,status:s.status,
    daysLeft:Math.max(0,Math.ceil((+s.endsAt-+now)/MS_PER_DAY))};
  const periodStart=(period,now,season)=>{
    if(period==='week'){const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d;}
    if(period==='month')return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
    if(period==='season')return season?season.startsAt:null;
    return new Date(0);
  };

  // Everything below is derived at read time from hex_ownership and runs. season_scores is a frozen
  // end-of-season snapshot and is never written here.
  function valueSql(metric,since){
    if(metric==='hexes')return Prisma.sql`SELECT owner_id AS user_id, count(*)::bigint AS value FROM hex_ownership GROUP BY owner_id`;
    const sel=metric==='runs'?Prisma.sql`count(*)::bigint`:Prisma.sql`COALESCE(sum(distance_m),0)::bigint`;
    return Prisma.sql`SELECT user_id, ${sel} AS value FROM runs WHERE status='VALID' AND deleted_at IS NULL AND started_at>=${since} GROUP BY user_id`;
  }
  async function ranked(tx,user,{metric,period,scope,limit,offset,teamId,since}){
    const scopeSql=scope==='following'?Prisma.sql`AND (u.id=${user.id}::uuid OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED'))`
      :scope==='team'?Prisma.sql`AND EXISTS(SELECT 1 FROM team_members tm WHERE tm.user_id=u.id AND tm.team_id=${teamId}::uuid)`:Prisma.empty;
    const base=Prisma.sql`
      WITH v AS (${valueSql(metric,since)}),
      board AS (
        SELECT u.id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at,
          p.profile_visibility, p.appear_on_leaderboards, v.value,
          RANK() OVER (ORDER BY v.value DESC) AS rank,
          EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
          ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked
        FROM v JOIN users u ON u.id=v.user_id JOIN user_privacy_settings p ON p.user_id=u.id
        WHERE p.appear_on_leaderboards AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND v.value>0 ${scopeSql})`;
    const rows=await tx.$queryRaw`${base} SELECT *, (SELECT count(*) FROM board)::int AS total FROM board ORDER BY value DESC, id ASC LIMIT ${limit} OFFSET ${offset}`;
    const mineRows=await tx.$queryRaw`${base} SELECT value::text, rank::int FROM board WHERE id=${user.id}::uuid`;
    let total=rows[0]?.total||0;
    if(!rows.length&&offset>0)total=(await tx.$queryRaw`${base} SELECT count(*)::int AS total FROM board`)[0].total;
    const entries=rows.map(r=>({rank:Number(r.rank),value:Number(r.value),isMe:r.id===user.id,
      ...person(user,r,r.is_follower_of)}));
    return {entries,total,me:mineRows[0]?{rank:Number(mineRows[0].rank),value:Number(mineRows[0].value)}:null};
  }
  async function viewerOptedIn(tx,user){
    const row=await tx.userPrivacySetting.findUnique({where:{userId:user.id},select:{appearOnLeaderboards:true}});
    return row?.appearOnLeaderboards===true;
  }

  const leaderboard=(actor,q)=>read(actor,async(tx,user)=>{
    const now=clock(),season=await activeSeason(tx);
    const period=q.metric==='hexes'?'all':q.period;
    const since=periodStart(period,now,season);
    let teamId=null;
    if(q.scope==='team'){
      const m=await tx.teamMember.findUnique({where:{userId:user.id},select:{teamId:true}});
      if(!m)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
      teamId=m.teamId;
    }
    const empty={entries:[],total:0,me:null};
    const board=period==='season'&&!season?empty:await ranked(tx,user,{...q,period,teamId,since,offset:q.offset});
    return {metric:q.metric,period,scope:q.scope,season:seasonDto(season,now),...board,
      optedIn:await viewerOptedIn(tx,user),limit:q.limit,offset:q.offset};
  });

  const teamBoard=actor=>read(actor,async(tx,user)=>{
    // Teams ranked by hexes currently held by members who chose to appear on leaderboards.
    const rows=await tx.$queryRaw`
      SELECT t.id::text AS id, t.name, t.color_hex, count(h.h3_index)::int AS hexes, count(DISTINCT tm.user_id)::int AS members
      FROM teams t JOIN team_members tm ON tm.team_id=t.id
      JOIN user_privacy_settings p ON p.user_id=tm.user_id AND p.appear_on_leaderboards
      JOIN users u ON u.id=tm.user_id AND u.deletion_at IS NULL AND u.suspended_at IS NULL
      LEFT JOIN hex_ownership h ON h.owner_id=tm.user_id
      GROUP BY t.id ORDER BY hexes DESC, t.name ASC LIMIT ${MAX_PAGE}`;
    const mine=await tx.teamMember.findUnique({where:{userId:user.id},select:{teamId:true}});
    return {teams:rows.map((r,i)=>({rank:i+1,id:r.id,name:r.name,colorHex:r.color_hex,hexes:r.hexes,members:r.members,isMine:r.id===mine?.teamId}))};
  });

  // Team territory: cells a team's CURRENT members hold now that they claimed during the active season.
  // Derived from hex_ownership joined to team_members at read time, so a runner who leaves takes their
  // cells' credit with them immediately. Only members who appear on leaderboards count (as teamBoard).
  const teamTerritory=actor=>read(actor,async(tx,user)=>{
    const membership=await tx.teamMember.findUnique({where:{userId:user.id},select:{teamId:true,team:{select:{id:true,name:true,colorHex:true}}}});
    if(!membership)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
    const now=clock(),season=await activeSeason(tx),team=membership.team;
    const base={season:seasonDto(season,now),team:{id:team.id,name:team.name,colorHex:team.colorHex}};
    if(!season)return {...base,team:{...base.team,hexes:0,rank:null},members:[],board:[]};
    const board=await tx.$queryRaw`
      WITH counted AS (
        SELECT t.id, t.name, t.color_hex, count(h.h3_index)::int AS hexes, count(DISTINCT tm.user_id)::int AS members
        FROM teams t JOIN team_members tm ON tm.team_id=t.id
        JOIN user_privacy_settings p ON p.user_id=tm.user_id AND p.appear_on_leaderboards
        JOIN users u ON u.id=tm.user_id AND u.deletion_at IS NULL AND u.suspended_at IS NULL
        LEFT JOIN hex_ownership h ON h.owner_id=tm.user_id AND h.claimed_at>=${season.startsAt} AND h.claimed_at<${season.endsAt}
        GROUP BY t.id)
      SELECT id::text AS id, name, color_hex, hexes, members, RANK() OVER (ORDER BY hexes DESC)::int AS rank
      FROM counted ORDER BY hexes DESC, name ASC, id ASC LIMIT ${MAX_PAGE}`;
    let mine=board.find(r=>r.id===team.id);
    if(!mine){
      const [own]=await tx.$queryRaw`
        SELECT count(h.h3_index)::int AS hexes FROM team_members tm
        JOIN user_privacy_settings p ON p.user_id=tm.user_id AND p.appear_on_leaderboards
        JOIN users u ON u.id=tm.user_id AND u.deletion_at IS NULL AND u.suspended_at IS NULL
        LEFT JOIN hex_ownership h ON h.owner_id=tm.user_id AND h.claimed_at>=${season.startsAt} AND h.claimed_at<${season.endsAt}
        WHERE tm.team_id=${team.id}::uuid`;
      mine={hexes:own.hexes,rank:null};
    }
    const memberRows=await tx.$queryRaw`
      SELECT u.id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility, p.appear_on_leaderboards,
        count(h.h3_index)::int AS hexes,
        EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
        ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked
      FROM team_members tm JOIN users u ON u.id=tm.user_id AND u.deletion_at IS NULL AND u.suspended_at IS NULL
      JOIN user_privacy_settings p ON p.user_id=u.id AND p.appear_on_leaderboards
      LEFT JOIN hex_ownership h ON h.owner_id=u.id AND h.claimed_at>=${season.startsAt} AND h.claimed_at<${season.endsAt}
      WHERE tm.team_id=${team.id}::uuid GROUP BY u.id, p.user_id ORDER BY hexes DESC, u.id ASC LIMIT ${MAX_TEAM_MEMBERS}`;
    return {...base,team:{...base.team,hexes:mine.hexes,rank:mine.rank&&mine.hexes>0?mine.rank:null},
      members:memberRows.map(r=>({hexes:r.hexes,isMe:r.id===user.id,...person(user,r,r.is_follower_of)})),
      board:board.filter(r=>r.hexes>0).map(r=>({rank:r.rank,id:r.id,name:r.name,colorHex:r.color_hex,hexes:r.hexes,members:r.members,isMine:r.id===team.id}))};
  });

  const currentSeason=actor=>read(actor,async(tx,user)=>{
    const now=clock(),season=await activeSeason(tx);
    const last=await tx.season.findFirst({where:{status:'ENDED'},orderBy:{endsAt:'desc'}});
    let results=[];
    if(last){
      const rows=await tx.$queryRaw`
        SELECT u.id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility, p.appear_on_leaderboards,
          s.hexes_held, s.distance_m::text AS distance_m, s.final_rank,
          EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
          ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked
        FROM season_scores s JOIN users u ON u.id=s.user_id JOIN user_privacy_settings p ON p.user_id=u.id
        WHERE s.season_id=${last.id}::uuid AND p.appear_on_leaderboards AND u.deletion_at IS NULL AND u.suspended_at IS NULL
        ORDER BY s.final_rank ASC, u.id ASC LIMIT 10`;
      results=rows.map(r=>({rank:r.final_rank,hexesHeld:r.hexes_held,distanceM:Number(r.distance_m),isMe:r.id===user.id,...person(user,r,r.is_follower_of)}));
    }
    return {season:seasonDto(season,now),lastSeason:last&&{...seasonDto(last,now),results}};
  });

  // Follows. status ACCEPTED grants the follower view rights; PENDING (a request to a FOLLOWERS profile) grants nothing.
  const search=(actor,{q})=>read(actor,async(tx,user)=>{
    const like=q.replace(/[\\%_]/g,m=>'\\'+m)+'%';
    const rows=await tx.$queryRaw`
      SELECT u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color,
        (SELECT f.status::text FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id) AS follow_status
      FROM users u JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE p.profile_visibility IN ('PUBLIC','FOLLOWERS') AND u.deletion_at IS NULL AND u.suspended_at IS NULL
        AND u.id<>${user.id}::uuid AND lower(u.display_name) LIKE lower(${like}) AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}
      ORDER BY u.display_name ASC, u.id ASC LIMIT 20`;
    return {users:rows.map(r=>({id:r.id,displayName:r.display_name,avatarId:r.avatar_id,avatarColor:r.avatar_color,following:r.follow_status==='ACCEPTED',requested:r.follow_status==='PENDING'}))};
  });
  async function target(tx,user,id){
    if(id===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot follow yourself.');
    const row=await tx.user.findUnique({where:{id},select:{id:true,deletionAt:true,suspendedAt:true,privacy:{select:{profileVisibility:true}}}});
    // Private accounts are not discoverable, so they cannot be followed. A block in either direction looks like a missing account.
    if(!row||row.deletionAt||row.suspendedAt||(row.privacy?.profileVisibility||'PRIVATE')==='PRIVATE'||await isBlocked(tx,user.id,id))fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This runner was not found.');
    return row;
  }
  const followState=status=>({following:status==='ACCEPTED',requested:status==='PENDING',status:status||null});
  const follow=(actor,id)=>read(actor,async(tx,user)=>{
    const row=await target(tx,user,id);
    await lockFollows(tx,user.id);
    // Re-check inside the lock: a block committed while we waited must win.
    if(await isBlocked(tx,user.id,id))fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This runner was not found.');
    const existing=await tx.follow.findUnique({where:{followerId_followeeId:{followerId:user.id,followeeId:id}}});
    if(existing)return followState(existing.status);
    if(await tx.follow.count({where:{followerId:user.id}})>=MAX_FOLLOWING)fail(HTTP_STATUS.CONFLICT,'FOLLOW_LIMIT','You follow the maximum number of runners.');
    // FOLLOWERS profiles approve each request; PUBLIC profiles accept immediately (today's behaviour).
    const status=row.privacy.profileVisibility==='FOLLOWERS'?'PENDING':'ACCEPTED';
    await tx.follow.create({data:{followerId:user.id,followeeId:id,status}});
    if(status==='PENDING'){await hook('followRequested',tx,{followerId:user.id,followeeId:id});return followState(status);}
    await hook('followed',tx,{followerId:user.id,followeeId:id});
    return followState(status);
  });
  // Also cancels a pending request.
  const unfollow=(actor,id)=>read(actor,async(tx,user)=>{
    await tx.follow.deleteMany({where:{followerId:user.id,followeeId:id}});
    return {following:false,requested:false,status:null};
  });
  const relations=(kind)=>(actor,q)=>read(actor,async(tx,user)=>{
    const cur=decode(q.cursor),mineCol=kind==='followers'?Prisma.sql`f.followee_id`:Prisma.sql`f.follower_id`,otherCol=kind==='followers'?Prisma.sql`f.follower_id`:Prisma.sql`f.followee_id`;
    const rows=await tx.$queryRaw`
      SELECT u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility, f.created_at AS at,
        EXISTS(SELECT 1 FROM follows b WHERE b.follower_id=${user.id}::uuid AND b.followee_id=u.id AND b.status='ACCEPTED') AS i_follow
      FROM follows f JOIN users u ON u.id=${otherCol} LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE ${mineCol}=${user.id}::uuid AND f.status='ACCEPTED' AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}
        ${cur?Prisma.sql`AND (f.created_at,u.id)<(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY f.created_at DESC, u.id DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    const [{count}]=await tx.$queryRaw`SELECT count(*)::int AS count FROM follows f JOIN users u ON u.id=${otherCol} WHERE ${mineCol}=${user.id}::uuid AND f.status='ACCEPTED' AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}`;
    // A follower always sees a name only when the profile rules allow it; here the viewer follows them or they are public.
    return {count,users:page.map(r=>({...person(user,{...r,id:r.id},r.i_follow),following:r.i_follow,since:r.at})),
      nextCursor:rows.length>q.limit?encode({t:last.at.toISOString(),id:last.id}):null};
  });
  // Incoming requests to follow me (only meaningful when my profile is FOLLOWERS, but any leftover PENDING row is listed so it can be cleared).
  const requests=(actor,q)=>read(actor,async(tx,user)=>{
    const cur=decode(q.cursor);
    const rows=await tx.$queryRaw`
      SELECT u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility, f.created_at AS at,
        EXISTS(SELECT 1 FROM follows b WHERE b.follower_id=${user.id}::uuid AND b.followee_id=u.id AND b.status='ACCEPTED') AS i_follow
      FROM follows f JOIN users u ON u.id=f.follower_id LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE f.followee_id=${user.id}::uuid AND f.status='PENDING' AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}
        ${cur?Prisma.sql`AND (f.created_at,u.id)<(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY f.created_at DESC, u.id DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    const [{count}]=await tx.$queryRaw`SELECT count(*)::int AS count FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=${user.id}::uuid AND f.status='PENDING' AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}`;
    // requestId is the composite key's follower half; it lets the owner answer even when the requester's name is hidden (PRIVATE).
    return {count,requests:page.map(r=>({...person(user,r,r.i_follow),requestId:r.id,requestedAt:r.at})),
      nextCursor:rows.length>q.limit?encode({t:last.at.toISOString(),id:last.id}):null};
  });
  // The request id is the requester's user id; only requests addressed to me can be resolved (anything else is 404).
  async function pendingRequest(tx,user,id,optional=false){
    await lockFollows(tx,id);
    const row=await tx.follow.findUnique({where:{followerId_followeeId:{followerId:id,followeeId:user.id}},select:{status:true,follower:{select:{deletionAt:true,suspendedAt:true}}}});
    if(!row||row.follower.deletionAt||row.follower.suspendedAt||await isBlocked(tx,user.id,id)){if(optional)return null;fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This request was not found.');}
    return row;
  }
  const acceptRequest=(actor,id)=>read(actor,async(tx,user)=>{
    const row=await pendingRequest(tx,user,id);
    if(row.status==='PENDING'){
      await tx.follow.update({where:{followerId_followeeId:{followerId:id,followeeId:user.id}},data:{status:'ACCEPTED'}});
      await hook('followAccepted',tx,{followerId:id,followeeId:user.id});
    }
    return {status:'ACCEPTED'};
  });
  const declineRequest=(actor,id)=>read(actor,async(tx,user)=>{
    // Idempotent: a request that is already gone (declined, withdrawn, blocked) answers the same; an accepted follower is never removed here.
    const row=await pendingRequest(tx,user,id,true);
    if(!row)return {status:'DECLINED'};
    if(row.status!=='PENDING')fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This request was not found.');
    // The row is deleted (not kept as DECLINED): the requester is never told, and may ask again later.
    await tx.follow.delete({where:{followerId_followeeId:{followerId:id,followeeId:user.id}}});
    return {status:'DECLINED'};
  });

  const feed=(actor,q)=>read(actor,async(tx,user)=>{
    const cur=decode(q.cursor);
    const rows=await tx.$queryRaw`
      SELECT r.id::text AS run_id, r.started_at, r.distance_m, r.duration_s, r.title, r.perceived_effort,
        u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility,
        (SELECT count(*)::int FROM run_hexes x WHERE x.run_id=r.id AND x.outcome IN ('CAPTURED','REFRESHED')) AS cells,
        (SELECT count(*)::int FROM run_hexes x WHERE x.run_id=r.id AND x.outcome='CAPTURED') AS captured,
        p.hide_route, p.home_hex, p.hide_radius_m,
        CASE WHEN p.hide_route=false THEN r.run_signals->'summary'->'routeSegments' END AS route_segments,
        ${kudosColumns(user.id)}
      FROM follows f JOIN users u ON u.id=f.followee_id JOIN user_privacy_settings p ON p.user_id=u.id
      JOIN runs r ON r.user_id=u.id
      WHERE f.follower_id=${user.id}::uuid AND f.status='ACCEPTED' AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND NOT r.hidden_from_feed
        AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND p.profile_visibility IN ('PUBLIC','FOLLOWERS') AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}
        ${cur?Prisma.sql`AND (r.started_at,r.id)<(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY r.started_at DESC, r.id DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    return {runs:page.map(r=>({id:r.run_id,startedAt:r.started_at,distanceM:r.distance_m,durationS:r.duration_s,cells:r.cells,captured:r.captured,
      title:r.title,perceivedEffort:r.perceived_effort,...kudosDto(r),runner:person(user,r,true),
      routePreview:buildRoutePreview(r.route_segments,{hideRoute:r.hide_route,homeHex:r.home_hex,hideRadiusM:r.hide_radius_m})})),nextCursor:rows.length>q.limit?encode({t:last.started_at.toISOString(),id:last.run_id}):null};
  });

  // Teams
  const teamDto=(team,role,count,showCode)=>({id:team.id,name:team.name,colorHex:team.colorHex,role,memberCount:count,maxMembers:MAX_TEAM_MEMBERS,
    createdAt:team.createdAt,...(showCode?{inviteCode:team.inviteCode}:{})});
  const myTeam=actor=>read(actor,async(tx,user)=>{
    const m=await tx.teamMember.findUnique({where:{userId:user.id},include:{team:true}});
    if(!m)return {team:null};
    return {team:teamDto(m.team,m.role,await tx.teamMember.count({where:{teamId:m.teamId}}),true)};
  });
  const createTeam=(actor,input)=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
    await lockFollows(tx,'team-create:'+user.id);
    if(await tx.teamMember.findUnique({where:{userId:user.id}}))fail(HTTP_STATUS.CONFLICT,'ALREADY_IN_TEAM','Leave your current team first.');
    let team;
    try{team=await tx.team.create({data:{name:input.name,colorHex:input.colorHex,inviteCode:newInviteCode()}});}
    catch(e){if(e.code==='P2002')fail(HTTP_STATUS.CONFLICT,'TEAM_NAME_TAKEN','That team name is taken.');throw e;}
    await tx.teamMember.create({data:{userId:user.id,teamId:team.id,role:'CAPTAIN'}});
    return {team:teamDto(team,'CAPTAIN',1,true)};
  },{timeout:TX_TIMEOUT_MS});
  const joinTeam=(actor,{inviteCode})=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
    const team=await tx.team.findUnique({where:{inviteCode}});
    if(!team)fail(HTTP_STATUS.NOT_FOUND,'INVALID_INVITE','That invite code was not found.');
    await lockTeam(tx,team.id);
    if(!await tx.team.findUnique({where:{id:team.id},select:{id:true}}))fail(HTTP_STATUS.NOT_FOUND,'INVALID_INVITE','That invite code was not found.');
    if(await tx.teamMember.findUnique({where:{userId:user.id}}))fail(HTTP_STATUS.CONFLICT,'ALREADY_IN_TEAM','Leave your current team first.');
    const count=await tx.teamMember.count({where:{teamId:team.id}});
    if(count>=MAX_TEAM_MEMBERS)fail(HTTP_STATUS.CONFLICT,'TEAM_FULL','This team is full.');
    try{await tx.teamMember.create({data:{userId:user.id,teamId:team.id,role:'MEMBER'}});}
    catch(e){if(e.code==='P2002')fail(HTTP_STATUS.CONFLICT,'ALREADY_IN_TEAM','Leave your current team first.');throw e;}
    const cap=await tx.teamMember.findFirst({where:{teamId:team.id,role:'CAPTAIN'},select:{userId:true}});
    if(cap&&cap.userId!==user.id)await notify(tx,cap.userId,{type:'TEAM',title:'New team member',body:`${await noticeName(tx,user)} joined ${team.name}.`,ref:{kind:'team',id:team.id}});
    return {team:teamDto(team,'MEMBER',count+1,true)};
  },{timeout:TX_TIMEOUT_MS});
  const leaveTeam=actor=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
    const m0=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!m0)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
    await lockTeam(tx,m0.teamId);
    const m=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!m)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
    await tx.teamMember.delete({where:{userId:user.id}});
    const next=await tx.teamMember.findFirst({where:{teamId:m.teamId},orderBy:[{joinedAt:'asc'},{userId:'asc'}]});
    if(!next)await tx.team.delete({where:{id:m.teamId}});
    else if(m.role==='CAPTAIN'){await tx.teamMember.update({where:{userId:next.userId},data:{role:'CAPTAIN'}});await notify(tx,next.userId,{type:'TEAM',title:'You are now team captain',body:`${await noticeName(tx,user)} left and you now lead the team.`,ref:{kind:'team',id:m.teamId}});}
    else{const cap=await tx.teamMember.findFirst({where:{teamId:m.teamId,role:'CAPTAIN'},select:{userId:true}});if(cap)await notify(tx,cap.userId,{type:'TEAM',title:'Team member left',body:`${await noticeName(tx,user)} left your team.`,ref:{kind:'team',id:m.teamId}});}
    return {left:true};
  },{timeout:TX_TIMEOUT_MS});
  const removeMember=(actor,id)=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
    const me=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!me||me.role!=='CAPTAIN')fail(HTTP_STATUS.FORBIDDEN,'FORBIDDEN','Only the team captain can remove members.');
    await lockTeam(tx,me.teamId);
    const still=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!still||still.teamId!==me.teamId||still.role!=='CAPTAIN')fail(HTTP_STATUS.FORBIDDEN,'FORBIDDEN','Only the team captain can remove members.');
    if(id===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','Use leave team instead.');
    const r=await tx.teamMember.deleteMany({where:{userId:id,teamId:me.teamId}});
    if(!r.count)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','That member was not found.');
    await notify(tx,id,{type:'TEAM',title:'Removed from team',body:'The team captain removed you from the team.'});
    return {removed:true};
  },{timeout:TX_TIMEOUT_MS});
  const members=actor=>read(actor,async(tx,user)=>{
    const m=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!m)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
    const rows=await tx.$queryRaw`
      SELECT u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility, tm.role, tm.joined_at,
        EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
        ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked,
        (SELECT count(*)::int FROM hex_ownership h WHERE h.owner_id=u.id AND COALESCE(p.appear_on_leaderboards,false)) AS hexes
      FROM team_members tm JOIN users u ON u.id=tm.user_id LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE tm.team_id=${m.teamId}::uuid AND u.deletion_at IS NULL
      ORDER BY (tm.role='CAPTAIN') DESC, tm.joined_at ASC, u.id ASC LIMIT ${MAX_TEAM_MEMBERS}`;
    return {members:rows.map(r=>({...person(user,r,r.is_follower_of),role:r.role,joinedAt:r.joined_at,isMe:r.id===user.id,hexes:r.id===user.id||r.hexes?r.hexes:null}))};
  });
  // Team activity: totals and feed are derived from runs/run_hexes at read time. A member the viewer may not see
  // (PRIVATE, or FOLLOWERS without a follow) is shown as "A runner" and never exposes id, avatar or route.
  const teamActivity=(actor,q)=>read(actor,async(tx,user)=>{
    const m=await tx.teamMember.findUnique({where:{userId:user.id}});
    if(!m)fail(HTTP_STATUS.NOT_FOUND,'NO_TEAM','You are not in a team.');
    const cur=decode(q.cursor),since=periodStart('week',clock(),null);
    const [tot]=await tx.$queryRaw`
      SELECT COALESCE(sum(r.distance_m),0)::bigint AS distance_m, count(DISTINCT r.user_id)::int AS active,
        (SELECT count(DISTINCT x.h3_index)::int FROM run_hexes x JOIN runs r2 ON r2.id=x.run_id JOIN team_members t2 ON t2.user_id=r2.user_id
          JOIN users u2 ON u2.id=r2.user_id
          WHERE t2.team_id=${m.teamId}::uuid AND r2.status='VALID' AND r2.deleted_at IS NULL AND r2.ended_at IS NOT NULL AND r2.started_at>=${since}
            AND u2.deletion_at IS NULL AND u2.suspended_at IS NULL AND x.outcome IN ('CAPTURED','REFRESHED')) AS hexes
      FROM runs r JOIN team_members tm ON tm.user_id=r.user_id JOIN users u ON u.id=r.user_id
      WHERE tm.team_id=${m.teamId}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND r.started_at>=${since}
        AND u.deletion_at IS NULL AND u.suspended_at IS NULL`;
    const rows=await tx.$queryRaw`
      SELECT r.id::text AS run_id, r.started_at, r.distance_m, r.duration_s,
        u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, u.deletion_at, u.suspended_at, p.profile_visibility,
        EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=${user.id}::uuid AND f.followee_id=u.id AND f.status='ACCEPTED') AS is_follower_of,
        ${blockedSql(user.id,Prisma.sql`u.id`)} AS blocked, r.title, r.perceived_effort,
        (SELECT count(*)::int FROM run_hexes x WHERE x.run_id=r.id AND x.outcome IN ('CAPTURED','REFRESHED')) AS cells,
        (SELECT count(*)::int FROM run_hexes x WHERE x.run_id=r.id AND x.outcome='CAPTURED') AS captured,
        ${kudosColumns(user.id)}
      FROM team_members tm JOIN users u ON u.id=tm.user_id LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      JOIN runs r ON r.user_id=u.id
      WHERE tm.team_id=${m.teamId}::uuid AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL
        AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND (u.id=${user.id}::uuid OR (NOT r.hidden_from_feed AND NOT ${blockedSql(user.id,Prisma.sql`u.id`)}))
        ${cur?Prisma.sql`AND (r.started_at,r.id)<(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY r.started_at DESC, r.id DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    return {totals:{since,distanceM:Number(tot.distance_m),hexes:tot.hexes,activeMembers:tot.active,memberCount:await tx.teamMember.count({where:{teamId:m.teamId}})},
      runs:page.map(r=>{const who=person(user,r,r.is_follower_of);
        // A runner the viewer may not see exposes no run text, effort or social counters either.
        return {id:r.run_id,startedAt:r.started_at,distanceM:r.distance_m,durationS:r.duration_s,cells:r.cells,captured:r.captured,
          ...(who.canOpen?{title:r.title,perceivedEffort:r.perceived_effort,...kudosDto(r)}:{title:null,perceivedEffort:null,social:{kudosCount:0,gaveKudos:false,commentCount:0}}),isMe:r.id===user.id,
          runner:who.canOpen?who:{...who,displayName:'A runner'}};}),
      nextCursor:rows.length>q.limit?encode({t:last.started_at.toISOString(),id:last.run_id}):null};
  });
  return {leaderboard,teamBoard,teamTerritory,currentSeason,search,follow,unfollow,followers:relations('followers'),following:relations('following'),feed,requests,acceptRequest,declineRequest,
    myTeam,createTeam,joinTeam,leaveTeam,removeMember,members,teamActivity};
}
module.exports={createCommunityService,MAX_TEAM_MEMBERS,MAX_FOLLOWING,MAX_PAGE};
