'use strict';
// Live overtake pings. Runs inside the capturing runner's finish transaction (the existing claim path).
// When a victim has an ACTIVE run, the HEX_LOST row becomes a live one (title LIVE_TITLE, target kind "map"),
// and push delivers it with data type HEX_LOST_LIVE. NotificationType has no HEX_LOST_LIVE value and the
// schema is frozen, so the row stays HEX_LOST: the hexLost preference, quiet hours and push-off all apply.
// At most one live ping per victim per DEBOUNCE_MS; inside the window the loss is still recorded in-app as a
// plain HEX_LOST row, but without a push. The capturer is never named.
const {databaseNow}=require('../auth/session-core');
const {regionOfHex}=require('../territory/regions');
const LIVE_TITLE='Territory lost while you run',DEBOUNCE_MS=60000,ACTIVE_WINDOW_MS=86400000;
const cells=n=>`${n} ${n===1?'cell':'cells'}`;
/**
 * Notification text for captured cells.
 * @param {number} n Cell count.
 * @returns {string} Text.
 */
const plainBody=n=>`${n} of your cells ${n===1?'was':'were'} captured by another runner.`;
/**
 * Live notification text, naming the region when known.
 * @param {number} n Cell count.
 * @param {string|null} region Region name.
 * @returns {string} Text.
 */
const liveBody=(n,region)=>`${cells(n)} just lost ${region?`in ${region}`:'near you'}. Captured by another runner.`;
// Returns true when the victim was running (the caller then skips its plain notice).
/**
 * Debounced "territory lost while you run" notice for a victim who is currently recording (one per 60 s, counts merged).
 * @param {object} tx Prisma transaction.
 * @param {Function} notifyRow Notification writer.
 * @param {{victimId:string,captureRunId:string,count:number}} input Loss details.
 * @returns {Promise<boolean>} True when a live notice was written or merged; false sends the plain notice instead.
 */
async function liveLoss(tx,notifyRow,{victimId,captureRunId,count}){
  const now=await databaseNow(tx);
  const active=await tx.run.findFirst({where:{userId:victimId,status:'ACTIVE',deletedAt:null,startedAt:{gt:new Date(+now-ACTIVE_WINDOW_MS)}},select:{id:true},orderBy:{startedAt:'desc'}});
  if(!active)return false;
  // Two capturers finishing at once must not both pass the debounce check.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'live-loss:'+victimId},0))`;
  const recent=await tx.notification.findFirst({where:{userId:victimId,type:'HEX_LOST',title:LIVE_TITLE,createdAt:{gt:new Date(+now-DEBOUNCE_MS)}},select:{id:true}});
  if(recent){await notifyRow(tx,victimId,{type:'HEX_LOST',title:'Territory lost',body:plainBody(count),push:false});return true;}
  const first=await tx.runHex.findFirst({where:{runId:captureRunId,prevOwnerId:victimId,outcome:'CAPTURED'},orderBy:{h3Index:'asc'},select:{h3Index:true}});
  const region=first?await regionOfHex(tx,first.h3Index):null;
  await notifyRow(tx,victimId,{type:'HEX_LOST',title:LIVE_TITLE,body:liveBody(count,region?.name),ref:{kind:'map',id:active.id}});
  return true;
}
module.exports={liveLoss,LIVE_TITLE,DEBOUNCE_MS,plainBody,liveBody};
