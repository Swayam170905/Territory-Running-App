'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createSeasonService}=require('./service');
const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});
const empty=z.strictObject({});
function createSeasonRouter({prisma,config,clock}){
  const router=express.Router(),service=createSeasonService({prisma}),auth=requireAuth({prisma,config,clock});
  const reads=rateLimit({windowMs:15*60000,limit:config.featureReadLimit,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:req=>`season:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const check=(schema,source)=>(req,res,next)=>{const r=schema.safeParse(req[source]??{});if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});req[`${source}Input`]=r.data;next();};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  router.use('/me/seasons',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.get('/me/seasons',auth,reads,check(empty,'query'),wrap(async(req,res)=>res.json(await service.list(req))));
  router.get('/me/seasons/:id/result',auth,reads,check(idParams,'params'),check(empty,'query'),wrap(async(req,res)=>res.json(await service.result(req,req.paramsInput.id))));
  return {router,service};
}
module.exports={createSeasonRouter};
