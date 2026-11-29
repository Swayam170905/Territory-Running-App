'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {requireAuth}=require('../auth/middleware');
const schemas=require('./validation');
const {createSocialService}=require('./service');

function createSocialRouter({prisma,config,clock,hooks}){
  const router=express.Router(),service=createSocialService({prisma,hooks}),auth=requireAuth({prisma,config,clock});
  const json=express.json({limit:'4kb',strict:true,inflate:false});
  const limited=(label,limit)=>rateLimit({windowMs:15*60000,limit,standardHeaders:'draft-8',legacyHeaders:false,
    keyGenerator:req=>`${label}:${req.authUser.id}`,
    handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}})});
  const kudosLimit=limited('kudos',config.kudosWriteLimit),commentLimit=limited('comment',config.commentWriteLimit),
    reportLimit=limited('report',config.reportWriteLimit),blockLimit=limited('block',config.profileWriteLimit),editLimit=limited('run-edit',config.profileWriteLimit);
  router.use(['/runs','/users','/me/blocks','/reports'],(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const check=(schema,source)=>(req,res,next)=>{
    const r=schema.safeParse(req[source]??{});
    if(!r.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Check the supplied details.'}});
    req[`${source}Input`]=r.data;next();
  };
  const q=schema=>check(schema,'query'),b=schema=>check(schema,'body'),params=schema=>check(schema,'params');
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  const runP=params(schemas.runParams),userP=params(schemas.userParams),none=q(schemas.empty);

  router.patch('/runs/:id',auth,runP,none,json,b(schemas.editRun),editLimit,wrap(async(req,res)=>res.json(await service.editRun(req,req.paramsInput.id,req.bodyInput))));
  router.put('/runs/:id/kudos',auth,runP,none,kudosLimit,wrap(async(req,res)=>res.json(await service.giveKudos(req,req.paramsInput.id))));
  router.delete('/runs/:id/kudos',auth,runP,none,kudosLimit,wrap(async(req,res)=>res.json(await service.removeKudos(req,req.paramsInput.id))));
  router.get('/runs/:id/comments',auth,runP,q(schemas.listQuery),wrap(async(req,res)=>res.json(await service.listComments(req,req.paramsInput.id,req.queryInput))));
  router.post('/runs/:id/comments',auth,runP,none,json,b(schemas.commentBody),commentLimit,wrap(async(req,res)=>res.status(201).json(await service.createComment(req,req.paramsInput.id,req.bodyInput))));
  router.delete('/runs/:id/comments/:commentId',auth,params(schemas.commentParams),none,commentLimit,wrap(async(req,res)=>res.json(await service.deleteComment(req,req.paramsInput.id,req.paramsInput.commentId))));
  router.put('/users/:id/block',auth,userP,none,blockLimit,wrap(async(req,res)=>res.json(await service.blockUser(req,req.paramsInput.id))));
  router.delete('/users/:id/block',auth,userP,none,blockLimit,wrap(async(req,res)=>res.json(await service.unblockUser(req,req.paramsInput.id))));
  router.get('/me/blocks',auth,q(schemas.listQuery),wrap(async(req,res)=>res.json(await service.listBlocks(req,req.queryInput))));
  router.post('/reports',auth,none,json,b(schemas.reportBody),reportLimit,wrap(async(req,res)=>{const r=await service.report(req,req.bodyInput);res.status(r.created?201:200).json(r);}));
  return {router,service};
}
module.exports={createSocialRouter};
