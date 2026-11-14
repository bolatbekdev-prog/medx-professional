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
    if(!metadata?.etag)throw new Error('Missing authoritative Blob ETag');
    if (metadata.etag!==result.blob.etag) console.warn('[MedX persistence] Blob GET ETag differs from HEAD ETag');
    return {bytes:Buffer.concat(chunks),etag:metadata.etag};
  },
  async write(bytes,etag){
    try{
      await put(PATH,bytes,{access:'private',addRandomSuffix:false,allowOverwrite:Boolean(etag),
        ...(etag?{ifMatch:etag}:{}),contentType:'application/octet-stream'});
    }catch(error){
      if(['BlobPreconditionFailedError','BlobAlreadyExistsError'].includes(error?.name)){
        const conflict=new Error('Snapshot changed during request');conflict.code='MEDX_CONFLICT';throw conflict;
      }
      throw error;
    }
  }
};
const handler=createDurableHandler({store,secret:process.env.MEDX_STORAGE_KEY,
  restore:restoreDatabase,snapshot:snapshotDatabase,serve,
  onError:(prefix,message)=>console.error(prefix,message)});
export default function durableMedX(req,res){
  if(!process.env.MEDX_STORAGE_KEY||!process.env.BLOB_READ_WRITE_TOKEN){
    res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({error:'Private database configuration required'}));return;
  }
  return handler(req,res);
}
