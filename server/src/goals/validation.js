'use strict';
const {z}=require('zod');
const id=z.uuid().transform(value=>value.toLowerCase());
const finite=z.number().finite();

const GoalMetric=z.enum(['DISTANCE','RUNS','HEXES']);
const GoalPeriod=z.enum(['WEEK','MONTH','YEAR']);

const create=z.strictObject({
  metric:GoalMetric,
  period:GoalPeriod,
  targetValue:finite.int().min(1).max(1000000),
});

const archive=z.strictObject({});

const list=z.strictObject({
  limit:z.coerce.number().int().min(1).max(50).default(20),
  cursor:z.string().max(256).optional(),
});

const params=z.strictObject({id:id});
const empty=z.strictObject({});

module.exports={id,create,archive,list,params,empty};
