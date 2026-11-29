'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {requireAuth}=require('../auth/middleware');
const {createChallengesService}=require('./service');
const schemas=require('./validation');
// Read-only for everyone except join/leave. There is deliberately NO create/update/delete route: challenges are
// created by the owner with server/scripts/create-challenge.js.
function createChallengesRouter({prisma,config,clock}){
  const router=express.Router(),service=createChallengesService({prisma}),auth=requireAuth({prisma,config,clock});
  const json=express.json({limit:'2kb',strict:true,inflate:false});
  const limited=rateLimit({windowMs:15*60*1000,limit:config.challengeWriteLimit??config.profileWriteLimit,standardHeaders:'draft-8',legacyHeaders:false,
    keyGenerator:req=>`challenge:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const check=(schema,source)=>(req,res,next)=>{const r=schema.safeParse(req[source]??{});if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});req[`${source}Input`]=r.data;next();};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  router.get('/challenges',auth,check(schemas.list,'query'),wrap(async(req,res)=>res.json(await service.list(req,req.queryInput))));
  router.get('/challenges/:id',auth,check(schemas.params,'params'),check(schemas.empty,'query'),wrap(async(req,res)=>res.json(await service.detail(req,req.paramsInput.id))));
  router.get('/challenges/:id/leaderboard',auth,check(schemas.params,'params'),check(schemas.board,'query'),wrap(async(req,res)=>res.json(await service.leaderboard(req,req.paramsInput.id,req.queryInput))));
  router.post('/challenges/:id/join',auth,check(schemas.params,'params'),json,check(schemas.empty,'body'),limited,wrap(async(req,res)=>res.json(await service.join(req,req.paramsInput.id))));
  router.post('/challenges/:id/leave',auth,check(schemas.params,'params'),json,check(schemas.empty,'body'),limited,wrap(async(req,res)=>res.json(await service.leave(req,req.paramsInput.id))));
  return {router,service};
}
module.exports={createChallengesRouter};
