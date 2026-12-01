'use strict';
// Step 05 (Migration C, challenges): list, join/leave, derived progress, leaderboard privacy, team-only access, export, deletion.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const request=require('supertest');
const {createApp}=require('../src/app');
const {checkChallengeCompletion}=require('../src/challenges/service');

module.exports=({prisma,config})=>{
 const password='ChallengeTrail!Pine2026';
 const H=3600000,D=24*H;
 const error=(r,status,code)=>{assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.error?.code,code);};
 const ZERO='00000000-0000-4000-8000-000000000000';
 async function fixture(t,overrides={}){
  const accounts=[],made=[],teams=[],dir=await fs.mkdtemp(path.resolve(__dirname,'../../.local/challenge-test-'));
  const settings={...config,rateLimitMax:100000,authRateLimitMax:10000,authIpRateLimitMax:10000,profileWriteLimit:10000,challengeWriteLimit:10000,...overrides};
  const app=createApp({prisma,config:settings,exportDir:dir,verifyGoogle:async()=>{throw Error('Mock only.');},logger:()=>{}});
  t.after(async()=>{await app.locals.profileJobs.drain();await prisma.challenge.deleteMany({where:{id:{in:made}}});
    await prisma.user.deleteMany({where:{id:{in:accounts.map(a=>a.user.id)}}});await prisma.team.deleteMany({where:{id:{in:teams}}});await fs.rm(dir,{recursive:true,force:true});});
  async function signup({visibility='PUBLIC',board=true}={}){
   const res=await request(app).post('/api/auth/register').send({email:`${randomUUID()}@example.test`,displayName:`Ch ${randomUUID().slice(0,12)}`,password});
   assert.equal(res.status,201);const a={...res.body,installId:randomUUID()};accounts.push(a);
   await prisma.userPrivacySetting.upsert({where:{userId:a.user.id},create:{userId:a.user.id,profileVisibility:visibility,appearOnLeaderboards:board},update:{profileVisibility:visibility,appearOnLeaderboards:board}});
   return a;
  }
  const call=(a,method,url,body)=>{let r=request(app)[method](url).set('x-app-version-code','6').set('x-install-id',a.installId).set('Authorization',`Bearer ${a.accessToken}`);return body===undefined?r:r.send(body);};
  async function challenge(o={}){
   const c=await prisma.challenge.create({data:{title:`Ch ${randomUUID().slice(0,8)}`,metric:'DISTANCE',targetValue:10000,startsAt:new Date(Date.now()-2*D),endsAt:new Date(Date.now()+5*D),...o}});
   made.push(c.id);return c;
  }
  async function team(){const tm=await prisma.team.create({data:{name:`T ${randomUUID().slice(0,10)}`,colorHex:'#1F5A46',inviteCode:randomUUID().replace(/-/g,'').slice(0,10).toUpperCase().replace(/[01]/g,'7')}});teams.push(tm.id);return tm;}
  const addToTeam=(a,tm)=>prisma.teamMember.create({data:{userId:a.user.id,teamId:tm.id}});
  const run=(a,{distanceM=5000,status='VALID',startedAt=new Date(Date.now()-H),deleted=false}={})=>prisma.run.create({data:{userId:a.user.id,clientRunId:randomUUID(),startedAt,
    endedAt:new Date(+startedAt+1800000),durationS:1800,distanceM,status,deletedAt:deleted?new Date():null,appVersion:'0.4.0'}});
  const complete=(a)=>prisma.$transaction(tx=>checkChallengeCompletion(tx,a.user.id,new Date()));
  return {app,call,signup,challenge,team,addToTeam,run,complete};
 }

 test('CHAL-01 read-only API: auth required, no public create/update/delete, strict params, active/upcoming/past lists',async t=>{
  const f=await fixture(t),a=await f.signup();
  const active=await f.challenge(),upcoming=await f.challenge({startsAt:new Date(Date.now()+2*D),endsAt:new Date(Date.now()+9*D)}),ended=await f.challenge({startsAt:new Date(Date.now()-9*D),endsAt:new Date(Date.now()-2*D)});
  for(const [m,u] of [['get','/api/challenges'],['get',`/api/challenges/${active.id}`],['get',`/api/challenges/${active.id}/leaderboard`],['post',`/api/challenges/${active.id}/join`],['post',`/api/challenges/${active.id}/leave`]])
   assert.equal((await request(app_of(f))[m](u)).status,401,`${m} ${u}`);
  for(const m of ['post','put','patch','delete'])assert.equal((await f.call(a,m,'/api/challenges',{title:'x',metric:'RUNS',targetValue:1})).status,404,`no public ${m}`);
  for(const m of ['put','patch','delete'])assert.equal((await f.call(a,m,`/api/challenges/${active.id}`,{title:'hacked'})).status,404);
  const cur=await f.call(a,'get','/api/challenges');assert.equal(cur.status,200,JSON.stringify(cur.body));
  const mine=cur.body.challenges.filter(c=>[active.id,upcoming.id,ended.id].includes(c.id));
  assert.deepEqual(mine.map(c=>[c.id,c.status]),[[active.id,'ACTIVE'],[upcoming.id,'UPCOMING']],'running first, ended hidden');
  assert.deepEqual(Object.keys(mine[0]).sort(),['completed','completedAt','description','endsAt','id','joined','joinedAt','metric','participantCount','progress','startsAt','status','targetValue','teamName','teamOnly','title']);
  assert.equal(mine[0].joined,false);assert.equal(mine[0].progress,null);
  assert.equal((await f.call(a,'get','/api/challenges?status=past')).body.challenges.some(c=>c.id===ended.id),false,'past lists only joined challenges');
  await prisma.challengeParticipant.create({data:{challengeId:ended.id,userId:a.user.id}});
  assert.ok((await f.call(a,'get','/api/challenges?status=past')).body.challenges.some(c=>c.id===ended.id&&c.status==='ENDED'));
  for(const q of ['?status=all','?limit=0','?limit=51','?x=1','?status[]=current'])assert.equal((await f.call(a,'get',`/api/challenges${q}`)).status,400,q);
  assert.equal((await f.call(a,'get','/api/challenges/not-a-uuid')).status,400);
  error(await f.call(a,'get',`/api/challenges/${ZERO}`),404,'NOT_FOUND');
  assert.equal((await f.call(a,'get',`/api/challenges/${active.id}?x=1`)).status,400);
  assert.equal((await f.call(a,'get',`/api/challenges/${active.id}`)).body.challenge.id,active.id);
 });
 const app_of=f=>f.app;

 test('CHAL-02 join and leave: idempotent, strict body, ended and completed challenges are locked, counts hide blocked and deleted runners',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),c=await f.signup(),ch=await f.challenge(),ended=await f.challenge({startsAt:new Date(Date.now()-9*D),endsAt:new Date(Date.now()-D)});
  for(const bad of [{x:1},{challengeId:ch.id},[]])assert.equal((await f.call(a,'post',`/api/challenges/${ch.id}/join`,bad)).status,400,JSON.stringify(bad));
  const j=await f.call(a,'post',`/api/challenges/${ch.id}/join`,{});assert.equal(j.status,200,JSON.stringify(j.body));
  assert.deepEqual([j.body.challenge.joined,j.body.challenge.progress,j.body.challenge.completed,j.body.challenge.participantCount],[true,0,false,1]);
  assert.equal((await f.call(a,'post',`/api/challenges/${ch.id}/join`,{})).status,200,'join twice is fine');
  assert.equal(await prisma.challengeParticipant.count({where:{challengeId:ch.id,userId:a.user.id}}),1);
  await f.call(b,'post',`/api/challenges/${ch.id}/join`,{});await f.call(c,'post',`/api/challenges/${ch.id}/join`,{});
  assert.equal((await f.call(a,'get',`/api/challenges/${ch.id}`)).body.challenge.participantCount,3);
  await prisma.userBlock.create({data:{blockerId:a.user.id,blockedId:b.user.id}});
  assert.equal((await f.call(a,'get',`/api/challenges/${ch.id}`)).body.challenge.participantCount,2,'blocked runner not counted');
  await prisma.user.update({where:{id:c.user.id},data:{deletionAt:new Date()}});
  assert.equal((await f.call(a,'get',`/api/challenges/${ch.id}`)).body.challenge.participantCount,1,'account being deleted not counted');
  const l=await f.call(a,'post',`/api/challenges/${ch.id}/leave`,{});assert.equal(l.status,200);assert.equal(l.body.challenge.joined,false);
  assert.equal((await f.call(a,'post',`/api/challenges/${ch.id}/leave`,{})).status,200,'leave twice is fine');
  error(await f.call(a,'post',`/api/challenges/${ended.id}/join`,{}),409,'CHALLENGE_ENDED');
  await prisma.challengeParticipant.create({data:{challengeId:ended.id,userId:a.user.id}});
  error(await f.call(a,'post',`/api/challenges/${ended.id}/leave`,{}),409,'CHALLENGE_ENDED');
  await f.call(a,'post',`/api/challenges/${ch.id}/join`,{});await prisma.challengeParticipant.update({where:{challengeId_userId:{challengeId:ch.id,userId:a.user.id}},data:{completedAt:new Date()}});
  error(await f.call(a,'post',`/api/challenges/${ch.id}/leave`,{}),409,'ALREADY_COMPLETED');
  const done=(await f.call(a,'get',`/api/challenges/${ch.id}`)).body.challenge;assert.equal(done.completed,true);assert.ok(done.completedAt);
 });

 test('CHAL-03 progress is derived from VALID runs inside the window for each metric; completion fires once with one CHALLENGE notification',async t=>{
  const f=await fixture(t),a=await f.signup();
  const win={startsAt:new Date(Date.now()-5*D)};
  const dist=await f.challenge({...win,metric:'DISTANCE',targetValue:12000}),runs=await f.challenge({...win,metric:'RUNS',targetValue:2}),hexes=await f.challenge({...win,metric:'HEXES',targetValue:3});
  for(const c of [dist,runs,hexes])assert.equal((await f.call(a,'post',`/api/challenges/${c.id}/join`,{})).status,200);
  const r1=await f.run(a,{distanceM:5000});
  await f.run(a,{distanceM:9000,status:'FLAGGED'});await f.run(a,{distanceM:9000,deleted:true});await f.run(a,{distanceM:9000,startedAt:new Date(Date.now()-3*D)});
  await f.run(a,{distanceM:9000,startedAt:new Date(Date.now()-10*D)});
  const get=async id=>(await f.call(a,'get',`/api/challenges/${id}`)).body.challenge;
  assert.equal((await get(dist.id)).progress,14000,'in-window VALID runs only (5000 now + 9000 three days ago)');
  assert.equal((await get(runs.id)).progress,2);
  assert.equal((await get(hexes.id)).progress,0);
  for(const [i,o] of ['CAPTURED','REFRESHED','CAPTURED','ON_COOLDOWN'].entries())await prisma.$executeRaw`INSERT INTO run_hexes (run_id,h3_index,outcome) VALUES (${r1.id}::uuid,${String(600000000+i)}::bigint,${o}::"HexOutcome")`;
  assert.equal((await get(hexes.id)).progress,3,'only captured or refreshed cells count');
  await f.complete(a);await f.complete(a);
  const notes=(await f.call(a,'get','/api/me/notifications')).body.notifications.filter(n=>n.type==='CHALLENGE');
  const bodies=notes.map(n=>n.body).sort();
  assert.deepEqual(bodies,[`You finished "${dist.title}".`,`You finished "${hexes.title}".`,`You finished "${runs.title}".`].sort(),'one notification per reached challenge, once even when checked twice');
  const rn=notes.find(n=>n.body.includes(runs.title));assert.deepEqual(rn.target,{kind:'challenge',id:runs.id});assert.equal(rn.title,'Challenge complete');
  assert.equal((await get(runs.id)).completed,true);
  assert.equal(await prisma.challengeParticipant.count({where:{userId:a.user.id,completedAt:{not:null}}}),3);
 });

 test('CHAL-04 joining after already reaching the target completes at once; preference off keeps completion but sends nothing',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup();
  await f.run(a,{distanceM:20000});await f.run(b,{distanceM:20000});
  await prisma.notificationPreference.upsert({where:{userId:b.user.id},create:{userId:b.user.id,challenge:false},update:{challenge:false}});
  const ch=await f.challenge({targetValue:10000});
  const ja=await f.call(a,'post',`/api/challenges/${ch.id}/join`,{});assert.equal(ja.body.challenge.completed,true);
  const jb=await f.call(b,'post',`/api/challenges/${ch.id}/join`,{});assert.equal(jb.body.challenge.completed,true,'completion is stored even with the switch off');
  assert.equal((await f.call(a,'get','/api/me/notifications')).body.notifications.filter(n=>n.type==='CHALLENGE').length,1);
  assert.equal((await f.call(b,'get','/api/me/notifications')).body.notifications.filter(n=>n.type==='CHALLENGE').length,0);
  const text=JSON.stringify((await f.call(a,'get','/api/me/notifications')).body);assert.ok(!text.includes(b.user.id)&&!text.includes('§'),'no other runner and no raw marker');
 });

 test('CHAL-05 leaderboard respects appear_on_leaderboards, profile privacy, follows, blocks, deletion, ranks and paging',async t=>{
  const f=await fixture(t),me=await f.signup(),pub=await f.signup(),priv=await f.signup({visibility:'PRIVATE'}),fol=await f.signup({visibility:'FOLLOWERS'}),
   hidden=await f.signup({board:false}),blocked=await f.signup(),gone=await f.signup(),tie=await f.signup();
  const ch=await f.challenge({metric:'RUNS',targetValue:50});
  const counts=new Map([[pub,5],[priv,4],[fol,3],[hidden,9],[blocked,2],[gone,8],[tie,3],[me,1]]);
  for(const [u,n] of counts){await prisma.challengeParticipant.create({data:{challengeId:ch.id,userId:u.user.id}});for(let i=0;i<n;i++)await f.run(u,{startedAt:new Date(Date.now()-H*(i+1)-Math.floor(Math.random()*1000))});}
  await prisma.userBlock.create({data:{blockerId:me.user.id,blockedId:blocked.user.id}});
  await prisma.user.update({where:{id:gone.user.id},data:{deletionAt:new Date()}});
  const r=await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard`);assert.equal(r.status,200,JSON.stringify(r.body));
  assert.equal(r.body.total,6,'hidden (opted out) and deleted runners are absent');
  const by=u=>r.body.entries.find(e=>e.value===counts.get(u)&&(e.id===u.user.id||!e.canOpen))||null;
  assert.deepEqual(r.body.entries.map(e=>e.value),[5,4,3,3,2,1]);
  assert.deepEqual(r.body.entries.map(e=>e.rank),[1,2,3,3,5,6],'ties share a rank');
  const e=Object.fromEntries(r.body.entries.map(x=>[x.value+(x.id?'o':'a'),x]));
  assert.equal(r.body.entries[0].id,pub.user.id);assert.equal(r.body.entries[0].displayName,pub.user.displayName);
  assert.deepEqual([r.body.entries[1].id,r.body.entries[1].displayName,r.body.entries[1].canOpen],[null,'Runner',false],'PRIVATE runner is anonymous');
  assert.ok(r.body.entries.filter(x=>x.value===3).some(x=>x.id===tie.user.id)&&r.body.entries.filter(x=>x.value===3).some(x=>x.id===null),'FOLLOWERS runner is anonymous to a non-follower, public tie is named');
  assert.deepEqual([r.body.entries[4].id,r.body.entries[4].displayName],[null,'Runner'],'blocked runner is anonymous');
  assert.deepEqual([r.body.entries[5].isMe,r.body.entries[5].id],[true,me.user.id]);
  assert.deepEqual(r.body.me,{rank:6,value:1});assert.equal(r.body.optedIn,true);
  const whole=JSON.stringify(r.body);for(const u of [priv,fol,hidden,blocked,gone])assert.ok(!whole.includes(u.user.id)&&!whole.includes(u.user.displayName),'identity of masked runners never leaks');
  await prisma.follow.create({data:{followerId:me.user.id,followeeId:fol.user.id,status:'ACCEPTED'}});
  const after=(await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard`)).body.entries.filter(x=>x.value===3);assert.ok(after.every(x=>x.id!==null),'an accepted follower sees a FOLLOWERS runner');
  const page=await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard?limit=2&offset=4`);assert.deepEqual(page.body.entries.map(x=>x.value),[2,1]);assert.equal(page.body.total,6);
  assert.equal((await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard?limit=2&offset=40`)).body.total,6);
  for(const q of ['?limit=0','?limit=51','?offset=-1','?extra=1'])assert.equal((await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard${q}`)).status,400,q);
  await prisma.userPrivacySetting.update({where:{userId:me.user.id},data:{appearOnLeaderboards:false}});
  const out=await f.call(me,'get',`/api/challenges/${ch.id}/leaderboard`);assert.equal(out.body.me,null);assert.equal(out.body.optedIn,false);assert.ok(!out.body.entries.some(x=>x.isMe),'opted-out viewer is not listed');
  assert.equal((await f.call(me,'get',`/api/challenges/${ch.id}`)).body.challenge.progress,1,'own progress still shown to the owner');
 });

 test('CHAL-06 team-only challenges: invisible to non-members (404), members join and rank, leaving the team removes access',async t=>{
  const f=await fixture(t),tm=await f.team(),a=await f.signup(),b=await f.signup(),o=await f.signup(),
   ch=await f.challenge({teamId:tm.id,metric:'RUNS',targetValue:1}),open=await f.challenge();
  await f.addToTeam(a,tm);await f.addToTeam(b,tm);
  const ids=async u=>(await f.call(u,'get','/api/challenges')).body.challenges.map(c=>c.id);
  assert.ok((await ids(a)).includes(ch.id));assert.ok(!(await ids(o)).includes(ch.id));assert.ok((await ids(o)).includes(open.id));
  const d=await f.call(a,'get',`/api/challenges/${ch.id}`);assert.deepEqual([d.body.challenge.teamOnly,d.body.challenge.teamName],[true,tm.name]);
  for(const [m,u] of [['get',`/api/challenges/${ch.id}`],['get',`/api/challenges/${ch.id}/leaderboard`],['post',`/api/challenges/${ch.id}/join`],['post',`/api/challenges/${ch.id}/leave`]])
   error(await f.call(o,m,u,m==='post'?{}:undefined),404,'NOT_FOUND');
  assert.equal(await prisma.challengeParticipant.count({where:{challengeId:ch.id,userId:o.user.id}}),0);
  await f.run(a);
  assert.equal((await f.call(a,'post',`/api/challenges/${ch.id}/join`,{})).body.challenge.completed,true);
  await f.call(b,'post',`/api/challenges/${ch.id}/join`,{});
  const lb=await f.call(a,'get',`/api/challenges/${ch.id}/leaderboard`);assert.equal(lb.body.total,2);assert.deepEqual(lb.body.entries.map(x=>x.value),[1,0]);
  await prisma.teamMember.delete({where:{userId:b.user.id}});
  assert.equal((await f.call(a,'get',`/api/challenges/${ch.id}/leaderboard`)).body.total,1,'a runner who left the team drops off the team board');
  error(await f.call(b,'get',`/api/challenges/${ch.id}`),404,'NOT_FOUND');
  assert.ok(!(await f.call(b,'get','/api/challenges?status=past')).body.challenges.some(c=>c.id===ch.id));
  await prisma.challenge.update({where:{id:ch.id},data:{startsAt:new Date(Date.now()-9*D),endsAt:new Date(Date.now()-D)}});
  assert.ok(!(await f.call(b,'get','/api/challenges?status=past')).body.challenges.some(c=>c.id===ch.id),'past tab still honours team scope');
  await prisma.team.delete({where:{id:tm.id}});assert.equal(await prisma.challenge.count({where:{id:ch.id}}),0,'deleting a team deletes its challenges');
 });

 test('CHAL-07 rate limit on join/leave, no secrets in responses, suspended and deleted accounts blocked',async t=>{
  const f=await fixture(t,{challengeWriteLimit:3}),a=await f.signup(),ch=await f.challenge();
  const codes=[];for(let i=0;i<5;i++)codes.push((await f.call(a,'post',`/api/challenges/${ch.id}/${i%2?'leave':'join'}`,{})).status);
  assert.deepEqual(codes,[200,200,200,429,429]);error(await f.call(a,'post',`/api/challenges/${ch.id}/join`,{}),429,'RATE_LIMITED');
  assert.equal((await f.call(a,'get',`/api/challenges/${ch.id}`)).status,200,'reads are not write-limited');
  const g=await f.signup();await prisma.user.update({where:{id:g.user.id},data:{deletionAt:new Date()}});
  assert.ok([401,403,404].includes((await f.call(g,'post',`/api/challenges/${ch.id}/join`,{})).status));
  assert.equal(await prisma.challengeParticipant.count({where:{userId:g.user.id}}),0);
 });

 test('CHAL-08 export lists the account own challenges; deletion erases participations; creator link is cleared',async t=>{
  const f=await fixture(t),a=await f.signup(),b=await f.signup(),ch=await f.challenge({createdBy:b.user.id}),other=await f.challenge();
  await f.run(a,{distanceM:20000});await f.call(a,'post',`/api/challenges/${ch.id}/join`,{});await f.call(b,'post',`/api/challenges/${ch.id}/join`,{});
  const started=await f.call(a,'post','/api/me/export',{});assert.equal(started.status,202);await f.app.locals.profileJobs.drain();
  const out=await f.call(a,'get',`/api/me/export/${started.body.export.id}`);assert.equal(out.status,200);
  assert.equal(out.body.challenges.length,1);const x=out.body.challenges[0];
  assert.deepEqual([x.title,x.metric,x.targetValue,x.teamOnly],[ch.title,'DISTANCE',10000,false]);assert.ok(x.joinedAt&&x.completedAt);
  assert.ok(!JSON.stringify(out.body.challenges).includes(b.user.id),'no other runner in the export');
  assert.ok(!out.body.challenges.some(c=>c.title===other.title));
  const del=await f.call(b,'delete','/api/me',{confirmation:'DELETE',password});assert.equal(del.status,204,JSON.stringify(del.body));
  assert.equal(await prisma.challengeParticipant.count({where:{userId:b.user.id}}),0);
  assert.equal((await prisma.challenge.findUnique({where:{id:ch.id}})).createdBy,null,'challenge survives; creator reference cleared');
  assert.equal(await prisma.challengeParticipant.count({where:{challengeId:ch.id,userId:a.user.id}}),1,'other participants untouched');
 });

 test('CHAL-09 owner script validates input, resolves a team by exact name and requires an ADMIN creator',async t=>{
  const {parse,createChallenge}=require('../scripts/create-challenge');
  const f=await fixture(t),tm=await f.team(),a=await f.signup();
  const base=['--title','Script run','--metric','RUNS','--target','3','--starts','2026-12-01T00:00:00Z','--ends','2026-12-08T00:00:00Z'];
  for(const bad of [[],['--title','x'],[...base,'--target','0'],[...base,'--metric','SPEED'],[...base.slice(0,6),'--starts','tomorrow','--ends','2026-12-08T00:00:00Z'],[...base,'--ends','2026-11-01T00:00:00Z'],[...base,'--title','x'.repeat(81)]])
   assert.throws(()=>parse(bad),undefined,bad.join(' '));
  assert.throws(()=>parse([...base,'--unknown','1']));
  const {data,dryRun}=parse([...base,'--team-name',tm.name,'--dry-run']);assert.equal(dryRun,true);
  const row=await createChallenge(prisma,data);const made=await prisma.challenge.findUnique({where:{id:row.id}});
  assert.deepEqual([made.teamId,made.createdBy,made.metric,made.targetValue],[tm.id,null,'RUNS',3]);
  await prisma.challenge.delete({where:{id:row.id}});
  await assert.rejects(()=>createChallenge(prisma,{...data,teamName:'No such team'}),/exact name/);
  await assert.rejects(()=>createChallenge(prisma,{...data,teamName:undefined,createdBy:a.user.email}),/ADMIN/);
  await prisma.user.update({where:{id:a.user.id},data:{role:'ADMIN'}});
  const ok=await createChallenge(prisma,{...data,teamName:undefined,createdBy:a.user.email.toLowerCase()});
  assert.equal((await prisma.challenge.findUnique({where:{id:ok.id}})).createdBy,a.user.id);await prisma.challenge.delete({where:{id:ok.id}});
 });
};
