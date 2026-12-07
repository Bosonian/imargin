import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

test('pilot pairing, shared image, anchored reply ID, retries, revocation and expiry',async()=>{
  let entry=null;
  const env={NOTEBOOK_ORIGIN:'https://notebook.example',MARGIN_TESTER_EMAIL:'tester@example.org',BUCKET:{
    head:async()=>entry,
    get:async(_,opts)=>entry?.etag===opts.onlyIf.etagMatches?{...entry,body:true,json:async()=>JSON.parse(entry.value)}:null,
    put:async(_,value,opts)=>{
      if(opts.onlyIf && entry?.etag!==opts.onlyIf.etagMatches)return null;
      entry={etag:crypto.randomUUID(),customMetadata:opts.customMetadata,value};return entry;
    }
  }};
  const host='https://connector.example';
  const fetch=(path,method,headers={},value)=>worker.fetch(new Request(host+path,{method,headers,body:value&&JSON.stringify(value)}),env);
  const headers={origin:host,'oai-authenticated-user-email':env.MARGIN_TESTER_EMAIL};
  assert.equal((await fetch('/pair','POST',{origin:host})).status,403);
  const pair=await fetch('/pair','POST',headers);
  const keys=new URLSearchParams(new URL(pair.headers.get('location')).hash.slice(1));
  const editor={origin:env.NOTEBOOK_ORIGIN,authorization:'Bearer '+keys.get('marginEditor')};
  const link='/c/'+keys.get('marginModel');
  const rpc=async(method,params)=> (await fetch(link,'POST',{}, {jsonrpc:'2.0',id:1,method,params})).json();
  assert.equal((await rpc('initialize',{protocolVersion:'2025-03-26'})).result.protocolVersion,'2025-03-26');
  assert.equal((await rpc('tools/list')).result.tools.length,2);
  assert.equal((await fetch('/c/'+keys.get('marginEditor'),'POST')).status,403);
  const call=(name,args={})=>rpc('tools/call',{name,arguments:args});
  assert.equal((await call('read_canvas')).result.isError,true);
  const id=crypto.randomUUID(),image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
  assert.equal((await fetch('/view','POST',{...editor,origin:host},{id,image})).status,403);
  assert.equal((await fetch('/view','POST',editor,{id,image})).status,200);
  assert.equal((await call('read_canvas')).result.content[1].data,image);
  assert.equal((await call('draw_on_canvas',{requestId:crypto.randomUUID(),answer:'Old'})).result.isError,true);
  const draft={requestId:id,answer:'ANNOTATE\nTEXT 200 300 Try a night market'};
  assert.equal((await call('draw_on_canvas',draft)).result.isError,undefined);
  assert.equal((await call('draw_on_canvas',draft)).result.isError,undefined);
  assert.equal((await call('draw_on_canvas',{...draft,answer:'Other'})).result.isError,true);
  assert.equal((await (await fetch('/reply?id='+id,'GET',editor)).json()).answer,draft.answer);
  assert.equal((await fetch('/view?id='+id,'DELETE',editor)).status,200);
  assert.equal((await call('read_canvas')).result.isError,true);
  await fetch('/pair','POST',headers);
  assert.equal((await fetch(link,'POST')).status,403);
  entry.customMetadata.expires='0';
  assert.equal((await fetch('/reply?id='+id,'GET',editor)).status,403);
});
