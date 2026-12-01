'use strict';
// Notification hooks for step 03. Every hook runs INSIDE the request transaction (first argument)
// and receives user ids only, never names or text, so a hook cannot leak a PRIVATE runner's name.
// Step 03 replaces these no-ops; privacy rule for hooks: name the actor only when their profile is not PRIVATE.
//   kudosGiven    {runId, runOwnerId, giverId}            - only when kudos are newly created
//   commentAdded  {runId, runOwnerId, commentId, authorId}
//   followRequested {followerId, followeeId}              - PENDING request to a FOLLOWERS profile
//   followAccepted  {followerId, followeeId}              - the followee approved a request
//   followed        {followerId, followeeId}              - instant follow of a PUBLIC profile
const noop=async()=>{};
const names=['kudosGiven','commentAdded','followRequested','followAccepted','followed'];
/**
 * Social side-effect hooks (kudos, comments, follows) with async no-op defaults, so the notification module can plug in without a dependency cycle.
 * @param {object} [overrides] Hook functions by name.
 * @returns {object} Hooks object with every name in HOOK_NAMES.
 */
function createSocialHooks(overrides={}){
  return Object.fromEntries(names.map(name=>[name,overrides[name]||noop]));
}
module.exports={createSocialHooks,HOOK_NAMES:names};
