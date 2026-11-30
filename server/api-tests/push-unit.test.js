'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {generateKeyPairSync}=require('node:crypto');
const {readConfig}=require('../src/config');
const {inQuietHours}=require('../src/notifications/preferences');
const {splitBody,marker}=require('../src/notifications/refs');

const base={DATABASE_URL:'postgresql://u:p@localhost:5432/db',CORS_ORIGINS:'http://localhost:5173',JWT_ACCESS_SECRET:'a'.repeat(48),REFRESH_TOKEN_DERIVATION_SECRET:'b'.repeat(48)};
const at=(h,m)=>new Date(Date.UTC(2026,10,27,h,m));

test('PUSH-U1 quiet hours: same-day and midnight-wrapping windows, UTC offset, no window',()=>{
  assert.equal(inQuietHours({quietStartMin:null,quietEndMin:null,utcOffsetMin:330},at(3,0)),false);
  assert.equal(inQuietHours(null,at(3,0)),false);
  const night={quietStartMin:1320,quietEndMin:420,utcOffsetMin:0};
  assert.deepEqual([at(22,0),at(23,59),at(0,0),at(6,59),at(7,0),at(12,0),at(21,59)].map(d=>inQuietHours(night,d)),[true,true,true,true,false,false,false]);
  const day={quietStartMin:600,quietEndMin:660,utcOffsetMin:0};
  assert.deepEqual([at(9,59),at(10,0),at(10,59),at(11,0)].map(d=>inQuietHours(day,d)),[false,true,true,false]);
  assert.equal(inQuietHours({...night,utcOffsetMin:330},at(16,30)),true,'16:30 UTC is 22:00 in UTC+5:30');
  assert.equal(inQuietHours({...night,utcOffsetMin:-300},at(2,0)),false,'02:00 UTC is 21:00 in UTC-5');
});

test('PUSH-U2 notification target marker round-trips and ignores look-alikes',()=>{
  const id='11111111-2222-4333-8444-555555555555';
  assert.deepEqual(splitBody(`Hi${marker({kind:'run',id})}`),{text:'Hi',target:{kind:'run',id}});
  assert.equal(marker({kind:'admin',id}),'');assert.equal(marker(null),'');
  assert.deepEqual(splitBody('plain'),{text:'plain',target:null});assert.deepEqual(splitBody(null),{text:null,target:null});
  assert.deepEqual(splitBody('x §run:not-a-uuid'),{text:'x §run:not-a-uuid',target:null});
});

test('PUSH-U3 FCM config: off when unset, parsed from file or JSON, key never enumerable, bad input rejected without echoing it',()=>{
  assert.equal(readConfig(base).fcm,null);
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
  const key=JSON.stringify({project_id:'territory-demo',client_email:'x@territory-demo.iam.example',private_key:privateKey});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fcm-')),file=path.join(dir,'key.json');fs.writeFileSync(file,key);
  try{
    for(const env of [{FCM_SERVICE_ACCOUNT_FILE:file},{FCM_SERVICE_ACCOUNT_JSON:key}]){
      const {fcm}=readConfig({...base,...env});
      assert.equal(fcm.projectId,'territory-demo');assert.equal(fcm.privateKey,privateKey);
      assert.ok(!JSON.stringify(fcm).includes('PRIVATE KEY'));assert.ok(!Object.keys(fcm).includes('privateKey'));
    }
    assert.equal(readConfig({...base,FCM_SERVICE_ACCOUNT_FILE:file,FCM_PROJECT_ID:'other-project'}).fcm.projectId,'other-project');
    for(const env of [{FCM_SERVICE_ACCOUNT_FILE:path.join(dir,'missing.json')},{FCM_SERVICE_ACCOUNT_JSON:'{not json secret-value'},{FCM_SERVICE_ACCOUNT_JSON:'{"project_id":"territory-demo"}'},{FCM_SERVICE_ACCOUNT_JSON:key,FCM_PROJECT_ID:'Bad ID!'}])
      assert.throws(()=>readConfig({...base,...env}),e=>/Firebase service account|project id/.test(e.message)&&!e.message.includes('secret-value'));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
