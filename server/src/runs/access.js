'use strict';
const {canView}=require('../profile/privacy');
// Public/shared reads are opt-in for future routes. Step 05 always leaves
// allowShared false, even for administrators and PUBLIC profiles.
/**
 * Run read access: the owner always; others only when allowShared and the profile (and, for routes, the route-sharing setting) allows.
 * @param {object} viewer Viewer.
 * @param {object} owner Run owner with privacy.
 * @param {{allowShared?:boolean,includeRoute?:boolean,isFollower?:boolean}} [options] Access options.
 * @returns {boolean} True when access is allowed.
 */
function ownerOrCanView(viewer,owner,{allowShared=false,includeRoute=false,isFollower=false}={}){
  return viewer?.id===owner?.id ? canView(viewer,owner) : allowShared&&canView(viewer,owner,{isFollower})&&(!includeRoute||owner.privacy?.hideRoute===false);
}
module.exports={ownerOrCanView};
