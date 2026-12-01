'use strict';
const h3=require('h3-js');
const { currentAccount } = require('./common');
const { haversine } = require('../runs/math');
/** Home is stored as an H3 resolution-11 cell, never as coordinates. */
const HOME_RES=11;
const HEX_RADIX=16;

/**
 * Profile visibility rule: owner always; others when PUBLIC, or FOLLOWERS with an accepted follow. Deleted/suspended accounts are never visible.
 * @param {{id:string}|null} viewer Viewer.
 * @param {object|null} target Target user with privacy.
 * @param {{isFollower?:boolean}} [relation] Whether the viewer follows the target.
 * @returns {boolean} True when the viewer may see the target's name.
 */
function canView(viewer,target,{isFollower=false}={}) {
  if (!target || target.deletionAt || target.suspendedAt) return false;
  if (viewer?.id === target.id) return true;
  const visibility=target.privacy?.profileVisibility || 'PRIVATE';
  return visibility === 'PUBLIC' || (visibility === 'FOLLOWERS' && Boolean(viewer?.id && isFollower));
}
/**
 * Identity shown on the map: the name when visible, otherwise "Runner".
 * @param {object|null} viewer Viewer.
 * @param {object} target Owner.
 * @param {object} [relation] Follow relation.
 * @returns {{id:string,displayName:string}} Identity.
 */
function mapIdentity(viewer,target,relation) {
  return {id:target.id,displayName:canView(viewer,target,relation)?target.displayName:'Runner'};
}
/**
 * Identity for leaderboards; null unless the target opted in.
 * @param {object|null} viewer Viewer.
 * @param {object} target Target.
 * @param {object} [relation] Follow relation.
 * @returns {{id:string,displayName:string}|null} Identity or null.
 */
function leaderboardIdentity(viewer,target,relation) {
  return target.privacy?.appearOnLeaderboards ? mapIdentity(viewer,target,relation) : null;
}
/**
 * Privacy settings for JSON; the home cell itself is never returned.
 * @param {object} row user_privacy_settings row.
 * @returns {object} Public settings including homeSet.
 */
const privacyDto=row=>({profileVisibility:row.profileVisibility,appearOnLeaderboards:row.appearOnLeaderboards,shareRouteShapes:!row.hideRoute,homeSet:row.homeHex!=null,hideRadiusM:row.hideRadiusM});
/**
 * Reads and updates privacy settings (row created on first access).
 * @param {{prisma:object}} deps Dependencies.
 * @returns {{get:Function,patch:Function}} Service.
 */
function createPrivacyService({prisma}) {
  const get=actor=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
    const row=await tx.userPrivacySetting.upsert({where:{userId:user.id},create:{userId:user.id},update:{}});
    return {privacy:privacyDto(row)};
  });
  const patch=(actor,input)=>prisma.$transaction(async tx=>{
    const user=await currentAccount(tx,actor);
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
/**
 * Centre and radius of a user's hidden home area.
 * @param {{homeHex:bigint|string|null,hideRadiusM:number}|null} row Privacy row.
 * @returns {{lat:number,lng:number,radiusM:number}|null} Area, or null when unset or invalid.
 */
function homeCentre(row) {
  if (row?.homeHex==null) return null;
  try { const [lat,lng]=h3.cellToLatLng(BigInt(row.homeHex).toString(HEX_RADIX)); return {lat,lng,radiusM:row.hideRadiusM}; } catch { return null; }
}
/**
 * Whether a point lies inside a hidden home area.
 * @param {object|null} home Area from homeCentre.
 * @param {{lat:number,lng:number}} p Point.
 * @returns {boolean} False when there is no area.
 */
const inHomeArea=(home,p)=>Boolean(home)&&haversine(home,p)<=home.radiusM;
// Points of someone else's route outside the owner's hidden area; the owner passes null and sees everything.
// Splits a segment where points were removed so no line is drawn across the hidden area.
/**
 * Removes points inside the home area and splits segments there, so no line crosses it.
 * @param {Array<Array<{lat:number,lng:number}>>} segments Route segments.
 * @param {object|null} home Area from homeCentre (null = owner, nothing hidden).
 * @returns {Array<Array<object>>} Filtered segments.
 */
function hideHomeFromSegments(segments,home) {
  if (!home) return segments;
  const out=[];
  for (const seg of segments) { let cur=[]; for (const p of seg) { if (inHomeArea(home,p)) { if (cur.length) out.push(cur); cur=[]; } else cur.push(p); } if (cur.length) out.push(cur); }
  return out;
}
module.exports={homeCentre,inHomeArea,hideHomeFromSegments,canView,mapIdentity,leaderboardIdentity,privacyDto,createPrivacyService};
