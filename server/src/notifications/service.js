'use strict';
const {HTTP_STATUS}=require('../http/status');
const {currentAccount,publicError,TX_TIMEOUT_MS}=require('../profile/common');
const {awardBadges}=require('./badges');
const fail=(s,c,m)=>{throw publicError(s,c,m);};
const MAX_PAGE=50,METERS_PER_KM=1000;
const {marker,splitBody}=require('./refs');
const {schedulePush}=require('./dispatch');
const {liveLoss,plainBody}=require('./live-loss');
const dto=n=>{const {text,target}=splitBody(n.body);return {id:n.id,type:n.type,title:n.title,body:text,read:!!n.readAt,createdAt:n.createdAt,target};};
// Which preference switch silences a type in-app AND by push. Other types (run results, badges, system) are always kept.
const PREF_FIELD={HEX_LOST:'hexLost',KUDOS:'kudos',COMMENT:'comment',FOLLOWER:'follower',FOLLOW_REQUEST:'follower',TEAM:'team',CHALLENGE:'challenge',GOAL:'goal',SEASON_ENDED:'season'};
const PUSH_TYPES=new Set(Object.keys(PREF_FIELD));
// Creates a notification only for an account that still exists, is not being deleted or suspended, and has not
// switched this type off. `ref` ({kind,id}) names the screen it opens; callers pass a runner id only for non-PRIVATE runners.
// Returns the stored row (or null) and queues a push after commit. Never throws on a missing recipient.
/**
 * Writes a notification if the user's preferences allow it and schedules push after commit.
 * @param {object} tx Prisma transaction.
 * @param {string} userId Recipient.
 * @param {{type:string,title:string,body?:string,ref?:object,push?:boolean}} input Notification.
 * @returns {Promise<object|null>} Row, or null when suppressed.
 */
async function notifyRow(tx,userId,{type,title,body=null,ref=null,push=true}){
  const u=await tx.user.findUnique({where:{id:userId},select:{deletionAt:true,suspendedAt:true,notificationPreferences:true}});
  if(!u||u.deletionAt||u.suspendedAt)return null;
  const field=PREF_FIELD[type];
  if(field&&u.notificationPreferences?.[field]===false)return null;
  const text=body&&body.slice(0,300);
  const row=await tx.notification.create({data:{userId,type,title:title.slice(0,100),body:text?text+marker(ref):null}});
  if(push&&PUSH_TYPES.has(type))schedulePush(row.id);
  return row;
}
/**
 * Boolean wrapper around notifyRow.
 * @param {object} tx Prisma transaction.
 * @param {string} userId Recipient.
 * @param {object} input Notification.
 * @returns {Promise<boolean>} True when written.
 */
const notify=async(tx,userId,input)=>Boolean(await notifyRow(tx,userId,input));
// Called inside the finish transaction, after the final run status is written.
// Privacy: territory-lost notices never name the runner who captured cells.
/**
 * Run validated/flagged notice for the owner.
 * @param {object} tx Prisma transaction.
 * @param {object} run Run row.
 * @param {{status:string}} verdict Verdict.
 * @param {number} distanceM Distance.
 * @returns {Promise<void>} Resolves when written.
 */
async function runCompleted(tx,run,verdict,distanceM){
  const km=(distanceM/METERS_PER_KM).toFixed(2);
  let earned=[];
  if(verdict.status==='VALID'){
    const hexes=await tx.runHex.groupBy({by:['outcome'],where:{runId:run.id},_count:{_all:true}});
    const n=o=>hexes.find(h=>h.outcome===o)?._count._all||0,cap=n('CAPTURED'),ref=n('REFRESHED');
    await notify(tx,run.userId,{type:'RUN_VALIDATED',title:'Run counted',body:`${km} km. ${cap} cells captured, ${ref} refreshed.`});
    const lost=await tx.runHex.groupBy({by:['prevOwnerId'],where:{runId:run.id,outcome:'CAPTURED',prevOwnerId:{not:null}},_count:{_all:true}});
    for(const l of lost){
      if(l.prevOwnerId===run.userId)continue;
      // A runner who is recording right now gets a live ping instead (debounced, see live-loss.js).
      if(await liveLoss(tx,notifyRow,{victimId:l.prevOwnerId,captureRunId:run.id,count:l._count._all}))continue;
      await notify(tx,l.prevOwnerId,{type:'HEX_LOST',title:'Territory lost',body:plainBody(l._count._all)});
    }
    earned=await awardBadges(tx,run.userId);
  }else if(verdict.status==='FLAGGED')await notify(tx,run.userId,{type:'RUN_FLAGGED',title:'Run needs review',body:'Your run was held for review and did not claim territory.'});
  else await notify(tx,run.userId,{type:'SYSTEM',title:'Run not counted',body:'This run was too short to claim territory.'});
  return earned;
}
/**
 * Notification inbox: cursor-paginated list, unread count, mark read.
 * @param {{prisma:object}} deps Dependencies.
 * @returns {object} Service.
 */
function createNotificationService({prisma}){
  const tx=(actor,task)=>prisma.$transaction(async t=>task(t,await currentAccount(t,actor)),{timeout:TX_TIMEOUT_MS});
  const list=(actor,{limit,cursor,unread})=>tx(actor,async(t,user)=>{
    let before=null;
    if(cursor){const [ts,id]=String(cursor).split('_');before={createdAt:new Date(ts),id};if(Number.isNaN(+before.createdAt)||!/^[0-9a-f-]{36}$/.test(id||''))fail(HTTP_STATUS.BAD_REQUEST,'INVALID_CURSOR','Refresh and try again.');}
    const rows=await t.notification.findMany({where:{userId:user.id,...(unread?{readAt:null}:{}),...(before?{OR:[{createdAt:{lt:before.createdAt}},{createdAt:before.createdAt,id:{lt:before.id}}]}:{})},
      orderBy:[{createdAt:'desc'},{id:'desc'}],take:Math.min(limit||20,MAX_PAGE)+1});
    const size=Math.min(limit||20,MAX_PAGE),page=rows.slice(0,size),last=page.at(-1);
    return {notifications:page.map(dto),nextCursor:rows.length>size&&last?`${last.createdAt.toISOString()}_${last.id}`:null,unreadCount:await t.notification.count({where:{userId:user.id,readAt:null}})};
  });
  const unreadCount=actor=>tx(actor,async(t,user)=>({unreadCount:await t.notification.count({where:{userId:user.id,readAt:null}})}));
  const markRead=(actor,id)=>tx(actor,async(t,user)=>{
    const row=await t.notification.findFirst({where:{id,userId:user.id},select:{id:true}});
    if(!row)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This notification was not found.');
    await t.notification.updateMany({where:{id,userId:user.id,readAt:null},data:{readAt:new Date()}});
    return {unreadCount:await t.notification.count({where:{userId:user.id,readAt:null}})};
  });
  const markAllRead=actor=>tx(actor,async(t,user)=>{await t.notification.updateMany({where:{userId:user.id,readAt:null},data:{readAt:new Date()}});return {unreadCount:0};});
  return {list,unreadCount,markRead,markAllRead};
}
module.exports={createNotificationService,notify,notifyRow,runCompleted};
