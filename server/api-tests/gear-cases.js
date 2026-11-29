'use strict';
// Step 04: gear — CRUD, derived mileage, assignment, default gear, retire notification, export, deletion.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const {createApp}=require('../src/app');

module.exports=({prisma,config})=>{
 const password='GearClimb!Trail2026';
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);};
 const ZERO='00000000-0000-4000-8000-000000000000';
 async function fixture(t,overrides={}){
  const accounts=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/gear-test-'));
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,
    runWriteLimit:10000,...overrides};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{}});
  t.after(async()=>{await app.locals.profileJobs.drain();await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({verified=false}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:`Gr ${randomUUID().slice(0,12)}`,password});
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
 
  const gear=(a,body)=>call(a,'post','/api/me/gear',body);
  return {app,call,signup,validRun,gear};
 }
 const SHOE={name:'Pegasus 41',brand:'Nike',startDistanceM:50000,retireAtM:100000};
 test('GEAR-01 create and list: strict validation, derived mileage, auth required',async t=>{
  const f=await fixture(t),a=await f.signup();
  const r=await f.gear(a,SHOE);assert.equal(r.status,201,JSON.stringify(r.body));
  const g=r.body.gear;assert.deepEqual([g.name,g.brand,g.distanceM,g.runCount,g.progress,g.limitReached,g.retiredAt],['Pegasus 41','Nike',50000,0,0.5,false,null]);
  assert.equal((await f.gear(a,{name:'  Plain   shoe '})).body.gear.name,'Plain shoe');
  for(const bad of [{...SHOE,bogus:1},{name:''},{name:' '},{name:'x'.repeat(61)},{...SHOE,brand:'x'.repeat(41)},{...SHOE,kind:'BIKE'},{...SHOE,startDistanceM:-1},{...SHOE,startDistanceM:1.5},{...SHOE,retireAtM:0},{...SHOE,retireAtM:'9'},{name:'a\nb'},{}])
   error(await f.gear(a,bad),400,'INVALID_INPUT');
  const list=await f.call(a,'get','/api/me/gear');assert.equal(list.status,200);assert.equal(list.body.gear.length,2);
  error(await f.call(a,'get','/api/me/gear?x=1'),400,'INVALID_INPUT');
  assert.equal((await request(f.app).get('/api/me/gear')).status,401);assert.equal((await request(f.app).post('/api/me/gear').send(SHOE)).status,401);
 });
 test('GEAR-02 mileage counts only this gear\'s VALID, undeleted runs; assignment is own runs and own gear only',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const g=(await f.gear(a,SHOE)).body.gear,gb=(await f.gear(b,{name:'B shoe'})).body.gear;
  const r1=await f.validRun(a,{distanceM:5000}),r2=await f.validRun(a,{distanceM:3000,status:'FLAGGED'}),r3=await f.validRun(a,{distanceM:2000}),rb=await f.validRun(b,{distanceM:9000});
  for(const r of [r1,r2,r3]){const x=await f.call(a,'patch',`/api/runs/${r.id}`,{gearId:g.id});assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(x.body.run.gearId,g.id);}
  let got=(await f.call(a,'get','/api/me/gear')).body.gear.find(x=>x.id===g.id);assert.deepEqual([got.distanceM,got.runCount],[57000,2]);
  await prisma.run.update({where:{id:r3.id},data:{deletedAt:new Date()}});
  got=(await f.call(a,'get','/api/me/gear')).body.gear.find(x=>x.id===g.id);assert.equal(got.distanceM,55000);
  error(await f.call(a,'patch',`/api/runs/${r1.id}`,{gearId:gb.id}),404,'NOT_FOUND');
  error(await f.call(a,'patch',`/api/runs/${rb.id}`,{gearId:g.id}),404,'NOT_FOUND');
  error(await f.call(b,'patch',`/api/runs/${r1.id}`,{gearId:gb.id}),404,'NOT_FOUND');
  error(await f.call(a,'patch',`/api/runs/${r1.id}`,{gearId:'nope'}),400,'INVALID_INPUT');
  assert.equal((await prisma.run.findUnique({where:{id:rb.id}})).gearId,null);
  assert.equal((await f.call(a,'patch',`/api/runs/${r1.id}`,{gearId:null})).body.run.gearId,null);
  const detail=await f.call(a,'get',`/api/runs/${r2.id}`);assert.equal(detail.body.run.gearId,g.id);
  assert.equal((await f.call(a,'get','/api/runs')).body.runs.find(x=>x.id===r2.id).gearId,g.id);
 });
 test('GEAR-03 update, retire, restore, delete: own gear only, runs keep their data',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const g=(await f.gear(a,SHOE)).body.gear,run=await f.validRun(a,{distanceM:4000});
  await f.call(a,'patch',`/api/runs/${run.id}`,{gearId:g.id});
  const u=await f.call(a,'patch',`/api/me/gear/${g.id}`,{name:'Renamed',retireAtM:null,brand:''});assert.equal(u.status,200,JSON.stringify(u.body));
  assert.deepEqual([u.body.gear.name,u.body.gear.retireAtM,u.body.gear.brand,u.body.gear.progress],['Renamed',null,null,null]);
  for(const bad of [{},{bogus:1},{name:''},{retireAtM:-5}])error(await f.call(a,'patch',`/api/me/gear/${g.id}`,bad),400,'INVALID_INPUT');
  error(await f.call(b,'patch',`/api/me/gear/${g.id}`,{name:'Hijack'}),404,'NOT_FOUND');
  error(await f.call(b,'post',`/api/me/gear/${g.id}/retire`),404,'NOT_FOUND');
  error(await f.call(b,'delete',`/api/me/gear/${g.id}`),404,'NOT_FOUND');
  error(await f.call(a,'patch','/api/me/gear/not-a-uuid',{name:'x'}),400,'INVALID_INPUT');
  for(let i=0;i<2;i++){const r=await f.call(a,'post',`/api/me/gear/${g.id}/retire`);assert.equal(r.status,200);assert.ok(r.body.gear.retiredAt);}
  assert.equal((await f.call(a,'get','/api/me/gear?retired=false')).body.gear.length,0);assert.equal((await f.call(a,'get','/api/me/gear?retired=true')).body.gear.length,1);
  const run2=await f.validRun(a,{distanceM:1000});error(await f.call(a,'patch',`/api/runs/${run2.id}`,{gearId:g.id}),409,'GEAR_RETIRED');
  assert.equal((await f.call(a,'post',`/api/me/gear/${g.id}/restore`)).body.gear.retiredAt,null);
  error(await f.call(a,'post',`/api/me/gear/${g.id}/retire`,{x:1}),400,'INVALID_INPUT');
  assert.equal((await f.call(a,'delete',`/api/me/gear/${g.id}`)).status,204);
  assert.equal((await f.call(a,'get','/api/me/gear')).body.gear.length,0);
  const kept=await prisma.run.findUnique({where:{id:run.id}});assert.deepEqual([kept.gearId,kept.distanceM,kept.status],[null,4000,'VALID']);
  error(await f.call(a,'delete',`/api/me/gear/${g.id}`),404,'NOT_FOUND');
  assert.equal((await request(f.app).delete(`/api/me/gear/${g.id}`)).status,401);
 });
 test('GEAR-04 default gear: latest tagged run wins, newest active otherwise, retired is skipped',async t=>{
  const f=await fixture(t),a=await f.signup();
  const {defaultGearId}=require('../src/gear/service');
  const def=()=>prisma.$transaction(tx=>defaultGearId(tx,a.user.id));
  assert.equal(await def(),null);
  const g1=(await f.gear(a,{name:'One'})).body.gear;assert.equal(await def(),g1.id);
  const g2=(await f.gear(a,{name:'Two'})).body.gear;assert.equal(await def(),g2.id,'newest active gear');
  const run=await f.validRun(a,{distanceM:1000,daysAgo:1});await f.call(a,'patch',`/api/runs/${run.id}`,{gearId:g1.id});
  assert.equal(await def(),g1.id,'gear of the latest tagged run');
  assert.equal((await f.call(a,'get','/api/me/gear')).body.gear.filter(x=>x.isDefault).map(x=>x.id).join(),g1.id);
  await f.call(a,'post',`/api/me/gear/${g1.id}/retire`);assert.equal(await def(),g2.id,'retired gear is skipped');
 });
 test('GEAR-05 retire limit notifies once, honors preferences, never names the runner',async t=>{
  const f=await fixture(t),a=await f.signup();
  const {checkGearLimit}=require('../src/gear/service');
  const count=()=>prisma.notification.count({where:{userId:a.user.id,type:'GOAL',body:{contains:'§gear:'}}});
  const g=(await f.gear(a,{name:'Racer',retireAtM:5000})).body.gear;
  const r1=await f.validRun(a,{distanceM:3000});await f.call(a,'patch',`/api/runs/${r1.id}`,{gearId:g.id});assert.equal(await count(),0);
  const r2=await f.validRun(a,{distanceM:2500});await f.call(a,'patch',`/api/runs/${r2.id}`,{gearId:g.id});assert.equal(await count(),1);
  await prisma.$transaction(tx=>checkGearLimit(tx,a.user.id,g.id));assert.equal(await count(),1,'once per gear');
  const n=(await f.call(a,'get','/api/me/notifications')).body;const list=n.notifications||n.items||[];const item=list.find(x=>x.target?.kind==='gear');
  assert.ok(item,JSON.stringify(n).slice(0,300));assert.ok(!item.body.includes('§'));assert.ok(!JSON.stringify(item).includes(a.user.displayName));
  await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:'PRIVATE'},update:{profileVisibility:'PRIVATE'}});
  await prisma.notificationPreference.upsert({where:{userId:a.user.id},create:{userId:a.user.id,goal:false},update:{goal:false}});
  const g2=(await f.gear(a,{name:'Muted',retireAtM:1000})).body.gear;const r3=await f.validRun(a,{distanceM:2000});
  await f.call(a,'patch',`/api/runs/${r3.id}`,{gearId:g2.id});assert.equal(await count(),1,'goal preference off sends nothing');
  await prisma.notificationPreference.update({where:{userId:a.user.id},data:{goal:true}});
  const g3=(await f.gear(a,{name:'Retired',retireAtM:1000})).body.gear;await f.call(a,'post',`/api/me/gear/${g3.id}/retire`);
  await prisma.$transaction(tx=>checkGearLimit(tx,a.user.id,g3.id));assert.equal(await count(),1,'retired gear sends nothing');
 });
 test('GEAR-06 write rate limit is per account; 50 item cap',async t=>{
  const f=await fixture(t,{gearWriteLimit:2}),a=await f.signup(),b=await f.signup();
  assert.equal((await f.gear(a,{name:'1'})).status,201);assert.equal((await f.gear(a,{name:'2'})).status,201);
  error(await f.gear(a,{name:'3'}),429,'RATE_LIMITED');
  assert.equal((await f.gear(b,{name:'1'})).status,201);assert.equal((await f.call(a,'get','/api/me/gear')).status,200);
  const f2=await fixture(t),c=await f2.signup();await prisma.gear.createMany({data:Array.from({length:50},(_,i)=>({userId:c.user.id,name:`s${i}`}))});
  error(await f2.gear(c,{name:'one more'}),409,'GEAR_LIMIT');
 });
 test('GEAR-07 export lists only own gear; deletion erases gear and other users are untouched',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const g=(await f.gear(a,SHOE)).body.gear;await f.gear(b,{name:'SECRETB'});
  const run=await f.validRun(a,{distanceM:4000});await f.call(a,'patch',`/api/runs/${run.id}`,{gearId:g.id});
  const started=await f.call(a,'post','/api/me/export',{});assert.equal(started.status,202);await f.app.locals.profileJobs.drain();
  const out=await f.call(a,'get',`/api/me/export/${started.body.export.id}`);assert.equal(out.status,200);
  assert.deepEqual(out.body.gear.map(x=>[x.name,x.distanceM,x.runCount,x.retireAtM]),[['Pegasus 41',54000,1,100000]]);
  assert.ok(!JSON.stringify(out.body).includes('SECRETB'));
  const del=await f.call(b,'delete','/api/me',{confirmation:'DELETE',password});assert.equal(del.status,204,JSON.stringify(del.body));
  assert.equal(await prisma.gear.count({where:{userId:b.user.id}}),0);assert.equal(await prisma.gear.count({where:{userId:a.user.id}}),1);
  assert.ok([401,403].includes((await f.call(b,'get','/api/me/gear')).status));
  const del2=await f.call(a,'delete','/api/me',{confirmation:'DELETE',password});assert.equal(del2.status,204);
  assert.equal(await prisma.gear.count({where:{userId:a.user.id}}),0);
 });
};
