'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {requireAuth}=require('../auth/middleware');
const {createGoalsService}=require('./service');
const schemas=require('./validation');
function createGoalsRouter({prisma,config,clock}){
  const router=express.Router(),service=createGoalsService({prisma,config}),auth=requireAuth({prisma,config,clock});
  const json=express.json({limit:'2kb',strict:true,inflate:false});
  const limited=rateLimit({windowMs:15*60*1000,limit:config.goalWriteLimit??config.profileWriteLimit,standardHeaders:'draft-8',legacyHeaders:false,
    keyGenerator:req=>`goal:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const check=(schema,source)=>(req,res,next)=>{const r=schema.safeParse(req[source]??{});if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});req[`${source}Input`]=r.data;next();};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  router.get('/me/goals',auth,check(schemas.list,'query'),wrap(async(req,res)=>res.json(await service.list(req))));
  router.post('/me/goals',auth,json,check(schemas.create,'body'),limited,wrap(async(req,res)=>res.status(201).json(await service.create(req,req.bodyInput))));
  router.post('/me/goals/:id/archive',auth,check(schemas.params,'params'),json,check(schemas.empty,'body'),limited,wrap(async(req,res)=>res.json(await service.archive(req,req.paramsInput.id))));
  return {router,service};
}
module.exports={createGoalsRouter};
