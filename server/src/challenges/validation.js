'use strict';
const {z}=require('zod');
const {cursorField}=require('../http/pagination');
const MAX_PAGE=50,DEFAULT_LIST_PAGE=30,DEFAULT_BOARD_PAGE=20,MAX_BOARD_OFFSET=10000;
const id=z.uuid().transform(value=>value.toLowerCase());
const params=z.strictObject({id});
const empty=z.strictObject({});
const list=z.strictObject({status:z.enum(['current','past']).default('current'),limit:z.coerce.number().int().min(1).max(MAX_PAGE).default(DEFAULT_LIST_PAGE),cursor:cursorField});
// Leaderboards are ranked windows, so they page by offset (rank) rather than cursor.
const board=z.strictObject({limit:z.coerce.number().int().min(1).max(MAX_PAGE).default(DEFAULT_BOARD_PAGE),offset:z.coerce.number().int().min(0).max(MAX_BOARD_OFFSET).default(0)});
module.exports={id,params,empty,list,board};
