'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createSeasonService,DEFAULT_ARCHIVE_PAGE,MAX_ARCHIVE_PAGE}=require('./service');
const {cursorField}=require('../http/pagination');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');

const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});
const empty=z.strictObject({});
const archiveQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(MAX_ARCHIVE_PAGE).default(DEFAULT_ARCHIVE_PAGE),cursor:cursorField});

/**
 * Season history routes (mounted at /api), read-only.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createSeasonRouter({prisma,config,clock}){
  const router=express.Router(),service=createSeasonService({prisma}),auth=requireAuth({prisma,config,clock});
  const reads=perUserLimiter('season',config.featureReadLimit);
  router.use('/me/seasons',noStore);
  router.get('/me/seasons',auth,reads,validate(archiveQuery,'query'),asyncHandler(async(req,res)=>res.json(await service.list(actorFrom(req),req.queryInput))));
  router.get('/me/seasons/:id/result',auth,reads,validate(idParams,'params'),validate(empty,'query'),asyncHandler(async(req,res)=>res.json(await service.result(actorFrom(req),req.paramsInput.id))));
  return {router,service};
}
// Schemas are exported for the API documentation generator (scripts/api-docs.js).
module.exports={createSeasonRouter,schemas:{archiveQuery,idParams,empty}};
