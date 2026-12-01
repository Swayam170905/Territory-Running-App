'use strict';
const h3=require('h3-js');
const {haversine}=require('../runs/math');
// region_cells stores res-6 parents. A point inside one names that region; otherwise the closest region
// cell centre within MAX_NEAREST_M does. Further away returns null so copy never names a distant place.
const MAX_NEAREST_M=25000,PARENT_RES=6;
/**
 * Region containing a point, or the closest region within 25 km.
 * @param {object} tx Prisma client.
 * @param {{lat:number,lng:number}} point Point.
 * @returns {Promise<{id:string,name:string}|null>} Region or null when none is close.
 */
async function nearestRegion(tx,{lat,lng}){
  if(!Number.isFinite(lat)||!Number.isFinite(lng))return null;
  const rows=await tx.regionCell.findMany({select:{regionId:true,parentH3:true,region:{select:{id:true,name:true,city:true}}},orderBy:[{regionId:'asc'},{parentH3:'asc'}],take:5000});
  if(!rows.length)return null;
  const parent=h3.latLngToCell(lat,lng,PARENT_RES),exact=rows.find(r=>r.parentH3.toString(16)===parent);
  if(exact)return exact.region;
  let best=null;
  for(const r of rows){
    let d;try{const [rLat,rLng]=h3.cellToLatLng(r.parentH3.toString(16));d=haversine({lat,lng},{lat:rLat,lng:rLng});}catch{continue;}
    if(d<=MAX_NEAREST_M&&(!best||d<best.d))best={d,region:r.region};
  }
  return best?.region||null;
}
// Region of a stored hex (bigint h3 index).
/**
 * Region of a stored cell index.
 * @param {object} tx Prisma client.
 * @param {bigint} index Cell index.
 * @returns {Promise<{id:string,name:string}|null>} Region or null.
 */
async function regionOfHex(tx,index){
  if(index===null||index===undefined)return null;
  try{const [lat,lng]=h3.cellToLatLng(BigInt(index).toString(16));return nearestRegion(tx,{lat,lng});}catch{return null;}
}
module.exports={nearestRegion,regionOfHex,MAX_NEAREST_M};
