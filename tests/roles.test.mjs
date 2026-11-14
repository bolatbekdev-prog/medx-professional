import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const port=await new Promise(ok=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const v=s.address().port;s.close(()=>ok(v))})});
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'medx-role-'));
const proc=spawn(process.execPath,['server-legacy.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),MEDX_DB_PATH:path.join(folder,'test.sqlite'),MEDX_SEED_DEMO:'1',NODE_ENV:'development',VERCEL:''}});
let stderr='';proc.stderr.on('data',x=>stderr+=x.toString());
after(()=>{proc.kill();fs.rmSync(folder,{recursive:true,force:true})});
async function send(endpoint,method='GET',data,cookie){
 const r=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{'content-type':'application/json','x-medx-request':'1'}:{})},body:data===undefined?undefined:JSON.stringify(data)});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')};
}
let ready=false;for(let i=0;i<60;i++){try{if((await send('health')).status===200){ready=true;break}}catch{}await delay(80)}
assert.ok(ready,stderr);
async function login(email,password,expected_role,cookie){return send('login','POST',{email,password,...(expected_role?{expected_role}:{})},cookie)}

test('patient cannot enter professional panels, registration cannot forge role',async()=>{
 const email='patient@example.com',password='MedXdemo2026!';
 for(const role of ['doctor','lab','pharmacy','admin']){
   const r=await login(email,password,role);assert.equal(r.status,403);assert.equal(r.cookie,null);
 }
 const p=await login(email,password,'patient');assert.equal(p.status,200);assert.equal(p.body.user.role,'patient');
 assert.equal((await send('users','GET',undefined,p.cookie.split(';')[0])).status,403);
 assert.equal((await send('register','POST',{name:'Unauthorized doctor',role:'doctor',email:'fake-doc@example.com',password:'password01234567',age:25,phone:'+998901112233'})).status,403);
 const created=await send('register','POST',{name:'Test patient',role:'patient',email:'new-patient@example.com',password:'password01234567',age:25,phone:'+998901112233'});
 assert.equal(created.status,201);assert.equal((await login('new-patient@example.com','password01234567','doctor')).status,403);
});

test('admin-created doctor, laboratory and pharmacy accounts enter only their own role',async()=>{
 const admin=await login('admin@example.com','MedXdemo2026!','admin');assert.equal(admin.status,200);
 const cookie=admin.cookie.split(';')[0];
 for(const role of ['doctor','lab','pharmacy']){
   const email='staff-'+role+'@example.com';
   const created=await send('admin/users','POST',{name:'Test '+role,email,role},cookie);
   assert.equal(created.status,201,JSON.stringify(created.body));assert.equal(created.body.role,role);
   const right=await login(email,created.body.temporary_password,role);
   assert.equal(right.status,200);assert.equal(right.body.user.role,role);
   const wrong=await login(email,created.body.temporary_password,'patient');
   assert.equal(wrong.status,403);
   const staffCookie=right.cookie.split(';')[0];
   const ok=role==='doctor'?'patients':role==='lab'?'tests':'inventory';
   assert.equal((await send(ok,'GET',undefined,staffCookie)).status,200);
   const denied=role==='doctor'?'inventory':role==='lab'?'inventory':'tests';
   assert.equal((await send(denied,'GET',undefined,staffCookie)).status,403);
 }
});
test('logging in with doctor credentials replaces a previous patient session',async()=>{
 const p=await login('patient@example.com','MedXdemo2026!','patient');
 const d=await login('doctor@example.com','MedXdemo2026!','doctor',p.cookie.split(';')[0]);
 assert.equal(d.status,200);assert.equal(d.body.user.role,'doctor');
 assert.equal((await send('me','GET',undefined,d.cookie.split(';')[0])).body.user.role,'doctor');
});
