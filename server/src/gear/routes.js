'use strict';
const express=require('express');
const {requireAuth}=require('../auth/middleware');
const {createGearService}=require('./service');
const schemas=require('./validation');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');

/** Gear state changes exposed as actions: POST /me/gear/:id/retire and /restore. */
const GEAR_ACTIONS=Object.freeze(['retire','restore']);

/**
 * Running-shoe (gear) routes (mounted at /api): full CRUD plus retire/restore.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createGearRouter({prisma,config,clock}){
  const router=express.Router(),service=createGearService({prisma}),auth=requireAuth({prisma,config,clock});
  const limited=perUserLimiter('gear',config.gearWriteLimit??config.profileWriteLimit);
  const idParam=validate(schemas.params,'params'),none=validate(schemas.empty,'query');
  router.get('/me/gear',auth,validate(schemas.list,'query'),asyncHandler(async(req,res)=>res.json(await service.list(actorFrom(req),req.queryInput))));
  router.post('/me/gear',auth,none,validate(schemas.create),limited,asyncHandler(async(req,res)=>res.status(HTTP_STATUS.CREATED).json(await service.create(actorFrom(req),req.bodyInput))));
  router.patch('/me/gear/:id',auth,idParam,none,validate(schemas.update),limited,asyncHandler(async(req,res)=>res.json(await service.update(actorFrom(req),req.paramsInput.id,req.bodyInput))));
  for(const action of GEAR_ACTIONS)router.post(`/me/gear/:id/${action}`,auth,idParam,none,validate(schemas.empty),limited,asyncHandler(async(req,res)=>res.json(await service[action](actorFrom(req),req.paramsInput.id))));
  router.delete('/me/gear/:id',auth,idParam,none,validate(schemas.empty),limited,asyncHandler(async(req,res)=>{
    await service.remove(actorFrom(req),req.paramsInput.id);
    res.status(HTTP_STATUS.NO_CONTENT).end();
  }));
  return {router,service};
}
module.exports={createGearRouter};
