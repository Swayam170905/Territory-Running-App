'use strict';
const {haversine}=require('./math');
const {homeCentre,inHomeArea}=require('../profile/privacy');

// Compact, privacy-safe route preview for other people's eyes (feed cards, shared run detail).
// Output is a SHAPE only: integer coordinates on a 0..100 grid, no latitude/longitude, so it cannot
// locate anything. Home-area points are removed, hideRadiusM of path length is trimmed from both ends,
// and the result is simplified to a hard point/segment budget.
const MAX_POINTS=48,MAX_SEGMENTS=4,MIN_POINTS=2,GRID=100,MIN_TRIM_M=100,MIN_LENGTH_M=300,MAX_SOURCE_POINTS=5000;

/**
 * Decodes a Google encoded polyline.
 * @param {string} text Encoded polyline.
 * @returns {{lat:number,lng:number}[]} Points; stops at MAX_SOURCE_POINTS.
 */
function decodePolyline(text){
  const out=[];let i=0,lat=0,lng=0;
  const next=()=>{let result=0,shift=0,b;do{if(i>=text.length)return null;b=text.charCodeAt(i++)-63;result|=(b&31)<<shift;shift+=5;}while(b>=32&&shift<32);return result&1?~(result>>1):result>>1;};
  while(i<text.length&&out.length<MAX_SOURCE_POINTS){const a=next(),b=next();if(a===null||b===null)break;lat+=a;lng+=b;out.push({lat:lat/1e5,lng:lng/1e5});}
  return out;
}
function segmentsOf(summarySegments){
  if(!Array.isArray(summarySegments))return [];
  return summarySegments.filter(s=>typeof s==='string'&&s.length<=60000).slice(0,200).map(decodePolyline).filter(s=>s.length>1);
}
/**
 * Length of a point path.
 * @param {{lat:number,lng:number}[]} seg Points.
 * @returns {number} Metres (0 for fewer than two points).
 */
const pathLength=seg=>{let d=0;for(let i=1;i<seg.length;i++)d+=haversine(seg[i-1],seg[i]);return d;};
// Drops the first (or last) `metres` of path length from a point list.
function trimStart(seg,metres){
  let d=0;for(let i=1;i<seg.length;i++){d+=haversine(seg[i-1],seg[i]);if(d>=metres)return seg.slice(i);}return [];
}
/**
 * Trims a distance from the start of the first and end of the last segment (hides where a run starts and stops).
 * @param {Array<object[]>} segments Segments.
 * @param {number} metres Distance to trim at each end.
 * @returns {Array<object[]>} Trimmed segments; segments shorter than the trim disappear.
 */
function trimEnds(segments,metres){
  let segs=segments.map(s=>s.slice());
  const trimFront=list=>{let left=metres;while(list.length&&left>0){const len=pathLength(list[0]);if(len<=left){left-=len;list.shift();}else{list[0]=trimStart(list[0],left);left=0;}}return list;};
  segs=trimFront(segs);
  segs=trimFront(segs.reverse().map(s=>s.reverse())).reverse().map(s=>s.reverse());
  return segs.filter(s=>s.length>1);
}
function dp(points,tol){
  if(points.length<3)return points;
  const keep=new Uint8Array(points.length);keep[0]=keep[points.length-1]=1;const stack=[[0,points.length-1]];
  while(stack.length){const [a,b]=stack.pop();let far=-1,max=0;const A=points[a],B=points[b],dx=B.x-A.x,dy=B.y-A.y,len=Math.hypot(dx,dy);
    for(let i=a+1;i<b;i++){const P=points[i];const d=len===0?Math.hypot(P.x-A.x,P.y-A.y):Math.abs(dy*P.x-dx*P.y+B.x*A.y-B.y*A.x)/len;if(d>max){max=d;far=i;}}
    if(far>-1&&max>tol){keep[far]=1;stack.push([a,far],[far,b]);}}
  return points.filter((_,i)=>keep[i]);
}
const total=segs=>segs.reduce((n,s)=>n+s.length,0);

// summarySegments: run_signals.summary.routeSegments. privacy: {hideRoute, homeHex, hideRadiusM}.
// Returns null (never an empty shape) when there is nothing safe to show.
/**
 * Privacy-safe route shape for other viewers: 0–100 grid integers, home area removed, ends trimmed, simplified.
 * @param {object[]} summarySegments Stored summary segments (polylines).
 * @param {object|null} privacy Owner privacy settings.
 * @param {{owner?:boolean}} [options] Owner sees the untrimmed shape.
 * @returns {{segments:number[][][]}|null} Preview, or null when too little remains to draw.
 */
function buildRoutePreview(summarySegments,privacy,{owner=false}={}){
  if(!owner&&(!privacy||privacy.hideRoute!==false))return null;
  let segments=segmentsOf(summarySegments);
  if(!segments.length)return null;
  if(!owner){
    const home=homeCentre(privacy);
    if(home){const kept=[];for(const seg of segments){let cur=[];for(const p of seg){if(inHomeArea(home,p)){if(cur.length>1)kept.push(cur);cur=[];}else cur.push(p);}if(cur.length>1)kept.push(cur);}segments=kept;}
    const radius=Math.max(MIN_TRIM_M,Number(privacy.hideRadiusM)||0);
    // Too short to show anything once both ends are hidden.
    if(segments.reduce((n,s)=>n+pathLength(s),0)<Math.max(MIN_LENGTH_M,radius*2+50))return null;
    segments=trimEnds(segments,radius);
  }
  if(!segments.length)return null;
  // Biggest pieces first, bounded count.
  segments=segments.sort((a,b)=>b.length-a.length).slice(0,MAX_SEGMENTS);
  const all=segments.flat();
  const lat0=all.reduce((n,p)=>n+p.lat,0)/all.length,k=Math.cos(lat0*Math.PI/180);
  const xs=all.map(p=>p.lng*k),ys=all.map(p=>p.lat);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const span=Math.max(maxX-minX,maxY-minY);
  if(!(span>0))return null;
  const scale=GRID/span;
  let shaped=segments.map(s=>s.map(p=>({x:(p.lng*k-minX)*scale,y:(maxY-p.lat)*scale})));
  let tol=0.8;
  while(total(shaped)>MAX_POINTS&&tol<GRID){shaped=segments.map(s=>dp(s.map(p=>({x:(p.lng*k-minX)*scale,y:(maxY-p.lat)*scale})),tol));tol*=1.5;}
  shaped=shaped.map(s=>dp(s,tol>0.8?tol/1.5:0.8)).filter(s=>s.length>=MIN_POINTS);
  // A hard cap even if the tolerance loop ended early.
  let budget=MAX_POINTS;const out=[];
  for(const s of shaped){if(budget<MIN_POINTS)break;const take=s.length>budget?s.filter((_,i)=>i%Math.ceil(s.length/budget)===0||i===s.length-1).slice(0,budget):s;out.push(take);budget-=take.length;}
  if(!out.length)return null;
  const w=Math.round((maxX-minX)*scale),h=Math.round((maxY-minY)*scale);
  return {w:Math.max(1,Math.min(GRID,w)),h:Math.max(1,Math.min(GRID,h)),segments:out.map(s=>s.flatMap(p=>[Math.max(0,Math.min(GRID,Math.round(p.x))),Math.max(0,Math.min(GRID,Math.round(p.y)))]))};
}
module.exports={buildRoutePreview,trimEnds,pathLength,decodePolyline,MAX_POINTS,MAX_SEGMENTS};
