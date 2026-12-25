import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {clinicalSafetyReport, aiConfigured, generateAiSummary} from './ai.mjs';

const ROOT=path.dirname(fileURLToPath(import.meta.url));
const DBPATH=process.env.MEDX_DB_PATH||(process.env.VERCEL?'/tmp/medx.sqlite':path.join(ROOT,'data','medx.sqlite'));
fs.mkdirSync(path.dirname(DBPATH),{recursive:true});
let db=new DatabaseSync(DBPATH);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
const now=()=>new Date().toISOString();
const id=()=>crypto.randomUUID();
const all=(sql,...params)=>db.prepare(sql).all(...params);
const get=(sql,...params)=>db.prepare(sql).get(...params);
const run=(sql,...params)=>db.prepare(sql).run(...params);
const passhash=(password,salt=crypto.randomBytes(16).toString('hex'))=>`${salt}:${crypto.scryptSync(password,salt,64).toString('hex')}`;
const matchpass=(password,stored)=>{try{const[salt,hex]=stored.split(':');return crypto.timingSafeEqual(Buffer.from(hex,'hex'),crypto.scryptSync(password,salt,64))}catch{return false}};
const dateAfter=(hours)=>new Date(Date.now()+hours*3600000).toISOString();
const displayUserName=name=>name==='MedX Administrator'?'MedX Boshqaruv':name;
const safeuser=u=>u&&({id:u.id,name:displayUserName(u.name),email:u.email,role:u.role});

function migrate(){
 db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('doctor','patient','lab','pharmacy','admin')),phone TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS patients(id TEXT PRIMARY KEY,user_id TEXT UNIQUE REFERENCES users(id),doctor_id TEXT REFERENCES users(id),name TEXT NOT NULL,age INTEGER NOT NULL CHECK(age BETWEEN 0 AND 120),phone TEXT NOT NULL,address TEXT,allergies TEXT DEFAULT '',history TEXT DEFAULT '',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS lab_tests(id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),title TEXT NOT NULL,sample_type TEXT NOT NULL,organism TEXT DEFAULT '',laboratory TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','completed')),notes TEXT DEFAULT '',collected_at TEXT NOT NULL,created_by TEXT REFERENCES users(id),created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sensitivities(id TEXT PRIMARY KEY,test_id TEXT NOT NULL REFERENCES lab_tests(id) ON DELETE CASCADE,drug TEXT NOT NULL,level TEXT NOT NULL CHECK(level IN ('S','I','R')),mic REAL);
 CREATE TABLE IF NOT EXISTS prescriptions(id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),doctor_id TEXT NOT NULL REFERENCES users(id),drug TEXT NOT NULL,dosage TEXT NOT NULL,frequency TEXT NOT NULL,duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 365),instructions TEXT DEFAULT '',status TEXT NOT NULL CHECK(status IN ('active','dispensed','cancelled')),code TEXT UNIQUE NOT NULL,issued_at TEXT NOT NULL,dispensed_at TEXT);
 CREATE TABLE IF NOT EXISTS inventory(id TEXT PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,quantity INTEGER NOT NULL CHECK(quantity >= 0),min_qty INTEGER NOT NULL CHECK(min_qty >= 0),unit_price INTEGER NOT NULL CHECK(unit_price >= 0),expires_at TEXT,supplier TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS dispenses(id TEXT PRIMARY KEY,prescription_id TEXT UNIQUE NOT NULL REFERENCES prescriptions(id),inventory_id TEXT REFERENCES inventory(id),pharmacy_id TEXT NOT NULL REFERENCES users(id),quantity INTEGER NOT NULL,dispensed_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,prescription_id TEXT NOT NULL REFERENCES prescriptions(id),patient_id TEXT NOT NULL REFERENCES patients(id),scheduled_at TEXT NOT NULL,taken_at TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor_id TEXT REFERENCES users(id),action TEXT NOT NULL,resource TEXT NOT NULL,resource_id TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS bot_users(chat_id TEXT PRIMARY KEY,first_name TEXT DEFAULT '',last_name TEXT DEFAULT '',username TEXT DEFAULT '',language_code TEXT DEFAULT '',first_seen_at TEXT NOT NULL,last_seen_at TEXT NOT NULL,starts_count INTEGER NOT NULL DEFAULT 1);
 CREATE INDEX IF NOT EXISTS idx_patients_doctor ON patients(doctor_id);
 CREATE INDEX IF NOT EXISTS idx_labs_patient ON lab_tests(patient_id);
 CREATE INDEX IF NOT EXISTS idx_rx_patient ON prescriptions(patient_id);
 CREATE INDEX IF NOT EXISTS idx_reminders_patient ON reminders(patient_id);
 CREATE INDEX IF NOT EXISTS idx_audit_date ON audit(created_at);
 CREATE INDEX IF NOT EXISTS idx_bot_users_seen ON bot_users(last_seen_at);`);
}
function addUser(email,name,role){const uid=id();run('INSERT INTO users VALUES (?,?,?,?,?,?,?)',uid,name,email,passhash('MedXdemo2026!'),role,null,now());return uid}
function audit(user,action,resource,resourceId=''){run('INSERT INTO audit VALUES(?,?,?,?,?,?)',id(),user?.id||null,action,resource,resourceId,now())}
function seed(){if(get('SELECT COUNT(*) n FROM users').n||process.env.MEDX_SEED_DEMO!=='1')return;
 const doc=addUser('doctor@example.com','Dr. Smith','doctor');const pat=addUser('patient@example.com','Alisher Karimov','patient');const lab=addUser('lab@example.com','Markaziy tibbiy laboratoriya','lab');const ph=addUser('pharmacy@example.com','Shahar dorixonasi','pharmacy');addUser('admin@example.com','MedX Boshqaruv','admin');
 const people=[{name:'Alisher Karimov',age:28,phone:'+998 90 123 45 67',address:'Nukus',allergies:'Penicillin',history:'Kuzatuvda',user_id:pat},{name:'Dinoza Rashidova',age:32,phone:'+998 90 555 20 30',address:'Nukus',allergies:'',history:'Nazorat tekshiruvi'},{name:'Bobur Tursunov',age:36,phone:'+998 93 777 11 22',address:'Xo‘jayli',allergies:'',history:'Davolash jarayoni'}];
 const pts=[];for(const p of people){const pid=id();pts.push(pid);run('INSERT INTO patients VALUES(?,?,?,?,?,?,?,?,?,?)',pid,p.user_id||null,doc,p.name,p.age,p.phone,p.address,p.allergies,p.history,now())}
 for(const [i,def] of [{person:0,title:'Antibiotiklarga sezgirlik testi',sample:'Blood Culture',organism:'Staphylococcus aureus',status:'completed',items:[['Ciprofloxacin','S',0.5],['Amoxicillin','R',8],['Clindamycin','I',1]]},{person:0,title:'Qon tahlili',sample:'Qon',organism:'',status:'completed',items:[]},{person:1,title:'Antibiotiklarga sezgirlik testi',sample:'Urine',organism:'E. coli',status:'pending',items:[]},{person:2,title:'Siydik ekish',sample:'Urine',organism:'E. coli',status:'completed',items:[['Ciprofloxacin','S',0.25]]}].entries()){
   const x=def; const tid=id();run('INSERT INTO lab_tests VALUES(?,?,?,?,?,?,?,?,?,?,?)',tid,pts[x.person],x.title,x.sample,x.organism,'Markaziy tibbiy laboratoriya',x.status,i===0?'Namunada bakteriya aniqlandi.':'',now(),lab,now());for(const [drug,level,mic] of x.items)run('INSERT INTO sensitivities VALUES(?,?,?,?,?)',id(),tid,drug,level,mic)
 }
 const sampleRx=[{p:0,drug:'Ciprofloxacin',dose:'500mg',freq:'2 mahal',days:7,status:'active'},{p:1,drug:'Amoxicillin',dose:'250mg',freq:'3 mahal',days:10,status:'active'},{p:2,drug:'Azithromycin',dose:'500mg',freq:'1 mahal',days:3,status:'dispensed'},{p:0,drug:'Clindamycin',dose:'250mg',freq:'2 mahal',days:5,status:'active'},{p:1,drug:'Ceftriaxone',dose:'500mg',freq:'1 mahal',days:3,status:'dispensed'}];
 for(const x of sampleRx){const rid=id();run('INSERT INTO prescriptions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',rid,pts[x.p],doc,x.drug,x.dose,x.freq,x.days,'Ovqatdan keyin, shifokor ko‘rsatmasiga binoan',x.status,'RX-'+crypto.randomBytes(4).toString('hex').toUpperCase(),now(),x.status==='dispensed'?now():null);
   if(x.p===0&&x.status==='active'){for(let t=0;t<3;t++)run('INSERT INTO reminders(id,prescription_id,patient_id,scheduled_at,taken_at) VALUES(?,?,?,?,?)',id(),rid,pts[0],new Date(Date.now()+t*86400000).toISOString(),null)}
 }
 const meds=[['Amoxicillin 500mg','Antibiotik',150,20,25000,'2027-03-20','PharmaCorp'],['Ciprofloxacin 250mg','Antibiotik',30,30,35000,'2027-02-10','MedSupply'],['Azithromycin 500mg','Antibiotik',200,40,45000,'2027-12-20','BioMed'],['Doksisiklin 100mg','Antibiotik',25,30,28000,'2027-01-10','HealthMeds'],['Levofloxacin 500mg','Antibiotik',80,40,52000,'2027-05-25','MedSupply']];for(const m of meds)run('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?,?)',id(),...m,now());
}
function initializeDatabase() {
migrate();
if (!all('PRAGMA table_info(reminders)').some(x=>x.name==='skipped_at')) db.exec('ALTER TABLE reminders ADD COLUMN skipped_at TEXT');
// Production first-run setup: create the administrator from a private deployment secret.
// Do not enable demo data in production environments.
if (process.env.NODE_ENV==='production' && process.env.MEDX_SEED_DEMO==='1') throw Error('Production muhitda MEDX_SEED_DEMO=1 taqiqlangan');
const envAdminEmail = process.env.MEDX_ADMIN_EMAIL ? String(process.env.MEDX_ADMIN_EMAIL).trim().toLowerCase() : '';
const envAdminPass = process.env.MEDX_ADMIN_PASSWORD ? String(process.env.MEDX_ADMIN_PASSWORD) : '';
if (envAdminEmail && envAdminPass) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(envAdminEmail) || envAdminPass.length < 10) throw Error('MEDX_ADMIN_EMAIL/ MEDX_ADMIN_PASSWORD noto‘g‘ri');
  const existingAdmin = get('SELECT id, role FROM users WHERE email=?', envAdminEmail);
  if (!existingAdmin) {
    run('INSERT INTO users VALUES (?,?,?,?,?,?,?)',id(),'MedX Boshqaruv',envAdminEmail,passhash(envAdminPass),'admin',null,now());
  } else if (existingAdmin.role !== 'admin') {
    run('UPDATE users SET role=? WHERE id=?','admin',existingAdmin.id);
  }
}
seed();
}
initializeDatabase();
class HttpError extends Error{constructor(code,message){super(message);this.code=code}}
const bad=(s,m)=>{throw new HttpError(s,m)};
const must=(c,s,m)=>{if(!c)bad(s,m)};
const text=(x,max=200)=>String(x??'').trim().slice(0,max);
const parseIntSafe=(x,min,max)=>{const n=Number(x);return Number.isInteger(n)&&n>=min&&n<=max?n:null};
const tokenOf=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('medx_session='))?.split('=')[1];
const actorOf=req=>{const token=tokenOf(req);if(!token)return null;return get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',crypto.createHash('sha256').update(token).digest('hex'),now())||null};
const auth=(u,roles)=>{must(u,401,'Avval tizimga kiring');if(roles)must(roles.includes(u.role),403,'Bu amal uchun ruxsat yo‘q')};
const body=async req=>{const chunks=[];let size=0;for await(const buf of req){size+=buf.length;if(size>1024*1024)bad(413,'So‘rov juda katta');chunks.push(buf)}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}')}catch{bad(400,'Noto‘g‘ri JSON')}};
const output=(res,code,data,headers={})=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers});res.end(JSON.stringify(data))};
const roleNames={doctor:'Shifokor',patient:'Bemor',lab:'Laboratoriya',pharmacy:'Dorixona',admin:'Boshqaruv'};
const loginAttempts=new Map();
const aiAttempts=new Map();
const verifyAttempts=new Map();
const detailedRx=`SELECT r.*,p.name patient_name,p.allergies patient_allergies,p.phone patient_phone,u.name doctor_name FROM prescriptions r JOIN patients p ON p.id=r.patient_id JOIN users u ON u.id=r.doctor_id`;
const detailedTests=`SELECT t.*,p.name patient_name FROM lab_tests t JOIN patients p ON p.id=t.patient_id`;
function pVisible(u,p){return u.role==='doctor'&&p.doctor_id===u.id || u.role==='patient'&&p.user_id===u.id || u.role==='admin'}
function rxVisible(u,rx){if(['pharmacy','admin'].includes(u.role))return true;if(u.role==='doctor')return rx.doctor_id===u.id;if(u.role==='patient')return Boolean(get('SELECT 1 FROM patients WHERE id=? AND user_id=?',rx.patient_id,u.id));return false}
const days=(d)=>new Date(d).toISOString().slice(0,10);
function sendStatic(req,res,pathname){
 if(req.method!=='GET')bad(405,'Usulga ruxsat berilmagan');
 const filepath=pathname==='/'||(/^\/(doctor|lab|pharmacy|patient|admin|dashboard)(\/.*)?$/.test(pathname))?'/index.html':pathname;
 const file=path.join(ROOT,'public',filepath.replace(/^\/+/,''));
 must(file.startsWith(path.join(ROOT,'public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile(),404,'Sahifa topilmadi');
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'}[path.extname(file)]||'application/octet-stream';
 res.writeHead(200,{'content-type':mime,'x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; img-src 'self' data: https://telegram.org; style-src 'self' 'unsafe-inline'; script-src 'self' https://telegram.org; connect-src 'self'; font-src 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org; base-uri 'none'; form-action 'self'",'referrer-policy':'no-referrer','permissions-policy':'camera=(self), microphone=(), geolocation=()'});fs.createReadStream(file).pipe(res)
}
const tgEsc=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const formatTgDate=iso=>{try{return new Date(iso).toLocaleString('uz-UZ',{timeZone:'Asia/Tashkent',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})}catch{return String(iso||'').slice(0,16)}};
async function sendTgApi(token,method,payload){
  try{
    await fetch(`https://api.telegram.org/bot${token}/${method}`,{
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify(payload)
    });
  }catch(err){console.error('[MedX Telegram]',err.message)}
}
function recordBotUser(from,chatId,isStart){
  const cid=String(chatId);
  const existing=get('SELECT chat_id,starts_count FROM bot_users WHERE chat_id=?',cid);
  const first=text(from?.first_name||'',100);
  const last=text(from?.last_name||'',100);
  const username=text(from?.username||'',100);
  const lang=text(from?.language_code||'',16);
  const ts=now();
  if(!existing){
    run('INSERT INTO bot_users VALUES(?,?,?,?,?,?,?,?)',cid,first,last,username,lang,ts,ts,1);
    return {isNew:true};
  }
  run('UPDATE bot_users SET first_name=?,last_name=?,username=?,language_code=?,last_seen_at=?,starts_count=starts_count+? WHERE chat_id=?',first,last,username,lang,ts,isStart?1:0,cid);
  return {isNew:false};
}
function buildBotUsersMessages(){
  const todayStr=days(now());
  const rows=all('SELECT * FROM bot_users ORDER BY last_seen_at DESC LIMIT 200');
  const total=get('SELECT COUNT(*) n FROM bot_users').n;
  const todayCount=get('SELECT COUNT(*) n FROM bot_users WHERE substr(last_seen_at,1,10)=?',todayStr).n;
  const header=`👥 <b>Bot foydalanuvchilari</b>\n\n📊 Jami /start bosganlar: <b>${total} ta</b>\n🟢 Bugun faol: <b>${todayCount} ta</b>\n`;
  if(!rows.length)return [header+'\nHali hech kim /start bosmagan.'];
  const lines=rows.map((r,idx)=>{
    const fullName=tgEsc([r.first_name,r.last_name].filter(Boolean).join(' ')||'Nomsiz foydalanuvchi');
    const uname=r.username?` (@${tgEsc(r.username)})`:'';
    return `${idx+1}. <b>${fullName}</b>${uname}\n   ID: <code>${tgEsc(r.chat_id)}</code> · /start: ${r.starts_count}x · ${tgEsc(formatTgDate(r.last_seen_at))}`;
  });
  const chunks=[];
  let current=header+'\n';
  for(const line of lines){
    if((current+line+'\n\n').length>3800){
      chunks.push(current.trim());
      current='';
    }
    current+=line+'\n\n';
  }
  if(current.trim())chunks.push(current.trim());
  return chunks;
}
async function handleTelegramWebhook(req,res){
  const miniAppUrl=process.env.MINI_APP_URL||'https://medx-professional-web.vercel.app';
  if(req.method==='GET')return output(res,200,{ok:true,mini_app_url:miniAppUrl},{'x-medx-readonly':'1'});
  if(req.method!=='POST')return output(res,405,{error:'Method not allowed'},{'x-medx-readonly':'1'});
  const expected=process.env.TELEGRAM_WEBHOOK_SECRET;
  if(expected&&req.headers['x-telegram-bot-api-secret-token']!==expected)return output(res,403,{error:'Forbidden'},{'x-medx-readonly':'1'});
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)return output(res,200,{ok:true,configured:false},{'x-medx-readonly':'1'});
  const adminChatId=String(process.env.TELEGRAM_ADMIN_CHAT_ID||'').trim();
  const update=await body(req).catch(()=>null);
  if(!update)return output(res,200,{ok:true},{'x-medx-readonly':'1'});

  const cb=update.callback_query;
  if(cb?.id){
    const cbChatId=String(cb.message?.chat?.id||cb.from?.id||'');
    await sendTgApi(token,'answerCallbackQuery',{callback_query_id:cb.id});
    if(cb.data==='bot_users'&&adminChatId&&cbChatId===adminChatId){
      const msgs=buildBotUsersMessages();
      for(let i=0;i<msgs.length;i++){
        await sendTgApi(token,'sendMessage',{
          chat_id:cbChatId,
          text:msgs[i],
          parse_mode:'HTML',
          ...(i===msgs.length-1?{reply_markup:{inline_keyboard:[[{text:'🏥 MedX ni ochish',web_app:{url:miniAppUrl}}]]}}:{})
        });
      }
    }
    return output(res,200,{ok:true},{'x-medx-readonly':'1'});
  }

  const msg=update.message;
  const chatId=msg?.chat?.id;
  if(!chatId)return output(res,200,{ok:true},{'x-medx-readonly':'1'});
  const rawText=String(msg?.text||'').trim();
  const cmd=rawText.split(/\s+/)[0].split('@')[0].toLowerCase();
  const isOwner=Boolean(adminChatId&&String(chatId)===adminChatId);

  if(cmd==='/users'||cmd==='/stats'){
    if(!isOwner){
      await sendTgApi(token,'sendMessage',{chat_id:chatId,text:'Bu buyruq faqat mas’ul boshqaruv hisobi uchun ochiq.'});
      return output(res,200,{ok:true},{'x-medx-readonly':'1'});
    }
    const msgs=buildBotUsersMessages();
    for(let i=0;i<msgs.length;i++){
      await sendTgApi(token,'sendMessage',{
        chat_id:chatId,
        text:msgs[i],
        parse_mode:'HTML',
        ...(i===msgs.length-1?{reply_markup:{inline_keyboard:[[{text:'🏥 MedX ni ochish',web_app:{url:miniAppUrl}}]]}}:{})
      });
    }
    return output(res,200,{ok:true},{'x-medx-readonly':'1'});
  }

  const isStart=cmd==='/start';
  let dbChanged=false;
  if(msg.chat.type==='private'){
    const rec=recordBotUser(msg.from,chatId,isStart);
    dbChanged=true;
    if(rec.isNew&&adminChatId&&!isOwner){
      const fullName=tgEsc([msg.from?.first_name,msg.from?.last_name].filter(Boolean).join(' ')||'Nomsiz');
      const uname=msg.from?.username?` (@${tgEsc(msg.from.username)})`:'';
      const total=get('SELECT COUNT(*) n FROM bot_users').n;
      await sendTgApi(token,'sendMessage',{
        chat_id:adminChatId,
        text:`🆕 <b>Yangi bot foydalanuvchisi!</b>\n\n👤 ${fullName}${uname}\nID: <code>${tgEsc(chatId)}</code>\n📊 Jami: <b>${total} ta</b>`,
        parse_mode:'HTML'
      });
    }
  }

  if(isStart||cmd==='/help'||cmd==='/app'){
    const name=msg?.from?.first_name?`, ${msg.from.first_name}`:'';
    const keyboard=[[{text:'🏥 MedX ni ochish',web_app:{url:miniAppUrl}}]];
    if(isOwner)keyboard.push([{text:'👥 Foydalanuvchilar',callback_data:'bot_users'}]);
    await sendTgApi(token,'sendMessage',{
      chat_id:chatId,
      text:`Assalomu alaykum${name}! 🏥\n\nMedX — shifokor, bemor, laboratoriya va dorixona uchun yagona tibbiy boshqaruv platformasi.\n\nIlovani ochish uchun quyidagi tugmani bosing 👇`,
      reply_markup:{inline_keyboard:keyboard}
    });
  }
  return output(res,200,{ok:true},dbChanged?{}:{'x-medx-readonly':'1'});
}
async function api(req,res,url){const m=req.method,p=url.pathname;
 if(p==='/api/telegram')return handleTelegramWebhook(req,res);
 const u=actorOf(req);
 if(['POST','PUT','PATCH','DELETE'].includes(m)){const origin=req.headers.origin;const host=req.headers.host;if(origin&&new URL(origin).host!==host)bad(403,'Cross-origin so‘rov bloklandi');must(req.headers['x-medx-request']==='1',403,'Tasdiqlanmagan so‘rov')}
 if(p==='/api/health'&&m==='GET')return output(res,200,{ok:true,version:'2.0.0'});
 if(p==='/api/config'&&m==='GET')return output(res,200,{ai_enabled:aiConfigured(),demo_enabled:process.env.MEDX_SEED_DEMO==='1'});
 if(p==='/api/me'&&m==='GET')return output(res,200,{user:safeuser(u)});
 if(p==='/api/login'&&m==='POST'){const b=await body(req),email=text(b.email,160).toLowerCase(),password=String(b.password||'');const ip=req.socket?.remoteAddress||String(req.headers['x-forwarded-for']||'unknown').split(',')[0].trim(),limitKey=ip+':'+email,attempt=loginAttempts.get(limitKey)||{count:0,time:Date.now()};if(Date.now()-attempt.time>15*60000){attempt.count=0;attempt.time=Date.now()};must(attempt.count<12,429,'Ko‘p urinish. 15 daqiqadan so‘ng qayta urinib ko‘ring');const user=get('SELECT * FROM users WHERE email=?',email);if(!user||!matchpass(password,user.password_hash)){attempt.count++;loginAttempts.set(limitKey,attempt);bad(401,'Email yoki parol noto‘g‘ri')};loginAttempts.delete(limitKey);const expectedRole=text(b.expected_role,32);if(expectedRole){must(Object.hasOwn(roleNames,expectedRole),400,'Tanlangan rol noto‘g‘ri');must(user.role===expectedRole||user.role==='admin',403,`Bu hisob ${roleNames[user.role]} roliga tegishli. ${roleNames[expectedRole]} paneliga kirish uchun tashkilot yaratgan alohida hisob bilan kiring.`)}
   const token=crypto.randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE expires_at<=?',now());run('INSERT INTO sessions VALUES(?,?,?)',crypto.createHash('sha256').update(token).digest('hex'),user.id,dateAfter(168));audit(user,'login','session',user.id);return output(res,200,{user:safeuser(user)},{'set-cookie':`medx_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${req.socket?.encrypted||req.headers['x-forwarded-proto']==='https'?'; Secure':''}`})}
 if(p==='/api/logout'&&m==='POST'){if(u){const token=tokenOf(req);run('DELETE FROM sessions WHERE token_hash=?',crypto.createHash('sha256').update(token).digest('hex'));audit(u,'logout','session',u.id)}return output(res,200,{ok:true},{'set-cookie':'medx_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'})}
 if(p==='/api/register'&&m==='POST'){const b=await body(req),name=text(b.name,100),email=text(b.email,160).toLowerCase(),password=String(b.password||''),role=text(b.role,32),phone=text(b.phone,30);must(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),400,'Email noto‘g‘ri');must(name.length>=2,400,'Ismni kiriting');must(password.length>=10&&password.length<=128,400,'Parol kamida 10 ta belgidan iborat bo‘lsin');must(role==='patient',403,'Shifokor, laboratoriya va dorixona hisobi tashkilot tomonidan tasdiqlanadi');must(!get('SELECT id FROM users WHERE email=?',email),409,'Bu email ro‘yxatdan o‘tgan');const age=parseIntSafe(b.age,0,120);must(age!==null,400,'Bemor yoshini kiriting');const uid=id();db.exec('BEGIN IMMEDIATE');try{run('INSERT INTO users VALUES(?,?,?,?,?,?,?)',uid,name,email,passhash(password),role,phone,now());run('INSERT INTO patients VALUES(?,?,?,?,?,?,?,?,?,?)',id(),uid,null,name,age,phone,'','','',now());db.exec('COMMIT')}catch(err){db.exec('ROLLBACK');throw err}audit({id:uid},'register','user',uid);return output(res,201,{ok:true,message:'Hisob yaratildi. Endi tizimga kiring.'})}
 auth(u);

 // Explainable report is always available locally, generative AI only with an API key and explicit opt-in.
 if(p==='/api/ai/overview'&&m==='GET') {
   auth(u,['doctor','lab','pharmacy','admin']);
   let patient=null,tests=[],prescriptions=[];
   const patientId=text(url.searchParams.get('patient_id'),64);
   if(patientId) {
     patient=get('SELECT * FROM patients WHERE id=?',patientId);
     must(patient,404,'Bemor topilmadi');
     must(u.role==='admin'||(u.role==='doctor'&&patient.doctor_id===u.id)||(u.role==='lab'&&Boolean(get('SELECT 1 FROM lab_tests WHERE patient_id=? AND created_by=?',patientId,u.id)))||(u.role==='pharmacy'&&Boolean(get('SELECT 1 FROM dispenses d JOIN prescriptions r ON r.id=d.prescription_id WHERE r.patient_id=? AND d.pharmacy_id=?',patientId,u.id))),403,'Bemor ma’lumotlariga kirish huquqi yo‘q');
     const records=all('SELECT * FROM lab_tests WHERE patient_id=? ORDER BY collected_at DESC LIMIT 20',patientId);
     tests=records.map(t=>({...t,antibiotics:all('SELECT drug,level,mic FROM sensitivities WHERE test_id=?',t.id)}));
     prescriptions=all('SELECT drug,dosage,frequency,duration_days,status,code FROM prescriptions WHERE patient_id=? ORDER BY issued_at DESC LIMIT 30',patientId);
   }
   const report=clinicalSafetyReport({patient:patient||{},tests,prescriptions});
   return output(res,200,{report,ai_enabled:aiConfigured(),model:process.env.GEMINI_MODEL||process.env.OPENAI_MODEL||'gemini-3.8-flash'});
 }
 if(p==='/api/ai/generate'&&m==='POST') {
   auth(u,['doctor','lab','pharmacy','admin']);
   must(aiConfigured(),503,'AI API kaliti sozlanmagan. Serverda GEMINI_API_KEY ni o‘rnatish kerak.');
   const b=await body(req),patientId=text(b.patient_id,64),question=text(b.question,800);
   must(b.consent===true,400,'Shaxssizlantirilgan ma’lumotni AI provayderga yuborishga rozilik bering');
   must(question.length>=4&&question.length<=800,400,'Savol 4–800 belgi bo‘lishi kerak');
   const windowKey=u.id,previous=aiAttempts.get(windowKey)||{count:0,start:Date.now()};if(Date.now()-previous.start>60000){previous.count=0;previous.start=Date.now()};must(previous.count<8,429,'AI so‘rovlari limiti: bir daqiqada 8 ta');previous.count++;aiAttempts.set(windowKey,previous);
   let patient=null,tests=[],prescriptions=[];
   if(patientId){
     patient=get('SELECT * FROM patients WHERE id=?',patientId);
     must(patient,404,'Bemor topilmadi');
     must(u.role==='admin'||(u.role==='doctor'&&patient.doctor_id===u.id)||(u.role==='lab'&&Boolean(get('SELECT 1 FROM lab_tests WHERE patient_id=? AND created_by=?',patientId,u.id)))||(u.role==='pharmacy'&&Boolean(get('SELECT 1 FROM dispenses d JOIN prescriptions r ON r.id=d.prescription_id WHERE r.patient_id=? AND d.pharmacy_id=?',patientId,u.id))),403,'Bemor ma’lumotlariga ruxsat yo‘q');
     tests=all('SELECT * FROM lab_tests WHERE patient_id=? ORDER BY collected_at DESC LIMIT 20',patientId).map(t=>({...t,antibiotics:all('SELECT drug,level,mic FROM sensitivities WHERE test_id=?',t.id)}));
     prescriptions=all('SELECT drug,status,code FROM prescriptions WHERE patient_id=? ORDER BY issued_at DESC LIMIT 30',patientId);
   }
   const report=clinicalSafetyReport({patient:patient||{},tests,prescriptions});
   const safeReport={...report,warnings:report.warnings.map(({severity,source,message})=>({severity,source,message:message.replace(/RX-[A-Z0-9]+/g,'[retsept]')}))};
   // No names, email, patient IDs, telephone numbers or full charts are sent to AI.
   // Do not send the free-form question unchanged if it contains obvious personal identifiers.
   must(!/[\w.+-]+@[\w-]+\.[\w.-]+/.test(question) && !/\+?998[\d\s()-]{8,}/.test(question),400,'Savolda shaxsiy email yoki telefon raqamlarini kiritmang');
   let result;
   try{result=await generateAiSummary({question,mode:text(b.mode,30),report:safeReport})}
   catch(error){bad(503,error.name==='AbortError'?'AI javob berish vaqti tugadi':error.message)}
   audit(u,'ai_generate','ai_summary','no-phi');
   return output(res,200,{...result,disclaimer:report.disclaimer});
 }
 if(p==='/api/qr'&&m==='GET'){
   const code=text(url.searchParams.get('code'),64).toUpperCase(),rx=get(detailedRx+' WHERE r.code=?',code);
   must(rx&&rxVisible(u,rx),404,'Retsept topilmadi');
   const script='import io,sys,qrcode,qrcode.image.svg; q=qrcode.make(sys.argv[1],image_factory=qrcode.image.svg.SvgImage); b=io.BytesIO(); q.save(b); sys.stdout.buffer.write(b.getvalue())';
   const pqr=spawnSync('python3',['-c',script,code],{timeout:4000,maxBuffer:250000});
   must(pqr.status===0&&pqr.stdout?.length,503,'QR xizmati mavjud emas. Kodni qo\'lda kiriting.');
   res.writeHead(200,{'content-type':'image/svg+xml','cache-control':'private, no-store','x-content-type-options':'nosniff'});res.end(pqr.stdout);return;
 }
 if(p==='/api/overview'&&m==='GET'){let metrics={};if(u.role==='doctor'){metrics={patients:get('SELECT COUNT(*) n FROM patients WHERE doctor_id=?',u.id).n,recipes:get('SELECT COUNT(*) n FROM prescriptions WHERE doctor_id=?',u.id).n,pending:get('SELECT COUNT(*) n FROM lab_tests t JOIN patients p ON p.id=t.patient_id WHERE p.doctor_id=? AND t.status=\'pending\'',u.id).n,efficacy:null}}if(u.role==='patient'){const patient=get('SELECT * FROM patients WHERE user_id=?',u.id);metrics={active:patient?get('SELECT COUNT(*) n FROM prescriptions WHERE patient_id=? AND status=\'active\'',patient.id).n:0,tests:patient?get('SELECT COUNT(*) n FROM lab_tests WHERE patient_id=?',patient.id).n:0,reminders:patient?get('SELECT COUNT(*) n FROM reminders WHERE patient_id=? AND taken_at IS NULL AND skipped_at IS NULL',patient.id).n:0}}if(u.role==='lab')metrics={tests:get('SELECT COUNT(*) n FROM lab_tests').n,pending:get('SELECT COUNT(*) n FROM lab_tests WHERE status=\'pending\'').n,completed:get('SELECT COUNT(*) n FROM lab_tests WHERE status=\'completed\'').n,organisms:get('SELECT COUNT(DISTINCT organism) n FROM lab_tests WHERE organism!=\'\'').n};if(u.role==='pharmacy')metrics={today:get('SELECT COUNT(*) n FROM dispenses WHERE substr(dispensed_at,1,10)=?',days(now())).n,dispensed:get('SELECT COUNT(*) n FROM dispenses').n,pending:get('SELECT COUNT(*) n FROM prescriptions WHERE status=\'active\'').n,inventory:get('SELECT COUNT(*) n FROM inventory').n};if(u.role==='admin')metrics={users:get('SELECT COUNT(*) n FROM users').n,patients:get('SELECT COUNT(*) n FROM patients').n,tests:get('SELECT COUNT(*) n FROM lab_tests').n,prescriptions:get('SELECT COUNT(*) n FROM prescriptions').n};return output(res,200,{metrics})}
 if(p==='/api/patients'&&m==='GET'){auth(u,['doctor','lab','admin','pharmacy']);const q=`%${text(url.searchParams.get('q')||'',60)}%`;let sql='SELECT p.* FROM patients p WHERE (p.name LIKE ? OR p.phone LIKE ? OR p.id LIKE ?)';const args=[q,q,q];if(u.role==='doctor'){sql+=' AND p.doctor_id=?';args.push(u.id)}sql+=' ORDER BY p.created_at DESC LIMIT 100';let records=all(sql,...args);if(['lab','pharmacy'].includes(u.role))records=records.map(x=>({id:x.id,name:x.name,age:x.age}));return output(res,200,{patients:records})}
 if(p==='/api/patients'&&m==='POST'){auth(u,['doctor','admin']);const b=await body(req),name=text(b.name,100),age=parseIntSafe(b.age,0,120),phone=text(b.phone,30);must(name.length>=2&&age!==null&&phone.length>=5,400,'Ism, yosh va telefonni tekshiring');const pid=id();run('INSERT INTO patients VALUES(?,?,?,?,?,?,?,?,?,?)',pid,null,u.role==='doctor'?u.id:get('SELECT id FROM users WHERE role=\'doctor\' LIMIT 1')?.id||null,name,age,phone,text(b.address,180),text(b.allergies,500),text(b.history,2000),now());audit(u,'create','patient',pid);return output(res,201,{id:pid})}
 const pm=p.match(/^\/api\/patients\/([^/]+)$/);if(pm&&m==='GET'){const rec=get('SELECT * FROM patients WHERE id=?',pm[1]);must(rec&&pVisible(u,rec),404,'Bemor topilmadi');const rxs=all(detailedRx+' WHERE r.patient_id=? ORDER BY r.issued_at DESC',rec.id);const tests=all(detailedTests+' WHERE t.patient_id=? ORDER BY t.created_at DESC',rec.id);return output(res,200,{patient:rec,prescriptions:rxs,tests})}
 if(pm&&m==='PUT'){auth(u,['doctor','admin']);const rec=get('SELECT * FROM patients WHERE id=?',pm[1]);must(rec&&pVisible(u,rec),404,'Bemor topilmadi');const b=await body(req),name=text(b.name,100),age=parseIntSafe(b.age,0,120),phone=text(b.phone,30);must(name.length>=2&&age!==null&&phone.length>=5,400,'Ma’lumotlarni tekshiring');run('UPDATE patients SET name=?,age=?,phone=?,address=?,allergies=?,history=? WHERE id=?',name,age,phone,text(b.address,180),text(b.allergies,500),text(b.history,2000),rec.id);audit(u,'update','patient',rec.id);return output(res,200,{ok:true})}
 if(p==='/api/prescriptions'&&m==='GET'){let sql=detailedRx+' WHERE 1=1',args=[];if(u.role==='doctor'){sql+=' AND r.doctor_id=?';args.push(u.id)}else if(u.role==='patient'){sql+=' AND p.user_id=?';args.push(u.id)}else auth(u,['pharmacy','admin']);const q=text(url.searchParams.get('q')||'',80);if(q){sql+=' AND (p.name LIKE ? OR r.drug LIKE ? OR r.code LIKE ?)';args.push(...Array(3).fill('%'+q+'%'))}sql+=' ORDER BY r.issued_at DESC';return output(res,200,{prescriptions:all(sql,...args)})}
 if(p==='/api/prescriptions'&&m==='POST'){auth(u,['doctor']);const b=await body(req),patient=get('SELECT * FROM patients WHERE id=? AND doctor_id=?',text(b.patient_id,64),u.id),drug=text(b.drug,100),dosage=text(b.dosage,60),frequency=text(b.frequency,80),duration=parseIntSafe(b.duration_days,1,365);must(patient,404,'Bemor topilmadi');must(drug.length>=3&&dosage&&frequency&&duration,400,'Retsept ma’lumotlarini to‘ldiring');const rid=id(),code='RX-'+crypto.randomBytes(5).toString('hex').toUpperCase();run('INSERT INTO prescriptions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',rid,patient.id,u.id,drug,dosage,frequency,duration,text(b.instructions,1000),'active',code,now(),null);for(let n=0;n<Math.min(duration,30);n++)run('INSERT INTO reminders(id,prescription_id,patient_id,scheduled_at,taken_at) VALUES(?,?,?,?,?)',id(),rid,patient.id,new Date(Date.now()+n*86400000).toISOString(),null);audit(u,'create','prescription',rid);return output(res,201,{id:rid,code})}
 const rxid=p.match(/^\/api\/prescriptions\/([^/]+)$/);if(rxid&&m==='GET'){const r=get(detailedRx+' WHERE r.id=?',rxid[1]);must(r&&rxVisible(u,r),404,'Retsept topilmadi');return output(res,200,{prescription:r})}
 const cancel=p.match(/^\/api\/prescriptions\/([^/]+)\/cancel$/);if(cancel&&m==='POST'){auth(u,['doctor']);const rx=get('SELECT * FROM prescriptions WHERE id=? AND doctor_id=?',cancel[1],u.id);must(rx,404,'Retsept topilmadi');must(rx.status==='active',409,'Faqat aktiv retsept bekor qilinadi');run("UPDATE prescriptions SET status='cancelled' WHERE id=?",rx.id);audit(u,'cancel','prescription',rx.id);return output(res,200,{ok:true})}
 if(p==='/api/verify'&&m==='GET'){auth(u,['pharmacy','doctor','admin']);const attempt=verifyAttempts.get(u.id)||{count:0,start:Date.now()};if(Date.now()-attempt.start>60000){attempt.count=0;attempt.start=Date.now()};must(attempt.count<60,429,'QR tekshirish limiti oshdi');attempt.count++;verifyAttempts.set(u.id,attempt);const code=text(url.searchParams.get('code'),64).toUpperCase(),r=get(detailedRx+' WHERE r.code=?',code);must(r,404,'Retsept topilmadi');return output(res,200,{prescription:r})}
 if(p==='/api/dispense'&&m==='POST'){auth(u,['pharmacy']);const b=await body(req),rx=get(detailedRx+' WHERE r.code=?',text(b.code,64).toUpperCase()),product=get('SELECT * FROM inventory WHERE id=?',text(b.inventory_id,64)),qty=parseIntSafe(b.quantity,1,1000);must(rx,404,'Retsept topilmadi');must(rx.status==='active',409,'Retsept allaqachon berilgan yoki bekor qilingan');must(product&&qty&&product.quantity>=qty,400,'Mahsulot yoki qoldiq noto‘g‘ri');must(product.name.toLocaleLowerCase().includes(rx.drug.toLocaleLowerCase()),400,'Tanlangan dori retseptdagi preparatga mos emas');
   must(!product.expires_at||product.expires_at>=days(now()),400,'Dori muddati tugagan');
   const dosageInRx=rx.dosage.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|g)/i),dosageInStock=product.name.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|g)/i);
   if(dosageInRx&&dosageInStock)must(dosageInRx[1]===dosageInStock[1]&&dosageInRx[2].toLowerCase()===dosageInStock[2].toLowerCase(),400,'Dori dozasi retseptga mos emas');
   db.exec('BEGIN IMMEDIATE');try{const still=get('SELECT status FROM prescriptions WHERE id=?',rx.id);must(still.status==='active',409,'Retsept allaqachon ishlatilgan');run('UPDATE inventory SET quantity=quantity-? WHERE id=? AND quantity>=?',qty,product.id,qty);run('UPDATE prescriptions SET status=\'dispensed\', dispensed_at=? WHERE id=?',now(),rx.id);run('INSERT INTO dispenses VALUES(?,?,?,?,?,?)',id(),rx.id,product.id,u.id,qty,now());db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}audit(u,'dispense','prescription',rx.id);return output(res,200,{ok:true})}
 if(p==='/api/tests'&&m==='GET'){auth(u,['lab','doctor','patient','admin']);let sql=detailedTests+' WHERE 1=1',args=[];if(u.role==='doctor'){sql+=' AND p.doctor_id=?';args.push(u.id)}if(u.role==='patient'){sql+=' AND p.user_id=?';args.push(u.id)}sql+=' ORDER BY t.created_at DESC';const tests=all(sql,...args).map(t=>({...t,antibiotics:all('SELECT id,drug,level,mic FROM sensitivities WHERE test_id=?',t.id)}));return output(res,200,{tests})}
 if(p==='/api/tests'&&m==='POST'){auth(u,['lab']);const b=await body(req),patient=get('SELECT * FROM patients WHERE id=?',text(b.patient_id,64)),title=text(b.title,120),sample=text(b.sample_type,80),organism=text(b.organism,120),notes=text(b.notes,1500),antibiotics=Array.isArray(b.antibiotics)?b.antibiotics:[];must(patient,404,'Bemor topilmadi');must(title.length>=3&&sample.length>=2,400,'Test nomi va namunani kiriting');must(antibiotics.length<=30,400,'Juda ko‘p antibiotik');for(const a of antibiotics){must(text(a.drug,100).length>=2&&['S','I','R'].includes(a.level),400,'Antibiotik ma’lumotlari noto‘g‘ri');if(a.mic!==''&&a.mic!==null&&a.mic!==undefined)must(Number.isFinite(Number(a.mic))&&Number(a.mic)>=0&&Number(a.mic)<=10000,400,'MIC noto‘g‘ri')}
   const tid=id(),status=b.complete?'completed':'pending';db.exec('BEGIN IMMEDIATE');try{run('INSERT INTO lab_tests VALUES(?,?,?,?,?,?,?,?,?,?,?)',tid,patient.id,title,sample,organism,u.name,status,notes,now(),u.id,now());for(const a of antibiotics)run('INSERT INTO sensitivities VALUES(?,?,?,?,?)',id(),tid,text(a.drug,100),a.level,a.mic===''||a.mic===null||a.mic===undefined?null:Number(a.mic));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}audit(u,'create','lab_test',tid);return output(res,201,{id:tid})}
 if(p==='/api/inventory'&&m==='GET'){auth(u,['pharmacy','admin']);const q='%'+text(url.searchParams.get('q')||'',80)+'%';const rows=all('SELECT * FROM inventory WHERE name LIKE ? OR category LIKE ? ORDER BY name LIMIT 200',q,q);return output(res,200,{inventory:rows})}
 if(p==='/api/inventory'&&m==='POST'){auth(u,['pharmacy']);const b=await body(req);const name=text(b.name,120),quantity=parseIntSafe(b.quantity,0,10000000),min=parseIntSafe(b.min_qty,0,10000000),price=parseIntSafe(b.unit_price,0,1000000000);must(name.length>=3&&quantity!==null&&min!==null&&price!==null,400,'Inventar maydonlarini tekshiring');const mid=id();run('INSERT INTO inventory VALUES(?,?,?,?,?,?,?,?,?)',mid,name,text(b.category,60)||'Dori',quantity,min,price,text(b.expires_at,10)||null,text(b.supplier,100),now());audit(u,'create','inventory',mid);return output(res,201,{id:mid})}
 const inv=p.match(/^\/api\/inventory\/([^/]+)$/);if(inv&&m==='PUT'){auth(u,['pharmacy']);const b=await body(req),item=get('SELECT * FROM inventory WHERE id=?',inv[1]),quantity=parseIntSafe(b.quantity,0,10000000),min=parseIntSafe(b.min_qty,0,10000000),price=parseIntSafe(b.unit_price,0,1000000000);must(item,404,'Mahsulot topilmadi');must(text(b.name,120).length>=3&&quantity!==null&&min!==null&&price!==null,400,'Noto‘g‘ri maydonlar');run('UPDATE inventory SET name=?,category=?,quantity=?,min_qty=?,unit_price=?,expires_at=?,supplier=? WHERE id=?',text(b.name,120),text(b.category,60),quantity,min,price,text(b.expires_at,10)||null,text(b.supplier,100),item.id);audit(u,'update','inventory',item.id);return output(res,200,{ok:true})}
 if(inv&&m==='DELETE'){auth(u,['pharmacy','admin']);const item=get('SELECT * FROM inventory WHERE id=?',inv[1]);must(item,404,'Inventar topilmadi');must(!get('SELECT 1 FROM dispenses WHERE inventory_id=?',item.id),409,'Bu dori bo‘yicha berish tarixi bor: tarixni o‘chirmaslik uchun uni katalogdan o‘chirib bo‘lmaydi');run('DELETE FROM inventory WHERE id=?',item.id);audit(u,'delete','inventory',item.id);return output(res,200,{ok:true})}
 if(p==='/api/reminders'&&m==='GET'){auth(u,['patient']);const rec=get('SELECT id FROM patients WHERE user_id=?',u.id);return output(res,200,{reminders:rec?all('SELECT r.*,p.drug,p.dosage,p.frequency FROM reminders r JOIN prescriptions p ON p.id=r.prescription_id WHERE r.patient_id=? AND p.status=\'active\' ORDER BY r.scheduled_at LIMIT 100',rec.id):[]})}
 const skip=p.match(/^\/api\/reminders\/([^/]+)\/skip$/);if(skip&&m==='POST'){auth(u,['patient']);const rec=get('SELECT r.id,r.taken_at,r.skipped_at FROM reminders r JOIN patients p ON p.id=r.patient_id WHERE r.id=? AND p.user_id=?',skip[1],u.id);must(rec,404,'Eslatma topilmadi');must(!rec.taken_at,409,'Dori qabul qilingan deb belgilangan');run('UPDATE reminders SET skipped_at=? WHERE id=?',now(),rec.id);audit(u,'skip','reminder',rec.id);return output(res,200,{ok:true})}
 const take=p.match(/^\/api\/reminders\/([^/]+)\/take$/);if(take&&m==='POST'){auth(u,['patient']);const rec=get('SELECT r.id FROM reminders r JOIN patients p ON p.id=r.patient_id WHERE r.id=? AND p.user_id=?',take[1],u.id);must(rec,404,'Eslatma topilmadi');run('UPDATE reminders SET taken_at=?, skipped_at=NULL WHERE id=? AND taken_at IS NULL',now(),rec.id);audit(u,'complete','reminder',rec.id);return output(res,200,{ok:true})}
 if(p==='/api/stats'&&m==='GET'){auth(u,['doctor','lab','pharmacy','admin']);if(u.role==='lab')return output(res,200,{organisms:all('SELECT organism AS label,COUNT(*) AS value FROM lab_tests WHERE organism!=\'\' GROUP BY organism ORDER BY value DESC'),sensitivity:all('SELECT level AS label,COUNT(*) AS value FROM sensitivities GROUP BY level'),monthly:all('SELECT substr(created_at,1,7) AS label,COUNT(*) AS value FROM lab_tests GROUP BY label ORDER BY label')});if(u.role==='pharmacy')return output(res,200,{drugs:all('SELECT i.name AS label, COUNT(d.id) AS value FROM dispenses d JOIN inventory i ON i.id=d.inventory_id GROUP BY i.id ORDER BY value DESC LIMIT 8'),inventory:all('SELECT name AS label, quantity AS value FROM inventory ORDER BY quantity DESC LIMIT 8')});if(u.role==='doctor')return output(res,200,{patients:all('SELECT substr(created_at,1,7) AS label,COUNT(*) AS value FROM patients WHERE doctor_id=? GROUP BY label ORDER BY label',u.id),rxs:all('SELECT status AS label,COUNT(*) AS value FROM prescriptions WHERE doctor_id=? GROUP BY status',u.id)});return output(res,200,{users:all('SELECT role AS label,COUNT(*) AS value FROM users GROUP BY role'),prescriptions:all('SELECT status AS label,COUNT(*) AS value FROM prescriptions GROUP BY status')})}
 if(p==='/api/admin/users'&&m==='POST'){
   auth(u,['admin']);const b=await body(req),email=text(b.email,160).toLowerCase(),name=text(b.name,100),role=text(b.role,32);
   must(['doctor','lab','pharmacy','admin'].includes(role),400,'Noto‘g‘ri professional rol');
   must(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)&&name.length>=2,400,'Email yoki ism noto‘g‘ri');
   must(!get('SELECT 1 FROM users WHERE email=?',email),409,'Bu email allaqachon ishlatilmoqda');
   const customPass=String(b.password||'').trim();
   if(customPass)must(customPass.length>=6&&customPass.length<=128,400,'Parol kamida 6 ta belgidan iborat bo‘lsin');
   const password=customPass||('MedX'+crypto.randomBytes(6).toString('hex'));
   const uid=id();
   run('INSERT INTO users VALUES (?,?,?,?,?,?,?)',uid,name,email,passhash(password),role,null,now());
   audit(u,'create_professional','user',uid);
   return output(res,201,{id:uid,email,role,temporary_password:password,custom_password:Boolean(customPass),warning:customPass?'Siz belgilagan parol saqlandi. Uni mutaxassisga yetkazing.':'Vaqtinchalik parolni faqat xavfsiz kanal orqali yuboring va birinchi kirishda almashtiring.'});
 }
 if(p==='/api/account/password'&&m==='POST'){
   const b=await body(req),old=String(b.current_password||''),next=String(b.new_password||'');
   must(matchpass(old,u.password_hash),403,'Eski parol noto‘g‘ri');
   must(next.length>=12 && next.length<=128 && /[A-Za-z]/.test(next) && /\d/.test(next),400,'Yangi parol 12+ belgi, harf va raqamdan iborat bo‘lsin');
   run('UPDATE users SET password_hash=? WHERE id=?',passhash(next),u.id);
   run('DELETE FROM sessions WHERE user_id=?',u.id);
   audit(u,'password_changed','user',u.id);
   return output(res,200,{ok:true,logout:true},{'set-cookie':'medx_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
 }
 if(p==='/api/users'&&m==='GET'){auth(u,['admin']);return output(res,200,{users:all('SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC').map(x=>({...x,name:displayUserName(x.name)}))})}
 if(p==='/api/bot-users'&&m==='GET'){auth(u,['admin']);const todayStr=days(now());return output(res,200,{total:get('SELECT COUNT(*) n FROM bot_users').n,today:get('SELECT COUNT(*) n FROM bot_users WHERE substr(last_seen_at,1,10)=?',todayStr).n,users:all('SELECT * FROM bot_users ORDER BY last_seen_at DESC LIMIT 200')})}
 if(p==='/api/audit'&&m==='GET'){auth(u,['admin']);return output(res,200,{audit:all('SELECT a.*,u.name actor_name FROM audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 150').map(x=>({...x,actor_name:displayUserName(x.actor_name)}))})}
 bad(404,'API topilmadi');
}
export const serve=async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/'))await api(req,res,url);else sendStatic(req,res,url.pathname)}catch(err){if(!res.headersSent){const status=Number.isInteger(err.code)?err.code:500;if(status===500)console.error('[MedX]',err);output(res,status,{error:status===500?'Server xatosi':err.message})}else res.end()}};
const server=http.createServer(serve);
if(process.env.NODE_ENV!=='test'&&!process.env.VERCEL){const port=Number(process.env.PORT||3000);server.listen(port,process.env.HOST||(process.env.VERCEL?'0.0.0.0':'127.0.0.1'),()=>console.log(`MedX ready at http://localhost:${port}`))}

/**
 * Restore the exact encrypted-backed SQLite snapshot for this API request.
 * Used only server-side by the durable store adapter.
 */
export function restoreDatabase(bytes) {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(DBPATH+suffix,{force:true});
  if (bytes) {
    const payload=Buffer.from(bytes);
    if (!payload.subarray(0,16).toString('utf8').startsWith('SQLite format 3')) throw Error('Invalid SQLite snapshot');
    fs.writeFileSync(DBPATH,payload,{mode:0o600});
  }
  db=new DatabaseSync(DBPATH);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  initializeDatabase();
}
export function snapshotDatabase() {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const image=fs.readFileSync(DBPATH);
  if (!image.subarray(0,16).toString('utf8').startsWith('SQLite format 3')) throw Error('SQLite checkpoint failed');
  return image;
}

export {server,db};