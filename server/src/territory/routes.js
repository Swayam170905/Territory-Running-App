'use strict';
const express=require('express');
const {z}=require('zod');
const {rateLimit}=require('express-rate-limit');
const {requireAuth}=require('../auth/middleware');
const {createTerritoryService}=require('./service');
const num=min=>z.coerce.number().finite().min(min).max(-min);
const mineQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(200).default(100),cursor:z.string().max(200).optional()});
const boxQuery=z.strictObject({minLat:num(-90),minLng:num(-180),maxLat:num(-90),maxLng:num(-180)});
const liveQuery=z.strictObject({since:z.iso.datetime({offset:true}).transform(v=>new Date(v))});
const waypoint=z.strictObject({lat:z.number().finite().min(-85).max(85),lng:z.number().finite().min(-180).max(180)}).refine(p=>p.lat!==0||p.lng!==0);
const planBody=z.strictObject({waypoints:z.array(waypoint).min(2).max(25)});
function createTerritoryRouter({prisma,config,clock}){
  const router=express.Router(),service=createTerritoryService({prisma});
  router.use(requireAuth({prisma,config,clock}));
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const limit=(label,max)=>rateLimit({windowMs:15*60000,limit:max,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:req=>`${label}:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const fail=res=>res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied map details.'}});
  const parse=(schema,value,res)=>{const r=schema.safeParse(value??{});if(!r.success){fail(res);return null;}return r.data;};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  const json=express.json({limit:'8kb',strict:true,inflate:false});
  router.get('/me',async(req,res)=>{const q=parse(mineQuery,req.query,res);if(q)res.json(await service.mine(req,q));});
  router.get('/hexes',async(req,res)=>{const q=parse(boxQuery,req.query,res);if(q)res.json(await service.map(req,q));});
  router.get('/live-losses',limit('live',config.featureReadLimit),wrap(async(req,res)=>{const q=parse(liveQuery,req.query,res);if(q)res.json(await service.liveLosses(req,q));}));
  router.post('/route-plan',limit('plan',config.routePlanLimit),json,wrap(async(req,res)=>{
    if(parse(z.strictObject({}),req.query,res)===null)return;
    const b=parse(planBody,req.body,res);if(b)res.json(await service.routePlan(req,b));
  }));
  return {router,service};
}
module.exports={createTerritoryRouter};
