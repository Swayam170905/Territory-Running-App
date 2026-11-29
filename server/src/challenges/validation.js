'use strict';
const {z}=require('zod');
const id=z.uuid().transform(value=>value.toLowerCase());
const params=z.strictObject({id});
const empty=z.strictObject({});
const list=z.strictObject({status:z.enum(['current','past']).default('current'),limit:z.coerce.number().int().min(1).max(50).default(30)});
const board=z.strictObject({limit:z.coerce.number().int().min(1).max(50).default(20),offset:z.coerce.number().int().min(0).max(10000).default(0)});
module.exports={id,params,empty,list,board};
