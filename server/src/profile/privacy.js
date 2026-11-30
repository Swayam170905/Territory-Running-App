'use strict';
const h3=require('h3-js');
const { currentAccount } = require('./common');
const { haversine } = require('../runs/math');
const HOME_RES=11;

function canView(viewer,target,{isFollower=false}={}) {
  if (!target || target.deletionAt || target.suspendedAt) return false;
  if (viewer?.id === target.id) return true;
  const visibility=target.privacy?.profileVisibility || 'PRIVATE';
  return visibility === 'PUBLIC' || (visibility === 'FOLLOWERS' && Boolean(viewer?.id && isFollower));
}
function mapIdentity(viewer,target,relation) {
  return {id:target.id,displayName:canView(viewer,target,relation)?target.displayName:'Runner'};
}
function leaderboardIdentity(viewer,target,relation) {
  return target.privacy?.appearOnLeaderboards ? mapIdentity(viewer,target,relation) : null;
}
const privacyDto=row=>({profileVisibility:row.profileVisibility,appearOnLeaderboards:row.appearOnLeaderboards,shareRouteShapes:!row.hideRoute,homeSet:row.homeHex!=null,hideRadiusM:row.hideRadiusM});
function createPrivacyService({prisma}) {
  const get=req=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,req);
    const row=await tx.userPrivacySetting.upsert({where:{userId:user.id},create:{userId:user.id},update:{}});
    return {privacy:privacyDto(row)};
  });
  const patch=(req,input)=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,req);
    const data={};
    if(input.profileVisibility!==undefined)data.profileVisibility=input.profileVisibility;
    if(input.appearOnLeaderboards!==undefined)data.appearOnLeaderboards=input.appearOnLeaderboards;
    if(input.shareRouteShapes!==undefined)data.hideRoute=!input.shareRouteShapes;
    if(input.homeLat===null)data.homeHex=null;
    else if(input.homeLat!==undefined)data.homeHex=BigInt('0x'+h3.latLngToCell(input.homeLat,input.homeLng,HOME_RES));
    if(input.hideRadiusM!==undefined)data.hideRadiusM=input.hideRadiusM;
    const row=await tx.userPrivacySetting.upsert({where:{userId:user.id},create:{userId:user.id,...data},update:data});
    return {privacy:privacyDto(row)};
  });
  return {get,patch};
}
// Home-area privacy: the centre is the home cell's centre; coordinates are never stored or returned.
function homeCentre(row) {
  if (row?.homeHex==null) return null;
  try { const [lat,lng]=h3.cellToLatLng(BigInt(row.homeHex).toString(16)); return {lat,lng,radiusM:row.hideRadiusM}; } catch { return null; }
}
const inHomeArea=(home,p)=>Boolean(home)&&haversine(home,p)<=home.radiusM;
// Points of someone else's route outside the owner's hidden area; the owner passes null and sees everything.
// Splits a segment where points were removed so no line is drawn across the hidden area.
function hideHomeFromSegments(segments,home) {
  if (!home) return segments;
  const out=[];
  for (const seg of segments) { let cur=[]; for (const p of seg) { if (inHomeArea(home,p)) { if (cur.length) out.push(cur); cur=[]; } else cur.push(p); } if (cur.length) out.push(cur); }
  return out;
}
module.exports={homeCentre,inHomeArea,hideHomeFromSegments,canView,mapIdentity,leaderboardIdentity,privacyDto,createPrivacyService};
