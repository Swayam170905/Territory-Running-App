'use strict';
const express=require('express');
const {requireAuth}=require('../auth/middleware');
const schemas=require('./validation');
const {createRunService}=require('./service');
const {createRunRetention}=require('./retention');
const {createTerritoryService}=require('../territory/service');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {createRateLimiter}=require('../http/rate-limit');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');
const {sendError}=require('../http/errors');

const RUN_INPUT_MESSAGE='Check the supplied run details.';
const RUN_BUSY_MESSAGE='Run syncing is busy. Your saved data is safe; try again shortly.';
const UPDATE_REQUIRED_MESSAGE='Update Territory Run before starting or syncing a run. Saved data stays on this phone.';
const APP_VERSION_HEADER='x-app-version-code';
/** Recording controls that share one handler: POST /runs/:id/pause and /resume. */
const CONTROL_ACTIONS=Object.freeze(['pause','resume']);

/**
 * Run recording routes (mounted at /api/runs). Pause/resume/finish/points
 * are sub-resources or actions of one run; all require authentication.
 * @param {{prisma:object,config:object,clock:()=>Date}} options Dependencies.
 * @returns {{router:import('express').Router,retention:object}} Router plus the raw-point retention job.
 */
function createRunRouter(options){
  const {prisma,config}=options,router=express.Router(),runs=createRunService(options),territory=createTerritoryService({prisma}),retention=createRunRetention(options);
  router.use(requireAuth({prisma,config,clock:options.clock}));
  const check=(schema,source='body')=>validate(schema,source,{message:RUN_INPUT_MESSAGE});
  const idParam=check(schemas.params,'params');
  const writes=createRateLimiter({limit:config.runWriteLimit,keyGenerator:req=>req.authUser.id,message:RUN_BUSY_MESSAGE});

  /**
   * Refuses writes from app builds older than MIN_APP_VERSION (426 Upgrade Required).
   * @param {import('express').Request} req Request.
   * @param {import('express').Response} res Response.
   * @param {Function} next Next middleware.
   * @returns {void}
   */
  function requireSupportedApp(req,res,next){
    const value=req.get(APP_VERSION_HEADER)??req.bodyInput?.device?.versionCode;
    const code=typeof value==='number'?value:/^\d+$/.test(value||'')?Number(value):NaN;
    if(!Number.isSafeInteger(code)||code<config.minAppVersion)return sendError(res,HTTP_STATUS.UPGRADE_REQUIRED,'UPDATE_REQUIRED',UPDATE_REQUIRED_MESSAGE);
    return next();
  }

  router.get('/',check(schemas.list,'query'),asyncHandler(async(req,res)=>res.json(await runs.list(actorFrom(req),req.queryInput))));
  router.get('/:id/claim',idParam,check(schemas.empty,'query'),asyncHandler(async(req,res)=>res.json(await territory.claim(actorFrom(req),req.paramsInput.id))));
  router.get('/:id',idParam,check(schemas.detail,'query'),asyncHandler(async(req,res)=>res.json(await runs.detail(actorFrom(req),req.paramsInput.id,req.queryInput))));
  router.post('/',check(schemas.create),writes,requireSupportedApp,asyncHandler(async(req,res)=>{
    const result=await runs.create(actorFrom(req),req.bodyInput);
    // Idempotent create: 201 for a new run, 200 when the clientRunId already exists.
    res.status(result.created?HTTP_STATUS.CREATED:HTTP_STATUS.OK).json(result);
  }));
  router.post('/:id/points',idParam,check(schemas.batch),writes,requireSupportedApp,asyncHandler(async(req,res)=>res.json(await runs.points(actorFrom(req),req.paramsInput.id,req.bodyInput))));
  router.post('/:id/signals',idParam,check(schemas.signal),writes,requireSupportedApp,asyncHandler(async(req,res)=>res.json(await runs.signals(actorFrom(req),req.paramsInput.id,req.bodyInput))));
  for(const action of CONTROL_ACTIONS)router.post(`/:id/${action}`,idParam,check(schemas.control),writes,requireSupportedApp,asyncHandler(async(req,res)=>res.json(await runs.control(actorFrom(req),req.paramsInput.id,req.bodyInput,action))));
  router.post('/:id/finish',idParam,check(schemas.finish),writes,requireSupportedApp,asyncHandler(async(req,res)=>res.json(await runs.finish(actorFrom(req),req.paramsInput.id,req.bodyInput))));
  router.post('/:id/end-stale',idParam,check(schemas.empty),writes,requireSupportedApp,asyncHandler(async(req,res)=>res.json(await runs.endStale(actorFrom(req),req.paramsInput.id))));
  router.delete('/:id',idParam,check(schemas.empty),check(schemas.empty,'query'),writes,requireSupportedApp,asyncHandler(async(req,res)=>{
    await runs.remove(actorFrom(req),req.paramsInput.id);
    res.status(HTTP_STATUS.NO_CONTENT).end();
  }));
  return {router,retention};
}
module.exports={createRunRouter};
