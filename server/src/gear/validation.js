'use strict';
const {z}=require('zod');
const id=z.uuid().transform(value=>value.toLowerCase());
const text=max=>z.string().max(200).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)).transform(v=>v.trim().replace(/\s+/g,' ')).pipe(z.string().min(1).max(max));
const brand=text(40).or(z.literal('').transform(()=>null)).nullable();
const distance=z.number().int().min(0).max(100000000);
const create=z.strictObject({
  name:text(60),
  brand:brand.optional(),
  kind:z.enum(['SHOES']).default('SHOES'),
  startDistanceM:distance.default(0),
  retireAtM:z.number().int().min(1).max(100000000).nullable().optional(),
});
const update=z.strictObject({
  name:text(60).optional(),
  brand:brand.optional(),
  startDistanceM:distance.optional(),
  retireAtM:z.number().int().min(1).max(100000000).nullable().optional(),
}).refine(v=>Object.keys(v).length>0);
const list=z.strictObject({retired:z.enum(['true','false']).optional()});
const params=z.strictObject({id});
const empty=z.strictObject({});
module.exports={id,create,update,list,params,empty};
