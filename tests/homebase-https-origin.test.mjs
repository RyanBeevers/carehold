import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectionOrigins,connectionReturn} from '../worker/homebase-redirect-origin.ts';
test('Carehold pins the browser origin and preserves the local upstream-only exception',()=>{
 const home='https://home.example',source='https://care.example';
 assert.deepEqual(connectionOrigins(undefined,source,source,home),{home,source,secure:true});
 for(const bad of [undefined,'http://home.example','https://home.example/','https://home.example/path','https://user@home.example','https://home.invalid',source])assert.equal(connectionOrigins(undefined,source,source,bad),null);
 assert.equal(connectionOrigins(undefined,'https://foreign.example',source,home),null);
 assert.equal(connectionOrigins('true','http://127.0.0.1:8793','http://localhost:8793',undefined)?.secure,false);
 assert.equal(connectionReturn(home,'id'),home+'/connections#care=id');
});
