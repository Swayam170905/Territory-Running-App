'use strict';
const {Prisma}=require('@prisma/client');
const {canView}=require('../profile/privacy');

// Who may see (and therefore react to) a run. Anything else is "not found", never "forbidden".
//  - the owner always sees their own VALID run
//  - others need: owner active, run not hidden from the feed, no block in either direction,
//    and the owner's profile PUBLIC, or FOLLOWERS with an ACCEPTED follow (PENDING grants nothing).
// reporting=true lets someone who blocked the owner still report content (only the owner's block hides it).
/**
 * Loads a run the viewer may see and interact with (owner, or shared and not blocked either way).
 * @param {object} tx Prisma transaction.
 * @param {object} viewer Viewer.
 * @param {string} runId Run id.
 * @param {{reporting?:boolean}} [options] Reporting also allows runs whose owner hid them.
 * @returns {Promise<object|null>} Run or null (callers answer 404).
 */
async function visibleRun(tx,viewer,runId,{reporting=false}={}){
  const row=await tx.run.findFirst({where:{id:runId,deletedAt:null,status:'VALID',endedAt:{not:null}},
    select:{id:true,userId:true,hiddenFromFeed:true,user:{select:{deletionAt:true,suspendedAt:true,privacy:{select:{profileVisibility:true}}}}}});
  if(!row)return null;
  if(row.userId===viewer.id)return row;
  const owner=row.user;
  if(owner.deletionAt||owner.suspendedAt||row.hiddenFromFeed)return null;
  const blocks=await tx.userBlock.findMany({where:{OR:[{blockerId:viewer.id,blockedId:row.userId},{blockerId:row.userId,blockedId:viewer.id}]},select:{blockerId:true}});
  if(blocks.some(b=>!reporting||b.blockerId===row.userId))return null;
  const visibility=owner.privacy?.profileVisibility||'PRIVATE';
  const isFollower=visibility==='FOLLOWERS'&&Boolean(await tx.follow.findFirst({where:{followerId:viewer.id,followeeId:row.userId,status:'ACCEPTED'},select:{followerId:true}}));
  return canView(viewer,{id:row.userId,deletionAt:null,suspendedAt:null,privacy:{profileVisibility:visibility}},{isFollower})?row:null;
}

/**
 * SQL fragment: true when viewer and the user in column col have blocked each other in either direction.
 * @param {string} viewerId Viewer id.
 * @param {import('@prisma/client').Prisma.Sql} col Column expression.
 * @returns {import('@prisma/client').Prisma.Sql} Fragment.
 */
const blockedSql=(viewerId,col)=>Prisma.sql`EXISTS(SELECT 1 FROM user_blocks bl WHERE (bl.blocker_id=${viewerId}::uuid AND bl.blocked_id=${col}) OR (bl.blocker_id=${col} AND bl.blocked_id=${viewerId}::uuid))`;

// Kudos and comment counters for several runs at once, as the viewer sees them (blocked runners excluded).
/**
 * Kudos and comment counts (and whether the viewer gave kudos) for many runs in two queries.
 * @param {object} tx Prisma client.
 * @param {string} viewerId Viewer id.
 * @param {string[]} runIds Run ids.
 * @returns {Promise<Map<string,object>>} Counts per run id.
 */
async function socialCounts(tx,viewerId,runIds){
  if(!runIds.length)return new Map();
  const ids=Prisma.join(runIds.map(i=>Prisma.sql`${i}::uuid`));
  const rows=await tx.$queryRaw`
    SELECT r.id::text AS id,
      (SELECT count(*)::int FROM run_kudos k WHERE k.run_id=r.id AND NOT ${blockedSql(viewerId,Prisma.sql`k.user_id`)}) AS kudos_count,
      EXISTS(SELECT 1 FROM run_kudos k WHERE k.run_id=r.id AND k.user_id=${viewerId}::uuid) AS gave_kudos,
      (SELECT count(*)::int FROM run_comments c WHERE c.run_id=r.id AND c.deleted_at IS NULL AND NOT ${blockedSql(viewerId,Prisma.sql`c.user_id`)}) AS comment_count
    FROM runs r WHERE r.id IN (${ids})`;
  return new Map(rows.map(r=>[r.id,{kudosCount:r.kudos_count,gaveKudos:r.gave_kudos,commentCount:r.comment_count}]));
}
const NO_SOCIAL={kudosCount:0,gaveKudos:false,commentCount:0};
module.exports={visibleRun,blockedSql,socialCounts,NO_SOCIAL};
