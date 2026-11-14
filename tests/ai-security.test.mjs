import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {clinicalSafetyReport} from '../ai.mjs';

const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'medx-security-'));
const srv=spawn(process.execPath,['server.mjs'],{cwd:path.resolve('.'),env:{...process.env,PORT:String(port),MEDX_DB_PATH:path.join(temp,'test.sqlite'),MEDX_SEED_DEMO:'1',GEMINI_API_KEY:'',OPENAI_API_KEY:''}});
let errors='';srv.stderr.on('data',x=>errors+=x);
const base=`http://127.0.0.1:${port}`;
async function req(route,method='GET',body,cookie){const r=await fetch(`${base}/api/${route}`,{method,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{'content-type':'application/json','x-medx-request':'1'}:{})},body:body!==undefined?JSON.stringify(body):undefined});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')}}
async function login(role){let r=await req('login','POST',{email:role+'@example.com',password:'MedXdemo2026!'});assert.equal(r.status,200,JSON.stringify(r.data));return r.cookie.split(';')[0]}
for(let i=0;i<30;i++){try{if((await req('health')).status===200)break}catch{}await delay(90)}
test('local clinical checks detect recorded resistance and matching allergy',()=>{
 const x=clinicalSafetyReport({patient:{allergies:'Amoxicillin'},prescriptions:[{drug:'Amoxicillin',status:'active',code:'RX-TEST'}],tests:[{status:'completed',organism:'E. coli',sample_type:'Urine',collected_at:'2026-10-10',antibiotics:[{drug:'Amoxicillin',level:'R',mic:4}]}]});
 assert.ok(x.warnings.some(y=>y.source==='allergy'));
 assert.ok(x.warnings.some(y=>y.source==='resistance'));
 assert.equal(x.sensitivities[0].status,'R');
});
test('AI report uses access control, and generative AI requires configured provider',async()=>{
 const doctor=await login('doctor'),patient=await login('patient');
 const pts=(await req('patients','GET',undefined,doctor)).data.patients;
 const alisher=pts.find(x=>x.name==='Alisher Karimov');
 const report=await req('ai/overview?patient_id='+alisher.id,'GET',undefined,doctor);
 assert.equal(report.status,200,JSON.stringify(report.data));
 assert.ok(report.data.report.sensitivities.length);
 const denied=await req('ai/overview?patient_id='+alisher.id,'GET',undefined,patient);
 assert.equal(denied.status,403);
 assert.equal((await req('ai/generate','POST',{question:'Natija nimani anglatadi?',consent:true},doctor)).status,503);
});
test('professional self-registration is blocked, admin can create accounts',async()=>{
 const prohibited=await req('register','POST',{name:'Fake Clinician',email:'faker1@example.com',role:'doctor',password:'Realpass1234!'});
 assert.equal(prohibited.status,403);
 const admin=await login('admin');
 const created=await req('admin/users','POST',{name:'Dr. New',email:'newdoctor@example.com',role:'doctor'},admin);
 assert.equal(created.status,201,JSON.stringify(created.data));
 assert.ok(created.data.temporary_password.length>18);
 const access=await req('login','POST',{email:'newdoctor@example.com',password:created.data.temporary_password});
 assert.equal(access.status,200,JSON.stringify(access.data));
 const change=await req('account/password','POST',{current_password:created.data.temporary_password,new_password:'NewPassWord123456!' },access.cookie.split(';')[0]);
 assert.equal(change.status,200);
 const old=await req('login','POST',{email:'newdoctor@example.com',password:created.data.temporary_password});
 assert.equal(old.status,401);
 const newer=await req('login','POST',{email:'newdoctor@example.com',password:'NewPassWord123456!'});
 assert.equal(newer.status,200);
});
test('prescription cancellation, reminders skip, and inventory deletion work',async()=>{
 const doctor=await login('doctor'),pharmacy=await login('pharmacy'),patient=await login('patient');
 const pts=(await req('patients','GET',undefined,doctor)).data.patients;
 const pat=pts.find(x=>x.name==='Alisher Karimov');
 const rx=await req('prescriptions','POST',{patient_id:pat.id,drug:'Azithromycin',dosage:'500mg',frequency:'1 mahal',duration_days:5},doctor);
 assert.equal(rx.status,201,JSON.stringify(rx.data));
 const cancelled=await req(`prescriptions/${rx.data.id}/cancel`,'POST',{},doctor);
 assert.equal(cancelled.status,200);
 const verified=await req('verify?code='+rx.data.code,'GET',undefined,pharmacy);
 assert.equal(verified.data.prescription.status,'cancelled');
 const reminders=(await req('reminders','GET',undefined,patient)).data.reminders;
 const pending=reminders.find(x=>!x.taken_at&&!x.skipped_at);
 assert.ok(pending);
 assert.equal((await req(`reminders/${pending.id}/skip`,'POST',{},patient)).status,200);
 const updated=(await req('reminders','GET',undefined,patient)).data.reminders.find(x=>x.id===pending.id);
 assert.ok(updated.skipped_at);
 const item=await req('inventory','POST',{name:'Sinov Inventar 500mg',quantity:8,min_qty:1,unit_price:1500,category:'Test'},pharmacy);
 assert.equal(item.status,201);
 assert.equal((await req(`inventory/${item.data.id}`,'DELETE',undefined,pharmacy)).status,200);
 assert.equal((await req('inventory','GET',undefined,pharmacy)).data.inventory.some(x=>x.id===item.data.id),false);
});
after(()=>{srv.kill();fs.rmSync(temp,{recursive:true,force:true});});