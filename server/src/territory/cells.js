'use strict';
const h3=require('h3-js');
const {haversine}=require('../runs/math');
const RESOLUTION=11;
const MAX_CELLS_PER_RUN=20000;
const MAX_FILL_STEPS=60;
const MAX_LINK_GAP_MS=30000;
const DEFAULT_MIN_ACCURACY_M=30,HEX_RADIX=16;
// Converts recorded points into the ordered set of res-11 cells the route crossed.
// Cells between two consecutive trusted fixes are filled with the H3 grid path.
// Chains break at pauses/segments, sequence or time gaps, rejected fixes and
// outliers, so no cell is invented across a gap.
function trustedPoint(p,{minAccuracyM,outliers}){
  return p.provider!=='network'&&p.isMock!==true&&p.accuracyM<=minAccuracyM&&!outliers.has(p.seq);
}
/**
 * Ordered resolution-11 cells a route crossed; gaps between trusted fixes are filled with the H3 grid path, never across pauses, time gaps or outliers.
 * @param {object[]} points Ordered points.
 * @param {{minAccuracyM?:number,outlierSeqs?:number[],pointMeta?:object}} [options] Accuracy threshold (default 30 m) and rejected sequences.
 * @returns {string[]} Unique cells, capped at MAX_CELLS_PER_RUN.
 */
function routeCells(points,{minAccuracyM=DEFAULT_MIN_ACCURACY_M,outlierSeqs=[],pointMeta={}}={}){
  const outliers=new Set(outlierSeqs),seen=new Set(),order=[];
  let previous=null;
  const add=cell=>{if(!seen.has(cell)&&seen.size<MAX_CELLS_PER_RUN){seen.add(cell);order.push(cell);}};
  for(const p of points){
    if(!trustedPoint(p,{minAccuracyM,outliers})){previous=null;continue;}
    const cell=h3.latLngToCell(p.lat,p.lng,RESOLUTION),stamp=+new Date(p.recordedAt),segment=pointMeta[p.seq]?.segmentId||null;
    const linked=previous&&previous.segment===segment&&p.seq===previous.seq+1&&stamp-previous.stamp<=MAX_LINK_GAP_MS&&haversine(previous,p)<=300;
    if(linked&&previous.cell!==cell){
      let path=[cell];
      try{const steps=h3.gridDistance(previous.cell,cell);if(steps<=MAX_FILL_STEPS)path=h3.gridPathCells(previous.cell,cell).slice(1);}catch{/* pentagon/far pair: keep endpoints only */}
      for(const step of path)add(step);
    }else add(cell);
    previous={seq:p.seq,lat:p.lat,lng:p.lng,stamp,segment,cell};
  }
  return order;
}
/**
 * H3 cell string → BIGINT index as stored in the database.
 * @param {string} cell Hex H3 cell.
 * @returns {bigint} Index.
 */
const toIndex=cell=>BigInt('0x'+cell);
/**
 * Stored BIGINT index → H3 cell string.
 * @param {bigint|string|number} index Index.
 * @returns {string} Hex H3 cell.
 */
const toCell=index=>BigInt(index).toString(HEX_RADIX);
module.exports={routeCells,toIndex,toCell,RESOLUTION,MAX_CELLS_PER_RUN};
