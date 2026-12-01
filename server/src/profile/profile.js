'use strict';
const {HTTP_STATUS}=require('../http/status');
const { currentAccount,publicError } = require('./common');
const { allocateDisplayName,recordDisplayNameChange } = require('./names');
const { canView } = require('./privacy');
/** Number of built-in avatar illustrations. */
const AVATAR_COUNT=12;

const AVATAR_IDS=Object.freeze(Array.from({length:AVATAR_COUNT},(_,i)=>i));
const AVATAR_COLORS=Object.freeze(['#1F5A46','#B8452A','#14392C','#5A5F58','#1F2421']);
const select={id:true,displayName:true,avatarId:true,avatarColor:true,preferredUnits:true,bio:true,homeRegionId:true,
  homeRegion:{select:{id:true,name:true,city:true}}};

/**
 * Own profile read/update, another runner's public profile, and the admin name history.
 * @param {{prisma:object}} deps Dependencies.
 * @returns {{get:Function,patch:Function,publicProfile:Function,history:Function}} Service; hidden or blocked profiles are 404, never 403.
 */
function createProfileService({prisma}) {
  async function get(actor) {
    const profile=await prisma.user.findUnique({where:{id:actor.authUser.id},select});
    if(!profile)throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','The requested profile was not found.');
    const regions=await prisma.region.findMany({select:{id:true,name:true,city:true},orderBy:[{city:'asc'},{name:'asc'},{id:'asc'}]});
    return {profile,options:{avatarIds:AVATAR_IDS,avatarColors:AVATAR_COLORS,preferredUnits:['km','mi']},regions};
  }
  async function patch(actor,input) {
    await prisma.$transaction(async tx=>{
      const user=await currentAccount(tx,actor),data={...input};
      if(input.displayName!==undefined) {
        data.displayName=await allocateDisplayName(tx,input.displayName,user.id,false);
        await recordDisplayNameChange(tx,user,data.displayName);
      }
      if(input.homeRegionId && !await tx.region.findUnique({where:{id:input.homeRegionId},select:{id:true}}))
        throw publicError(HTTP_STATUS.NOT_FOUND,'REGION_NOT_FOUND','Choose an available home region.');
      await tx.user.update({where:{id:user.id},data});
    });
    return get(actor);
  }
  async function publicProfile(actor,id) {
    const target=await prisma.user.findUnique({where:{id},select:{...select,deletionAt:true,suspendedAt:true,
      privacy:{select:{profileVisibility:true}},followers:{where:{followerId:actor.authUser.id},select:{status:true},take:1}}});
    // A block in either direction hides the profile exactly like a missing one.
    const blocked=target&&await prisma.userBlock.findFirst({where:{OR:[{blockerId:actor.authUser.id,blockedId:id},{blockerId:id,blockedId:actor.authUser.id}]},select:{blockerId:true}});
    if(blocked||!canView(actor.authUser,target,{isFollower:target?.followers[0]?.status==='ACCEPTED'}))
      throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','The requested profile was not found.');
    const {deletionAt:_deleted,suspendedAt:_suspended,privacy:_privacy,followers:_followers,...profile}=target;
    const status=_followers[0]?.status;
    return {profile,viewer:{following:status==='ACCEPTED',requested:status==='PENDING'}};
  }
  async function history(actor,id) {
    if(actor.authRole!=='ADMIN')throw publicError(HTTP_STATUS.FORBIDDEN,'FORBIDDEN','Administrator access is required.');
    if(!await prisma.user.findUnique({where:{id},select:{id:true}}))throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','The requested account was not found.');
    return {history:await prisma.displayNameHistory.findMany({where:{userId:id},select:{id:true,displayName:true,changedAt:true,reservedUntil:true},orderBy:[{changedAt:'desc'},{id:'desc'}]})};
  }
  return {get,patch,publicProfile,history};
}
module.exports={AVATAR_IDS,AVATAR_COLORS,createProfileService};
