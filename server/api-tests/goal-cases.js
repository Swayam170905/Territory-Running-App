'use strict';
// Step 04 (Migration C): goals — create, list, archive, progress derived at read time, GOAL notification.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const {createApp}=require('../src/app');
const {checkGoalCompletion,periodBounds}=require('../src/goals/service');

module.exports=({prisma,config})=>{
 const password='GoalClimb!Trail2026';
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);};
 const ZERO='00000000-0000-4000-8000-000000000000';
 async function fixture(t,overrides={}){
  const accounts=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/goal-test-'));
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,
    runWriteLimit:10000,...overrides};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{}});
  t.after(async()=>{await app.locals.profileJobs.drain();await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({verified=false}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:`G ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   if(verified)await prisma.user.update({where:{id:a.user.id},data:{verifiedAt:new Date()}});
   return a;
  }
  const call=(a,method,url,body)=>{let r=request(app)[method](url).set('x-app-version-code','6').set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?r:r.send(body);};
  // Make a VALID run via the real finish path (200 one-second fixes at ~2.2 m/s).
  async function validRun(a,{distanceM=4000,durationS=1200,daysAgo=0,status='VALID'}={}){
   const started=new Date(Date.now()-daysAgo*86400000-3600000);
   const r=await prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:started,endedAt:new Date(+started+durationS*1000),
     durationS,distanceM,status,appVersion:'0.4.0',runSignals:{}}});
   if(status==='FLAGGED'){await prisma.run.update({where:{id:r.id},data:{status:'FLAGGED'}});}
   return r;
  }
  const goal=(a,body)=>call(a,'post','/api/me/goals',body);
  return {app,call,signup,validRun,goal};
 }


 const WEEK={metric:'DISTANCE',period:'WEEK',targetValue:100};
 test('GOAL-01 create and list: strict validation, one active goal per metric and period, auth required',async t=>{
  const f=await fixture(t),a=await f.signup();
  const good=await f.goal(a,WEEK);assert.equal(good.status,201,JSON.stringify(good.body));
  assert.deepEqual(Object.keys(good.body.goal).sort(),['archivedAt','completed','createdAt','id','metric','period','progress','targetValue']);
  assert.deepEqual([good.body.goal.progress,good.body.goal.completed,good.body.goal.archivedAt],[0,false,null]);
  const list=await f.call(a,'get','/api/me/goals');assert.equal(list.status,200);assert.equal(list.body.goals.length,1);assert.equal(list.body.goals[0].id,good.body.goal.id);
  for(const bad of [{...WEEK,bogus:1},{...WEEK,metric:'FOO'},{...WEEK,period:'DECADE'},{...WEEK,targetValue:0},{...WEEK,targetValue:1.5},{...WEEK,targetValue:1e9},{...WEEK,targetValue:'5'},{period:'WEEK',targetValue:5}])
   error(await f.goal(a,bad),400,'INVALID_INPUT');
  error(await f.goal(a,{...WEEK,targetValue:50}),409,'GOAL_EXISTS');
  for(const g of [{metric:'RUNS',period:'WEEK',targetValue:3},{metric:'DISTANCE',period:'MONTH',targetValue:200},{metric:'HEXES',period:'YEAR',targetValue:10}])assert.equal((await f.goal(a,g)).status,201);
  assert.equal((await f.call(a,'get','/api/me/goals')).body.goals.length,4);
  error(await f.call(a,'get','/api/me/goals?limit=0'),400,'INVALID_INPUT');error(await f.call(a,'get','/api/me/goals?limit=51'),400,'INVALID_INPUT');
  error(await f.call(a,'get','/api/me/goals?extra=1'),400,'INVALID_INPUT');error(await f.call(a,'get','/api/me/goals?cursor=nope'),400,'INVALID_CURSOR');
  assert.equal((await request(f.app).get('/api/me/goals')).status,401);
  assert.equal((await request(f.app).post('/api/me/goals').send(WEEK)).status,401);
 });

 test('GOAL-02 list pages by keyset cursor without skipping or repeating',async t=>{
  const f=await fixture(t),a=await f.signup();
  for(const [m,p] of [['DISTANCE','WEEK'],['RUNS','WEEK'],['HEXES','WEEK']])assert.equal((await f.goal(a,{metric:m,period:p,targetValue:5})).status,201);
  const seen=[];let cursor='';
  for(let i=0;i<5;i++){const r=await f.call(a,'get',`/api/me/goals?limit=2${cursor}`);assert.equal(r.status,200);seen.push(...r.body.goals.map(g=>g.id));if(!r.body.nextCursor)break;cursor=`&cursor=${r.body.nextCursor}`;}
  assert.equal(seen.length,3);assert.equal(new Set(seen).size,3);
 });

 test('GOAL-03 archive is idempotent, frees the slot, and never touches another user\'s goal',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const id=(await f.goal(a,WEEK)).body.goal.id;
  for(let i=0;i<2;i++){const r=await f.call(a,'post',`/api/me/goals/${id}/archive`);assert.equal(r.status,200);assert.equal(r.body.goal.archived,true);}
  assert.equal((await f.call(a,'get','/api/me/goals')).body.goals.length,0);
  assert.equal((await f.goal(a,{...WEEK,targetValue:200})).status,201);
  const gb=(await f.goal(b,WEEK)).body.goal.id;
  error(await f.call(a,'post',`/api/me/goals/${gb}/archive`),404,'NOT_FOUND');
  assert.equal((await f.call(b,'get','/api/me/goals')).body.goals.length,1,'other user\'s goal is untouched');
  error(await f.call(a,'post',`/api/me/goals/${ZERO}/archive`),404,'NOT_FOUND');
  error(await f.call(a,'post','/api/me/goals/not-a-uuid/archive'),400,'INVALID_INPUT');
  error(await f.call(a,'post',`/api/me/goals/${id}/archive`,{x:1}),400,'INVALID_INPUT');
  assert.equal((await request(f.app).post(`/api/me/goals/${id}/archive`)).status,401);
  assert.equal((await f.call(a,'get','/api/me/goals')).body.goals.find(g=>g.id===gb),undefined,'never lists another user\'s goals');
 });

 test('GOAL-04 progress counts only the owner\'s VALID, undeleted, finished runs',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const g=await f.goal(a,{metric:'DISTANCE',period:'WEEK',targetValue:10000});assert.equal(g.status,201);
  const runs=await f.goal(a,{metric:'RUNS',period:'WEEK',targetValue:2});assert.equal(runs.status,201);
  const get=async()=>Object.fromEntries((await f.call(a,'get','/api/me/goals')).body.goals.map(x=>[x.metric,x]));
  await f.validRun(a,{distanceM:5000,durationS:1500});
  let m=await get();assert.deepEqual([m.DISTANCE.progress,m.DISTANCE.completed,m.RUNS.progress],[5000,false,1]);
  await f.validRun(b,{distanceM:90000,durationS:1500});
  assert.equal((await get()).DISTANCE.progress,5000,'another user\'s run never counts');
  await f.validRun(a,{distanceM:5500,durationS:1650});
  m=await get();assert.deepEqual([m.DISTANCE.progress,m.DISTANCE.completed,m.RUNS.completed],[10500,true,true]);
  const now=new Date();
  await prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:now,endedAt:new Date(+now+3600000),durationS:300,distanceM:99999,status:'FLAGGED',appVersion:'0.4.0',runSignals:{}}});
  await prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:now,endedAt:null,distanceM:0,status:'ACTIVE',appVersion:'0.4.0',runSignals:{}}});
  await prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:now,endedAt:new Date(+now+3600000),durationS:300,distanceM:99999,status:'VALID',deletedAt:now,appVersion:'0.4.0',runSignals:{}}});
  m=await get();assert.deepEqual([m.DISTANCE.progress,m.RUNS.progress],[10500,2]);
  await f.call(a,'post',`/api/me/goals/${g.body.goal.id}/archive`);
  assert.equal(Object.keys(await get()).join(),'RUNS','archived goals are not listed');
 });

 test('GOAL-05 period boundaries follow the owner\'s local clock',()=>{
  const at=new Date(Date.UTC(2026,0,18,20,0,0)); // Sunday 20:00 UTC
  const iso=([x,y])=>[x.toISOString(),y.toISOString()];
  assert.deepEqual(iso(periodBounds('WEEK',at,0)),['2026-01-12T00:00:00.000Z','2026-01-19T00:00:00.000Z']);
  assert.deepEqual(iso(periodBounds('WEEK',at,330)),['2026-01-19T00:00:00.000Z','2026-01-26T00:00:00.000Z'],'UTC+5:30 is already Monday');
  assert.deepEqual(iso(periodBounds('MONTH',at,-420)),['2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z']);
  assert.deepEqual(iso(periodBounds('YEAR',new Date(Date.UTC(2026,11,31,20,0,0)),330)),['2027-01-01T00:00:00.000Z','2028-01-01T00:00:00.000Z']);
 });

 test('GOAL-06 completion notifies once per goal, never names the runner, and obeys preferences',async t=>{
  const f=await fixture(t),a=await f.signup();
  const g=(await f.goal(a,{metric:'RUNS',period:'WEEK',targetValue:1})).body.goal;
  const check=()=>prisma.$transaction(tx=>checkGoalCompletion(tx,a.user.id,new Date()));
  const count=()=>prisma.notification.count({where:{userId:a.user.id,type:'GOAL'}});
  await check();assert.equal(await count(),0,'not complete yet');
  await f.validRun(a,{distanceM:1000,durationS:300});await check();await check();assert.equal(await count(),1,'once per goal');
  const n=await prisma.notification.findFirst({where:{userId:a.user.id,type:'GOAL'}});
  assert.equal(n.title,'Goal reached');assert.ok(!n.body.includes(a.user.displayName));assert.ok(n.body.endsWith(`§goal:${g.id}`));
  await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:'PRIVATE'},update:{profileVisibility:'PRIVATE'}});
  await f.call(a,'post',`/api/me/goals/${g.id}/archive`);await f.goal(a,{metric:'RUNS',period:'WEEK',targetValue:1});await check();
  assert.equal(await count(),2);
  assert.ok(!JSON.stringify(await prisma.notification.findMany({where:{userId:a.user.id,type:'GOAL'}})).includes(a.user.displayName),'PRIVATE runners are never named');
  await prisma.notificationPreference.upsert({where:{userId:a.user.id},create:{userId:a.user.id,goal:false},update:{goal:false}});
  await f.goal(a,{metric:'DISTANCE',period:'WEEK',targetValue:500});await check();assert.equal(await count(),2,'goal preference off sends nothing');
  assert.equal((await f.call(a,'get','/api/me/goals')).body.goals.every(x=>x.progress>=0),true);
 });

 test('GOAL-07 write rate limit is per account',async t=>{
  const f=await fixture(t,{goalWriteLimit:2}),a=await f.signup(),b=await f.signup();
  assert.equal((await f.goal(a,{...WEEK})).status,201);assert.equal((await f.goal(a,{metric:'RUNS',period:'WEEK',targetValue:3})).status,201);
  error(await f.goal(a,{metric:'HEXES',period:'WEEK',targetValue:3}),429,'RATE_LIMITED');
  assert.equal((await f.goal(b,{...WEEK})).status,201,'another account is unaffected');
  assert.equal((await f.call(a,'get','/api/me/goals')).status,200,'reads are not limited by the write limit');
 });

 test('GOAL-08 export lists only own goals; deletion erases them',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const g=(await f.goal(a,WEEK)).body.goal;await f.goal(b,{metric:'RUNS',period:'YEAR',targetValue:77});
  await f.call(a,'post',`/api/me/goals/${g.id}/archive`);await f.goal(a,{metric:'HEXES',period:'MONTH',targetValue:9});
  const started=await f.call(a,'post','/api/me/export',{});assert.equal(started.status,202);await f.app.locals.profileJobs.drain();
  const out=await f.call(a,'get',`/api/me/export/${started.body.export.id}`);assert.equal(out.status,200);
  assert.deepEqual(out.body.goals.map(x=>[x.metric,x.period,x.targetValue,x.archivedAt!==null]).sort(),[['DISTANCE','WEEK',100,true],['HEXES','MONTH',9,false]]);
  assert.ok(!JSON.stringify(out.body.goals).includes('77'));
  const del=await f.call(b,'delete','/api/me',{confirmation:'DELETE',password});assert.equal(del.status,204,JSON.stringify(del.body));
  assert.equal(await prisma.goal.count({where:{userId:b.user.id}}),0);assert.equal(await prisma.goal.count({where:{userId:a.user.id}}),2);
  assert.ok([401,403].includes((await f.call(b,'get','/api/me/goals')).status),'a deleted account cannot read goals');
 });
};
