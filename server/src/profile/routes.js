'use strict';
const express=require('express');
const {z}=require('zod');
const schemas=require('./validation');
const {requireAuth}=require('../auth/middleware');
const {createProfileService}=require('./profile');
const {createPrivacyService}=require('./privacy');
const {createConsentService}=require('./consents');
const {createAccountJobs}=require('./jobs');
const {createExportService}=require('./exports');
const {createDeletionService}=require('./deletion');
const {MAX_PASSWORD_LENGTH}=require('../auth/passwords');
const {ID_TOKEN_MAX_LENGTH}=require('../auth/validation');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');

/** Account deletion allows at most this many attempts per 15 minutes. */
const DELETE_ACCOUNT_LIMIT=5;
const ID_TOKEN_MIN_LENGTH=10;
const EXPORT_FILE_NAME='territory-run-data.json';
const DELETE_CONFIRMATION='DELETE';

const deleteBody=z.union([
  z.strictObject({confirmation:z.literal(DELETE_CONFIRMATION),password:z.string().min(1).refine(value=>[...value].length<=MAX_PASSWORD_LENGTH)}),
  z.strictObject({confirmation:z.literal(DELETE_CONFIRMATION),idToken:z.string().min(ID_TOKEN_MIN_LENGTH).max(ID_TOKEN_MAX_LENGTH)}),
]);

/**
 * Account, profile, privacy, consent, export and deletion routes (mounted at /api).
 * @param {object} options prisma, config, clock, logger, exportDir, mailer, verifyGoogle.
 * @returns {{router:import('express').Router,jobs:object}} Router plus background jobs (export builder/cleanup) for index.js.
 */
function createProfileRouter(options) {
  const {prisma,config,clock,logger}=options;
  const router=express.Router(),auth=requireAuth({prisma,config,clock});
  const authAllowingDeleted=requireAuth({prisma,config,clock,allowMissingUser:true});
  const jobs=createAccountJobs(logger),exports=createExportService({...options,jobs,directory:options.exportDir,
    cleanupAdditional:()=>options.mailer?.cleanupOrphans?.(prisma)});
  const profile=createProfileService({prisma}),privacy=createPrivacyService({prisma}),consents=createConsentService({prisma,config});
  const deletion=createDeletionService({...options,jobs,exports});
  const writes=(label,limit=config.profileWriteLimit)=>perUserLimiter(label,limit);
  const noQuery=validate(schemas.empty,'query'),idParam=validate(schemas.params,'params');

  router.use(['/me','/users','/admin'],noStore);
  router.get('/me',auth,noQuery,(req,res)=>res.json({...req.authUser,emailVerified:req.authEmailVerified}));
  for(const [name,service,patchSchema] of [['profile',profile,schemas.profilePatch],['privacy',privacy,schemas.privacyPatch]]) {
    router.get(`/me/${name}`,auth,noQuery,asyncHandler(async(req,res)=>res.json(await service.get(actorFrom(req)))));
    router.patch(`/me/${name}`,auth,validate(patchSchema),writes(name),asyncHandler(async(req,res)=>res.json(await service.patch(actorFrom(req),req.bodyInput))));
  }
  router.get('/users/:id/profile',auth,idParam,noQuery,asyncHandler(async(req,res)=>res.json(await profile.publicProfile(actorFrom(req),req.paramsInput.id))));
  router.get('/admin/users/:id/name-history',auth,idParam,noQuery,asyncHandler(async(req,res)=>res.json(await profile.history(actorFrom(req),req.paramsInput.id))));
  router.get('/me/consents',auth,noQuery,asyncHandler(async(req,res)=>res.json(await consents.get(actorFrom(req)))));
  router.post('/me/consents',auth,validate(schemas.consentBody),writes('consent'),asyncHandler(async(req,res)=>res.json(await consents.post(actorFrom(req),req.bodyInput))));
  router.post('/me/export',auth,validate(schemas.empty),writes('export',config.exportRequestLimit),asyncHandler(async(req,res)=>res.status(HTTP_STATUS.ACCEPTED).json(await exports.create(actorFrom(req)))));
  router.get('/me/export/:id',authAllowingDeleted,idParam,noQuery,asyncHandler(async(req,res)=>{
    const result=await exports.get(actorFrom(req),req.paramsInput.id);
    if(result.pending)return res.status(HTTP_STATUS.ACCEPTED).json({export:result.export});
    res.attachment(EXPORT_FILE_NAME).type('application/json');
    return res.json(result.data);
  }));
  router.delete('/me',authAllowingDeleted,validate(deleteBody),writes('delete',DELETE_ACCOUNT_LIMIT),asyncHandler(async(req,res)=>{
    await deletion.remove(actorFrom(req),req.bodyInput);
    res.status(HTTP_STATUS.NO_CONTENT).end();
  }));
  return {router,jobs:{...jobs,...exports}};
}
module.exports={createProfileRouter,deleteBody};
