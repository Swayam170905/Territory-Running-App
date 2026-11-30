'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {rateLimit}=require('express-rate-limit');
const {createNotificationService}=require('./service');
const {createPreferenceService,patchSchema}=require('./preferences');
const {createDeviceService,registerSchema,unregisterSchema}=require('./devices');
const listQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(50).optional(),cursor:z.string().max(80).optional(),unread:z.enum(['true','false']).optional().transform(v=>v==='true')});
const empty=z.strictObject({});
const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});
function createNotificationRouter({prisma,config,clock}){
  const router=express.Router(),service=createNotificationService({prisma}),auth=requireAuth({prisma,config,clock});
  const prefs=createPreferenceService({prisma}),devices=createDeviceService({prisma,clock}),json=express.json({limit:'2kb',strict:true,inflate:false});
  const limited=(label,limit)=>rateLimit({windowMs:15*60000,limit,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:req=>`${label}:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const prefLimit=limited('notif-prefs',config.profileWriteLimit),deviceLimit=limited('device',config.profileWriteLimit);
  router.use(['/me/notifications','/me/notification-preferences','/me/devices'],(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const check=(schema,source)=>(req,res,next)=>{const r=schema.safeParse(req[source]??{});if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});req[`${source}Input`]=r.data;next();};
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  router.get('/me/notifications',auth,check(listQuery,'query'),wrap(async(req,res)=>res.json(await service.list(req,req.queryInput))));
  router.get('/me/notifications/unread-count',auth,wrap(async(req,res)=>res.json(await service.unreadCount(req))));
  router.post('/me/notifications/read-all',auth,express.json({limit:'1kb'}),check(empty,'body'),wrap(async(req,res)=>res.json(await service.markAllRead(req))));
  router.post('/me/notifications/:id/read',auth,check(idParams,'params'),express.json({limit:'1kb'}),check(empty,'body'),wrap(async(req,res)=>res.json(await service.markRead(req,req.paramsInput.id))));
  router.get('/me/notification-preferences',auth,check(empty,'query'),wrap(async(req,res)=>res.json(await prefs.get(req))));
  router.patch('/me/notification-preferences',auth,check(empty,'query'),json,check(patchSchema,'body'),prefLimit,wrap(async(req,res)=>res.json(await prefs.patch(req,req.bodyInput))));
  router.put('/me/devices',auth,check(empty,'query'),json,check(registerSchema,'body'),deviceLimit,wrap(async(req,res)=>res.json(await devices.register(req,req.bodyInput))));
  router.post('/me/devices/unregister',auth,check(empty,'query'),json,check(unregisterSchema,'body'),deviceLimit,wrap(async(req,res)=>res.json(await devices.unregister(req,req.bodyInput))));
  return {router,service};
}
module.exports={createNotificationRouter};
