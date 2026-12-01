'use strict';
const express=require('express');
const {requireAuth}=require('../auth/middleware');
const {createGoalsService}=require('./service');
const schemas=require('./validation');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');

/**
 * Personal goal routes (mounted at /api). Goals are archived, not deleted.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createGoalsRouter({prisma,config,clock}){
  const router=express.Router(),service=createGoalsService({prisma,config}),auth=requireAuth({prisma,config,clock});
  const limited=perUserLimiter('goal',config.goalWriteLimit??config.profileWriteLimit);
  router.get('/me/goals',auth,validate(schemas.list,'query'),asyncHandler(async(req,res)=>res.json(await service.list(actorFrom(req),req.queryInput))));
  router.post('/me/goals',auth,validate(schemas.create),limited,asyncHandler(async(req,res)=>res.status(HTTP_STATUS.CREATED).json(await service.create(actorFrom(req),req.bodyInput))));
  router.post('/me/goals/:id/archive',auth,validate(schemas.params,'params'),validate(schemas.empty),limited,asyncHandler(async(req,res)=>res.json(await service.archive(actorFrom(req),req.paramsInput.id))));
  return {router,service};
}
module.exports={createGoalsRouter};
