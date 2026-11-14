import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable,Writable} from 'node:stream';
import {encryptSnapshot,decryptSnapshot,createDurableHandler} from '../durable-store.mjs';

test('private snapshot encryption rejects tampering or wrong key',()=>{
  const secret='a long per-deployment secret that must not be sent to clients';
  const original=Buffer.from('SQLite format 3\0my data');
  const encrypted=encryptSnapshot(original,secret);
  assert.deepEqual(decryptSnapshot(encrypted,secret),original);
  assert.ok(!encrypted.includes(original));
  assert.throws(()=>decryptSnapshot(encrypted,'wrong-key-for-this-deployment-min-32-bytes'));
  const mutated=Buffer.from(encrypted);mutated[mutated.length-1]^=1;
  assert.throws(()=>decryptSnapshot(mutated,secret));
});

test('records persist across simulated devices and concurrent snapshot conflict',async()=>{
  const secret='a long per-deployment secret that must not be sent to clients';
  let saved=null,rev=0,db=Buffer.from(JSON.stringify({users:[]})),conflict=true;
  const store={
    async read(){return saved?{bytes:saved.bytes,etag:saved.etag}:null},
    async write(bytes,etag){
      if(conflict){conflict=false;const err=new Error('conflict');err.code='MEDX_CONFLICT';throw err}
      if((etag||null)!==(saved?.etag||null)){const err=new Error('conflict');err.code='MEDX_CONFLICT';throw err}
      saved={bytes:Buffer.from(bytes),etag:String(++rev)};
    }
  };
  const serve=async(req,res)=>{
    const data=[];for await(const chunk of req)data.push(chunk);
    const current=JSON.parse(db.toString());
    if(req.method==='POST'){current.users.push(JSON.parse(Buffer.concat(data).toString()).email);db=Buffer.from(JSON.stringify(current))}
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({users:current.users}));
  };
  const handler=createDurableHandler({store,secret,restore:bytes=>{db=bytes?Buffer.from(bytes):Buffer.from('{"users":[]}')},snapshot:()=>db,serve,onError:()=>{}});
  const call=async(method,body)=>{
    const input=body?Buffer.from(JSON.stringify(body)):Buffer.alloc(0);
    const request=Readable.from(input.length?[input]:[]);
    request.method=method;request.url='/api/users';request.headers={host:'example.org'};
    class Sink extends Writable{
      constructor(){super();this.status=200;this.parts=[]}
      writeHead(code){this.status=code;return this}
      _write(chunk,encoding,done){this.parts.push(Buffer.from(chunk));done()}
    }
    const response=new Sink();await handler(request,response);
    return {status:response.status,body:JSON.parse(Buffer.concat(response.parts).toString())};
  };
  const a=await call('POST',{email:'first@example.org'});
  assert.equal(a.status,200);assert.deepEqual(a.body.users,['first@example.org']);
  const b=await call('GET');
  assert.deepEqual(b.body.users,['first@example.org']);
  const c=await call('POST',{email:'second@example.org'});
  assert.deepEqual(c.body.users,['first@example.org','second@example.org']);
  const d=await call('GET');
  assert.deepEqual(d.body.users,['first@example.org','second@example.org']);
  assert.ok(saved && rev>=2);
});
