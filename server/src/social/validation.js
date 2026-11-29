'use strict';
const {z}=require('zod');

// Unsafe in user text: C0/C1 controls (except newline where allowed), bidi overrides/isolates, zero-width and line/paragraph separators.
const CONTROL=/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u;
const INVISIBLE=/[\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/u;
const length=v=>[...v].length;
// Stored as plain text; clients render it as text (React escapes). No HTML is ever interpreted or generated.
function singleLine(max){
  return z.string().transform(v=>v.normalize('NFKC').replace(/\s+/gu,' ').trim())
    .refine(v=>length(v)<=max&&!CONTROL.test(v)&&!INVISIBLE.test(v));
}
function multiLine(max){
  return z.string().transform(v=>v.normalize('NFKC').replace(/\r\n?/g,'\n').replace(/[^\S\n]+/gu,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim())
    .refine(v=>length(v)<=max&&!CONTROL.test(v)&&!INVISIBLE.test(v));
}
const emptyToNull=schema=>schema.transform(v=>v===''?null:v);
const id=z.uuid().transform(v=>v.toLowerCase());

const editRun=z.strictObject({
  title:emptyToNull(singleLine(80)).nullable().optional(),
  description:emptyToNull(multiLine(500)).nullable().optional(),
  perceivedEffort:z.number().int().min(1).max(10).nullable().optional(),
  hiddenFromFeed:z.boolean().optional(),
  gearId:z.uuid().transform(v=>v.toLowerCase()).nullable().optional(),
}).refine(v=>Object.keys(v).length>0);
const commentBody=z.strictObject({body:multiLine(500).refine(v=>length(v)>=1)});
const reportBody=z.strictObject({
  targetType:z.enum(['RUN','COMMENT','USER']),targetId:id,
  reason:z.enum(['SPAM','HARASSMENT','INAPPROPRIATE','CHEATING','OTHER']),
  note:emptyToNull(multiLine(300)).nullable().optional(),
});
const empty=z.strictObject({});
const runParams=z.strictObject({id});
const commentParams=z.strictObject({id,commentId:id});
const userParams=z.strictObject({id});
const listQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(50).default(20),cursor:z.string().max(300).optional()});
module.exports={editRun,commentBody,reportBody,empty,runParams,commentParams,userParams,listQuery};
