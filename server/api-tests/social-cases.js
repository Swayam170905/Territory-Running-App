'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const {createApp}=require('../src/app');
const {MAX_COMMENTS_PER_USER_RUN,MAX_OPEN_REPORTS}=require('../src/social/service');

// Step 01 (migration A): run details, kudos, comments, blocks, reports, follow requests, export and deletion.
module.exports=({prisma,config})=>{
 const password='Community!MountainTrail2026';
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);};
 const ZERO='00000000-0000-4000-8000-000000000000';
 async function fixture(t,overrides={}){
  const accounts=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/social-test-')),hookCalls=[];
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,
    kudosWriteLimit:10000,commentWriteLimit:10000,reportWriteLimit:10000,...overrides};
  const record=name=>async(_tx,payload)=>{hookCalls.push({name,...payload});};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{},
    socialHookOverrides:Object.fromEntries(['kudosGiven','commentAdded','followRequested','followAccepted','followed'].map(n=>[n,record(n)]))});
  t.after(async()=>{await app.locals.profileJobs.drain();await prisma.contentReport.deleteMany({where:{OR:[{reporterId:null},{reporterId:{in:accounts.map(a=>a.user.id)}}]}});
    await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({visibility='PUBLIC',name}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:name||`Soc ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:visibility,appearOnLeaderboards:true},update:{profileVisibility:visibility,appearOnLeaderboards:true}});
   return a;
  }
  const call=(a,method,url,body)=>{let r=request(app)[method](url).set('x-app-version-code','6').set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?r:r.send(body);};
  const run=(a,{status='VALID',hidden=false,startedAt=new Date(Date.now()-3600000-Math.floor(Math.random()*1e6))}={})=>prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt,
    endedAt:status==='ACTIVE'?null:new Date(+startedAt+1800000),durationS:status==='ACTIVE'?null:1800,distanceM:5000,status,hiddenFromFeed:hidden,appVersion:'0.4.0'}});
  const follow=(a,b,status='ACCEPTED')=>prisma.follow.create({data:{followerId:a.user.id,followeeId:b.user.id,status}});
  const setVisibility=(a,profileVisibility)=>prisma.userPrivacySetting.update({where:{userId:a.user.id},data:{profileVisibility}});
  return {app,call,signup,run,follow,setVisibility,hookCalls};
 }

 test('SOCIAL-01 run details: owner-only edit, trimmed safe text, effort 1..10, strict validation, ACTIVE runs refused',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),r=await f.run(a);
  const edit=(u,id,body)=>f.call(u,'patch',`/api/runs/${id}`,body);
  const ok=await edit(a,r.id,{title:'  Morning\n  loop  ',description:'  Felt great\r\n\r\n\r\n\r\nLegs ok  ',perceivedEffort:7,hiddenFromFeed:true,gearId:null});
  assert.equal(ok.status,200,JSON.stringify(ok.body));
  assert.deepEqual(ok.body.run,{id:r.id,title:'Morning loop',description:'Felt great\n\nLegs ok',perceivedEffort:7,hiddenFromFeed:true,gearId:null});
  assert.equal((await edit(a,r.id,{perceivedEffort:10})).body.run.title,'Morning loop','partial edits keep other fields');
  const cleared=await edit(a,r.id,{title:'   ',description:'',perceivedEffort:null,hiddenFromFeed:false,gearId:null});
  assert.deepEqual(cleared.body.run,{id:r.id,title:null,description:null,perceivedEffort:null,hiddenFromFeed:false,gearId:null});
  await edit(a,r.id,{title:'<b>x</b> & "y"'});assert.equal((await prisma.run.findUnique({where:{id:r.id}})).title,'<b>x</b> & "y"','stored as plain text, never interpreted');
  for(const bad of [{},{title:'x'.repeat(81)},{title:5},{title:'a\u0000b'},{title:'a‮b'},{title:'a​b'},{description:'d'.repeat(501)},{description:'a\u0007b'},
    {perceivedEffort:0},{perceivedEffort:11},{perceivedEffort:1.5},{perceivedEffort:'5'},{hiddenFromFeed:'yes'},{hiddenFromFeed:null},{status:'VALID'},{distanceM:1},{userId:b.user.id},{title:'ok',extra:1}])
   error(await edit(a,r.id,bad),400,'INVALID_INPUT');
  assert.equal((await prisma.run.findUnique({where:{id:r.id}})).distanceM,5000,'unknown fields never reach the database');
  error(await edit(b,r.id,{title:'mine now'}),404,'NOT_FOUND');
  error(await edit(a,randomUUID(),{title:'x'}),404,'NOT_FOUND');
  error(await edit(a,'nope',{title:'x'}),400,'INVALID_INPUT');
  const deleted=await f.run(a);await prisma.run.update({where:{id:deleted.id},data:{deletedAt:new Date()}});error(await edit(a,deleted.id,{title:'x'}),404,'NOT_FOUND');
  const active=await f.run(a,{status:'ACTIVE'});error(await edit(a,active.id,{title:'x'}),409,'RUN_ACTIVE');
  assert.equal((await request(f.app).patch(`/api/runs/${r.id}`).send({title:'x'})).status,401);
  assert.equal((await f.call(a,'patch',`/api/runs/${r.id}?x=1`,{title:'x'})).status,400);
  // The new fields and counters travel with history and detail.
  await edit(a,r.id,{title:'Tempo',description:'Steady',perceivedEffort:6});
  const detail=await f.call(a,'get',`/api/runs/${r.id}`);assert.equal(detail.status,200,JSON.stringify(detail.body));
  assert.deepEqual([detail.body.run.title,detail.body.run.description,detail.body.run.perceivedEffort,detail.body.run.hiddenFromFeed],['Tempo','Steady',6,false]);
  assert.deepEqual(detail.body.run.social,{kudosCount:0,gaveKudos:false,commentCount:0});
  const list=await f.call(a,'get','/api/runs');assert.equal(list.body.runs.find(x=>x.id===r.id).title,'Tempo');assert.ok(list.body.runs.every(x=>x.social));
  error(await f.call(b,'get',`/api/runs/${r.id}`),404,'NOT_FOUND');
 });

 test('SOCIAL-02 run edit rate limit is per account',async t=>{
  const f=await fixture(t,{profileWriteLimit:2}),a=await f.signup(),b=await f.signup(),r=await f.run(a),rb=await f.run(b);
  for(let i=0;i<2;i++)assert.equal((await f.call(a,'patch',`/api/runs/${r.id}`,{title:`t${i}`})).status,200);
  error(await f.call(a,'patch',`/api/runs/${r.id}`,{title:'t3'}),429,'RATE_LIMITED');
  assert.equal((await f.call(b,'patch',`/api/runs/${rb.id}`,{title:'fine'})).status,200,'another account is unaffected');
 });

 test('SOCIAL-03 kudos: idempotent give/remove, counts per viewer, audience rules, no self kudos, feed carries counters',async t=>{
  const f=await fixture(t),owner=await f.signup(),a=await f.signup(),b=await f.signup(),r=await f.run(owner);
  await f.follow(a,owner);
  const give=(u,id=r.id)=>f.call(u,'put',`/api/runs/${id}/kudos`),drop=(u,id=r.id)=>f.call(u,'delete',`/api/runs/${id}/kudos`);
  for(let i=0;i<3;i++)assert.deepEqual((await give(a)).body,{kudosCount:1,gaveKudos:true});
  assert.equal(f.hookCalls.filter(c=>c.name==='kudosGiven').length,1,'hook fires once, only for a new kudos');
  assert.deepEqual(f.hookCalls.find(c=>c.name==='kudosGiven'),{name:'kudosGiven',runId:r.id,runOwnerId:owner.user.id,giverId:a.user.id});
  assert.deepEqual((await give(b)).body,{kudosCount:2,gaveKudos:true},'a PUBLIC run can be cheered by any runner');
  assert.deepEqual((await f.call(owner,'get',`/api/runs/${r.id}`)).body.run.social,{kudosCount:2,gaveKudos:false,commentCount:0});
  const feed=await f.call(a,'get','/api/community/feed');assert.deepEqual(feed.body.runs.find(x=>x.id===r.id).social,{kudosCount:2,gaveKudos:true,commentCount:0});
  for(let i=0;i<2;i++)assert.deepEqual((await drop(a)).body,{kudosCount:1,gaveKudos:false});
  error(await give(owner),400,'INVALID_TARGET');
  error(await give(a,randomUUID()),404,'NOT_FOUND');error(await f.call(a,'put','/api/runs/nope/kudos'),400,'INVALID_INPUT');
  error(await f.call(a,'put',`/api/runs/${r.id}/kudos?x=1`),400,'INVALID_INPUT');
  // Audience: hidden, FLAGGED, deleted runs and PRIVATE owners are invisible; FOLLOWERS needs an ACCEPTED follow.
  const hidden=await f.run(owner,{hidden:true}),flagged=await f.run(owner,{status:'FLAGGED'}),gone=await f.run(owner);await prisma.run.update({where:{id:gone.id},data:{deletedAt:new Date()}});
  for(const x of [hidden,flagged,gone])error(await give(a,x.id),404,'NOT_FOUND');
  assert.equal((await give(owner,hidden.id)).status,400,'the owner still sees (and cannot cheer) their own hidden run');
  const fol=await f.signup({visibility:'FOLLOWERS'}),fr=await f.run(fol);
  error(await give(a,fr.id),404,'NOT_FOUND');
  await f.follow(a,fol,'PENDING');error(await give(a,fr.id),404,'NOT_FOUND');
  await prisma.follow.update({where:{followerId_followeeId:{followerId:a.user.id,followeeId:fol.user.id}},data:{status:'ACCEPTED'}});
  assert.equal((await give(a,fr.id)).status,200);
  await f.setVisibility(fol,'PRIVATE');error(await give(a,fr.id),404,'NOT_FOUND');
  assert.deepEqual((await drop(a,fr.id)).body,{kudosCount:0,gaveKudos:false},'removing never reveals a hidden run');
  assert.equal(await prisma.runKudos.count({where:{runId:fr.id}}),0);
  // Deleted or suspended owners.
  const susp=await f.signup(),sr=await f.run(susp);await prisma.user.update({where:{id:susp.user.id},data:{suspendedAt:new Date()}});error(await give(a,sr.id),404,'NOT_FOUND');
  // Blocks hide the run both ways.
  await f.call(a,'put',`/api/users/${owner.user.id}/block`);error(await give(a),404,'NOT_FOUND');error(await give(b,hidden.id),404,'NOT_FOUND');
  await f.call(owner,'put',`/api/users/${b.user.id}/block`);error(await give(b),404,'NOT_FOUND');
  assert.equal(await prisma.runKudos.count({where:{runId:r.id}}),0,'blocking removes kudos between the pair');
 });

 test('SOCIAL-04 kudos rate limit',async t=>{
  const f=await fixture(t,{kudosWriteLimit:2}),owner=await f.signup(),a=await f.signup(),r=await f.run(owner);
  assert.equal((await f.call(a,'put',`/api/runs/${r.id}/kudos`)).status,200);assert.equal((await f.call(a,'delete',`/api/runs/${r.id}/kudos`)).status,200);
  error(await f.call(a,'put',`/api/runs/${r.id}/kudos`),429,'RATE_LIMITED');
 });

 test('SOCIAL-05 comments: create, cursor list, delete own, owner moderates, text erased, validation and abuse limits',async t=>{
  const f=await fixture(t),owner=await f.signup(),a=await f.signup(),b=await f.signup(),priv=await f.signup({visibility:'PRIVATE'}),r=await f.run(owner);
  const post=(u,body,id=r.id)=>f.call(u,'post',`/api/runs/${id}/comments`,body),list=(u,q='',id=r.id)=>f.call(u,'get',`/api/runs/${id}/comments${q}`);
  const c1=await post(a,{body:'  Nice  \n\n\n\n pace!  '});assert.equal(c1.status,201,JSON.stringify(c1.body));
  assert.equal(c1.body.comment.body,'Nice\n\npace!');assert.equal(c1.body.comment.isMine,true);assert.equal(c1.body.comment.author.id,a.user.id);
  assert.deepEqual(f.hookCalls.find(c=>c.name==='commentAdded'),{name:'commentAdded',runId:r.id,runOwnerId:owner.user.id,commentId:c1.body.comment.id,authorId:a.user.id});
  const c2=await post(b,{body:'<script>alert(1)</script>'});assert.equal(c2.body.comment.body,'<script>alert(1)</script>','plain text, rendered escaped by clients');
  const c3=await post(owner,{body:'Thanks both'});
  for(const bad of [{},{body:''},{body:'   \n '},{body:'x'.repeat(501)},{body:5},{body:'a\u0000b'},{body:'a‮b'},{body:'ok',extra:true},{body:'ok',userId:b.user.id}])error(await post(a,bad),400,'INVALID_INPUT');
  assert.equal((await post(a,{body:'x'.repeat(500)})).status,201,'500 characters fit; counted as characters, not bytes');
  assert.equal((await post(a,{body:'😀'.repeat(500)})).status,201);
  error(await post(priv,{body:'hello'}),403,'PROFILE_PRIVATE');
  error(await post(a,{body:'x'},randomUUID()),404,'NOT_FOUND');
  const first=await list(a,'?limit=2');assert.equal(first.status,200);assert.equal(first.body.comments.length,2);assert.ok(first.body.nextCursor);
  assert.deepEqual(first.body.comments.map(c=>c.id),[c1.body.comment.id,c2.body.comment.id]);assert.equal(first.body.count,5);
  assert.deepEqual(first.body.comments.map(c=>[c.isMine,c.canDelete]),[[true,true],[false,false]]);
  const second=await list(a,`?limit=2&cursor=${first.body.nextCursor}`);assert.equal(second.body.comments[0].id,c3.body.comment.id);
  assert.ok((await list(owner)).body.comments.every(c=>c.canDelete),'the run owner can delete any comment');
  error(await list(a,'?cursor=garbage'),400,'INVALID_CURSOR');error(await list(a,'?limit=51'),400,'INVALID_INPUT');error(await list(a,'?x=1'),400,'INVALID_INPUT');
  assert.deepEqual((await f.call(a,'get','/api/community/feed')).status,200);
  // Delete: author, owner; strangers get 404; idempotent; text erased from the database.
  const del=(u,cid,rid=r.id)=>f.call(u,'delete',`/api/runs/${rid}/comments/${cid}`);
  error(await del(b,c1.body.comment.id),404,'NOT_FOUND');
  assert.deepEqual((await del(a,c1.body.comment.id)).body,{deleted:true});assert.equal((await del(a,c1.body.comment.id)).status,200);
  const stored=await prisma.runComment.findUnique({where:{id:c1.body.comment.id}});assert.ok(stored.deletedAt);assert.ok(!stored.body.includes('Nice'),'deleted text is erased');
  assert.equal((await del(owner,c2.body.comment.id)).status,200);
  error(await del(a,randomUUID()),404,'NOT_FOUND');error(await del(a,c3.body.comment.id,randomUUID()),404,'NOT_FOUND');error(await del(a,c3.body.comment.id),404,'NOT_FOUND');
  assert.equal((await list(a)).body.comments.some(c=>[c1,c2].some(x=>x.body.comment.id===c.id)),false);
  // An author can still remove their own comment after the run is hidden or the owner turns private.
  await prisma.run.update({where:{id:r.id},data:{hiddenFromFeed:true}});
  error(await list(a),404,'NOT_FOUND');error(await post(a,{body:'x'}),404,'NOT_FOUND');
  const mine=await prisma.runComment.findFirst({where:{runId:r.id,userId:a.user.id,deletedAt:null}});assert.equal((await del(a,mine.id)).status,200);
  assert.equal((await list(owner)).status,200,'owner still sees their own hidden run');
 });

 test('SOCIAL-06 comment audience: private/follower-only/blocked/deleted accounts and per-run caps',async t=>{
  const f=await fixture(t),owner=await f.signup({visibility:'FOLLOWERS'}),a=await f.signup(),b=await f.signup(),r=await f.run(owner);
  const post=(u,body='hi')=>f.call(u,'post',`/api/runs/${r.id}/comments`,{body});
  error(await post(a),404,'NOT_FOUND');
  await f.follow(a,owner,'PENDING');error(await post(a),404,'NOT_FOUND');
  await prisma.follow.update({where:{followerId_followeeId:{followerId:a.user.id,followeeId:owner.user.id}},data:{status:'ACCEPTED'}});
  const c=await post(a);assert.equal(c.status,201);
  // A commenter whose profile later turns PRIVATE is anonymised, an account being deleted disappears, a blocked runner is hidden from the blocker only.
  await f.follow(b,owner);assert.equal((await post(b,'from b')).status,201);
  await f.setVisibility(a,'PRIVATE');
  const seenByB=(await f.call(b,'get',`/api/runs/${r.id}/comments`)).body.comments;
  const anon=seenByB.find(x=>x.id===c.body.comment.id);assert.deepEqual(anon.author,{id:null,displayName:'Runner',avatarId:0,avatarColor:'#5A5F58'});
  assert.equal(seenByB.find(x=>x.isMine).author.id,b.user.id);
  const seenByOwner=(await f.call(owner,'get',`/api/runs/${r.id}/comments`)).body;assert.equal(seenByOwner.comments.find(x=>x.id===c.body.comment.id).author.id,null,'PRIVATE stays anonymous even to the run owner');
  await f.setVisibility(a,'PUBLIC');
  await f.call(b,'put',`/api/users/${a.user.id}/block`);
  assert.ok(!(await f.call(b,'get',`/api/runs/${r.id}/comments`)).body.comments.some(x=>x.id===c.body.comment.id),'blocker no longer sees the blocked runner');
  await prisma.user.update({where:{id:b.user.id},data:{deletionAt:new Date()}});
  assert.ok(!(await f.call(owner,'get',`/api/runs/${r.id}/comments`)).body.comments.some(x=>x.author.id===b.user.id),'deleted accounts disappear');
  await prisma.user.update({where:{id:b.user.id},data:{deletionAt:null}});
  // Caps: per author and run, and per run.
  const spammer=await f.signup(),pub=await f.signup(),pr=await f.run(pub);
  await prisma.runComment.createMany({data:Array.from({length:MAX_COMMENTS_PER_USER_RUN},()=>({runId:pr.id,userId:spammer.user.id,body:'x'}))});
  error(await f.call(spammer,'post',`/api/runs/${pr.id}/comments`,{body:'one more'}),409,'COMMENT_LIMIT');
  assert.equal((await f.call(owner,'post',`/api/runs/${r.id}/comments`,{body:'owner reply'})).status,201,'the owner can reply on their own run');
 });

 test('SOCIAL-07 comment rate limit',async t=>{
  const f=await fixture(t,{commentWriteLimit:2}),owner=await f.signup(),a=await f.signup(),r=await f.run(owner);
  const p=()=>f.call(a,'post',`/api/runs/${r.id}/comments`,{body:'x'});
  assert.equal((await p()).status,201);assert.equal((await p()).status,201);error(await p(),429,'RATE_LIMITED');
 });

 test('SOCIAL-08 block: removes follows, kudos and comments, hides profiles, runs and search both ways; unblock is idempotent',async t=>{
  const f=await fixture(t),a=await f.signup({name:'Blocky Alpha'}),b=await f.signup({name:'Blocky Beta'}),c=await f.signup(),priv=await f.signup({visibility:'PRIVATE',name:'Blocky Hidden'});
  const ra=await f.run(a),rb=await f.run(b);await f.follow(a,b);await f.follow(b,a);
  await f.call(b,'put',`/api/runs/${ra.id}/kudos`);await f.call(b,'post',`/api/runs/${ra.id}/comments`,{body:'hello'});await f.call(a,'put',`/api/runs/${rb.id}/kudos`);
  error(await f.call(a,'put',`/api/users/${a.user.id}/block`),400,'INVALID_TARGET');error(await f.call(a,'put',`/api/users/${randomUUID()}/block`),404,'NOT_FOUND');
  error(await f.call(a,'put','/api/users/nope/block'),400,'INVALID_INPUT');
  for(let i=0;i<2;i++)assert.deepEqual((await f.call(a,'put',`/api/users/${b.user.id}/block`)).body,{blocked:true});
  assert.equal(await prisma.userBlock.count({where:{blockerId:a.user.id,blockedId:b.user.id}}),1);
  assert.equal(await prisma.follow.count({where:{OR:[{followerId:a.user.id,followeeId:b.user.id},{followerId:b.user.id,followeeId:a.user.id}]}}),0);
  assert.equal(await prisma.runKudos.count({where:{runId:{in:[ra.id,rb.id]}}}),0);assert.equal(await prisma.runComment.count({where:{runId:ra.id}}),0);
  for(const [x,y] of [[a,b],[b,a]]){
   error(await f.call(x,'get',`/api/users/${y.user.id}/profile`),404,'NOT_FOUND');
   error(await f.call(x,'put',`/api/users/${y.user.id}/follow`),404,'NOT_FOUND');
   assert.equal((await f.call(x,'get',`/api/community/search?q=Blocky%20${y===a?'Alpha':'Beta'}`)).body.users.length,0);
  }
  error(await f.call(b,'get',`/api/runs/${ra.id}/comments`),404,'NOT_FOUND');error(await f.call(a,'put',`/api/runs/${rb.id}/kudos`),404,'NOT_FOUND');
  assert.equal((await f.call(c,'get',`/api/users/${a.user.id}/profile`)).status,200,'third parties are unaffected');
  // Leaderboards mask the other side.
  await prisma.hexOwnership.create({data:{h3Index:BigInt('0x8b2a1000000')+BigInt(Math.floor(Math.random()*1e9))*4096n,ownerId:b.user.id,runId:rb.id,cooldownUntil:new Date(Date.now()+3600000)}});
  const board=await f.call(a,'get','/api/community/leaderboard?metric=hexes&limit=50');const row=board.body.entries.find(e=>e.rank!==undefined&&e.canOpen===false&&e.displayName==='Runner'&&e.value===1);
  assert.ok(row,'a blocked runner appears as an anonymous Runner on boards');assert.ok(!JSON.stringify(board.body).includes(b.user.id));
  // Blocked runners vanish from feeds.
  await f.follow(c,a);await f.follow(c,b);assert.equal((await f.call(c,'get','/api/community/feed')).body.runs.length,2);
  await f.call(c,'put',`/api/users/${b.user.id}/block`);assert.equal((await f.call(c,'get','/api/community/feed')).body.runs.length,1);
  // Block list: private runners are not named but can still be unblocked.
  await f.call(a,'put',`/api/users/${priv.user.id}/block`);
  const blocks=await f.call(a,'get','/api/me/blocks');assert.equal(blocks.status,200);assert.equal(blocks.body.blocks.length,2);
  assert.equal(blocks.body.blocks.find(x=>x.id===priv.user.id).displayName,'Runner');assert.equal(blocks.body.blocks.find(x=>x.id===b.user.id).displayName,b.user.displayName);
  const pageOne=await f.call(a,'get','/api/me/blocks?limit=1');assert.ok(pageOne.body.nextCursor);assert.equal((await f.call(a,'get',`/api/me/blocks?limit=1&cursor=${pageOne.body.nextCursor}`)).body.blocks.length,1);
  assert.equal((await f.call(b,'get','/api/me/blocks')).body.blocks.length,0,'the blocked runner is never told');
  for(let i=0;i<2;i++)assert.deepEqual((await f.call(a,'delete',`/api/users/${b.user.id}/block`)).body,{blocked:false});
  assert.equal((await f.call(a,'get',`/api/users/${b.user.id}/profile`)).status,200);
  assert.equal(await prisma.follow.count({where:{followerId:a.user.id,followeeId:b.user.id}}),0,'unblocking does not restore follows');
  error(await f.call(a,'get','/api/me/blocks?x=1'),400,'INVALID_INPUT');
 });

 test('SOCIAL-09 mutual blocks, block limit and rate limit',async t=>{
  const f=await fixture(t,{profileWriteLimit:3}),a=await f.signup(),b=await f.signup();
  assert.equal((await f.call(a,'put',`/api/users/${b.user.id}/block`)).status,200);assert.equal((await f.call(b,'put',`/api/users/${a.user.id}/block`)).status,200);
  assert.equal(await prisma.userBlock.count({where:{OR:[{blockerId:a.user.id},{blockerId:b.user.id}]}}),2);
  assert.equal((await f.call(a,'delete',`/api/users/${b.user.id}/block`)).status,200);
  assert.equal((await f.call(a,'get',`/api/users/${b.user.id}/profile`)).status,404,'b still blocks a');
  assert.equal((await f.call(a,'delete',`/api/users/${b.user.id}/block`)).status,200);
  error(await f.call(a,'delete',`/api/users/${b.user.id}/block`),429,'RATE_LIMITED');
  assert.equal((await f.call(b,'delete',`/api/users/${a.user.id}/block`)).status,200,'limits are per account');
 });

 test('SOCIAL-10 reports: runs, comments, users; validation, duplicates, visibility, note handling and caps',async t=>{
  const f=await fixture(t),owner=await f.signup(),a=await f.signup(),b=await f.signup(),r=await f.run(owner),hidden=await f.run(owner,{hidden:true});
  const cm=await f.call(b,'post',`/api/runs/${r.id}/comments`,{body:'rude'});
  const report=(u,body)=>f.call(u,'post','/api/reports',body);
  const base={targetType:'RUN',targetId:r.id,reason:'SPAM'};
  const first=await report(a,{...base,note:'  looks like spam  '});assert.equal(first.status,201,JSON.stringify(first.body));assert.deepEqual(first.body,{reported:true,created:true});
  const stored=await prisma.contentReport.findFirst({where:{reporterId:a.user.id,targetId:r.id}});assert.deepEqual([stored.status,stored.reason,stored.note,stored.targetType],['OPEN','SPAM','looks like spam','RUN']);
  const again=await report(a,{...base,reason:'OTHER'});assert.equal(again.status,200);assert.deepEqual(again.body,{reported:true,created:false});
  assert.equal(await prisma.contentReport.count({where:{reporterId:a.user.id,targetId:r.id}}),1,'duplicates are a no-op');
  assert.equal((await report(a,{targetType:'COMMENT',targetId:cm.body.comment.id,reason:'HARASSMENT'})).status,201);
  assert.equal((await report(a,{targetType:'USER',targetId:b.user.id,reason:'INAPPROPRIATE',note:null})).status,201);
  for(const bad of [{},{...base,reason:'NOPE'},{...base,targetType:'TEAM'},{...base,targetId:'nope'},{...base,note:'n'.repeat(301)},{...base,extra:1},{...base,reporterId:b.user.id},{...base,status:'REVIEWED'},{...base,note:5},{...base,note:'a\u0000'}])
   error(await report(a,bad),400,'INVALID_INPUT');
  error(await report(a,{...base,targetId:randomUUID()}),404,'NOT_FOUND');error(await report(a,{...base,targetId:hidden.id}),404,'NOT_FOUND');
  error(await report(a,{targetType:'COMMENT',targetId:randomUUID(),reason:'SPAM'}),404,'NOT_FOUND');error(await report(a,{targetType:'USER',targetId:randomUUID(),reason:'SPAM'}),404,'NOT_FOUND');
  error(await report(owner,base),400,'INVALID_TARGET');error(await report(a,{targetType:'USER',targetId:a.user.id,reason:'SPAM'}),400,'INVALID_TARGET');
  error(await report(b,{targetType:'COMMENT',targetId:cm.body.comment.id,reason:'SPAM'}),400,'INVALID_TARGET');
  assert.equal((await request(f.app).post('/api/reports').send(base)).status,401);
  // Visibility: PRIVATE owners' runs cannot be reported by strangers; someone who blocked the owner still can; someone the owner blocked cannot.
  const priv=await f.signup({visibility:'PRIVATE'}),pr=await f.run(priv);error(await report(a,{targetType:'RUN',targetId:pr.id,reason:'SPAM'}),404,'NOT_FOUND');
  const d=await f.signup();await f.call(d,'put',`/api/users/${owner.user.id}/block`);
  assert.equal((await report(d,{targetType:'RUN',targetId:r.id,reason:'CHEATING'})).status,201,'report after blocking still works');
  await f.call(owner,'put',`/api/users/${b.user.id}/block`);error(await report(b,{targetType:'RUN',targetId:r.id,reason:'SPAM'}),404,'NOT_FOUND');
  const c=await f.signup();
  // Open-report cap per reporter.
  await prisma.contentReport.createMany({data:Array.from({length:MAX_OPEN_REPORTS},()=>({reporterId:c.user.id,targetType:'USER',targetId:randomUUID(),reason:'SPAM'}))});
  error(await report(c,{targetType:'USER',targetId:owner.user.id,reason:'SPAM'}),429,'REPORT_LIMIT');
  await prisma.contentReport.deleteMany({where:{reporterId:c.user.id}});
 });

 test('SOCIAL-11 report rate limit',async t=>{
  const f=await fixture(t,{reportWriteLimit:2}),a=await f.signup(),b=await f.signup();
  const go=()=>f.call(a,'post','/api/reports',{targetType:'USER',targetId:b.user.id,reason:'SPAM'});
  assert.equal((await go()).status,201);assert.equal((await go()).status,200);error(await go(),429,'RATE_LIMITED');
 });

 test('SOCIAL-12 follow requests: PENDING for FOLLOWERS profiles, accept/decline, privacy of requesters, existing follows unaffected',async t=>{
  const f=await fixture(t),owner=await f.signup({visibility:'FOLLOWERS'}),pub=await f.signup(),a=await f.signup(),b=await f.signup({visibility:'PRIVATE'}),old=await f.signup(),r=await f.run(owner);
  // Existing follows (default ACCEPTED, as migrated) keep working; PUBLIC stays instant.
  await f.follow(old,owner);assert.equal((await f.call(old,'get',`/api/users/${owner.user.id}/profile`)).status,200);
  assert.deepEqual((await f.call(a,'put',`/api/users/${pub.user.id}/follow`)).body,{following:true,requested:false,status:'ACCEPTED'});
  const req1=await f.call(a,'put',`/api/users/${owner.user.id}/follow`);assert.deepEqual(req1.body,{following:false,requested:true,status:'PENDING'});
  assert.deepEqual((await f.call(a,'put',`/api/users/${owner.user.id}/follow`)).body,{following:false,requested:true,status:'PENDING'},'idempotent');
  assert.deepEqual(f.hookCalls.filter(c=>c.name==='followRequested'),[{name:'followRequested',followerId:a.user.id,followeeId:owner.user.id}]);
  assert.equal((await f.call(b,'put',`/api/users/${owner.user.id}/follow`)).status,200);
  // A pending request grants nothing.
  error(await f.call(a,'get',`/api/users/${owner.user.id}/profile`),404,'NOT_FOUND');error(await f.call(a,'put',`/api/runs/${r.id}/kudos`),404,'NOT_FOUND');
  assert.equal((await f.call(a,'get','/api/community/feed')).body.runs.filter(x=>x.id===r.id).length,0);
  assert.equal((await f.call(owner,'get','/api/me/followers')).body.count,1,'only the accepted follower counts');
  assert.equal((await f.call(a,'get','/api/me/following')).body.count,1,'pending requests are not "following"');
  const search=await f.call(a,'get',`/api/community/search?q=${encodeURIComponent(owner.user.displayName)}`);assert.deepEqual([search.body.users[0].following,search.body.users[0].requested],[false,true]);
  // The inbox: newest first, PRIVATE requesters are not named, only my own requests, paging works.
  const inbox=await f.call(owner,'get','/api/me/follow-requests');assert.equal(inbox.status,200);assert.equal(inbox.body.count,2);
  const row=inbox.body.requests.find(x=>x.displayName===a.user.displayName);assert.ok(row);assert.equal(row.id,a.user.id);
  const anon=inbox.body.requests.find(x=>x.displayName==='Runner');assert.ok(anon&&anon.id===null&&anon.canOpen===false);assert.equal(anon.requestId,b.user.id,'a PRIVATE requester can still be answered');assert.equal(row.requestId,a.user.id);assert.ok(!JSON.stringify(inbox.body).includes(b.user.displayName));
  const one=await f.call(owner,'get','/api/me/follow-requests?limit=1');assert.ok(one.body.nextCursor);assert.equal((await f.call(owner,'get',`/api/me/follow-requests?limit=1&cursor=${one.body.nextCursor}`)).body.requests.length,1);
  assert.equal((await f.call(a,'get','/api/me/follow-requests')).body.count,0,'requests are only visible to the profile owner');
  // Resolving: only the addressee; unknown or foreign ids are 404; accepted is idempotent; decline deletes so they can ask again.
  error(await f.call(pub,'post',`/api/me/follow-requests/${old.user.id}/accept`,{}),404,'NOT_FOUND');error(await f.call(a,'post',`/api/me/follow-requests/${owner.user.id}/accept`,{}),404,'NOT_FOUND');
  error(await f.call(owner,'post',`/api/me/follow-requests/${randomUUID()}/accept`,{}),404,'NOT_FOUND');error(await f.call(owner,'post','/api/me/follow-requests/nope/accept',{}),400,'INVALID_INPUT');
  error(await f.call(owner,'post',`/api/me/follow-requests/${a.user.id}/accept`,{x:1}),400,'INVALID_INPUT');
  assert.equal((await f.call(a,'get',`/api/users/${owner.user.id}/profile`)).status,404,'a stranger cannot accept on someone else behalf');
  assert.deepEqual((await f.call(owner,'post',`/api/me/follow-requests/${b.user.id}/decline`,{})).body,{status:'DECLINED'});
  assert.deepEqual((await f.call(owner,'post',`/api/me/follow-requests/${b.user.id}/decline`,{})).body,{status:'DECLINED'},'decline is idempotent');
  assert.equal(await prisma.follow.count({where:{followerId:b.user.id,followeeId:owner.user.id}}),0);
  // A stranger cannot answer for the owner: their decline matches no request addressed to them, so a's request survives.
  error(await f.call(pub,'post',`/api/me/follow-requests/${a.user.id}/decline`,{}),404,'NOT_FOUND');assert.deepEqual((await f.call(pub,'post',`/api/me/follow-requests/${old.user.id}/decline`,{})).body,{status:'DECLINED'});
  assert.equal(await prisma.follow.count({where:{followerId:a.user.id,followeeId:owner.user.id,status:'PENDING'}}),1,'a stranger decline changed nothing');
  error(await f.call(b,'post',`/api/me/follow-requests/${a.user.id}/accept`,{}),404,'NOT_FOUND');
  assert.equal(await prisma.follow.count({where:{followerId:a.user.id,followeeId:owner.user.id,status:'PENDING'}}),1,'a stranger accept changed nothing');
  assert.equal(f.hookCalls.filter(c=>c.name==='followAccepted').length,0,'decline never notifies');
  // The requester sees only follow state; a pending request opens nothing but a public profile.
  const pubProfile=await f.call(a,'get',`/api/users/${pub.user.id}/profile`);assert.deepEqual(pubProfile.body.viewer,{following:true,requested:false});
  assert.equal((await f.call(b,'put',`/api/users/${owner.user.id}/follow`)).body.status,'PENDING','after a decline they may ask again');
  for(let i=0;i<2;i++)assert.deepEqual((await f.call(owner,'post',`/api/me/follow-requests/${a.user.id}/accept`,{})).body,{status:'ACCEPTED'});
  assert.equal(f.hookCalls.filter(c=>c.name==='followAccepted').length,1);
  assert.equal((await f.call(a,'get',`/api/users/${owner.user.id}/profile`)).status,200);assert.equal((await f.call(a,'put',`/api/runs/${r.id}/kudos`)).status,200);
  assert.equal((await f.call(a,'get','/api/community/feed')).body.runs.filter(x=>x.id===r.id).length,1);
  error(await f.call(owner,'post',`/api/me/follow-requests/${a.user.id}/decline`,{}),404,'NOT_FOUND');assert.deepEqual((await f.call(a,'get',`/api/users/${owner.user.id}/profile`)).body.viewer,{following:true,requested:false});
  // Cancelling and unfollowing share DELETE; blocks beat requests; hidden accounts cannot be asked.
  assert.deepEqual((await f.call(b,'delete',`/api/users/${owner.user.id}/follow`)).body,{following:false,requested:false,status:null});
  await f.call(b,'put',`/api/users/${owner.user.id}/follow`);await f.call(owner,'put',`/api/users/${b.user.id}/block`);
  error(await f.call(owner,'post',`/api/me/follow-requests/${b.user.id}/accept`,{}),404,'NOT_FOUND');
  assert.equal(await prisma.follow.count({where:{followeeId:owner.user.id,status:'PENDING'}}),0);
  // PUBLIC -> FOLLOWERS leaves accepted followers alone; FOLLOWERS -> PRIVATE refuses new requests.
  await f.setVisibility(pub,'FOLLOWERS');assert.equal((await f.call(a,'get',`/api/users/${pub.user.id}/profile`)).status,200);
  await f.setVisibility(pub,'PRIVATE');error(await f.call(b,'put',`/api/users/${pub.user.id}/follow`),404,'NOT_FOUND');
  assert.equal((await f.call(owner,'get','/api/me/follow-requests?cursor=bad')).status,400);
 });

 test('SOCIAL-13 public follow notifies via hook once and a deleted requester disappears from the inbox',async t=>{
  const f=await fixture(t),owner=await f.signup({visibility:'FOLLOWERS'}),a=await f.signup(),pub=await f.signup();
  await f.call(a,'put',`/api/users/${pub.user.id}/follow`);
  assert.deepEqual(f.hookCalls.filter(c=>c.name==='followed'),[{name:'followed',followerId:a.user.id,followeeId:pub.user.id}]);
  await f.call(a,'put',`/api/users/${owner.user.id}/follow`);await prisma.user.update({where:{id:a.user.id},data:{deletionAt:new Date()}});
  assert.equal((await f.call(owner,'get','/api/me/follow-requests')).body.count,0);
  error(await f.call(owner,'post',`/api/me/follow-requests/${a.user.id}/accept`,{}),404,'NOT_FOUND');
 });

 test('SOCIAL-14 team activity hides run text and counters of runners the viewer may not see, and hidden/blocked runs',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup({visibility:'PRIVATE'}),c=await f.signup(),d=await f.signup();
  const team=await f.call(a,'post','/api/teams',{name:`Soc ${randomUUID().slice(0,8)}`,colorHex:'#1f5a46'});assert.equal(team.status,201);
  t.after(()=>prisma.team.deleteMany({where:{id:team.body.team.id}}));
  for(const u of [b,c,d])assert.equal((await f.call(u,'post','/api/teams/join',{inviteCode:team.body.team.inviteCode})).status,200);
  const rb=await f.run(b),rc=await f.run(c),rd=await f.run(d),mine=await f.run(a,{hidden:true});
  await prisma.run.update({where:{id:rb.id},data:{title:'Secret route'}});await prisma.run.update({where:{id:rc.id},data:{title:'Visible title'}});
  await f.call(a,'put',`/api/users/${d.user.id}/block`);
  const act=await f.call(a,'get','/api/teams/me/activity');assert.equal(act.status,200,JSON.stringify(act.body));
  const byId=Object.fromEntries(act.body.runs.map(x=>[x.id,x]));
  assert.equal(byId[rb.id].title,null);assert.equal(byId[rb.id].runner.displayName,'A runner');assert.ok(!JSON.stringify(act.body).includes('Secret route'));
  assert.equal(byId[rc.id].title,'Visible title');assert.ok(byId[mine.id],'my own hidden run stays visible to me');assert.ok(!byId[rd.id],'blocked runners are absent');
  const asC=await f.call(c,'get','/api/teams/me/activity');assert.ok(!asC.body.runs.some(x=>x.id===mine.id),'hidden runs are not shown to teammates');
 });

 test('SOCIAL-15 data export contains the account own social data without other runners names or text',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),c=await f.signup({visibility:'FOLLOWERS'}),ra=await f.run(a),rb=await f.run(b);
  await f.call(a,'patch',`/api/runs/${ra.id}`,{title:'My long run',description:'Hot day',perceivedEffort:8,hiddenFromFeed:false,gearId:null});
  await f.call(a,'put',`/api/runs/${rb.id}/kudos`);await f.call(a,'post',`/api/runs/${rb.id}/comments`,{body:'Great job b'});
  await f.call(b,'post',`/api/runs/${ra.id}/comments`,{body:'secret words from b'});await f.call(b,'put',`/api/runs/${ra.id}/kudos`);
  await f.call(a,'put',`/api/users/${c.user.id}/follow`);await f.call(a,'post','/api/reports',{targetType:'RUN',targetId:rb.id,reason:'OTHER',note:'my note'});
  const blocked=await f.signup();await f.call(a,'put',`/api/users/${blocked.user.id}/block`);
  const started=await f.call(a,'post','/api/me/export',{});assert.equal(started.status,202);await f.app.locals.profileJobs.drain();
  const out=await f.call(a,'get',`/api/me/export/${started.body.export.id}`);assert.equal(out.status,200);
  const mine=out.body.runs.find(x=>x.id===ra.id);assert.deepEqual([mine.title,mine.description,mine.perceivedEffort,mine.hiddenFromFeed,mine.kudosReceived],['My long run','Hot day',8,false,1]);
  const s=out.body.social;assert.deepEqual(s.kudosGiven.map(x=>x.runId),[rb.id]);assert.deepEqual(s.commentsWritten.map(x=>[x.runId,x.body,x.removed]),[[rb.id,'Great job b',false]]);
  assert.equal(s.commentsOnMyRuns,1);assert.deepEqual(s.blockedRunners.map(x=>x.userId),[blocked.user.id]);
  assert.deepEqual(s.following.map(x=>[x.userId,x.status]),[[c.user.id,'PENDING']]);assert.deepEqual(s.followers,{accepted:0,pendingRequests:0});
  assert.deepEqual(s.reportsFiled.map(x=>[x.targetType,x.targetId,x.reason,x.note,x.status]),[['RUN',rb.id,'OTHER','my note','OPEN']]);
  const text=JSON.stringify(out.body);assert.ok(!text.includes('secret words from b'),'other runners comment text is not exported');assert.ok(!text.includes(b.user.displayName));
 });

 test('SOCIAL-16 account deletion erases kudos, comments, blocks, follows, requests and reports; reports filed keep no note',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),c=await f.signup(),ra=await f.run(a),rb=await f.run(b);
  const ca=await f.call(a,'post',`/api/runs/${rb.id}/comments`,{body:'from a'}),cb=await f.call(b,'post',`/api/runs/${ra.id}/comments`,{body:'from b'});
  await f.call(a,'put',`/api/runs/${rb.id}/kudos`);await f.call(b,'put',`/api/runs/${ra.id}/kudos`);
  await f.call(a,'put',`/api/users/${c.user.id}/block`);await f.call(c,'put',`/api/users/${a.user.id}/block`);
  await f.follow(b,a);await f.follow(a,b,'PENDING');
  await f.call(b,'post','/api/reports',{targetType:'USER',targetId:a.user.id,reason:'SPAM',note:'about a'});
  await f.call(b,'post','/api/reports',{targetType:'COMMENT',targetId:cb.body.comment.id,reason:'SPAM'});
  await f.call(c,'post','/api/reports',{targetType:'RUN',targetId:ra.id,reason:'SPAM'});
  await f.call(a,'post','/api/reports',{targetType:'COMMENT',targetId:cb.body.comment.id,reason:'OTHER',note:'a wrote this; mail a@example.test'});
  await f.call(a,'post','/api/reports',{targetType:'USER',targetId:c.user.id,reason:'OTHER',note:'private words'});
  const del=await f.call(a,'delete','/api/me',{confirmation:'DELETE',password});assert.equal(del.status,204,JSON.stringify(del.body));
  const gone={OR:[{userId:a.user.id}]};
  assert.equal(await prisma.runKudos.count({where:{OR:[{userId:a.user.id},{runId:ra.id}]}}),0);assert.equal(await prisma.runComment.count({where:{OR:[{userId:a.user.id},{runId:ra.id}]}}),0);
  assert.equal(await prisma.userBlock.count({where:{OR:[{blockerId:a.user.id},{blockedId:a.user.id}]}}),0);
  assert.equal(await prisma.follow.count({where:{OR:[{followerId:a.user.id},{followeeId:a.user.id}]}}),0);
  const left=await prisma.contentReport.findMany({where:{OR:[{targetId:{in:[a.user.id,ra.id,cb.body.comment.id]}},{reporterId:null},{targetId:c.user.id}]}});
  assert.ok(!left.some(x=>x.targetId===a.user.id||x.targetId===ra.id||x.targetId===cb.body.comment.id),'reports about the deleted account, its runs and its comments are erased');
  const filed=left.find(x=>x.targetId===c.user.id);assert.equal(filed.reporterId,null);assert.equal(filed.note,null,'free text from the deleted reporter is erased');
  assert.equal((await f.call(b,'get',`/api/runs/${rb.id}/comments`)).body.comments.length,0,'comments written by the deleted account are gone');
  assert.equal(await prisma.run.count({where:{id:rb.id}}),1,'other runners data is untouched');void gone;void ca;
  await prisma.contentReport.deleteMany({where:{reporterId:null}});
 });
};
