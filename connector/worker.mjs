const lifetime = 60 * 60 * 1000;
const slot = 'tablet-pilot';
const pngPrefix = 'iVBORw0KGgo';
const protocols = ['2025-11-25', '2025-06-18', '2025-03-26'];
const catalog = [
  {name:'read_canvas', description:'Read the most recently shared Margin view, its drawing instructions, and its request ID. Use the actual image to brainstorm.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true}},
  {name:'draw_on_canvas',description:'Return one short editable contribution for the view you read. Use the request ID from read_canvas. For drawings follow the command format in the image footer.',inputSchema:{type:'object',properties:{requestId:{type:'string'},answer:{type:'string',maxLength:4000}},required:['requestId','answer'],additionalProperties:false}}
];
const baseHeaders = {'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};
const json = (body,status=200) => Response.json(body,{status,headers:baseHeaders});
const fail = (status,message) => json({error:message},status);
const hex = data => Array.from(new Uint8Array(data), b=>b.toString(16).padStart(2,'0')).join('');
const secret = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async s => hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const textBlock = text => ({type:'text',text});

async function readJson(request, max) {
  const reader=request.body?.getReader();
  if(!reader) throw Error('Missing request body.');
  let size=0; const decoder=new TextDecoder();let result='';
  for(;;){
    const {value,done}=await reader.read();if(done)break;
    size+=value.length;
    if(size>max){await reader.cancel();throw Error('Request is too large.');}
    result+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(result+decoder.decode());
}
function pairPage(allowed,notebookOrigin) {
  const action=allowed
    ? '<form method="post" action="/pair"><button>Connect this notebook</button></form><p>This replaces any earlier test link. Access expires in one hour.</p>'
    : '<a href="/signin-with-chatgpt?return_to=%2Fpair">Sign in with the notebook owner’s ChatGPT account</a>';
  return new Response('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Margin</title><style>body{max-width:32rem;margin:14vh auto;padding:1.5rem;background:#faf9f2;color:#283b33;font:1rem/1.5 system-ui}h1{font:2rem Georgia}button,a{font:inherit;color:#17553f}button{padding:.75rem 1rem}</style><h1>Connect Margin</h1>'+action,{headers:{...baseHeaders,'referrer-policy':'same-origin','content-type':'text/html;charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+new URL(notebookOrigin).origin+"; frame-ancestors 'none'"}});
}
async function route(request,env) {
  const url=new URL(request.url), path=url.pathname;
  if(path==='/'||path==='/pair'){
    const owner=env.MARGIN_TESTER_EMAIL && request.headers.get('oai-authenticated-user-email')?.toLowerCase()===env.MARGIN_TESTER_EMAIL.toLowerCase();
    if(request.method==='GET')return pairPage(owner,env.NOTEBOOK_ORIGIN);
    if(request.method!=='POST'||path!=='/pair')return fail(405,'Use POST on the pairing page.');
    if(request.headers.get('origin')!==url.origin||!owner)return fail(403,'Only the signed-in pilot owner can pair.');
    const editor=secret(), model=secret(), expires=Date.now()+lifetime;
    const metadata={editor:await hash(editor),model:await hash(model),expires:String(expires)};
    await env.BUCKET.put(slot, JSON.stringify({nonce:crypto.randomUUID()}),{customMetadata:metadata});
    const dest=new URL(env.NOTEBOOK_ORIGIN);
    dest.hash=new URLSearchParams({marginEditor:editor,marginModel:model,expires:String(expires)}).toString();
    return new Response(null,{status:303,headers:{...baseHeaders,location:dest.href}});
  }
  const mcp=/^\/c\/([a-f0-9]{64})$/.exec(path);
  const browser=path==='/view'||path==='/reply';
  if(!mcp&&!browser)return fail(404,'Unknown connector route.');
  if(browser && request.headers.get('origin')!==env.NOTEBOOK_ORIGIN)return fail(403,'Use your paired notebook.');
  if(browser && request.method==='OPTIONS')return new Response(null,{status:204});
  const token=mcp?.[1]||request.headers.get('authorization')?.replace(/^Bearer /,'');
  if(!token||!/^[a-f0-9]{64}$/.test(token))return fail(401,'Pair your notebook.');
  const head=await env.BUCKET.head(slot), meta=head?.customMetadata;
  if(!meta || Number(meta.expires)<=Date.now() || await hash(token)!==meta[mcp?'model':'editor'])return fail(403,'This test link expired or was replaced. Pair again.');
  if(mcp && request.method!=='POST')return fail(405,'Use POST for streamable HTTP.');
  const save = async (value,etag) => !!await env.BUCKET.put(slot,JSON.stringify(value),{customMetadata:meta,onlyIf:{etagMatches:etag}});
  const load = async () => {
    const obj=await env.BUCKET.get(slot,{onlyIf:{etagMatches:head.etag}});
    if(!obj?.body)throw Error('The shared view changed. Retry.');
    return obj.json();
  };
  if(browser){
    if(path==='/view' && request.method==='POST'){
      const {id,image}=await readJson(request,7_100_000);
      if(!/^[a-f0-9-]{36}$/.test(id)||typeof image!=='string'||!image.startsWith(pngPrefix)||image.length>7_000_000)return fail(400,'Use a smaller PNG canvas view.');
      return await save({id,image},head.etag)?json({id}):fail(409,'The view changed. Send again.');
    }
    const current=await load();
    if(url.searchParams.get('id')!==current.id)return fail(409,'This shared view was replaced.');
    if(path==='/reply' && request.method==='GET')return json({answer:current.answer??null});
    if(path==='/view' && request.method==='DELETE')return await save({nonce:crypto.randomUUID()},head.etag)?json({cleared:true}):fail(409,'View changed.');
    return fail(405,'Unsupported method.');
  }
  const rpc=await readJson(request,16000);
  const reply=result=>json({jsonrpc:'2.0',id:rpc.id,result});
  const error=(code,message)=>json({jsonrpc:'2.0',id:rpc.id??null,error:{code,message}});
  if(rpc.jsonrpc!=='2.0'||typeof rpc.method!=='string')return error(-32600,'Invalid request.');
  if(rpc.id==null)return new Response(null,{status:202,headers:baseHeaders});
  if(rpc.method==='server/discover')return reply({supportedVersions:['2026-07-28',...protocols],capabilities:{tools:{}}});
  if(rpc.method==='initialize')return reply({protocolVersion:protocols.includes(rpc.params?.protocolVersion)?rpc.params.protocolVersion:protocols[0],capabilities:{tools:{}},serverInfo:{name:'margin',version:'1.0.0'}});
  if(rpc.method==='ping')return reply({});
  if(rpc.method==='tools/list')return reply({tools:catalog});
  if(rpc.method!=='tools/call')return error(-32601,'Unknown method.');
  const current=await load(), {name,arguments:args}=rpc.params??{};
  const problem=message=>reply({isError:true,content:[textBlock(message)]});
  if(name==='read_canvas'){
    if(!current.image)return problem('Open Margin and tap Share view to start a new turn.');
    return reply({content:[textBlock('Use requestId '+current.id+' for draw_on_canvas. Follow the user’s request and the drawing format in the footer.'),{type:'image',mimeType:'image/png',data:current.image}]});
  }
  if(name!=='draw_on_canvas')return error(-32602,'Unknown tool.');
  if(!current.id||args?.requestId!==current.id)return problem('This request ID is stale. Read the current canvas.');
  const answer=args.answer;
  if(typeof answer!=='string'||!answer.trim()||answer.length>4000)return problem('Return between 1 and 4000 characters.');
  if(current.answer && current.answer!==answer)return problem('This view already has a reply.');
  if(!current.answer && !await save({id:current.id,answer},head.etag))return problem('The view changed. Read the latest canvas.');
  return reply({content:[textBlock('Reply sent to the notebook.')]});
}
export default {async fetch(request,env){
  let response;
  try {response=await route(request,env);}catch(e){response=fail(400,e instanceof SyntaxError?'Invalid JSON.':'Request could not be completed. Retry or share a smaller view.');}
  if(request.headers.get('origin')===env.NOTEBOOK_ORIGIN){
    response.headers.set('access-control-allow-origin',env.NOTEBOOK_ORIGIN);
    response.headers.set('access-control-allow-methods','GET,POST,DELETE,OPTIONS');
    response.headers.set('access-control-allow-headers','Authorization,Content-Type');
    response.headers.set('vary','Origin');
  }
  return response;
}};
