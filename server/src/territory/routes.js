'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createTerritoryService}=require('./service');
const {MAX_WAYPOINTS}=require('./plan');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');

const MAP_INPUT_MESSAGE='Check the supplied map details.';
const MAX_LATITUDE=90,MAX_LONGITUDE=180;
/** Web Mercator cannot draw beyond ±85°, so planned waypoints stay inside it. */
const MAX_PLAN_LATITUDE=85;
const MINE_PAGE={DEFAULT:100,MAX:200};
const MAX_CURSOR_LENGTH=200;
const MIN_WAYPOINTS=2;

const symmetric=limit=>z.coerce.number().finite().min(-limit).max(limit);
const mineQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(MINE_PAGE.MAX).default(MINE_PAGE.DEFAULT),cursor:z.string().max(MAX_CURSOR_LENGTH).optional()});
const boxQuery=z.strictObject({minLat:symmetric(MAX_LATITUDE),minLng:symmetric(MAX_LONGITUDE),maxLat:symmetric(MAX_LATITUDE),maxLng:symmetric(MAX_LONGITUDE)});
const liveQuery=z.strictObject({since:z.iso.datetime({offset:true}).transform(v=>new Date(v))});
const waypoint=z.strictObject({lat:z.number().finite().min(-MAX_PLAN_LATITUDE).max(MAX_PLAN_LATITUDE),lng:z.number().finite().min(-MAX_LONGITUDE).max(MAX_LONGITUDE)}).refine(p=>p.lat!==0||p.lng!==0);
const planBody=z.strictObject({waypoints:z.array(waypoint).min(MIN_WAYPOINTS).max(MAX_WAYPOINTS)});
const empty=z.strictObject({});

/**
 * Territory routes (mounted at /api/territory): my cells, the map viewport,
 * live losses while running and the straight-line route planner.
 * @param {{prisma:object,config:object,clock:()=>Date}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createTerritoryRouter({prisma,config,clock}){
  const router=express.Router(),service=createTerritoryService({prisma});
  router.use(requireAuth({prisma,config,clock}));
  router.use(noStore);
  const check=(schema,source)=>validate(schema,source,{message:MAP_INPUT_MESSAGE});
  router.get('/me',check(mineQuery,'query'),asyncHandler(async(req,res)=>res.json(await service.mine(actorFrom(req),req.queryInput))));
  router.get('/hexes',check(boxQuery,'query'),asyncHandler(async(req,res)=>res.json(await service.map(actorFrom(req),req.queryInput))));
  router.get('/live-losses',perUserLimiter('live',config.featureReadLimit),check(liveQuery,'query'),asyncHandler(async(req,res)=>res.json(await service.liveLosses(actorFrom(req),req.queryInput))));
  router.post('/route-plan',perUserLimiter('plan',config.routePlanLimit),check(empty,'query'),check(planBody,'body'),asyncHandler(async(req,res)=>res.json(await service.routePlan(actorFrom(req),req.bodyInput))));
  return {router,service};
}
// Schemas are exported for the API documentation generator (scripts/api-docs.js).
module.exports={createTerritoryRouter,schemas:{mineQuery,boxQuery,liveQuery,planBody,empty}};
