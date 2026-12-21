import {get,put,head} from '@vercel/blob';
import {serve,restoreDatabase,snapshotDatabase} from '../server-legacy.mjs';
import {createDurableHandler} from '../durable-store.mjs';

const PATH='medx/v1/database.sqlite.aesgcm';
const store={
  async read(){
    const result=await get(PATH,{access:'private',useCache:false});
    if(!result)return null;
    if(result.statusCode!==200||!result.stream)throw new Error('Unexpected storage read response');
    const chunks=[];
    for await(const part of result.stream)chunks.push(Buffer.from(part));
    const metadata=await head(PATH);
    const etag = metadata?.etag || result.blob?.etag;
    if(!etag)throw new Error('Missing authoritative Blob ETag');
    return {bytes:Buffer.concat(chunks),etag};
  },
  async write(bytes,etag){
    try{
      await put(PATH,bytes,{access:'private',addRandomSuffix:false,allowOverwrite:Boolean(etag),
        ...(etag?{ifMatch:etag}:{}),contentType:'application/octet-stream'});
    }catch(error){
      const msg=String(error?.message||'');
      if(['BlobPreconditionFailedError','BlobAlreadyExistsError'].includes(error?.name)||/precondition failed|etag mismatch|already exists/i.test(msg)){
        const conflict=new Error('Snapshot changed during request');conflict.code='MEDX_CONFLICT';throw conflict;
      }
      throw error;
    }
  }
};
const handler=createDurableHandler({store,secret:process.env.MEDX_STORAGE_KEY,
  restore:restoreDatabase,snapshot:snapshotDatabase,serve,
  onError:(prefix,message)=>console.error(prefix,message)});
const MINI_APP_URL=process.env.MINI_APP_URL||'https://medx-professional-web.vercel.app';
async function readJson(req){
  const chunks=[];let size=0;
  for await(const part of req){size+=part.length;if(size>256*1024)return null;chunks.push(Buffer.from(part))}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch{return null}
}
async function handleTelegramWebhook(req,res){
  const json=(code,data)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))};
  if(req.method==='GET')return json(200,{ok:true,mini_app_url:MINI_APP_URL});
  if(req.method!=='POST')return json(405,{error:'Method not allowed'});
  const expected=process.env.TELEGRAM_WEBHOOK_SECRET;
  if(expected&&req.headers['x-telegram-bot-api-secret-token']!==expected)return json(403,{error:'Forbidden'});
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)return json(200,{ok:true,configured:false});
  const update=await readJson(req);
  const msg=update?.message;
  const chatId=msg?.chat?.id;
  const text=String(msg?.text||'').trim();
  if(chatId&&(text.startsWith('/start')||text.startsWith('/help')||text.startsWith('/app'))){
    const name=msg?.from?.first_name?`, ${msg.from.first_name}`:'';
    const reply={
      chat_id:chatId,
      text:`Assalomu alaykum${name}! 🏥\n\nMedX — shifokor, bemor, laboratoriya va dorixona uchun yagona tibbiy boshqaruv platformasi.\n\nIlovani ochish uchun quyidagi tugmani bosing 👇`,
      reply_markup:{inline_keyboard:[[{text:'🏥 MedX ni ochish',web_app:{url:MINI_APP_URL}}]]}
    };
    try{
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`,{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify(reply)
      });
    }catch(err){console.error('[MedX Telegram]',err.message)}
  }
  return json(200,{ok:true});
}

export default function durableMedX(req,res){
  const pathname=(req.url||'').split('?')[0];
  if(pathname==='/api/telegram')return handleTelegramWebhook(req,res);
  if(pathname==='/api/health'){
    res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
    res.end(JSON.stringify({ok:true,version:'2.0.0'}));return;
  }
  if(pathname==='/api/config'){
    res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
    const aiEnabled=Boolean(process.env.GEMINI_API_KEY||process.env.OPENAI_API_KEY);
    res.end(JSON.stringify({ai_enabled:aiEnabled,demo_enabled:process.env.MEDX_SEED_DEMO==='1'}));return;
  }
  if(!process.env.MEDX_STORAGE_KEY||!process.env.BLOB_READ_WRITE_TOKEN){
    res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({error:'Private database configuration required'}));return;
  }
  return handler(req,res);
}
