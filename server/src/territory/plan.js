'use strict';
const h3=require('h3-js');
const {haversine}=require('../runs/math');
const {RESOLUTION}=require('./cells');
// Route planner without a routing engine: each leg between two waypoints is a straight line, sampled every
// SAMPLE_M metres and snapped to res-11 cells. The chain is ordered and each cell appears once (a run claims a
// cell once however often it crosses it, see run_hexes primary key).
const SAMPLE_M=10,MAX_WAYPOINTS=25,MAX_LEG_M=10000,MAX_TOTAL_M=50000,MAX_CELLS=3000;
/**
 * Planner input error with a public code (mapped to 400 by the route).
 * @param {string} code Public error code.
 * @param {string} message Plain-English message.
 */
class PlanError extends Error{constructor(code,message){super(message);this.code=code;}}
/**
 * Straight-line route plan between waypoints, sampled every 10 m and snapped to resolution-11 cells.
 * @param {{lat:number,lng:number}[]} waypoints 2–25 waypoints.
 * @returns {{cells:string[],distanceM:number}} Ordered unique cells. Throws PlanError for too long legs or totals.
 */
function planRoute(waypoints){
  if(!Array.isArray(waypoints)||waypoints.length<2||waypoints.length>MAX_WAYPOINTS)throw new PlanError('INVALID_INPUT','Add between 2 and 25 points.');
  const seen=new Set(),cells=[];let distanceM=0;
  const add=cell=>{if(!seen.has(cell)){seen.add(cell);cells.push(cell);}};
  add(h3.latLngToCell(waypoints[0].lat,waypoints[0].lng,RESOLUTION));
  for(let i=1;i<waypoints.length;i++){
    const a=waypoints[i-1],b=waypoints[i],leg=haversine(a,b);
    if(leg>MAX_LEG_M)throw new PlanError('LEG_TOO_LONG','Keep each straight section under 10 km. Add a point in between.');
    distanceM+=leg;
    if(distanceM>MAX_TOTAL_M)throw new PlanError('ROUTE_TOO_LONG','Plan routes up to 50 km.');
    const steps=Math.max(1,Math.ceil(leg/SAMPLE_M));
    for(let s=1;s<=steps;s++){
      const t=s/steps;
      add(h3.latLngToCell(a.lat+(b.lat-a.lat)*t,a.lng+(b.lng-a.lng)*t,RESOLUTION));
      if(cells.length>MAX_CELLS)throw new PlanError('ROUTE_TOO_LONG','This route crosses too many areas. Make it shorter.');
    }
  }
  return {cells,distanceM:Math.round(distanceM)};
}
module.exports={planRoute,PlanError,MAX_WAYPOINTS,MAX_LEG_M,MAX_TOTAL_M,MAX_CELLS};
