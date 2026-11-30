'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {requireAuth}=require('../auth/middleware');
const {createGearService}=require('./service');
const schemas=require('./validation');
function createGearRouter({prisma,config,clock}){
  const router=express.Router(),service=createGearService({prisma}),auth=requireAuth({prisma,config,clock});
  const json=express.json({limit:'2kb',strict:true,inflate:false});
  const limited=rateLimit({windowMs:15*60*1000,limit:config.gearWriteLimit??config.profileWriteLimit,standardHeaders:'draft-8',legacyHeaders:false,
    keyGenerator:req=>`gear:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const check=(schema,source)=>(req,res,next)=>{const r=schema.safeParse(req[source]??{});if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});req[`${source}Input`]=r.data;next();};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  const P=check(schemas.params,'params'),none=check(schemas.empty,'query');
  router.get('/me/gear',auth,check(schemas.list,'query'),wrap(async(req,res)=>res.json(await service.list(req))));
  router.post('/me/gear',auth,none,json,check(schemas.create,'body'),limited,wrap(async(req,res)=>res.status(201).json(await service.create(req,req.bodyInput))));
  router.patch('/me/gear/:id',auth,P,none,json,check(schemas.update,'body'),limited,wrap(async(req,res)=>res.json(await service.update(req,req.paramsInput.id,req.bodyInput))));
  for(const action of ['retire','restore'])router.post(`/me/gear/:id/${action}`,auth,P,none,json,check(schemas.empty,'body'),limited,wrap(async(req,res)=>res.json(await service[action](req,req.paramsInput.id))));
  router.delete('/me/gear/:id',auth,P,none,json,check(schemas.empty,'body'),limited,wrap(async(req,res)=>{await service.remove(req,req.paramsInput.id);res.status(204).end();}));
  return {router,service};
}
module.exports={createGearRouter};
