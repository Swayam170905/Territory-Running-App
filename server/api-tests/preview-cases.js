'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const h3=require('h3-js');
const {createApp}=require('../src/app');
const {encodePolyline,haversine}=require('../src/runs/math');
const {buildRoutePreview,trimEnds,pathLength,decodePolyline,MAX_POINTS,MAX_SEGMENTS}=require('../src/runs/preview');

const LAT=12.9716,LNG=77.5946;
// ~3.3 km wiggly loop starting at the home point, 600 points.
const loop=(n=600)=>Array.from({length:n},(_,i)=>({lat:LAT+Math.sin(i/40)*0.004+i*0.00002,lng:LNG+i*0.00005+Math.cos(i/25)*0.0015}));
const line=encodePolyline(loop());
const homeHex=BigInt('0x'+h3.latLngToCell(LAT,LNG,11));
const open={hideRoute:false,homeHex:null,hideRadiusM:200};

test('PREVIEW-01 builder: bounded, shape-only, no coordinates, null when unsafe',()=>{
  const p=buildRoutePreview([line],open);
  assert.ok(p&&p.segments.length>=1&&p.segments.length<=MAX_SEGMENTS);
  const n=p.segments.reduce((s,seg)=>s+seg.length/2,0);assert.ok(n>=2&&n<=MAX_POINTS,String(n));
  assert.ok(JSON.stringify(p).length<700,'payload stays tiny');
  assert.deepEqual(Object.keys(p).sort(),['h','segments','w']);
  assert.ok(p.segments.flat().every(v=>Number.isInteger(v)&&v>=0&&v<=100),'0..100 integer grid, never lat/lng');
  assert.ok(Math.max(p.w,p.h)===100);
  assert.equal(buildRoutePreview([line],{...open,hideRoute:true}),null,'hide_route on');
  assert.equal(buildRoutePreview([line],null),null);
  assert.equal(buildRoutePreview([],open),null);assert.equal(buildRoutePreview(undefined,open),null);assert.equal(buildRoutePreview(['%%%',5,null],open),null);
  assert.equal(buildRoutePreview([encodePolyline(loop().slice(0,5))],open),null,'too short once ends are hidden');
  assert.ok(buildRoutePreview([line],null,{owner:true}),'owner always gets their own preview');
});
test('PREVIEW-02 builder: hostile input stays bounded',()=>{
  const many=Array.from({length:500},()=>line);
  const p=buildRoutePreview(many,open);
  assert.ok(p.segments.length<=MAX_SEGMENTS);assert.ok(p.segments.reduce((s,x)=>s+x.length/2,0)<=MAX_POINTS);
  assert.ok(decodePolyline('~'.repeat(200000)).length<=5000);
  assert.equal(buildRoutePreview(['_'.repeat(70000)],open),null);
  const flat=encodePolyline(Array.from({length:50},()=>({lat:LAT,lng:LNG})));
  assert.equal(buildRoutePreview([flat],open),null,'zero-extent route');
});
test('PREVIEW-03 builder: home area and both ends are trimmed',()=>{
  const full=buildRoutePreview([line],open),homeP=buildRoutePreview([line],{...open,homeHex,hideRadiusM:500});
  assert.ok(full&&homeP);assert.notDeepEqual(homeP.segments,full.segments,'home area changes the shape');
  const tiny=encodePolyline(Array.from({length:40},(_,i)=>({lat:LAT+i*0.00002,lng:LNG})));
  assert.equal(buildRoutePreview([tiny],{...open,homeHex,hideRadiusM:500}),null,'route fully inside home area');
  // Exact trimming: a straight ~2.2 km route loses the radius from each end.
  const pts=Array.from({length:111},(_,i)=>({lat:LAT,lng:LNG+i*0.0002})),total=pathLength(pts);
  const cut=trimEnds([pts],500);
  assert.equal(cut.length,1);
  const left=pathLength(cut[0]);assert.ok(left<=total-1000+1&&left>=total-1000-60,`${left} of ${total}`);
  assert.ok(haversine(pts[0],cut[0][0])>=500&&haversine(pts.at(-1),cut[0].at(-1))>=500,'both ends are at least the radius away');
  assert.deepEqual(trimEnds([pts],pathLength(pts)),[],'radius longer than the route leaves nothing');
  // Across segments: the pause gap does not let the trim leak into the middle.
  const two=trimEnds([pts.slice(0,30),pts.slice(60)],500);assert.ok(two.length>=1);
  assert.ok(haversine(pts[0],two[0][0])>=500);
  const l=encodePolyline(pts),a=buildRoutePreview([l],{...open,hideRadiusM:100}),b=buildRoutePreview([l],{...open,hideRadiusM:600});
  assert.ok(a&&b);
});

module.exports=({prisma,config})=>{
 const password='Preview!MountainTrail2026';
 async function fixture(t){
  const accounts=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/preview-test-'));
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{}});
  t.after(async()=>{await app.locals.profileJobs.drain();await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({visibility='PUBLIC',hideRoute=false,home=false}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:`Pre ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   const data={profileVisibility:visibility,hideRoute,homeHex:home?homeHex:null,hideRadiusM:300};
   await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,...data},update:data});
   return a;
  }
  const call=(a,method,url,body)=>{let r=request(app)[method](url).set('x-app-version-code','6').set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?r:r.send(body);};
  const run=(a,extra={})=>prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:new Date(Date.now()-3600000),endedAt:new Date(Date.now()-1800000),distanceM:3000,durationS:1800,status:'VALID',appVersion:'0.4.0',
    runSignals:{summary:{routeSegments:[line]}},...extra}});
  const follow=async(a,b)=>{await prisma.follow.create({data:{followerId:a.user.id,followeeId:b.user.id,status:'ACCEPTED'}});};
  return {call,signup,run,follow};
 }
 const preview=async(f,viewer,run)=>{const r=await f.call(viewer,'get','/api/community/feed');assert.equal(r.status,200);return r.body.runs.find(x=>x.id===run.id);};

 test('PREVIEW-04 feed: preview only when route sharing is on; bounded and shape-only',async t=>{
  const f=await fixture(t),v=await f.signup(),o=await f.signup(),h=await f.signup({hideRoute:true});
  await f.follow(v,o);await f.follow(v,h);
  const ro=await f.run(o),rh=await f.run(h);
  const a=await preview(f,v,ro);assert.ok(a.routePreview);assert.ok(JSON.stringify(a.routePreview).length<700);
  assert.ok(!JSON.stringify(a).includes('routePolyline')&&!JSON.stringify(a).includes('routeSegments'));
  assert.equal((await preview(f,v,rh)).routePreview,null,'hide_route on');
  await prisma.userPrivacySetting.update({where:{userId:o.user.id},data:{hideRoute:true}});
  assert.equal((await preview(f,v,ro)).routePreview,null,'turning sharing off takes effect immediately');
 });
 test('PREVIEW-05 feed: home area trimmed, runs without routes and shortened routes give null',async t=>{
  const f=await fixture(t),v=await f.signup(),o=await f.signup({home:true}),n=await f.signup();
  await f.follow(v,o);await f.follow(v,n);
  const withHome=await preview(f,v,await f.run(o)),noHome=await preview(f,v,await f.run(n));
  assert.ok(withHome.routePreview&&noHome.routePreview);assert.notDeepEqual(withHome.routePreview.segments,noHome.routePreview.segments);
  const empty=await f.run(o,{runSignals:{}});assert.equal((await preview(f,v,empty)).routePreview,null);
  const shorty=await f.run(o,{runSignals:{summary:{routeSegments:[encodePolyline(loop().slice(0,6))]}}});assert.equal((await preview(f,v,shorty)).routePreview,null);
 });
 test('PREVIEW-06 feed: hidden, non-VALID, deleted, blocked, private, pending and deleted-account runs never appear or preview',async t=>{
  const f=await fixture(t),v=await f.signup(),o=await f.signup();await f.follow(v,o);
  const hid=await f.run(o,{hiddenFromFeed:true}),flag=await f.run(o,{status:'FLAGGED'}),pend=await f.run(o,{status:'PENDING_VALIDATION'}),del=await f.run(o,{deletedAt:new Date()}),ok=await f.run(o);
  const feed=(await f.call(v,'get','/api/community/feed')).body.runs;
  assert.deepEqual(feed.map(r=>r.id),[ok.id]);for(const r of [hid,flag,pend,del])assert.ok(!feed.some(x=>x.id===r.id));
  await prisma.userBlock.create({data:{blockerId:v.user.id,blockedId:o.user.id}});
  assert.equal((await f.call(v,'get','/api/community/feed')).body.runs.length,0,'blocker');
  await prisma.userBlock.deleteMany({});await prisma.userBlock.create({data:{blockerId:o.user.id,blockedId:v.user.id}});
  assert.equal((await f.call(v,'get','/api/community/feed')).body.runs.length,0,'blocked');
  await prisma.userBlock.deleteMany({where:{blockerId:o.user.id}});
  await prisma.userPrivacySetting.update({where:{userId:o.user.id},data:{profileVisibility:'PRIVATE'}});
  assert.equal((await f.call(v,'get','/api/community/feed')).body.runs.length,0,'PRIVATE');
  await prisma.userPrivacySetting.update({where:{userId:o.user.id},data:{profileVisibility:'FOLLOWERS'}});
  await prisma.follow.update({where:{followerId_followeeId:{followerId:v.user.id,followeeId:o.user.id}},data:{status:'PENDING'}});
  assert.equal((await f.call(v,'get','/api/community/feed')).body.runs.length,0,'PENDING follow');
  await prisma.follow.update({where:{followerId_followeeId:{followerId:v.user.id,followeeId:o.user.id}},data:{status:'ACCEPTED'}});
  assert.ok((await preview(f,v,ok)).routePreview,'FOLLOWERS with accepted follow');
  await prisma.user.update({where:{id:o.user.id},data:{deletionAt:new Date()}});
  assert.equal((await f.call(v,'get','/api/community/feed')).body.runs.length,0,'deleted account');
 });
 test('PREVIEW-07 run detail: owner gets own preview; others cannot read it',async t=>{
  const f=await fixture(t),v=await f.signup(),o=await f.signup({hideRoute:true}),r=await f.run(o);
  const own=await f.call(o,'get',`/api/runs/${r.id}`);assert.equal(own.status,200);assert.ok(own.body.run.routePreview,'owner sees own even with hide_route');
  assert.equal((await f.call(v,'get',`/api/runs/${r.id}`)).status,404);
 });
};
