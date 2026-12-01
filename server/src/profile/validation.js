'use strict';
const { z } = require('zod');
const { normalizeDisplayName } = require('./names');
const { AVATAR_COLORS, AVATAR_IDS } = require('./profile');
const MAX_BIO_LENGTH=140;
const MAX_LATITUDE=90,MAX_LONGITUDE=180;

const empty=z.strictObject({});
const id=z.uuid();
const profilePatch=z.strictObject({
  displayName:z.string().transform(normalizeDisplayName).refine(v=>v!==null).optional(),
  avatarId:z.number().int().min(0).max(AVATAR_IDS.length-1).optional(),
  avatarColor:z.string().transform(v=>v.toUpperCase()).refine(v=>AVATAR_COLORS.includes(v)).optional(),
  preferredUnits:z.enum(['km','mi']).optional(),
  bio:z.string().transform(v=>v.normalize('NFKC').trim()).refine(v=>[...v].length<=MAX_BIO_LENGTH&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v)).optional(),
  homeRegionId:id.nullable().optional(),
}).refine(v=>Object.keys(v).length>0);
const HIDE_RADII=[100,200,500,1000];
const privacyPatch=z.strictObject({profileVisibility:z.enum(['PUBLIC','FOLLOWERS','PRIVATE']).optional(),
  appearOnLeaderboards:z.boolean().optional(),shareRouteShapes:z.boolean().optional(),
  homeLat:z.number().min(-MAX_LATITUDE).max(MAX_LATITUDE).nullable().optional(),homeLng:z.number().min(-MAX_LONGITUDE).max(MAX_LONGITUDE).nullable().optional(),
  hideRadiusM:z.number().refine(v=>HIDE_RADII.includes(v)).optional()})
  .refine(v=>Object.keys(v).length>0)
  .refine(v=>(v.homeLat===undefined)===(v.homeLng===undefined)&&((v.homeLat===null)===(v.homeLng===null)));
const consentBody=z.strictObject({type:z.enum(['LOCATION','TERMS','PRIVACY']),version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/),accepted:z.boolean()});
const params=z.strictObject({id});
module.exports={empty,profilePatch,privacyPatch,consentBody,params};
