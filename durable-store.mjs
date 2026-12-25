import crypto from 'node:crypto';
import {Readable, Writable} from 'node:stream';

const PREFIX = Buffer.from('MEDX_SQLITE_ENC_V1\0');
const MAX_REQUEST_BYTES = 1024 * 1024;
function keyFor(value) {
  if (!value || String(value).length < 32) throw new Error('MEDX_STORAGE_KEY must be configured securely');
  return crypto.createHash('sha256').update(String(value)).digest();
}
export function encryptSnapshot(sqliteBytes, secret) {
  const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',keyFor(secret),iv);
  const data=Buffer.concat([cipher.update(Buffer.from(sqliteBytes)),cipher.final()]);
  return Buffer.concat([PREFIX,iv,cipher.getAuthTag(),data]);
}
export function decryptSnapshot(payload, secret) {
  const buffer=Buffer.from(payload);
  if(buffer.length<PREFIX.length+28||!buffer.subarray(0,PREFIX.length).equals(PREFIX)) throw new Error('MedX persistence: invalid encrypted snapshot');
  const start=PREFIX.length,iv=buffer.subarray(start,start+12),tag=buffer.subarray(start+12,start+28);
  const decipher=crypto.createDecipheriv('aes-256-gcm',keyFor(secret),iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buffer.subarray(start+28)),decipher.final()]);
}
class MemoryResponse extends Writable {
  constructor(){super();this.statusCode=200;this.headers={};this.headersSent=false;this.chunks=[];}
  writeHead(code,headers={}){this.statusCode=code;this.headers={...this.headers,...headers};this.headersSent=true;return this;}
  setHeader(k,v){this.headers[String(k).toLowerCase()]=v;}
  getHeader(k){return this.headers[String(k).toLowerCase()];}
  _write(chunk,encoding,callback){this.chunks.push(Buffer.from(chunk));callback();}
  _final(callback){callback();}
  toResponse(){return {status:this.statusCode,headers:this.headers,body:Buffer.concat(this.chunks)};}
}
function send(res,{status,headers,body}) {
  res.writeHead(status,{'cache-control':'no-store',...headers});
  res.end(body);
}
function sendFailure(res,code,message) {
  send(res,{status:code,headers:{'content-type':'application/json; charset=utf-8'},body:Buffer.from(JSON.stringify({error:message}))});
}
async function readBody(req) {
  const chunks=[];let total=0;
  for await (const part of req){const b=Buffer.from(part);total+=b.length;if(total>MAX_REQUEST_BYTES)throw Object.assign(new Error('So‘rov juda katta'),{httpStatus:413});chunks.push(b)}
  return Buffer.concat(chunks);
}
function replayRequest(req,buffer) {
  const copy=Readable.from(buffer.length?[buffer]:[]);
  copy.method=req.method;
  copy.url=req.url;
  copy.headers=req.headers;
  copy.socket={remoteAddress:req.socket?.remoteAddress||'serverless',encrypted:req.socket?.encrypted||req.headers['x-forwarded-proto']==='https'};
  return copy;
}

/**
 * Durable, encrypted SQLite snapshot in a private object store.
 * Each mutation is acknowledged only after atomic ETag compare-and-swap.
 * A conflict reloads the latest committed version before retrying.
 * Access is serialized within each warm serverless instance.
 */
export function createDurableHandler({store,secret,restore,snapshot,serve,onError=console.error,maxAttempts=5}) {
  let queue=Promise.resolve();
  const handler=async(req,res)=>{
    let body;
    try{body=await readBody(req)}catch(error){sendFailure(res,error.httpStatus||400,'So‘rov formati noto‘g‘ri');return}
    for(let i=0;i<maxAttempts;i++){
      try{
        const stored=await store.read();
        restore(stored?decryptSnapshot(stored.bytes,secret):null);
        const response=new MemoryResponse();
        const finished=new Promise((resolve,reject)=>{response.once('finish',resolve);response.once('error',reject)});
        await serve(replayRequest(req,body),response);
        await finished;
        const result=response.toResponse();
        const mutation=['POST','PUT','PATCH','DELETE'].includes(String(req.method||'GET').toUpperCase());
        const readOnly=result.headers['x-medx-readonly']==='1';
        if ((!stored||mutation)&&result.status<400&&!readOnly) {
          const data=encryptSnapshot(snapshot(),secret);
          try{await store.write(data,stored?.etag||null)}catch(err){
            const msg=String(err?.message||'');
            if(err.code==='MEDX_CONFLICT'||['BlobPreconditionFailedError','BlobAlreadyExistsError'].includes(err?.name)||/precondition failed|etag mismatch|already exists/i.test(msg)){
              if(i<maxAttempts-1){
                await new Promise(r=>setTimeout(r,80*(i+1)+Math.floor(Math.random()*60)));
                continue;
              }
              sendFailure(res,409,'Ma’lumot bir vaqtda yangilandi. Qayta urinib ko‘ring.');return;
            }
            throw err;
          }
        }
        send(res,result);
        return;
      }catch(error){
        onError('[MedX persistence]',error?.message||'Unknown persistence error');
        sendFailure(res,503,'Ma’lumotlar bazasi vaqtincha mavjud emas. Amalingiz saqlanmadi.');
        return;
      }
    }
  };
  return (req,res)=>{
    const task=queue.then(()=>handler(req,res));
    queue=task.catch(()=>{});
    return task;
  };
}
