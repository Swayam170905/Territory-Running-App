'use strict';
const express=require('express');
const {requireAuth}=require('../auth/middleware');
const {createChallengesService}=require('./service');
const schemas=require('./validation');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {actorFrom}=require('../http/actor');

/**
 * Challenge routes (mounted at /api). Read-only except join/leave; there is
 * deliberately no create/update/delete route — challenges are created by the
 * owner with server/scripts/create-challenge.js.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createChallengesRouter({prisma,config,clock}){
  const router=express.Router(),service=createChallengesService({prisma}),auth=requireAuth({prisma,config,clock});
  const limited=perUserLimiter('challenge',config.challengeWriteLimit??config.profileWriteLimit);
  const idParam=validate(schemas.params,'params');
  router.get('/challenges',auth,validate(schemas.list,'query'),asyncHandler(async(req,res)=>res.json(await service.list(actorFrom(req),req.queryInput))));
  router.get('/challenges/:id',auth,idParam,validate(schemas.empty,'query'),asyncHandler(async(req,res)=>res.json(await service.detail(actorFrom(req),req.paramsInput.id))));
  router.get('/challenges/:id/leaderboard',auth,idParam,validate(schemas.board,'query'),asyncHandler(async(req,res)=>res.json(await service.leaderboard(actorFrom(req),req.paramsInput.id,req.queryInput))));
  router.post('/challenges/:id/join',auth,idParam,validate(schemas.empty),limited,asyncHandler(async(req,res)=>res.json(await service.join(actorFrom(req),req.paramsInput.id))));
  router.post('/challenges/:id/leave',auth,idParam,validate(schemas.empty),limited,asyncHandler(async(req,res)=>res.json(await service.leave(actorFrom(req),req.paramsInput.id))));
  return {router,service};
}
module.exports={createChallengesRouter};
