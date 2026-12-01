'use strict';
const {HTTP_STATUS}=require('../http/status');
const {currentAccount,lockAccountWork,publicError,TX_TIMEOUT_MS}=require('../profile/common');
const {databaseNow}=require('../auth/session-core');
const {notify}=require('../notifications/service');
const {marker}=require('../notifications/refs');
const fail=(status,code,message)=>{throw publicError(status,code,message);};
const MAX_GEAR=50;

// Derived mileage: start distance plus the owner's VALID, undeleted, finished runs tagged with this gear.
/**
 * Total valid-run distance per gear item.
 * @param {object} tx Prisma client.
 * @param {string} userId Owner.
 * @param {string[]} gearIds Gear ids.
 * @returns {Promise<Map<string,{distanceM:number,runs:number}>>} Mileage; missing ids have no entry.
 */
async function mileageOf(tx,userId,gearIds){
  if(!gearIds.length)return new Map();
  const rows=await tx.$queryRaw`SELECT gear_id AS id,COALESCE(SUM(distance_m),0)::bigint AS m,COUNT(*)::int AS n FROM runs WHERE user_id=${userId}::uuid AND gear_id=ANY(${gearIds}::uuid[]) AND status='VALID' AND deleted_at IS NULL AND ended_at IS NOT NULL GROUP BY gear_id`;
  return new Map(rows.map(r=>[r.id,{m:Number(r.m),n:r.n}]));
}
// Default gear for new runs (no schema column): the gear of the latest tagged run if still active, else the newest active gear.
/**
 * The owner's default gear id.
 * @param {object} tx Prisma client.
 * @param {string} userId Owner.
 * @returns {Promise<string|null>} Id or null.
 */
async function defaultGearId(tx,userId){
  const [last]=await tx.$queryRaw`SELECT g.id FROM runs r JOIN gear g ON g.id=r.gear_id WHERE r.user_id=${userId}::uuid AND r.deleted_at IS NULL AND g.retired_at IS NULL ORDER BY r.started_at DESC,r.id DESC LIMIT 1`;
  if(last)return last.id;
  const g=await tx.gear.findFirst({where:{userId,retiredAt:null},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}});
  return g?.id??null;
}
function dto(g,stat,defaultId){
  const distanceM=g.startDistanceM+(stat?.m??0);
  return {id:g.id,name:g.name,brand:g.brand,kind:g.kind,startDistanceM:g.startDistanceM,retireAtM:g.retireAtM,retiredAt:g.retiredAt,createdAt:g.createdAt,
    distanceM,runCount:stat?.n??0,isDefault:g.id===defaultId&&!g.retiredAt,
    progress:g.retireAtM?Math.min(1,distanceM/g.retireAtM):null,limitReached:g.retireAtM!==null&&g.retireAtM!==undefined&&distanceM>=g.retireAtM};
}
// Sends at most one GOAL notification per gear (marker dedupe). Called after a run finishes or is tagged.
/**
 * Ensures a gear id belongs to the user and is not retired before it is attached to a run.
 * @param {object} tx Prisma transaction.
 * @param {string} userId Owner.
 * @param {string|null} gearId Gear id.
 * @returns {Promise<void>} Throws 404 for another user's gear.
 */
async function checkGearLimit(tx,userId,gearId){
  if(!gearId)return;
  const g=await tx.gear.findFirst({where:{id:gearId,userId},select:{id:true,name:true,retireAtM:true,startDistanceM:true,retiredAt:true}});
  if(!g||g.retiredAt||!g.retireAtM)return;
  const stat=(await mileageOf(tx,userId,[g.id])).get(g.id);
  if(g.startDistanceM+(stat?.m??0)<g.retireAtM)return;
  const ref=marker({kind:'gear',id:g.id});
  if(await tx.notification.findFirst({where:{userId,type:'GOAL',body:{endsWith:ref}},select:{id:true}}))return;
  await notify(tx,userId,{type:'GOAL',title:'Shoes reached their limit',body:`${g.name} has reached its mileage limit. Time to check them.`,ref:{kind:'gear',id:g.id}});
}

/**
 * Running-shoe tracking: list, create, update, retire, set default (at most 50 items).
 * @param {{prisma:object}} deps Dependencies.
 * @returns {object} Service.
 */
function createGearService({prisma}){
  async function transaction(actor,task){return prisma.$transaction(async tx=>{await lockAccountWork(tx,actor.authUser.id);const user=await currentAccount(tx,actor);return task(tx,user,await databaseNow(tx));},{timeout:TX_TIMEOUT_MS,maxWait:15000});}
  const own=async(tx,user,id)=>{const g=await tx.gear.findFirst({where:{id,userId:user.id}});if(!g)fail(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This gear was not found.');return g;};
  async function one(tx,user,g){const stat=(await mileageOf(tx,user.id,[g.id])).get(g.id);return dto(g,stat,await defaultGearId(tx,user.id));}
  async function list(actor,input){return transaction(actor,async(tx,user)=>{
    const r=input.retired;
    const rows=await tx.gear.findMany({where:{userId:user.id,...(r==='true'?{retiredAt:{not:null}}:r==='false'?{retiredAt:null}:{})},orderBy:[{createdAt:'desc'},{id:'desc'}],take:MAX_GEAR});
    const stats=await mileageOf(tx,user.id,rows.map(x=>x.id)),def=await defaultGearId(tx,user.id);
    return {gear:rows.map(x=>dto(x,stats.get(x.id),def))};
  });}
  async function create(actor,input){return transaction(actor,async(tx,user)=>{
    if(await tx.gear.count({where:{userId:user.id}})>=MAX_GEAR)fail(HTTP_STATUS.CONFLICT,'GEAR_LIMIT','You have reached the limit of 50 items. Delete one you no longer use.');
    const g=await tx.gear.create({data:{userId:user.id,name:input.name,brand:input.brand??null,kind:input.kind,startDistanceM:input.startDistanceM,retireAtM:input.retireAtM??null}});
    return {gear:await one(tx,user,g)};
  });}
  async function update(actor,id,input){return transaction(actor,async(tx,user)=>{
    const cur=await own(tx,user,id),data={};
    for(const k of ['name','brand','startDistanceM','retireAtM'])if(input[k]!==undefined)data[k]=input[k];
    const g=await tx.gear.update({where:{id},data});
    if(cur.retireAtM!==g.retireAtM||cur.startDistanceM!==g.startDistanceM)await checkGearLimit(tx,user.id,id);
    return {gear:await one(tx,user,g)};
  });}
  async function setRetired(actor,id,retired){return transaction(actor,async(tx,user,now)=>{
    const cur=await own(tx,user,id);
    const g=retired===!!cur.retiredAt?cur:await tx.gear.update({where:{id},data:{retiredAt:retired?now:null}});
    return {gear:await one(tx,user,g)};
  });}
  async function remove(actor,id){return transaction(actor,async(tx,user)=>{
    await own(tx,user,id);
    await tx.gear.delete({where:{id}}); // runs.gear_id is ON DELETE SET NULL: runs keep their data
  });}
  return {list,create,update,retire:(actor,id)=>setRetired(actor,id,true),restore:(actor,id)=>setRetired(actor,id,false),remove};
}
module.exports={createGearService,checkGearLimit,defaultGearId,mileageOf,MAX_GEAR};
