'use strict';
const {HTTP_STATUS}=require('../http/status');
const {Prisma}=require('@prisma/client');
const {currentAccount,lockAccountWork,publicError,TX_TIMEOUT_MS}=require('../profile/common');
const {visibleRun,blockedSql,socialCounts,NO_SOCIAL}=require('./access');
const {createSocialHooks}=require('./hooks');
const {checkGearLimit}=require('../gear/service');

const MAX_BLOCKS=1000,MAX_COMMENTS_PER_RUN=500,MAX_COMMENTS_PER_USER_RUN=50,MAX_OPEN_REPORTS=50;
const REMOVED_BODY='[deleted]';
const fail=(status,code,message)=>{throw publicError(status,code,message);};
const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
function decode(cursor){
  if(!cursor)return null;
  try{const raw=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));
    if(typeof raw.t!=='string'||!/^[0-9a-f-]{36}$/.test(raw.id)||Number.isNaN(Date.parse(raw.t)))throw Error('bad');return raw;}
  catch{return fail(HTTP_STATUS.BAD_REQUEST,'INVALID_CURSOR','Refresh and try again.');}
}
const lock=(tx,key)=>tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0))`;
const NOT_FOUND_RUN=()=>fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This run was not found.');
const runDto=r=>({id:r.id,title:r.title,description:r.description,perceivedEffort:r.perceivedEffort,hiddenFromFeed:r.hiddenFromFeed,gearId:r.gearId??null});

/**
 * Kudos, comments, blocks, reports and run edits. Blocked or hidden targets are 404; repeated idempotent writes succeed.
 * @param {{prisma:object,hooks?:object}} deps Dependencies.
 * @returns {object} Service.
 */
function createSocialService({prisma,hooks:given}){
  const hooks=createSocialHooks(given);
  const read=(actor,task)=>prisma.$transaction(async tx=>task(tx,await currentAccount(tx,actor)),{timeout:TX_TIMEOUT_MS});

  // --- run details owned by the runner -------------------------------------------------------
  const editRun=(actor,id,input)=>prisma.$transaction(async tx=>{
    await lockAccountWork(tx,actor.authUser.id);
    const user=await currentAccount(tx,actor);
    const row=await tx.run.findFirst({where:{id,userId:user.id,deletedAt:null},select:{id:true,status:true,gearId:true}});
    if(!row)return NOT_FOUND_RUN();
    if(row.status==='ACTIVE')fail(HTTP_STATUS.CONFLICT,'RUN_ACTIVE','Finish this run before editing its details.');
    const data={};
    if(input.title!==undefined)data.title=input.title;
    if(input.description!==undefined)data.description=input.description;
    if(input.perceivedEffort!==undefined)data.perceivedEffort=input.perceivedEffort;
    if(input.hiddenFromFeed!==undefined)data.hiddenFromFeed=input.hiddenFromFeed;
    if(input.gearId!==undefined){
      if(input.gearId!==null){
        const g=await tx.gear.findFirst({where:{id:input.gearId,userId:user.id},select:{retiredAt:true}});
        if(!g)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This gear was not found.');
        if(g.retiredAt&&input.gearId!==row.gearId)fail(HTTP_STATUS.CONFLICT,'GEAR_RETIRED','Retired gear cannot be used on a run. Restore it first.');
      }
      data.gearId=input.gearId;
    }
    const updated=await tx.run.update({where:{id},data,select:{id:true,title:true,description:true,perceivedEffort:true,hiddenFromFeed:true,gearId:true}});
    if(input.gearId&&row.status==='VALID')await checkGearLimit(tx,user.id,input.gearId);
    return {run:runDto(updated)};
  },{timeout:TX_TIMEOUT_MS});

  // --- kudos ---------------------------------------------------------------------------------
  const kudosState=async(tx,user,runId)=>{const c=(await socialCounts(tx,user.id,[runId])).get(runId)||NO_SOCIAL;return {kudosCount:c.kudosCount,gaveKudos:c.gaveKudos};};
  const giveKudos=(actor,runId)=>read(actor,async(tx,user)=>{
    const run=await visibleRun(tx,user,runId);
    if(!run)return NOT_FOUND_RUN();
    if(run.userId===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot give kudos to your own run.');
    const made=await tx.runKudos.createMany({data:[{runId,userId:user.id}],skipDuplicates:true});
    if(made.count)await hooks.kudosGiven(tx,{runId,runOwnerId:run.userId,giverId:user.id});
    return kudosState(tx,user,runId);
  });
  const removeKudos=(actor,runId)=>read(actor,async(tx,user)=>{
    await tx.runKudos.deleteMany({where:{runId,userId:user.id}});
    // A run that is no longer visible reveals nothing, not even its counters.
    if(!await visibleRun(tx,user,runId))return {kudosCount:0,gaveKudos:false};
    return kudosState(tx,user,runId);
  });

  // --- comments ------------------------------------------------------------------------------
  const authorDto=(viewer,row)=>{
    const open=row.profile_visibility&&row.profile_visibility!=='PRIVATE'&&!row.deletion_at&&!row.suspended_at;
    return open||row.user_id===viewer.id
      ?{id:row.user_id,displayName:row.display_name,avatarId:row.avatar_id,avatarColor:row.avatar_color}
      :{id:null,displayName:'Runner',avatarId:0,avatarColor:'#5A5F58'};
  };
  const listComments=(actor,runId,q)=>read(actor,async(tx,user)=>{
    const run=await visibleRun(tx,user,runId);
    if(!run)return NOT_FOUND_RUN();
    const cur=decode(q.cursor);
    const rows=await tx.$queryRaw`
      SELECT c.id::text AS id, c.user_id::text AS user_id, c.body, c.created_at, u.display_name, u.avatar_id, u.avatar_color,
        u.deletion_at, u.suspended_at, p.profile_visibility
      FROM run_comments c JOIN users u ON u.id=c.user_id LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE c.run_id=${runId}::uuid AND c.deleted_at IS NULL AND u.deletion_at IS NULL AND u.suspended_at IS NULL
        AND NOT ${blockedSql(user.id,Prisma.sql`c.user_id`)}
        ${cur?Prisma.sql`AND (c.created_at,c.id)>(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY c.created_at ASC, c.id ASC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    const count=(await socialCounts(tx,user.id,[runId])).get(runId)?.commentCount||0;
    return {count,comments:page.map(r=>({id:r.id,body:r.body,createdAt:r.created_at,author:authorDto(user,r),isMine:r.user_id===user.id,
      canDelete:r.user_id===user.id||run.userId===user.id})),
      nextCursor:rows.length>q.limit?encode({t:last.created_at.toISOString(),id:last.id}):null};
  });
  const createComment=(actor,runId,{body})=>read(actor,async(tx,user)=>{
    const run=await visibleRun(tx,user,runId);
    if(!run)return NOT_FOUND_RUN();
    // Names are shown with comments, so a PRIVATE profile cannot comment (it would be anonymous and unblockable).
    const vis=(await tx.userPrivacySetting.findUnique({where:{userId:user.id},select:{profileVisibility:true}}))?.profileVisibility||'PRIVATE';
    if(vis==='PRIVATE')fail(HTTP_STATUS.FORBIDDEN,'PROFILE_PRIVATE','Set your profile to Followers or Public to comment.');
    await lock(tx,'comments:'+runId);
    const live={runId,deletedAt:null};
    if(await tx.runComment.count({where:live})>=MAX_COMMENTS_PER_RUN)fail(HTTP_STATUS.CONFLICT,'COMMENTS_FULL','This run has reached its comment limit.');
    if(await tx.runComment.count({where:{...live,userId:user.id}})>=MAX_COMMENTS_PER_USER_RUN)fail(HTTP_STATUS.CONFLICT,'COMMENT_LIMIT','You have reached the comment limit for this run.');
    const row=await tx.runComment.create({data:{runId,userId:user.id,body},select:{id:true,body:true,createdAt:true}});
    await hooks.commentAdded(tx,{runId,runOwnerId:run.userId,commentId:row.id,authorId:user.id});
    return {comment:{id:row.id,body:row.body,createdAt:row.createdAt,isMine:true,canDelete:true,
      author:{id:user.id,displayName:user.displayName,avatarId:user.avatarId,avatarColor:user.avatarColor}}};
  });
  // The author may always remove their own comment (even if the run became hidden); the run owner may remove any
  // comment on their run. Everyone else gets 404. The text is erased, not just flagged.
  const deleteComment=(actor,runId,commentId)=>read(actor,async(tx,user)=>{
    const row=await tx.runComment.findFirst({where:{id:commentId,runId},select:{userId:true,deletedAt:true,run:{select:{userId:true,deletedAt:true}}}});
    if(!row||(row.userId!==user.id&&row.run.userId!==user.id)||(row.run.deletedAt&&row.userId!==user.id))fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This comment was not found.');
    if(!row.deletedAt)await tx.runComment.update({where:{id:commentId},data:{deletedAt:new Date(),body:REMOVED_BODY}});
    return {deleted:true};
  });

  // --- blocks --------------------------------------------------------------------------------
  const blockUser=(actor,id)=>read(actor,async(tx,user)=>{
    if(id===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot block yourself.');
    const target=await tx.user.findUnique({where:{id},select:{id:true,deletionAt:true}});
    if(!target||target.deletionAt)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This runner was not found.');
    // Same lock keys as the follow code, taken in a fixed order so two people blocking each other cannot deadlock.
    for(const key of [user.id,id].sort())await lock(tx,'follows:'+key);
    if(!await tx.userBlock.findUnique({where:{blockerId_blockedId:{blockerId:user.id,blockedId:id}}})){
      if(await tx.userBlock.count({where:{blockerId:user.id}})>=MAX_BLOCKS)fail(HTTP_STATUS.CONFLICT,'BLOCK_LIMIT','You have blocked the maximum number of runners.');
      await tx.userBlock.create({data:{blockerId:user.id,blockedId:id}});
    }
    // A block ends the relationship: follows (and pending requests) both ways, and each side's kudos and comments on the other's runs.
    await tx.follow.deleteMany({where:{OR:[{followerId:user.id,followeeId:id},{followerId:id,followeeId:user.id}]}});
    await tx.runKudos.deleteMany({where:{OR:[{userId:id,run:{userId:user.id}},{userId:user.id,run:{userId:id}}]}});
    await tx.runComment.deleteMany({where:{OR:[{userId:id,run:{userId:user.id}},{userId:user.id,run:{userId:id}}]}});
    return {blocked:true};
  });
  const unblockUser=(actor,id)=>read(actor,async(tx,user)=>{
    await tx.userBlock.deleteMany({where:{blockerId:user.id,blockedId:id}});
    return {blocked:false};
  });
  const listBlocks=(actor,q)=>read(actor,async(tx,user)=>{
    const cur=decode(q.cursor);
    const rows=await tx.$queryRaw`
      SELECT u.id::text AS id, u.display_name, u.avatar_id, u.avatar_color, p.profile_visibility, b.created_at AS at
      FROM user_blocks b JOIN users u ON u.id=b.blocked_id LEFT JOIN user_privacy_settings p ON p.user_id=u.id
      WHERE b.blocker_id=${user.id}::uuid AND u.deletion_at IS NULL
        ${cur?Prisma.sql`AND (b.created_at,u.id)<(${new Date(cur.t)},${cur.id}::uuid)`:Prisma.empty}
      ORDER BY b.created_at DESC, u.id DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit),last=page.at(-1);
    // The id is always returned so the blocker can undo it; a PRIVATE runner's name is not.
    return {blocks:page.map(r=>({id:r.id,displayName:(r.profile_visibility||'PRIVATE')==='PRIVATE'?'Runner':r.display_name,avatarId:r.avatar_id,avatarColor:r.avatar_color,blockedAt:r.at})),
      nextCursor:rows.length>q.limit?encode({t:last.at.toISOString(),id:last.id}):null};
  });

  // --- reports -------------------------------------------------------------------------------
  const report=(actor,input)=>read(actor,async(tx,user)=>{
    if(input.targetType==='USER'){
      if(input.targetId===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot report yourself.');
      const target=await tx.user.findUnique({where:{id:input.targetId},select:{deletionAt:true}});
      if(!target||target.deletionAt)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This runner was not found.');
    }else if(input.targetType==='RUN'){
      const run=await visibleRun(tx,user,input.targetId,{reporting:true});
      if(!run)return NOT_FOUND_RUN();
      if(run.userId===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot report your own run.');
    }else{
      const c=await tx.runComment.findFirst({where:{id:input.targetId,deletedAt:null},select:{runId:true,userId:true}});
      if(!c||!await visibleRun(tx,user,c.runId,{reporting:true}))fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This comment was not found.');
      if(c.userId===user.id)fail(HTTP_STATUS.BAD_REQUEST,'INVALID_TARGET','You cannot report your own comment.');
    }
    await lock(tx,'reports:'+user.id);
    // One open report per reporter and target: repeating is a harmless no-op.
    const where={reporterId:user.id,targetType:input.targetType,targetId:input.targetId,status:'OPEN'};
    if(await tx.contentReport.findFirst({where,select:{id:true}}))return {reported:true,created:false};
    if(await tx.contentReport.count({where:{reporterId:user.id,status:'OPEN'}})>=MAX_OPEN_REPORTS)
      fail(HTTP_STATUS.TOO_MANY_REQUESTS,'REPORT_LIMIT','You have many reports waiting for review. Please try again later.');
    await tx.contentReport.create({data:{reporterId:user.id,targetType:input.targetType,targetId:input.targetId,reason:input.reason,note:input.note??null}});
    return {reported:true,created:true};
  });

  return {editRun,giveKudos,removeKudos,listComments,createComment,deleteComment,blockUser,unblockUser,listBlocks,report};
}
module.exports={createSocialService,REMOVED_BODY,MAX_BLOCKS,MAX_COMMENTS_PER_RUN,MAX_COMMENTS_PER_USER_RUN,MAX_OPEN_REPORTS};
