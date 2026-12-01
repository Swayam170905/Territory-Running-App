'use strict';
const express=require('express');
const {requireAuth}=require('../auth/middleware');
const schemas=require('./validation');
const {createSocialService}=require('./service');
const {asyncHandler}=require('../http/async-handler');
const {validate}=require('../http/validate');
const {perUserLimiter}=require('../http/rate-limit');
const {noStore}=require('../http/middleware');
const {actorFrom}=require('../http/actor');
const {HTTP_STATUS}=require('../http/status');

/**
 * Social routes (mounted at /api): run edits, kudos, comments, blocks and
 * reports. Kudos and blocks are PUT/DELETE on a sub-resource (idempotent).
 * @param {{prisma:object,config:object,clock:()=>Date,hooks:object}} deps Dependencies.
 * @returns {{router:import('express').Router,service:object}} Router and service.
 */
function createSocialRouter({prisma,config,clock,hooks}){
  const router=express.Router(),service=createSocialService({prisma,hooks}),auth=requireAuth({prisma,config,clock});
  const kudosLimit=perUserLimiter('kudos',config.kudosWriteLimit),commentLimit=perUserLimiter('comment',config.commentWriteLimit),
    reportLimit=perUserLimiter('report',config.reportWriteLimit),blockLimit=perUserLimiter('block',config.profileWriteLimit),editLimit=perUserLimiter('run-edit',config.profileWriteLimit);
  router.use(['/runs','/users','/me/blocks','/reports'],noStore);
  const q=schema=>validate(schema,'query'),b=schema=>validate(schema,'body'),params=schema=>validate(schema,'params');
  const runP=params(schemas.runParams),userP=params(schemas.userParams),none=q(schemas.empty),noBody=b(schemas.empty);
  const send=(method)=>asyncHandler(async(req,res)=>res.json(await method(actorFrom(req),req.paramsInput,req.bodyInput??req.queryInput)));

  router.patch('/runs/:id',auth,runP,none,b(schemas.editRun),editLimit,send((actor,p,input)=>service.editRun(actor,p.id,input)));
  router.put('/runs/:id/kudos',auth,runP,none,noBody,kudosLimit,send((actor,p)=>service.giveKudos(actor,p.id)));
  router.delete('/runs/:id/kudos',auth,runP,none,noBody,kudosLimit,send((actor,p)=>service.removeKudos(actor,p.id)));
  router.get('/runs/:id/comments',auth,runP,q(schemas.listQuery),send((actor,p,input)=>service.listComments(actor,p.id,input)));
  router.post('/runs/:id/comments',auth,runP,none,b(schemas.commentBody),commentLimit,asyncHandler(async(req,res)=>
    res.status(HTTP_STATUS.CREATED).json(await service.createComment(actorFrom(req),req.paramsInput.id,req.bodyInput))));
  router.delete('/runs/:id/comments/:commentId',auth,params(schemas.commentParams),none,noBody,commentLimit,send((actor,p)=>service.deleteComment(actor,p.id,p.commentId)));
  router.put('/users/:id/block',auth,userP,none,noBody,blockLimit,send((actor,p)=>service.blockUser(actor,p.id)));
  router.delete('/users/:id/block',auth,userP,none,noBody,blockLimit,send((actor,p)=>service.unblockUser(actor,p.id)));
  router.get('/me/blocks',auth,q(schemas.listQuery),send((actor,_p,input)=>service.listBlocks(actor,input)));
  router.post('/reports',auth,none,b(schemas.reportBody),reportLimit,asyncHandler(async(req,res)=>{
    const result=await service.report(actorFrom(req),req.bodyInput);
    // Idempotent: a repeated report of the same target answers 200 instead of 201.
    res.status(result.created?HTTP_STATUS.CREATED:HTTP_STATUS.OK).json(result);
  }));
  return {router,service};
}
module.exports={createSocialRouter};
