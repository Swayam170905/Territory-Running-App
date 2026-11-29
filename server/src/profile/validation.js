'use strict';
const { z } = require('zod');
const { normalizeDisplayName } = require('./names');
const { AVATAR_COLORS } = require('./profile');

const empty=z.strictObject({});
const id=z.uuid();
const profilePatch=z.strictObject({
  displayName:z.string().transform(normalizeDisplayName).refine(v=>v!==null).optional(),
  avatarId:z.number().int().min(0).max(11).optional(),
  avatarColor:z.string().transform(v=>v.toUpperCase()).refine(v=>AVATAR_COLORS.includes(v)).optional(),
  preferredUnits:z.enum(['km','mi']).optional(),
  bio:z.string().transform(v=>v.normalize('NFKC').trim()).refine(v=>[...v].length<=140&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v)).optional(),
  homeRegionId:id.nullable().optional(),
}).refine(v=>Object.keys(v).length>0);
const HIDE_RADII=[100,200,500,1000];
const privacyPatch=z.strictObject({profileVisibility:z.enum(['PUBLIC','FOLLOWERS','PRIVATE']).optional(),
  appearOnLeaderboards:z.boolean().optional(),shareRouteShapes:z.boolean().optional(),
  homeLat:z.number().min(-90).max(90).nullable().optional(),homeLng:z.number().min(-180).max(180).nullable().optional(),
  hideRadiusM:z.number().refine(v=>HIDE_RADII.includes(v)).optional()})
  .refine(v=>Object.keys(v).length>0)
  .refine(v=>(v.homeLat===undefined)===(v.homeLng===undefined)&&((v.homeLat===null)===(v.homeLng===null)));
const consentBody=z.strictObject({type:z.enum(['LOCATION','TERMS','PRIVACY']),version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/),accepted:z.boolean()});
const params=z.strictObject({id});
module.exports={empty,profilePatch,privacyPatch,consentBody,params};
