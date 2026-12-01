'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createNotificationService}=require('./service');
const {createPreferenceService,patchSchema}=require('./preferences');
const {createDeviceService,registerSchema,unregisterSchema}=require('./devices');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');

const MAX_PAGE=50;
const MAX_CURSOR_LENGTH=80;
const listQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(MAX_PAGE).optional(),cursor:z.string().max(MAX_CURSOR_LENGTH).optional(),unread:z.enum(['true','false']).optional().transform(v=>v==='true')});
const empty=z.strictObject({});
const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});

/**
 * Notification inbox, preferences and push-device routes (mounted at /api).
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createNotificationRouter({prisma,config,clock}){
  const router=express.Router(),service=createNotificationService({prisma}),auth=requireAuth({prisma,config,clock});
  const prefs=createPreferenceService({prisma}),devices=createDeviceService({prisma,clock});
  const prefLimit=perUserLimiter('notif-prefs',config.profileWriteLimit),deviceLimit=perUserLimiter('device',config.profileWriteLimit);
  router.use(['/me/notifications','/me/notification-preferences','/me/devices'],noStore);
  const q=schema=>validate(schema,'query'),b=schema=>validate(schema,'body');
  router.get('/me/notifications',auth,q(listQuery),asyncHandler(async(req,res)=>res.json(await service.list(actorFrom(req),req.queryInput))));
  router.get('/me/notifications/unread-count',auth,q(empty),asyncHandler(async(req,res)=>res.json(await service.unreadCount(actorFrom(req)))));
  router.post('/me/notifications/read-all',auth,b(empty),asyncHandler(async(req,res)=>res.json(await service.markAllRead(actorFrom(req)))));
  router.post('/me/notifications/:id/read',auth,validate(idParams,'params'),b(empty),asyncHandler(async(req,res)=>res.json(await service.markRead(actorFrom(req),req.paramsInput.id))));
  router.get('/me/notification-preferences',auth,q(empty),asyncHandler(async(req,res)=>res.json(await prefs.get(actorFrom(req)))));
  router.patch('/me/notification-preferences',auth,q(empty),b(patchSchema),prefLimit,asyncHandler(async(req,res)=>res.json(await prefs.patch(actorFrom(req),req.bodyInput))));
  router.put('/me/devices',auth,q(empty),b(registerSchema),deviceLimit,asyncHandler(async(req,res)=>res.json(await devices.register(actorFrom(req),req.bodyInput))));
  router.post('/me/devices/unregister',auth,q(empty),b(unregisterSchema),deviceLimit,asyncHandler(async(req,res)=>res.json(await devices.unregister(actorFrom(req),req.bodyInput))));
  return {router,service};
}
// Schemas are exported for the API documentation generator (scripts/api-docs.js).
module.exports={createNotificationRouter,schemas:{listQuery,empty}};
