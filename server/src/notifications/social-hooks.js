'use strict';
// Real implementations of the social hooks (see social/hooks.js). They run INSIDE the request transaction.
// Privacy rules: a runner is named only when their profile is not PRIVATE (otherwise "A runner", and no user id is attached);
// blocked pairs never notify each other; text never contains comment bodies.
const {notifyRow}=require('./service');
const {marker}=require('./refs');

const HOUR=3600000,MAX_COMMENT_NOTICES_PER_HOUR=30;
const lock=(tx,key)=>tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0))`;
async function actor(tx,userId){
  const u=await tx.user.findUnique({where:{id:userId},select:{displayName:true,deletionAt:true,suspendedAt:true,privacy:{select:{profileVisibility:true}}}});
  if(!u||u.deletionAt||u.suspendedAt)return null;
  const named=(u.privacy?.profileVisibility||'PRIVATE')!=='PRIVATE';
  return {name:named?u.displayName:'A runner',ref:named?{kind:'user',id:userId}:null,named};
}
const blocked=async(tx,a,b)=>Boolean(await tx.userBlock.findFirst({where:{OR:[{blockerId:a,blockedId:b},{blockerId:b,blockedId:a}]},select:{blockerId:true}}));

/**
 * Social hooks that write notifications (kudos, comments capped at 30 per hour per run owner, follows).
 * @param {{clock?:()=>Date}} [deps] Dependencies.
 * @returns {object} Hooks for createSocialHooks.
 */
function createNotificationHooks({clock=()=>new Date()}={}){
  return {
    async kudosGiven(tx,{runId,runOwnerId,giverId}){
      if(runOwnerId===giverId||await blocked(tx,runOwnerId,giverId))return;
      const who=await actor(tx,giverId);if(!who)return;
      const ref={kind:'run',id:runId};
      await lock(tx,`kudos-notice:${runOwnerId}:${runId}`);
      // One notification per run per hour: later kudos update it (count, unread again) instead of adding rows or pushes.
      const open=await tx.notification.findFirst({where:{userId:runOwnerId,type:'KUDOS',createdAt:{gte:new Date(+clock()-HOUR)},body:{endsWith:marker(ref)}},orderBy:{createdAt:'desc'}});
      if(open){
        const count=await tx.runKudos.count({where:{runId,createdAt:{gte:new Date(+open.createdAt-10000)}}});// 10 s slack: the kudos row is written just before its notice
        if(count>1)await tx.notification.update({where:{id:open.id},data:{body:`${count} runners gave kudos to your run.${marker(ref)}`,readAt:null}});
        return;
      }
      await notifyRow(tx,runOwnerId,{type:'KUDOS',title:'New kudos',body:`${who.name} gave kudos to your run.`,ref});
    },
    async commentAdded(tx,{runId,runOwnerId,authorId}){
      if(runOwnerId===authorId||await blocked(tx,runOwnerId,authorId))return;
      const who=await actor(tx,authorId);if(!who)return;
      const recent=await tx.notification.count({where:{userId:runOwnerId,type:'COMMENT',createdAt:{gte:new Date(+clock()-HOUR)}}});
      if(recent>=MAX_COMMENT_NOTICES_PER_HOUR)return;
      await notifyRow(tx,runOwnerId,{type:'COMMENT',title:'New comment',body:`${who.name} commented on your run.`,ref:{kind:'run',id:runId}});
    },
    async followRequested(tx,{followerId,followeeId}){
      if(await blocked(tx,followerId,followeeId))return;
      const who=await actor(tx,followerId);if(!who)return;
      const body=`${who.name} wants to follow you.`;
      // The same unread request is not repeated (ask, cancel, ask again).
      if(await tx.notification.findFirst({where:{userId:followeeId,type:'FOLLOW_REQUEST',readAt:null,body:{startsWith:body}},select:{id:true}}))return;
      await notifyRow(tx,followeeId,{type:'FOLLOW_REQUEST',title:'Follow request',body,ref:who.ref});
    },
    async followed(tx,{followerId,followeeId}){
      const who=await actor(tx,followerId);if(!who)return;
      const body=`${who.name} started following you.`;
      if(await tx.notification.findFirst({where:{userId:followeeId,type:'FOLLOWER',readAt:null,body:{startsWith:body}},select:{id:true}}))return;
      await notifyRow(tx,followeeId,{type:'FOLLOWER',title:'New follower',body,ref:who.ref});
    },
    async followAccepted(tx,{followerId,followeeId}){
      const who=await actor(tx,followeeId);if(!who)return;
      await notifyRow(tx,followerId,{type:'FOLLOWER',title:'Request accepted',body:`${who.name} accepted your follow request.`,ref:who.ref});
    },
  };
}
module.exports={createNotificationHooks};
