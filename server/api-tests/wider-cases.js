'use strict';
// P1 wider-gap features: live overtake pings, out-and-back counting, season end, team territory,
// route planner and run pace targets. Real runs go through start -> points -> finish so the claim path is real.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,generateKeyPairSync}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const h3=require('h3-js');
const {createApp}=require('../src/app');
const {setPushScheduler}=require('../src/notifications/dispatch');
const {createPushService}=require('../src/notifications/push');
const {LIVE_TITLE}=require('../src/notifications/live-loss');
const {closeSeason}=require('../src/seasons/service');
const {routeCells}=require('../src/territory/cells');

module.exports=({prisma,config})=>{
 const password='Wider!MountainTrail2026';
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);assert.deepEqual(Object.keys(r.body),['error']);};
 async function fixture(t,overrides={}){
  const accounts=[],cleanup=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/wider-test-'));
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,runWriteLimit:10000,featureReadLimit:10000,routePlanLimit:10000,requireVerifiedEmailForRuns:false,...overrides};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{}});
  const scheduled=[];setPushScheduler(id=>scheduled.push(id));
  t.after(async()=>{setPushScheduler(null);await app.locals.profileJobs.drain();for(const fn of cleanup.reverse())await fn().catch(()=>{});
   await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({visibility='PUBLIC',leaderboards=true}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:`Wide ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   for(const type of ['LOCATION','TERMS','PRIVACY'])await prisma.userConsent.create({data:{userId:a.user.id,type,version:settings.consentVersions[type],accepted:true,createdAt:new Date(Date.now()-3600000)}});
   await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:visibility,appearOnLeaderboards:leaderboards},update:{profileVisibility:visibility,appearOnLeaderboards:leaderboards}});
   return a;
  }
  const call=(a,method,url,body)=>{let req=request(app)[method](url).set('x-app-version-code','6');if(a)req=req.set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?req:req.send(body);};
  const body=(a,extra={})=>({clientRunId:randomUUID(),startedAt:new Date(Date.now()-240000).toISOString(),device:{installId:a.installId,androidIdHash:'a'.repeat(64),versionCode:6,appVersion:'0.4.0',signingCertificateSha256:'b'.repeat(64),model:'Public fixture',androidVersion:'16',timeZone:'Asia/Kolkata',mockAppSelected:null,emulator:false,debugger:true},...extra});
  async function start(a,input=body(a)){const res=await call(a,'post','/api/runs',input);assert.equal(res.status,201,JSON.stringify(res.body));return res.body.run;}
  const point=(r,seq,o={})=>({seq,lat:0,lng:0,recordedAt:new Date(+new Date(r.startedAt)+seq*1000).toISOString(),accuracyM:5,speedMps:null,altitudeM:10,bearingDeg:0,provider:'gps',isMock:false,elapsedMs:seq*1000,deviceTimestamp:new Date(+new Date(r.startedAt)+seq*1000).toISOString(),...o});
  // 200 one-second fixes heading north at about 2.2 m/s; outAndBack turns round at the halfway point.
  const walk=(r,{lat,lng},{outAndBack=false}={})=>Array.from({length:200},(_,seq)=>point(r,seq,{lat:lat+(outAndBack&&seq>=100?199-seq:seq)*.00002,lng}));
  async function record(a,route,options){
   const r=await start(a),points=walk(r,route,options);
   for(let i=0;i<points.length;i+=100)assert.equal((await call(a,'post',`/api/runs/${r.id}/points`,{batchKey:`${r.id}:${i}`,points:points.slice(i,i+100),batteryLevel:80,stepDelta:null})).status,200);
   const done=await call(a,'post',`/api/runs/${r.id}/finish`,{endedAt:new Date(+new Date(r.startedAt)+210000).toISOString(),lastSeq:points.length-1});
   assert.equal(done.status,200,JSON.stringify(done.body));return {r,run:done.body.run,points};
  }
  return {app,settings,signup,call,body,start,record,walk,scheduled,cleanup};
 }
 const origin=()=>({lat:10+Math.random()*40,lng:-120+Math.random()*60});
 const expire=userId=>prisma.$executeRaw`UPDATE hex_ownership SET cooldown_until=now()-interval '1 minute' WHERE owner_id=${userId}::uuid`;
 async function regionFor(f,userId){
  const region=await prisma.region.create({data:{name:`Live ${randomUUID().slice(0,8)}`,city:'Fixture City'}});f.cleanup.push(()=>prisma.region.delete({where:{id:region.id}}));
  const parents=new Set((await prisma.hexOwnership.findMany({where:{ownerId:userId},select:{h3Index:true}})).map(h=>h3.cellToParent(h.h3Index.toString(16),6)));
  await prisma.regionCell.createMany({data:[...parents].map(p=>({regionId:region.id,parentH3:BigInt('0x'+p)}))});
  return region;
 }

 // ---- 1. Live overtake pings ----------------------------------------------------------------
 test('LIVE-01 a runner recording right now gets one live ping per 60 s, never naming the capturer',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),r1=origin(),r2={lat:r1.lat+.01,lng:r1.lng},r3={lat:r1.lat+.02,lng:r1.lng};
  for(const r of [r1,r2,r3])await f.record(a,r);
  const region=await regionFor(f,a.user.id);
  await expire(a.user.id);
  const since=new Date(Date.now()-1000).toISOString(),active=await f.start(a);
  f.scheduled.length=0;
  await f.record(b,r1);
  let lost=await prisma.notification.findMany({where:{userId:a.user.id,type:'HEX_LOST'},orderBy:{createdAt:'asc'}});
  assert.equal(lost.length,1);assert.equal(lost[0].title,LIVE_TITLE);
  const inbox=(await f.call(a,'get','/api/me/notifications?limit=50')).body.notifications.filter(n=>n.type==='HEX_LOST');
  assert.deepEqual(inbox[0].target,{kind:'map',id:active.id});
  assert.match(inbox[0].body,new RegExp(`just lost in ${region.name}\\.`));
  assert.ok(f.scheduled.includes(lost[0].id),'the live ping is pushed');
  // A second capture inside the debounce window: recorded in-app, never pushed, not a live ping.
  await f.record(b,r2);
  lost=await prisma.notification.findMany({where:{userId:a.user.id,type:'HEX_LOST'},orderBy:{createdAt:'asc'}});
  assert.equal(lost.length,2);assert.equal(lost[1].title,'Territory lost');assert.ok(!f.scheduled.includes(lost[1].id),'debounced: no push');
  // After the window a new live ping is allowed.
  await prisma.notification.updateMany({where:{userId:a.user.id,title:LIVE_TITLE},data:{createdAt:new Date(Date.now()-120000)}});
  await f.record(b,r3);
  lost=await prisma.notification.findMany({where:{userId:a.user.id,type:'HEX_LOST'},orderBy:{createdAt:'asc'}});
  assert.equal(lost.length,3);assert.equal(lost[2].title,LIVE_TITLE);assert.ok(f.scheduled.includes(lost[2].id));
  const text=JSON.stringify(await prisma.notification.findMany({where:{userId:a.user.id}}));
  assert.ok(!text.includes(b.user.displayName)&&!text.includes(b.user.id),'capturer is never named');
  // Banner endpoint: counts, a region name and one of the runner's own lost cells (for the mini-map).
  const live=await f.call(a,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`);
  assert.equal(live.status,200,JSON.stringify(live.body));
  const total=await prisma.runHex.count({where:{prevOwnerId:a.user.id,outcome:'CAPTURED'}});
  assert.equal(live.body.lost,total);assert.ok(total>=6);assert.equal(live.body.muted,false);assert.equal(typeof live.body.region,'string');
  assert.deepEqual(Object.keys(live.body).sort(),['cell','latestAt','lost','muted','region','serverTime','since']);
  const lostCells=(await prisma.runHex.findMany({where:{prevOwnerId:a.user.id,outcome:'CAPTURED'},select:{h3Index:true}})).map(r=>BigInt(r.h3Index).toString(16));
  assert.match(live.body.cell,/^[0-9a-f]{15}$/);assert.ok(lostCells.includes(live.body.cell),'cell is one of the runner\'s lost hexes');
  assert.ok(!JSON.stringify(live.body).includes(b.user.id));
  const none=await f.call(b,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`);assert.equal(none.body.lost,0);assert.equal(none.body.region,null);assert.equal(none.body.cell,null);
 });
 test('LIVE-02 no live ping when not recording, preference off silences it, endpoint validates and authenticates',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),r1=origin(),r2={lat:r1.lat+.01,lng:r1.lng};
  await f.record(a,r1);await f.record(a,r2);await expire(a.user.id);
  await f.record(b,r1);
  const plain=await prisma.notification.findMany({where:{userId:a.user.id,type:'HEX_LOST'}});
  assert.equal(plain.length,1);assert.equal(plain[0].title,'Territory lost','not recording: the after-the-fact notice');
  await f.start(a);
  assert.equal((await f.call(a,'patch','/api/me/notification-preferences',{hexLost:false})).status,200);
  await f.record(b,r2);
  assert.equal(await prisma.notification.count({where:{userId:a.user.id,type:'HEX_LOST'}}),1,'hexLost off: no row, no push');
  const since=new Date(Date.now()-3600000).toISOString();
  const muted=await f.call(a,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`);assert.equal(muted.body.muted,true);assert.ok(muted.body.lost>0);
  error(await f.call(null,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`),401,'UNAUTHORIZED');
  error(await f.call(a,'get','/api/territory/live-losses'),400,'INVALID_INPUT');
  error(await f.call(a,'get','/api/territory/live-losses?since=yesterday'),400,'INVALID_INPUT');
  error(await f.call(a,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}&x=1`),400,'INVALID_INPUT');
  error(await f.call(a,'get',`/api/territory/live-losses?since=${encodeURIComponent(new Date(Date.now()+3600000).toISOString())}`),400,'INVALID_INPUT');
  const limited=await fixture(t,{featureReadLimit:2}),c=await limited.signup();
  for(let i=0;i<2;i++)assert.equal((await limited.call(c,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`)).status,200);
  error(await limited.call(c,'get',`/api/territory/live-losses?since=${encodeURIComponent(since)}`),429,'RATE_LIMITED');
 });
 test('LIVE-03 push announces a live ping as HEX_LOST_LIVE with the map target',async t=>{
  const f=await fixture(t),a=await f.signup();
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
  const fcm={projectId:'territory-test',clientEmail:'sender@territory-test.iam.example'};Object.defineProperty(fcm,'privateKey',{value:privateKey,enumerable:false});
  const sent=[];const fetchImpl=async(url,opts)=>url.includes('token')?{ok:true,json:async()=>({access_token:'t',expires_in:3600})}:(sent.push(JSON.parse(opts.body)),{ok:true,json:async()=>({})});
  const push=createPushService({prisma,config:{fcm},fetchImpl,logger:()=>{},tokenUrl:'https://oauth.example/token',sendUrl:'https://fcm.example/send'});
  await prisma.device.create({data:{userId:a.user.id,fcmToken:`fcm:${randomUUID()}`,appVersion:'0.4.0',lastSeenAt:new Date()}});
  const runId=randomUUID(),live=await prisma.notification.create({data:{userId:a.user.id,type:'HEX_LOST',title:LIVE_TITLE,body:`3 cells just lost near you. Captured by another runner.\n§map:${runId}`}});
  assert.equal(await push.deliver(live.id),'sent');
  assert.equal(sent[0].message.data.type,'HEX_LOST_LIVE');assert.equal(sent[0].message.data.targetKind,'map');
  assert.equal(sent[0].message.notification.body,'3 cells just lost near you. Captured by another runner.');
  const plain=await prisma.notification.create({data:{userId:a.user.id,type:'HEX_LOST',title:'Territory lost',body:'1 of your cells was captured by another runner.'}});
  assert.equal(await push.deliver(plain.id),'sent');assert.equal(sent[1].message.data.type,'HEX_LOST');
 });

 // ---- 2. Out-and-back --------------------------------------------------------------------------
 test('OUTBACK-01 a cell crossed twice in one run is claimed once; distance counts both ways',async t=>{
  const f=await fixture(t),a=await f.signup(),route=origin();
  const {r,run,points}=await f.record(a,route,{outAndBack:true});
  assert.equal(run.status,'VALID');
  const outward=new Set(routeCells(points.slice(0,100)));
  const history=await prisma.runHex.findMany({where:{runId:r.id}}),cells=history.map(h=>h.h3Index.toString(16));
  assert.equal(new Set(cells).size,cells.length,'one run_hexes row per cell');
  assert.deepEqual([...cells].sort(),[...outward].sort(),'the return leg adds no extra cells');
  const claim=(await f.call(a,'get',`/api/runs/${r.id}/claim`)).body.claim;
  assert.equal(claim.captured,outward.size);assert.equal(claim.claimed,outward.size);
  assert.equal(await prisma.hexOwnership.count({where:{ownerId:a.user.id}}),outward.size);
  assert.ok(run.distanceM>=380,`distance covers out and back (${run.distanceM} m)`);
 });

 // ---- 3. Season end ----------------------------------------------------------------------------
 test('SEASON-01 ending a season freezes scores, notifies the top 10 with ties and region boards, once',async t=>{
  const f=await fixture(t),now=Date.now();
  const season=await prisma.season.create({data:{name:`Wide ${randomUUID().slice(0,8)}`,startsAt:new Date(now-10*86400000),endsAt:new Date(now+86400000),status:'ACTIVE'}});
  f.cleanup.push(()=>prisma.season.delete({where:{id:season.id}}));
  const region=await prisma.region.create({data:{name:`Season ${randomUUID().slice(0,8)}`,city:'Fixture City'}});f.cleanup.push(()=>prisma.region.delete({where:{id:region.id}}));
  const users=[];for(let i=0;i<13;i++)users.push(await f.signup());
  const outsider=await f.signup({leaderboards:false}),bystander=await f.signup();
  // Runs per runner: 13, 12, ..., 4 for u0..u9; u10 ties u9 at 10th; u11 is 12th; u12 is 13th.
  const counts=[13,12,11,10,9,8,7,6,5,4,4,3,2],runsFor=(u,n)=>Array.from({length:n},(_,k)=>{const s=new Date(now-(k+1)*3600000*3);return {userId:u.user.id,clientRunId:randomUUID(),startedAt:s,endedAt:new Date(+s+1800000),durationS:1800,distanceM:1000,status:'VALID',appVersion:'0.4.0'};});
  await prisma.run.createMany({data:[...users.flatMap((u,i)=>runsFor(u,counts[i])),...runsFor(outsider,50)]});
  // Territory: u0 holds 5 season cells; u1 holds 3, one claimed before the season (does not count).
  const base=origin(),cells=h3.gridDisk(h3.latLngToCell(base.lat,base.lng,11),2).slice(0,8);
  const runOf=async u=>(await prisma.run.findFirst({where:{userId:u.user.id}})).id;
  for(const [i,c] of cells.slice(0,5).entries())await prisma.hexOwnership.create({data:{h3Index:BigInt('0x'+c),ownerId:users[0].user.id,runId:await runOf(users[0]),claimedAt:new Date(now-86400000-i),cooldownUntil:new Date(now)}});
  for(const [i,c] of cells.slice(5,8).entries())await prisma.hexOwnership.create({data:{h3Index:BigInt('0x'+c),ownerId:users[1].user.id,runId:await runOf(users[1]),claimedAt:new Date(i===0?now-20*86400000:now-86400000),cooldownUntil:new Date(now)}});
  // u0 and u11 share a home region: u11 is 2nd there on distance and runs, so the region board makes them eligible.
  await prisma.user.updateMany({where:{id:{in:[users[0].user.id,users[11].user.id]}},data:{homeRegionId:region.id}});
  await prisma.notificationPreference.create({data:{userId:users[3].user.id,season:false}});
  const before=await f.call(users[0],'get',`/api/me/seasons/${season.id}/result`);error(before,404,'NOT_FOUND');
  const result=await closeSeason(prisma,{seasonId:season.id});
  assert.equal(result.alreadyEnded,false);assert.equal(result.participants,13);
  assert.equal(result.notified,11,'u0..u10 and u11 (region) are eligible; u3 switched season notices off; u12 and the outsider are not');
  const ended=await prisma.season.findUnique({where:{id:season.id}});assert.equal(ended.status,'ENDED');assert.ok(+ended.endsAt<=Date.now());
  const notes=await prisma.notification.findMany({where:{type:'SEASON_ENDED',userId:{in:[...users,outsider,bystander].map(u=>u.user.id)}}});
  const noted=new Set(notes.map(n=>n.userId));
  for(const i of [0,1,2,4,5,6,7,8,9,10,11])assert.ok(noted.has(users[i].user.id),`u${i} notified`);
  for(const u of [users[3],users[12],outsider,bystander])assert.ok(!noted.has(u.user.id));
  const body=u=>notes.find(n=>n.userId===u.user.id).body;
  assert.match(body(users[0]),/^You finished #1 for territory overall\./);
  assert.match(body(users[9]),/#10 for distance overall/);assert.match(body(users[10]),/#10 for distance overall/,'a tie at 10th is eligible');
  assert.match(body(users[11]),new RegExp(`#2 for distance in ${region.name}`));
  const scores=await prisma.seasonScore.findMany({where:{seasonId:season.id}});assert.equal(scores.length,13);
  assert.equal(scores.find(s=>s.userId===users[1].user.id).hexesHeld,2,'cells claimed before the season do not count');
  assert.equal(scores.find(s=>s.userId===users[0].user.id).finalRank,1);
  // Idempotent: a second close changes nothing and notifies nobody again.
  const again=await closeSeason(prisma,{seasonId:season.id});assert.equal(again.alreadyEnded,true);
  assert.equal(await prisma.notification.count({where:{type:'SEASON_ENDED',userId:{in:users.map(u=>u.user.id)}}}),11);
  // The runner's own result card.
  const inbox=(await f.call(users[11],'get','/api/me/notifications')).body.notifications.find(n=>n.type==='SEASON_ENDED');
  assert.deepEqual(inbox.target,{kind:'season',id:season.id});
  const card=await f.call(users[11],'get',`/api/me/seasons/${season.id}/result`);assert.equal(card.status,200,JSON.stringify(card.body));
  assert.deepEqual(card.body.placements.map(p=>[p.metric,p.scope,p.rank]),[['distance','region',2],['runs','region',2]]);
  assert.equal(card.body.me.runs,3);assert.equal(card.body.me.distanceM,3000);assert.equal(card.body.participants,13);
  const top=(await f.call(users[0],'get',`/api/me/seasons/${season.id}/result`)).body;assert.deepEqual(top.placements[0],{metric:'hexes',scope:'global',regionName:null,rank:1,value:5});
  const unplaced=(await f.call(users[12],'get',`/api/me/seasons/${season.id}/result`)).body;assert.ok(unplaced.me);assert.deepEqual(unplaced.placements,[]);
  assert.equal((await f.call(bystander,'get',`/api/me/seasons/${season.id}/result`)).body.me,null);
  error(await f.call(null,'get',`/api/me/seasons/${season.id}/result`),401,'UNAUTHORIZED');
  error(await f.call(users[0],'get','/api/me/seasons/not-a-uuid/result'),400,'INVALID_INPUT');
  error(await f.call(users[0],'get',`/api/me/seasons/${season.id}/result?x=1`),400,'INVALID_INPUT');
  error(await f.call(users[0],'get',`/api/me/seasons/${randomUUID()}/result`),404,'NOT_FOUND');
  const list=(await f.call(users[0],'get','/api/me/seasons')).body.seasons;assert.equal(list.find(s=>s.id===season.id).finalRank,1);
 });
 test('SEASON-02 an empty season ends cleanly with no scores and no notices',async t=>{
  const f=await fixture(t),a=await f.signup(),now=Date.now();
  const season=await prisma.season.create({data:{name:`Empty ${randomUUID().slice(0,8)}`,startsAt:new Date(now-90*86400000),endsAt:new Date(now-80*86400000),status:'ACTIVE'}});
  f.cleanup.push(()=>prisma.season.delete({where:{id:season.id}}));
  const result=await closeSeason(prisma,{seasonId:season.id});
  assert.deepEqual({p:result.participants,n:result.notified,ended:result.season.status},{p:0,n:0,ended:'ENDED'});
  assert.equal(+result.season.endsAt,now-80*86400000,'a season closed after its end keeps its window');
  assert.equal(await prisma.seasonScore.count({where:{seasonId:season.id}}),0);
  const card=await f.call(a,'get',`/api/me/seasons/${season.id}/result`);assert.equal(card.status,200);assert.deepEqual({me:card.body.me,p:card.body.participants},{me:null,p:0});
  const upcoming=await prisma.season.create({data:{name:`Soon ${randomUUID().slice(0,8)}`,startsAt:new Date(now+86400000),endsAt:new Date(now+2*86400000)}});
  f.cleanup.push(()=>prisma.season.delete({where:{id:upcoming.id}}));
  await assert.rejects(closeSeason(prisma,{seasonId:upcoming.id}),e=>e.code==='NOT_ACTIVE');
  await assert.rejects(closeSeason(prisma,{seasonId:randomUUID()}),e=>e.code==='NOT_FOUND');
 });

 // ---- 4. Team territory ------------------------------------------------------------------------
 test('TEAM-T1 team territory counts current members season cells; leaving removes the credit at once',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),loner=await f.signup(),now=Date.now();
  const season=await prisma.season.create({data:{name:`Team ${randomUUID().slice(0,8)}`,startsAt:new Date(now-86400000),endsAt:new Date(now+5*86400000),status:'ACTIVE'}});
  f.cleanup.push(()=>prisma.season.delete({where:{id:season.id}}));
  const team=await f.call(a,'post','/api/teams',{name:`WT ${randomUUID().slice(0,8)}`,colorHex:'#1F5A46'});assert.equal(team.status,201,JSON.stringify(team.body));
  f.cleanup.push(()=>prisma.team.deleteMany({where:{id:team.body.team?.id??team.body.id}}));
  const code=(await f.call(a,'get','/api/teams/me')).body.team.inviteCode;
  assert.equal((await f.call(b,'post','/api/teams/join',{inviteCode:code})).status,200);
  await f.record(a,origin());const held=await prisma.hexOwnership.count({where:{ownerId:a.user.id}});assert.ok(held>=6);
  const view=await f.call(b,'get','/api/teams/me/territory');assert.equal(view.status,200,JSON.stringify(view.body));
  assert.equal(view.body.season.id,season.id);assert.equal(view.body.team.hexes,held);assert.ok(view.body.team.rank>=1);
  assert.deepEqual(view.body.members.map(m=>[m.isMe,m.hexes]),[[false,held],[true,0]]);
  assert.ok(view.body.board.some(r=>r.isMine&&r.hexes===held));
  // Hidden from leaderboards: the member's cells stop counting.
  await prisma.userPrivacySetting.update({where:{userId:a.user.id},data:{appearOnLeaderboards:false}});
  assert.equal((await f.call(b,'get','/api/teams/me/territory')).body.team.hexes,0);
  await prisma.userPrivacySetting.update({where:{userId:a.user.id},data:{appearOnLeaderboards:true}});
  // Cells claimed before the season started do not count.
  await prisma.$executeRaw`UPDATE hex_ownership SET claimed_at=now()-interval '3 days' WHERE owner_id=${a.user.id}::uuid AND h3_index=(SELECT min(h3_index) FROM hex_ownership WHERE owner_id=${a.user.id}::uuid)`;
  assert.equal((await f.call(b,'get','/api/teams/me/territory')).body.team.hexes,held-1);
  // A leaves: the team loses that credit immediately.
  assert.equal((await f.call(a,'post','/api/teams/leave',{})).status,200);
  const after=(await f.call(b,'get','/api/teams/me/territory')).body;
  assert.equal(after.team.hexes,0);assert.equal(after.team.rank,null);assert.deepEqual(after.members.map(m=>m.isMe),[true]);assert.ok(!after.board.some(r=>r.isMine));
  error(await f.call(a,'get','/api/teams/me/territory'),404,'NO_TEAM');
  error(await f.call(loner,'get','/api/teams/me/territory'),404,'NO_TEAM');
  error(await f.call(null,'get','/api/teams/me/territory'),401,'UNAUTHORIZED');
  error(await f.call(b,'get','/api/teams/me/territory?x=1'),400,'INVALID_INPUT');
  await prisma.season.update({where:{id:season.id},data:{status:'ENDED'}});
  const off=(await f.call(b,'get','/api/teams/me/territory')).body;assert.deepEqual({s:off.season,h:off.team.hexes,b:off.board},{s:null,h:0,b:[]});
 });

 // ---- 8. Route planner -------------------------------------------------------------------------
 test('PLAN-01 route plan returns the snapped cell chain with ownership status, validated and rate limited',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),route=origin();
  await f.record(a,route);
  const wp=[{lat:route.lat,lng:route.lng},{lat:route.lat+.004,lng:route.lng}];
  const mine=await f.call(a,'post','/api/territory/route-plan',{waypoints:wp});assert.equal(mine.status,200,JSON.stringify(mine.body));
  assert.ok(mine.body.distanceM>400&&mine.body.distanceM<500);assert.equal(new Set(mine.body.cells.map(c=>c.h3)).size,mine.body.cells.length);
  assert.ok(mine.body.summary.mine>=5);assert.equal(mine.body.summary.mine+mine.body.summary.other+mine.body.summary.free+mine.body.summary.restricted,mine.body.cells.length);
  for(let i=1;i<mine.body.cells.length;i++)assert.ok(h3.gridDistance(mine.body.cells[i-1].h3,mine.body.cells[i].h3)<=2,'the chain is contiguous');
  const other=await f.call(b,'post','/api/territory/route-plan',{waypoints:wp});assert.equal(other.body.summary.other,mine.body.summary.mine);
  assert.ok(!JSON.stringify(other.body).includes(a.user.id)&&!JSON.stringify(other.body).includes(a.user.displayName),'owners are never named');
  const back=await f.call(a,'post','/api/territory/route-plan',{waypoints:[...wp,wp[0]]});assert.equal(back.body.cells.length,mine.body.cells.length,'out and back adds no cells');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:[wp[0]]}),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:Array.from({length:26},(_,i)=>({lat:route.lat+i*.0001,lng:route.lng}))}),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:[wp[0],{lat:route.lat+.2,lng:route.lng}]}),400,'LEG_TOO_LONG');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:wp,name:'x'}),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:[{lat:0,lng:0},wp[1]]}),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/territory/route-plan',{waypoints:[{lat:'1',lng:2},wp[1]]}),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/territory/route-plan?x=1',{waypoints:wp}),400,'INVALID_INPUT');
  error(await f.call(null,'post','/api/territory/route-plan',{waypoints:wp}),401,'UNAUTHORIZED');
  const limited=await fixture(t,{routePlanLimit:1}),c=await limited.signup();
  assert.equal((await limited.call(c,'post','/api/territory/route-plan',{waypoints:wp})).status,200);
  error(await limited.call(c,'post','/api/territory/route-plan',{waypoints:wp}),429,'RATE_LIMITED');
 });

 // ---- 6. Pace target on the run ----------------------------------------------------------------
 test('PACE-01 a run stores its optional pace target in run signals and returns it everywhere',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const target={minSecPerKm:300,maxSecPerKm:360};
  for(const bad of [{minSecPerKm:360,maxSecPerKm:300},{minSecPerKm:300,maxSecPerKm:300},{minSecPerKm:60,maxSecPerKm:300},{minSecPerKm:300,maxSecPerKm:1300},{minSecPerKm:300.5,maxSecPerKm:360},{minSecPerKm:'300',maxSecPerKm:360},{minSecPerKm:300,maxSecPerKm:360,unit:'km'},{minSecPerKm:300}])
   error(await f.call(a,'post','/api/runs',f.body(a,{paceTarget:bad})),400,'INVALID_INPUT');
  const run=await f.start(a,f.body(a,{paceTarget:target}));assert.deepEqual(run.paceTarget,target);
  assert.deepEqual((await prisma.run.findUnique({where:{id:run.id}})).runSignals.paceTarget,target);
  assert.deepEqual((await f.call(a,'get',`/api/runs/${run.id}?pointLimit=1`)).body.run.paceTarget,target);
  assert.deepEqual((await f.call(a,'get','/api/runs?active=true')).body.runs[0].paceTarget,target);
  const plain=await f.start(b);assert.equal(plain.paceTarget,null);
 });
};
