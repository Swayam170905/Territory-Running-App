'use strict';
// Pure logic of the wider-gap features (no database).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const h3=require('h3-js');
const {planRoute,PlanError}=require('../src/territory/plan');
const {routeCells}=require('../src/territory/cells');
const {seasonPlacements,finalRanks,noticeText,sortPlacements,TOP_N}=require('../src/seasons/service');
const {liveBody,plainBody,LIVE_TITLE}=require('../src/notifications/live-loss');
const {splitBody,marker}=require('../src/notifications/refs');
const {paceTarget}=require('../src/runs/validation');

const at=(lat,lng)=>({lat,lng});
test('route plan snaps straight legs to a contiguous, de-duplicated cell chain',()=>{
  const r=planRoute([at(12.97,77.59),at(12.975,77.59)]);
  assert.ok(r.distanceM>540&&r.distanceM<580);
  assert.equal(new Set(r.cells).size,r.cells.length);
  for(let i=1;i<r.cells.length;i++)assert.ok(h3.gridDistance(r.cells[i-1],r.cells[i])<=1);
  const back=planRoute([at(12.97,77.59),at(12.975,77.59),at(12.97,77.59)]);
  assert.deepEqual(back.cells,r.cells,'out and back crosses the same cells once');assert.ok(back.distanceM>2*r.distanceM-2);
});
test('route plan rejects bad waypoint counts, long legs and long routes',()=>{
  assert.throws(()=>planRoute([at(1,1)]),PlanError);
  assert.throws(()=>planRoute(Array.from({length:26},(_,i)=>at(1+i*1e-4,1))),PlanError);
  assert.throws(()=>planRoute([at(12,77),at(12.1,77)]),e=>e.code==='LEG_TOO_LONG');
  const zig=Array.from({length:7},(_,i)=>at(12+(i%2)*.08,77+i*.001));
  assert.throws(()=>planRoute(zig),e=>e.code==='ROUTE_TOO_LONG');
});
test('OUTBACK-UNIT route cells list a cell crossed twice in the same run once',()=>{
  const start=Date.parse('2026-11-01T06:00:00Z');
  const pts=Array.from({length:200},(_,seq)=>({seq,lat:12.97+(seq<100?seq:199-seq)*.00002,lng:77.59,recordedAt:new Date(start+seq*1000).toISOString(),accuracyM:5,provider:'gps',isMock:false}));
  const both=routeCells(pts),out=routeCells(pts.slice(0,100));
  assert.deepEqual(both,out);assert.equal(new Set(both).size,both.length);
});
const row=(userId,o={})=>({userId,regionId:null,hexes:0,distanceM:0,runs:0,...o});
test('season placements: ties share a rank so a tie at 10th makes both eligible; 12th is not',()=>{
  const rows=Array.from({length:12},(_,i)=>row(`u${String(i).padStart(2,'0')}`,{distanceM:[12,11,10,9,8,7,6,5,4,3,3,1][i]*1000}));
  const p=seasonPlacements(rows);
  assert.equal(p.size,11);assert.equal(p.get('u09')[0].rank,10);assert.equal(p.get('u10')[0].rank,10);assert.ok(!p.has('u11'));
  const tied=seasonPlacements([row('a',{runs:2}),row('b',{runs:2}),row('c',{runs:1})]);
  assert.deepEqual([...tied].map(([u,l])=>[u,l[0].rank]),[['a',1],['b',1],['c',3]]);
});
test('season placements: empty boards, zero values and region boards',()=>{
  assert.equal(seasonPlacements([]).size,0);
  assert.equal(seasonPlacements([row('a'),row('b')]).size,0,'zero values are never ranked');
  const rows=[...Array.from({length:TOP_N},(_,i)=>row(`g${i}`,{runs:100-i})),row('local',{runs:1,regionId:'r1'})];
  const p=seasonPlacements(rows,new Map([['r1','Jayanagar']]));
  assert.deepEqual(p.get('local'),[{metric:'runs',scope:'region',regionName:'Jayanagar',rank:1,value:1}]);
});
test('final ranks order by territory then distance, ties share',()=>{
  const r=finalRanks([row('a',{hexes:5,distanceM:10}),row('b',{hexes:5,distanceM:10}),row('c',{hexes:5,distanceM:20}),row('d',{distanceM:99})]);
  assert.deepEqual([...r].sort(),[['a',2],['b',2],['c',1],['d',4]]);
});
test('season notice names the best placement first, overall before region',()=>{
  const list=[{metric:'runs',scope:'region',regionName:'X',rank:1},{metric:'distance',scope:'global',regionName:null,rank:1},{metric:'hexes',scope:'global',regionName:null,rank:3}];
  assert.equal(sortPlacements(list)[0].metric,'distance');
  const n=noticeText({name:'Season 2'},list);
  assert.equal(n.title,'Season 2 has ended');assert.equal(n.body,'You finished #1 for distance overall. You placed on 3 leaderboards. Open your season card.');
});
test('live ping copy never names the capturer and falls back to "near you"',()=>{
  assert.equal(liveBody(1,null),'1 cell just lost near you. Captured by another runner.');
  assert.equal(liveBody(3,'Jayanagar'),'3 cells just lost in Jayanagar. Captured by another runner.');
  assert.equal(plainBody(2),'2 of your cells were captured by another runner.');
  assert.ok(LIVE_TITLE.length<=100);
});
test('notification markers carry map and season targets and never leak as text',()=>{
  const id='0b8f8a8e-2f4b-4c51-9a7e-1d1c2b3a4f5e';
  for(const kind of ['map','season'])assert.deepEqual(splitBody(`Body${marker({kind,id})}`),{text:'Body',target:{kind,id}});
  assert.equal(marker({kind:'other',id}),'');
});
test('pace target validation: whole seconds, faster bound first, 2:00 to 20:00 per km',()=>{
  assert.ok(paceTarget.safeParse({minSecPerKm:300,maxSecPerKm:330}).success);
  for(const bad of [{minSecPerKm:330,maxSecPerKm:300},{minSecPerKm:119,maxSecPerKm:300},{minSecPerKm:300,maxSecPerKm:1201},{minSecPerKm:300.2,maxSecPerKm:330},{minSecPerKm:300,maxSecPerKm:330,x:1}])
    assert.equal(paceTarget.safeParse(bad).success,false);
});
