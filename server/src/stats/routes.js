'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createStatsService}=require('./service');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');

const overviewQuery=z.strictObject({range:z.enum(['week','month','year']).default('week')});
const recapQuery=z.strictObject({period:z.enum(['week','year']).default('week')});
const splitsQuery=z.strictObject({unit:z.enum(['km','mi']).default('km')});
const empty=z.strictObject({});
const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});

/**
 * Personal statistics routes (mounted at /api), all read-only.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createStatsRouter({prisma,config,clock}){
  const router=express.Router(),service=createStatsService({prisma}),auth=requireAuth({prisma,config,clock});
  router.use(['/me/stats','/me/run-splits'],noStore);
  const q=schema=>validate(schema,'query'),idParam=validate(idParams,'params');
  router.get('/me/stats/overview',auth,q(overviewQuery),asyncHandler(async(req,res)=>res.json(await service.overview(actorFrom(req),req.queryInput))));
  router.get('/me/stats/recap',auth,q(recapQuery),asyncHandler(async(req,res)=>res.json(await service.recap(actorFrom(req),req.queryInput))));
  router.get('/me/stats/records',auth,q(empty),asyncHandler(async(req,res)=>res.json(await service.records(actorFrom(req)))));
  router.get('/me/stats/run-records/:id',auth,idParam,q(empty),asyncHandler(async(req,res)=>res.json(await service.runRecords(actorFrom(req),req.paramsInput.id))));
  router.get('/me/stats/achievements',auth,q(empty),asyncHandler(async(req,res)=>res.json(await service.achievements(actorFrom(req)))));
  router.get('/me/run-splits/:id',auth,idParam,q(splitsQuery),asyncHandler(async(req,res)=>res.json(await service.splits(actorFrom(req),req.paramsInput.id,req.queryInput))));
  return {router,service};
}
// Schemas are exported for the API documentation generator (scripts/api-docs.js).
module.exports={createStatsRouter,schemas:{overviewQuery,recapQuery,splitsQuery,empty}};
