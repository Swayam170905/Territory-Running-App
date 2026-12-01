'use strict';
const express=require('express');
const {z}=require('zod');
const {requireAuth}=require('../auth/middleware');
const {createCommunityService,MAX_PAGE}=require('./service');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');

const DEFAULT_PAGE=25;
const MAX_OFFSET=5000;
const MAX_CURSOR_LENGTH=300;
const SEARCH_LENGTH={MIN:2,MAX:30};
const TEAM_NAME_LENGTH={MIN:3,MAX:50};
const INVITE_CODE_PATTERN=/^[A-Z2-9]{6,12}$/;
const HEX_COLOR_PATTERN=/^#[0-9a-fA-F]{6}$/;
/** C0 controls, DEL and bidirectional overrides/isolates are refused in team names. */
const UNSAFE_TEXT=/[\u0000-\u001f\u007f‪-‮⁦-⁩]/u;

const page=z.coerce.number().int().min(1).max(MAX_PAGE);
const boardQuery=z.strictObject({metric:z.enum(['hexes','distance','runs']).default('hexes'),period:z.enum(['week','month','season','all']).default('week'),
  scope:z.enum(['global','following','team']).default('global'),limit:page.default(DEFAULT_PAGE),offset:z.coerce.number().int().min(0).max(MAX_OFFSET).default(0)});
const listQuery=z.strictObject({limit:page.default(DEFAULT_PAGE),cursor:z.string().max(MAX_CURSOR_LENGTH).optional()});
const searchQuery=z.strictObject({q:z.string().transform(v=>v.normalize('NFKC').trim()).refine(v=>[...v].length>=SEARCH_LENGTH.MIN&&[...v].length<=SEARCH_LENGTH.MAX)});
const empty=z.strictObject({});
const idParams=z.strictObject({id:z.uuid().transform(v=>v.toLowerCase())});
const createBody=z.strictObject({
  name:z.string().transform(v=>v.normalize('NFKC').trim().replace(/\s+/g,' ')).refine(v=>[...v].length>=TEAM_NAME_LENGTH.MIN&&[...v].length<=TEAM_NAME_LENGTH.MAX&&!UNSAFE_TEXT.test(v)),
  colorHex:z.string().regex(HEX_COLOR_PATTERN).transform(v=>v.toUpperCase())});
const joinBody=z.strictObject({inviteCode:z.string().transform(v=>v.trim().toUpperCase()).refine(v=>INVITE_CODE_PATTERN.test(v))});

/**
 * Community routes (mounted at /api): leaderboards, feed, search, follows and teams.
 * Follow and block use PUT/DELETE on a sub-resource, so they are idempotent.
 * @param {{prisma:object,config:object,clock:()=>Date,hooks:object}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createCommunityRouter({prisma,config,clock,hooks}){
  const router=express.Router(),service=createCommunityService({prisma,clock,hooks}),auth=requireAuth({prisma,config,clock});
  const writes=label=>perUserLimiter(label,config.profileWriteLimit);
  const reads=perUserLimiter('territory',config.featureReadLimit);
  const q=schema=>validate(schema,'query'),b=schema=>validate(schema,'body'),p=validate(idParams,'params');
  const send=(method)=>asyncHandler(async(req,res)=>res.json(await method(actorFrom(req),req.queryInput??req.bodyInput,req.paramsInput)));
  router.use(['/community','/teams','/me/followers','/me/following','/me/follow-requests','/users'],noStore);

  router.get('/community/leaderboard',auth,q(boardQuery),send((actor,input)=>service.leaderboard(actor,input)));
  router.get('/community/season',auth,q(empty),send(actor=>service.currentSeason(actor)));
  router.get('/community/feed',auth,q(listQuery),send((actor,input)=>service.feed(actor,input)));
  router.get('/community/search',auth,q(searchQuery),send((actor,input)=>service.search(actor,input)));
  router.get('/community/team-leaderboard',auth,q(empty),send(actor=>service.teamBoard(actor)));
  router.get('/me/followers',auth,q(listQuery),send((actor,input)=>service.followers(actor,input)));
  router.get('/me/following',auth,q(listQuery),send((actor,input)=>service.following(actor,input)));
  router.get('/me/follow-requests',auth,q(listQuery),send((actor,input)=>service.requests(actor,input)));
  router.post('/me/follow-requests/:id/accept',auth,p,b(empty),q(empty),writes('follow'),send((actor,_input,params)=>service.acceptRequest(actor,params.id)));
  router.post('/me/follow-requests/:id/decline',auth,p,b(empty),q(empty),writes('follow'),send((actor,_input,params)=>service.declineRequest(actor,params.id)));
  router.put('/users/:id/follow',auth,p,q(empty),b(empty),writes('follow'),send((actor,_input,params)=>service.follow(actor,params.id)));
  router.delete('/users/:id/follow',auth,p,q(empty),b(empty),writes('follow'),send((actor,_input,params)=>service.unfollow(actor,params.id)));

  router.get('/teams/me',auth,q(empty),send(actor=>service.myTeam(actor)));
  router.get('/teams/me/members',auth,q(empty),send(actor=>service.members(actor)));
  router.get('/teams/me/territory',auth,reads,q(empty),send(actor=>service.teamTerritory(actor)));
  router.get('/teams/me/activity',auth,q(listQuery),send((actor,input)=>service.teamActivity(actor,input)));
  router.post('/teams',auth,b(createBody),writes('team'),asyncHandler(async(req,res)=>res.status(HTTP_STATUS.CREATED).json(await service.createTeam(actorFrom(req),req.bodyInput))));
  router.post('/teams/join',auth,b(joinBody),writes('team'),asyncHandler(async(req,res)=>res.json(await service.joinTeam(actorFrom(req),req.bodyInput))));
  router.post('/teams/leave',auth,b(empty),writes('team'),send(actor=>service.leaveTeam(actor)));
  router.delete('/teams/me/members/:id',auth,p,q(empty),b(empty),writes('team'),send((actor,_input,params)=>service.removeMember(actor,params.id)));
  return {router,service};
}
// Schemas are exported for the API documentation generator (scripts/api-docs.js).
module.exports={createCommunityRouter,schemas:{boardQuery,listQuery,searchQuery,empty,idParams,createBody,joinBody}};
