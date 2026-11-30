'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,generateKeyPairSync}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const {createApp}=require('../src/app');
const {setPushScheduler}=require('../src/notifications/dispatch');

// Step 03 (migration B): preferences, devices, notification creation and the FCM sender.
module.exports=({prisma,config})=>{
 const password='Push!MountainTrail2026';
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);};
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
 const fcmConfig=()=>{const fcm={projectId:'territory-test',clientEmail:'sender@territory-test.iam.example'};Object.defineProperty(fcm,'privateKey',{value:privateKey,enumerable:false});return fcm;};
 const tok=()=>`fcm:${randomUUID().replace(/-/g,'')}${randomUUID().replace(/-/g,'')}`;
 async function fixture(t,{fcm=false,fetchImpl,clock}={}){
  const accounts=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/push-test-')),logs=[];
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,kudosWriteLimit:10000,commentWriteLimit:10000,reportWriteLimit:10000,fcm:fcm?fcmConfig():null};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:l=>logs.push(l),...(clock?{clock}:{}),
    pushOptions:{fetchImpl,delaysMs:[5,20,20]}});
  t.after(async()=>{setPushScheduler(null);await app.locals.push.drain();await app.locals.profileJobs.drain();await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({visibility='PUBLIC',name}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:name||`Pu ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:visibility,appearOnLeaderboards:true},update:{profileVisibility:visibility}});
   return a;
  }
  const call=(a,method,url,body)=>{let r=request(app)[method](url).set('x-app-version-code','6').set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?r:r.send(body);};
  const run=a=>{const s=new Date(Date.now()-3600000-Math.floor(Math.random()*1e6));return prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt:s,endedAt:new Date(+s+1800000),durationS:1800,distanceM:5000,status:'VALID',appVersion:'0.4.0'}});};
  const inbox=async(a,type)=>(await call(a,'get','/api/me/notifications?limit=50')).body.notifications.filter(n=>!type||n.type===type);
  return {app,call,signup,run,inbox,logs};
 }

 test('PUSH-01 preferences: defaults, partial update, persisted, authenticated only',async t=>{
  const f=await fixture(t),a=await f.signup();
  error(await request(f.app).get('/api/me/notification-preferences'),401,'UNAUTHORIZED');
  const d=await f.call(a,'get','/api/me/notification-preferences');assert.equal(d.status,200);
  assert.deepEqual(d.body,{pushEnabled:true,hexLost:true,kudos:true,comment:true,follower:true,team:true,challenge:true,goal:true,season:true,quietStartMin:null,quietEndMin:null,utcOffsetMin:330});
  assert.equal(await prisma.notificationPreference.count({where:{userId:a.user.id}}),0,'GET does not create a row');
  const p=await f.call(a,'patch','/api/me/notification-preferences',{kudos:false,quietStartMin:1320,quietEndMin:420,utcOffsetMin:-300});
  assert.equal(p.status,200);assert.deepEqual([p.body.kudos,p.body.comment,p.body.quietStartMin,p.body.quietEndMin,p.body.utcOffsetMin],[false,true,1320,420,-300]);
  const q=await f.call(a,'patch','/api/me/notification-preferences',{pushEnabled:false});assert.equal(q.body.kudos,false);assert.equal(q.body.pushEnabled,false);assert.equal(q.body.quietStartMin,1320);
  const clear=await f.call(a,'patch','/api/me/notification-preferences',{quietStartMin:null,quietEndMin:null});assert.equal(clear.body.quietEndMin,null);
  assert.equal((await f.call(a,'get','/api/me/notification-preferences')).body.pushEnabled,false);
 });

 test('PUSH-02 preferences validation: unknown fields, types, ranges, half-set or empty quiet window, per-account isolation',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  const bad=async body=>error(await f.call(a,'patch','/api/me/notification-preferences',body),400,'INVALID_INPUT');
  for(const body of [{},{hacker:true},{userId:b.user.id},{kudos:'yes'},{kudos:1},{quietStartMin:60},{quietEndMin:60},{quietStartMin:60,quietEndMin:60},{quietStartMin:1440,quietEndMin:0},
    {quietStartMin:-1,quietEndMin:5},{quietStartMin:1.5,quietEndMin:5},{utcOffsetMin:841},{utcOffsetMin:-841},{utcOffsetMin:'330'},{pushEnabled:null}])await bad(body);
  await f.call(a,'patch','/api/me/notification-preferences',{quietStartMin:60,quietEndMin:120});
  await bad({quietEndMin:60});await bad({quietStartMin:null});
  error(await f.call(a,'get','/api/me/notification-preferences?x=1'),400,'INVALID_INPUT');
  assert.equal((await f.call(b,'get','/api/me/notification-preferences')).body.quietStartMin,null,'another account is untouched');
  error(await request(f.app).patch('/api/me/notification-preferences').send({kudos:false}),401,'UNAUTHORIZED');
 });

 test('PUSH-03 devices: register, idempotent, moves between accounts, cap of 5, unregister only own, strict validation',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),token=tok();
  error(await request(f.app).put('/api/me/devices').send({token,appVersion:'1.0'}),401,'UNAUTHORIZED');
  const r=await f.call(a,'put','/api/me/devices',{token,appVersion:'0.5.0'});assert.equal(r.status,200);assert.deepEqual(r.body,{registered:true});assert.ok(!JSON.stringify(r.body).includes(token));
  await f.call(a,'put','/api/me/devices',{token,platform:'ANDROID',appVersion:'0.5.1'});
  assert.deepEqual((await prisma.device.findMany({where:{fcmToken:token}})).map(d=>[d.userId,d.appVersion]),[[a.user.id,'0.5.1']]);
  // the same install signs in as someone else: the token follows the new account
  await f.call(b,'put','/api/me/devices',{token,appVersion:'0.5.1'});
  assert.equal((await prisma.device.findUnique({where:{fcmToken:token}})).userId,b.user.id);
  // a cannot remove b's token; b can
  await f.call(a,'post','/api/me/devices/unregister',{token});assert.equal(await prisma.device.count({where:{fcmToken:token}}),1);
  assert.equal((await f.call(b,'post','/api/me/devices/unregister',{token})).status,200);assert.equal(await prisma.device.count({where:{fcmToken:token}}),0);
  assert.equal((await f.call(b,'post','/api/me/devices/unregister',{token})).status,200,'idempotent');
  for(let i=0;i<7;i++)await f.call(a,'put','/api/me/devices',{token:tok(),appVersion:'1.0'});
  assert.equal(await prisma.device.count({where:{userId:a.user.id}}),5);
  for(const body of [{},{token:'short',appVersion:'1'},{token:'bad token with spaces and more than twenty',appVersion:'1'},{token,appVersion:'x'.repeat(21)},{token,appVersion:'1',platform:'IOS'},{token,appVersion:'1',userId:a.user.id},{token}])
   error(await f.call(a,'put','/api/me/devices',body),400,'INVALID_INPUT');
  error(await f.call(a,'post','/api/me/devices/unregister',{token,extra:1}),400,'INVALID_INPUT');
 });

 test('PUSH-04 kudos: one notification per run per hour, names only non-PRIVATE runners, respects blocks, own kudos, preferences',async t=>{
  const f=await fixture(t),owner=await f.signup(),g1=await f.signup({name:'Zed Giver'}),g2=await f.signup(),secret=await f.signup({visibility:'PRIVATE',name:'Hidden Hannah'}),r=await f.run(owner),r2=await f.run(owner);
  await f.call(g1,'put',`/api/runs/${r.id}/kudos`);
  let n=await f.inbox(owner,'KUDOS');assert.equal(n.length,1);assert.deepEqual([n[0].title,n[0].body,n[0].target],['New kudos','Zed Giver gave kudos to your run.',{kind:'run',id:r.id}]);
  await f.call(owner,'post',`/api/me/notifications/${n[0].id}/read`,{});
  await f.call(g2,'put',`/api/runs/${r.id}/kudos`);
  n=await f.inbox(owner,'KUDOS');assert.equal(n.length,1,'collapsed');assert.equal(n[0].body,'2 runners gave kudos to your run.');assert.equal(n[0].read,false,'new activity makes it unread again');assert.equal(n[0].id,(await f.inbox(owner,'KUDOS'))[0].id);
  // PRIVATE runners can give kudos but are never named and carry no id; a second run has its own notification
  await f.call(secret,'put',`/api/runs/${r2.id}/kudos`);
  n=await f.inbox(owner,'KUDOS');assert.equal(n.length,2);const second=n.find(x=>x.target.id===r2.id);assert.equal(second.body,'A runner gave kudos to your run.');
  const raw=await prisma.notification.findMany({where:{userId:owner.user.id}});assert.ok(!JSON.stringify(raw).includes('Hidden Hannah')&&!JSON.stringify(raw).includes(secret.user.id));
  // an hour later the same run may notify again
  await prisma.notification.updateMany({where:{userId:owner.user.id,type:'KUDOS'},data:{createdAt:new Date(Date.now()-2*3600000)}});
  const g3=await f.signup();await f.call(g3,'put',`/api/runs/${r.id}/kudos`);assert.equal((await f.inbox(owner,'KUDOS')).length,3);
  // blocked in either direction: no notification (and the kudos itself is refused)
  const g4=await f.signup();await f.call(owner,'put',`/api/users/${g4.user.id}/block`);await f.call(g4,'put',`/api/runs/${r.id}/kudos`);assert.equal((await f.inbox(owner,'KUDOS')).length,3);
  // own kudos refused; repeated PUT does not notify again
  error(await f.call(owner,'put',`/api/runs/${r.id}/kudos`),400,'INVALID_TARGET');
  await f.call(g3,'put',`/api/runs/${r.id}/kudos`);assert.equal((await f.inbox(owner,'KUDOS')).length,3);
  // kudos switched off: nothing is created
  await f.call(owner,'patch','/api/me/notification-preferences',{kudos:false});
  const g5=await f.signup();await f.call(g5,'put',`/api/runs/${r2.id}/kudos`);assert.equal((await f.inbox(owner,'KUDOS')).length,3);
 });

 test('PUSH-05 comments: notify the run owner without the comment text; blocked, own, preference off and PRIVATE authors',async t=>{
  const f=await fixture(t),owner=await f.signup(),c=await f.signup({name:'Kim Commenter'}),r=await f.run(owner);
  assert.equal((await f.call(c,'post',`/api/runs/${r.id}/comments`,{body:'secret remark xyz'})).status,201);
  let n=await f.inbox(owner,'COMMENT');assert.equal(n.length,1);assert.deepEqual([n[0].title,n[0].body,n[0].target],['New comment','Kim Commenter commented on your run.',{kind:'run',id:r.id}]);
  assert.ok(!JSON.stringify(await prisma.notification.findMany({where:{userId:owner.user.id}})).includes('secret remark'));
  await f.call(owner,'post',`/api/runs/${r.id}/comments`,{body:'my own'});assert.equal((await f.inbox(owner,'COMMENT')).length,1);
  await f.call(owner,'patch','/api/me/notification-preferences',{comment:false});
  await f.call(c,'post',`/api/runs/${r.id}/comments`,{body:'again'});assert.equal((await f.inbox(owner,'COMMENT')).length,1);
  await f.call(owner,'patch','/api/me/notification-preferences',{comment:true});
  const priv=await f.signup({visibility:'PRIVATE'});error(await f.call(priv,'post',`/api/runs/${r.id}/comments`,{body:'x'}),403,'PROFILE_PRIVATE');
  await f.call(owner,'put',`/api/users/${c.user.id}/block`);assert.equal((await f.call(c,'post',`/api/runs/${r.id}/comments`,{body:'blocked'})).status,404);
  assert.equal((await f.inbox(owner,'COMMENT')).length,1);
 });

 test('PUSH-06 follows: FOLLOWER, FOLLOW_REQUEST and acceptance notices; PRIVATE requesters stay anonymous; blocks and preferences respected',async t=>{
  const f=await fixture(t),pub=await f.signup(),closed=await f.signup({visibility:'FOLLOWERS'}),u1=await f.signup({name:'Una Public'}),priv=await f.signup({visibility:'PRIVATE',name:'Peter Private'});
  await f.call(u1,'put',`/api/users/${pub.user.id}/follow`);
  let n=await f.inbox(pub,'FOLLOWER');assert.equal(n.length,1);assert.deepEqual([n[0].title,n[0].body,n[0].target],['New follower','Una Public started following you.',{kind:'user',id:u1.user.id}]);
  await f.call(u1,'delete',`/api/users/${pub.user.id}/follow`);await f.call(u1,'put',`/api/users/${pub.user.id}/follow`);assert.equal((await f.inbox(pub,'FOLLOWER')).length,1,'unread duplicate suppressed');
  await f.call(u1,'put',`/api/users/${closed.user.id}/follow`);await f.call(priv,'put',`/api/users/${closed.user.id}/follow`);
  n=await f.inbox(closed,'FOLLOW_REQUEST');assert.deepEqual(n.map(x=>x.body).sort(),['A runner wants to follow you.','Una Public wants to follow you.']);
  assert.equal(n.find(x=>x.body.startsWith('A runner')).target,null);assert.ok(!JSON.stringify(n).includes('Peter Private'));
  await f.call(closed,'post',`/api/me/follow-requests/${u1.user.id}/accept`,{});
  n=await f.inbox(u1,'FOLLOWER');assert.equal(n.length,1);assert.equal(n[0].title,'Request accepted');assert.deepEqual(n[0].target,{kind:'user',id:closed.user.id});
  const u2=await f.signup({name:'Dana Declined'});await f.call(u2,'put',`/api/users/${closed.user.id}/follow`);await f.call(closed,'post',`/api/me/follow-requests/${u2.user.id}/decline`,{});
  assert.equal((await f.inbox(u2,'FOLLOWER')).length,0,'a declined requester is told nothing');
  // private followee... cannot be followed; blocked pair: no notice
  const b=await f.signup();await f.call(pub,'put',`/api/users/${b.user.id}/block`);await f.call(b,'put',`/api/users/${pub.user.id}/follow`);assert.equal((await f.inbox(pub,'FOLLOWER')).length,1);
  await f.call(pub,'patch','/api/me/notification-preferences',{follower:false});const c=await f.signup();await f.call(c,'put',`/api/users/${pub.user.id}/follow`);assert.equal((await f.inbox(pub,'FOLLOWER')).length,1);
 });

 test('PUSH-07 team notices use type TEAM, name only non-PRIVATE runners and honour the team switch',async t=>{
  const f=await fixture(t),cap=await f.signup(),m1=await f.signup({name:'Max Member'}),m2=await f.signup({visibility:'PRIVATE',name:'Pat Private'});
  const team=await f.call(cap,'post','/api/teams',{name:`Pine ${randomUUID().slice(0,6)}`,colorHex:'#1F5A46'});assert.equal(team.status,201,JSON.stringify(team.body));
  const code=team.body.team.inviteCode;
  await f.call(m1,'post','/api/teams/join',{inviteCode:code});await f.call(m2,'post','/api/teams/join',{inviteCode:code});
  const n=await f.inbox(cap,'TEAM');assert.equal(n.length,2);assert.ok(n.some(x=>x.body.startsWith('Max Member joined')));assert.ok(n.some(x=>x.body.startsWith('A runner joined')));
  assert.ok(n.every(x=>x.target?.kind==='team'&&x.target.id===team.body.team.id));assert.ok(!JSON.stringify(n).includes('Pat Private'));
  await f.call(cap,'patch','/api/me/notification-preferences',{team:false});await f.call(m1,'post','/api/teams/leave',{});assert.equal((await f.inbox(cap,'TEAM')).length,2);
 });

 test('PUSH-08 without FCM credentials nothing is sent; the sender is inert',async t=>{
  let calls=0;const f=await fixture(t,{fcm:false,fetchImpl:async()=>{calls++;throw Error('must not be called');}});
  const a=await f.signup(),b=await f.signup(),r=await f.run(a);await f.call(a,'put','/api/me/devices',{token:tok(),appVersion:'1.0'});
  await f.call(b,'put',`/api/runs/${r.id}/kudos`);await f.app.locals.push.drain();
  assert.equal(f.app.locals.push.enabled,false);assert.equal(await f.app.locals.push.deliver(randomUUID()),'off');assert.equal(calls,0);
 });

 function fakeFcm({sendStatus=200,sendBody={name:'projects/x/messages/1'}}={}){
  const sent=[],auth=[];let status=sendStatus,body=sendBody;
  const fetchImpl=async(url,init)=>{
   if(String(url).includes('oauth2')){auth.push(String(init.body));return {ok:true,status:200,json:async()=>({access_token:'tkn',expires_in:3600})};}
   sent.push({url:String(url),headers:init.headers,body:JSON.parse(init.body)});return {ok:status<300,status,json:async()=>body};
  };
  return {fetchImpl,sent,auth,set:(s,b)=>{status=s;body=b??{};}};
 }

 test('PUSH-09 push: HTTP v1 request, signed OAuth JWT, data target, kudos collapse sends once, no secrets in logs',async t=>{
  const fake=fakeFcm(),f=await fixture(t,{fcm:true,fetchImpl:fake.fetchImpl}),owner=await f.signup(),g1=await f.signup({name:'Zed Pusher'}),g2=await f.signup(),r=await f.run(owner),token=tok();
  await f.call(owner,'put','/api/me/devices',{token,appVersion:'1.0'});
  await f.call(g1,'put',`/api/runs/${r.id}/kudos`);await f.app.locals.push.drain();
  assert.equal(fake.sent.length,1);const m=fake.sent[0];
  assert.equal(m.url,'https://fcm.googleapis.com/v1/projects/territory-test/messages:send');assert.equal(m.headers.authorization,'Bearer tkn');
  assert.equal(m.body.message.token,token);assert.deepEqual(m.body.message.notification,{title:'New kudos',body:'Zed Pusher gave kudos to your run.'});
  assert.deepEqual([m.body.message.data.type,m.body.message.data.targetKind,m.body.message.data.targetId],['KUDOS','run',r.id]);assert.ok(!JSON.stringify(m.body).includes('§'));
  const assertion=new URLSearchParams(fake.auth[0]).get('assertion'),[h,p,s]=assertion.split('.');assert.equal(JSON.parse(Buffer.from(h,'base64url')).alg,'RS256');
  const claim=JSON.parse(Buffer.from(p,'base64url'));assert.deepEqual([claim.iss,claim.scope],['sender@territory-test.iam.example','https://www.googleapis.com/auth/firebase.messaging']);assert.ok(s.length>100);
  await f.call(g2,'put',`/api/runs/${r.id}/kudos`);await f.app.locals.push.drain();assert.equal(fake.sent.length,1,'collapsed kudos do not push again');assert.equal(fake.auth.length,1,'access token cached');
  const logged=f.logs.join('\n');assert.ok(!logged.includes(token)&&!logged.includes('tkn')&&!logged.includes('PRIVATE KEY')&&!logged.includes('Zed Pusher'));
 });

 test('PUSH-10 push skips: quiet hours (wrapping midnight and offset), push off, read, deleted account; delivers outside the window',async t=>{
  const fake=fakeFcm(),f=await fixture(t,{fcm:true,fetchImpl:fake.fetchImpl}),a=await f.signup(),b=await f.signup();
  await f.call(a,'put','/api/me/devices',{token:tok(),appVersion:'1.0'});
  const mk=()=>prisma.notification.create({data:{userId:a.user.id,type:'KUDOS',title:'t',body:'b'}}).then(x=>x.id);
  const push=f.app.locals.push,wrap=m=>((m%1440)+1440)%1440,utc=new Date().getUTCHours()*60+new Date().getUTCMinutes();
  // a window that wraps midnight and contains "now" in the user's local time (UTC+5:30 by default), then one that does not
  const local=wrap(utc+330);
  await f.call(a,'patch','/api/me/notification-preferences',{quietStartMin:wrap(local-120),quietEndMin:wrap(local+120)});
  assert.equal(await push.deliver(await mk()),'quiet');
  await f.call(a,'patch','/api/me/notification-preferences',{utcOffsetMin:330-720});// 12 h away: outside the window
  assert.equal(await push.deliver(await mk()),'sent');assert.equal(fake.sent.length,1);
  await f.call(a,'patch','/api/me/notification-preferences',{pushEnabled:false});assert.equal(await push.deliver(await mk()),'push_off');
  await f.call(a,'patch','/api/me/notification-preferences',{pushEnabled:true});
  const read=await mk();await prisma.notification.update({where:{id:read},data:{readAt:new Date()}});assert.equal(await push.deliver(read),'skipped');
  assert.equal(await push.deliver(randomUUID()),'missing');assert.equal(fake.sent.length,1);
  await prisma.user.update({where:{id:a.user.id},data:{deletionAt:new Date()}});assert.equal(await push.deliver(await mk()),'skipped');
  void b;
 });

 test('PUSH-11 invalid tokens are removed, transient failures keep them, a flood cap limits pushes',async t=>{
  const fake=fakeFcm(),f=await fixture(t,{fcm:true,fetchImpl:fake.fetchImpl}),a=await f.signup(),token=tok();
  await f.call(a,'put','/api/me/devices',{token,appVersion:'1.0'});
  const mk=()=>prisma.notification.create({data:{userId:a.user.id,type:'KUDOS',title:'t',body:'b'}}).then(x=>x.id);
  fake.set(500,{error:{status:'INTERNAL'}});assert.equal(await f.app.locals.push.deliver(await mk()),'failed');assert.equal(await prisma.device.count({where:{fcmToken:token}}),1);
  fake.set(403,{});assert.equal(await f.app.locals.push.deliver(await mk()),'failed');assert.equal(await prisma.device.count({where:{fcmToken:token}}),1);
  fake.set(400,{error:{status:'INVALID_ARGUMENT',message:'payload'}});assert.equal(await f.app.locals.push.deliver(await mk()),'failed');assert.equal(await prisma.device.count({where:{fcmToken:token}}),1,'a payload error is not a dead token');
  fake.set(404,{error:{status:'NOT_FOUND',details:[{errorCode:'UNREGISTERED'}]}});assert.equal(await f.app.locals.push.deliver(await mk()),'failed');assert.equal(await prisma.device.count({where:{fcmToken:token}}),0);
  const t2=tok();await f.call(a,'put','/api/me/devices',{token:t2,appVersion:'1.0'});
  fake.set(400,{error:{status:'INVALID_ARGUMENT',details:[{fieldViolations:[{field:'message.token'}]}]}});await f.app.locals.push.deliver(await mk());assert.equal(await prisma.device.count({where:{fcmToken:t2}}),0);
  const t3=tok();await f.call(a,'put','/api/me/devices',{token:t3,appVersion:'1.0'});fake.set(200,{});fake.sent.length=0;
  for(let i=0;i<35;i++)await f.app.locals.push.deliver(await mk());assert.ok(fake.sent.length<=30,`flood cap, sent ${fake.sent.length}`);
 });

 test('PUSH-12 a notification that never commits is never pushed',async t=>{
  const fake=fakeFcm(),f=await fixture(t,{fcm:true,fetchImpl:fake.fetchImpl});
  f.app.locals.push.schedule(randomUUID());await f.app.locals.push.drain();assert.equal(fake.sent.length,0);
 });

 test('PUSH-13 export lists own settings and devices without tokens; deletion erases preferences, devices and notices; redacts names elsewhere',async t=>{
  const f=await fixture(t),a=await f.signup({name:'Erin Export'}),b=await f.signup(),ra=await f.run(a),rb=await f.run(b),token=tok();
  await f.call(a,'patch','/api/me/notification-preferences',{team:false});await f.call(a,'put','/api/me/devices',{token,appVersion:'1.2.3'});
  await f.call(a,'put',`/api/runs/${rb.id}/kudos`);await f.call(b,'put',`/api/runs/${ra.id}/kudos`);
  const started=await f.call(a,'post','/api/me/export',{});await f.app.locals.profileJobs.drain();
  const out=await f.call(a,'get',`/api/me/export/${started.body.export.id}`);assert.equal(out.status,200);
  assert.equal(out.body.notificationSettings.team,false);assert.equal(out.body.pushDevices.length,1);assert.equal(out.body.pushDevices[0].appVersion,'1.2.3');
  assert.ok(!JSON.stringify(out.body).includes(token));assert.ok(!JSON.stringify(out.body).includes('§'));assert.ok(out.body.notifications.some(n=>n.title==='Kudos'));
  assert.equal((await f.call(a,'delete','/api/me',{confirmation:'DELETE',password})).status,204);
  assert.equal(await prisma.notificationPreference.count({where:{userId:a.user.id}}),0);assert.equal(await prisma.device.count({where:{userId:a.user.id}}),0);assert.equal(await prisma.notification.count({where:{userId:a.user.id}}),0);
  const left=JSON.stringify(await prisma.notification.findMany({where:{userId:b.user.id}}));assert.ok(!left.includes('Erin Export')&&!left.includes(a.user.id),'the deleted runner is no longer named in other inboxes');
 });
};
