// Node 22+. Run on the computer that is signed in to your AI provider.
import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const token = process.env.MARGIN_TOKEN || randomBytes(24).toString('base64url');
if(token.length<24) throw Error('MARGIN_TOKEN needs at least 24 characters.');
const localOrigin = 'http://127.0.0.1:3737';
const origin = process.env.MARGIN_ORIGIN || localOrigin;
const instruction = 'Collaborate on the visible handwritten ideas. Follow the page request, or extend the notes with a specific idea or connection. Use the response format in the image footer and the language of the notes, German or English. Keep the contribution brief. Mention any illegible part. Return only plain answer text. Never use tools.';
function run(cmd,args,cwd,input='',timeout=85000) {
  return new Promise((resolve,reject)=>{
    const child=execFile(cmd,args,{cwd,timeout,killSignal:'SIGKILL',maxBuffer:2**20,windowsHide:true},(error,stdout)=>{
      if(error) reject(Error(error.killed?'The AI timed out. Try a smaller view.':cmd+' failed. Check its installation, version, login and usage limit on the bridge computer.'));
      else resolve(stdout.trim());
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(input);
  });
}
async function answer(provider,image,mode) {
  const thinking=mode==='thinking';
  const timeout=thinking?180000:85000;
  const codexModel=thinking?(process.env.MARGIN_CODEX_THINKING_MODEL||'gpt-5.4'):(process.env.MARGIN_CODEX_FAST_MODEL||'gpt-5.4-mini');
  const claudeModel=thinking?'sonnet':'haiku';
  const modelArgs=mode==='default'?[]:['--model',codexModel,'-c','model_reasoning_effort="'+(thinking?'high':'low')+'"'];
  const apiModel=mode==='default'?(process.env.ANTHROPIC_MODEL||'claude-sonnet-4-6'):(thinking?'claude-sonnet-4-6':'claude-haiku-4-5');
  const block={type:'image',source:{type:'base64',media_type:'image/png',data:image}};
  if(provider==='anthropic'){
    if(!process.env.ANTHROPIC_API_KEY) throw Error('Set ANTHROPIC_API_KEY on the bridge computer.');
    const res=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(timeout),
      headers:{'content-type':'application/json','anthropic-version':'2023-06-01','x-api-key':process.env.ANTHROPIC_API_KEY},
      body:JSON.stringify({model:apiModel,max_tokens:thinking?4096:400,...(thinking?{thinking:{type:'adaptive'},output_config:{effort:'high'}}:{}),messages:[{role:'user',content:[block,{type:'text',text:instruction}]}]})});
    if(!res.ok) throw Error('Anthropic returned HTTP '+res.status+'. Check your API key, model and account limits.');
    const result=await res.json();
    const text=result.content.filter(b=>b.type==='text').map(b=>b.text).join('\n');
    const usage=result.usage;
    const costUSD=result.model?.startsWith('claude-sonnet-4-6') && usage
      ? (usage.input_tokens*3+usage.output_tokens*15)/1e6 : null;
    return {text,costUSD};
  }
  const cwd=await mkdtemp(join(tmpdir(),'margin-'));
  try{
    if(provider==='claude'){
      const input=JSON.stringify({type:'user',message:{role:'user',content:[block,{type:'text',text:instruction}]}});
      const output=await run('claude',['-p',...(mode==='default'?[]:['--model',claudeModel]),...(thinking?['--effort','high']:[]),'--safe-mode','--tools','','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--no-session-persistence','--input-format','stream-json','--output-format','json'],cwd,input+'\n',timeout);
      const result=JSON.parse(output);
      if(result.is_error) throw Error('Claude Code could not answer. Check login and usage limits.');
      return {text:result.result};
    }
    await writeFile(join(cwd,'page.png'),Buffer.from(image,'base64'),{mode:0o600});
    const text=await run('codex',['exec',...modelArgs,'--ephemeral','--ignore-user-config','--skip-git-repo-check','--sandbox','read-only',
      '--disable','shell_tool','--disable','unified_exec','--disable','plugins','--disable','apps','--disable','hooks','--disable','multi_agent',
      '-c','approval_policy="never"','-c','web_search="disabled"','--image','page.png','--',instruction],cwd,'',timeout);
    return {text};
  }finally{await rm(cwd,{recursive:true,force:true});}
}
let busy=false;
const server=http.createServer(async(req,res)=>{
  const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
  const from=req.headers.origin;
  const allowed=[origin,localOrigin,process.env.MARGIN_PRIVATE_ORIGIN].filter(Boolean);
  if(from && !allowed.includes(from))return reply(403,{error:'Unpaired site origin.'});
  if(from)res.setHeader('Access-Control-Allow-Origin',from);
  if(req.method==='OPTIONS'){
    res.writeHead(204,{'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Private-Network':'true'});return res.end();
  }
  if(req.method==='GET' && req.url==='/'){
    try{const html=await readFile(new URL('./Margin.html',import.meta.url));res.writeHead(200,{'content-type':'text/html;charset=utf-8'});return res.end(html);}catch{return reply(404,{error:'Open the Margin Site or extract the full bridge download.'});}
  }
  if(req.method!=='POST'||!['/ask','/ask/fast','/ask/thinking','/status'].includes(req.url))return reply(404,{error:'Unknown route.'});
  const auth=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+token);
  if(auth.length!==expected.length||!timingSafeEqual(auth,expected))return reply(401,{error:'Pairing token does not match the bridge.'});
  if(req.url==='/status'){
    async function probe(cmd,args) {
      try {const output=await run(cmd,args,tmpdir());return cmd==='claude' ? JSON.parse(output).loggedIn===true : true;}catch{return false;}
    }
    const [codex,claude]=await Promise.all([probe('codex',['login','status']),probe('claude',['auth','status','--json'])]);
    return reply(200,{codex,claude,anthropic:Boolean(process.env.ANTHROPIC_API_KEY)});
  }
  if(busy)return reply(429,{error:'Bridge is answering another request.'});
  busy=true;
  try{
    const chunks=[];let size=0;
    for await(const part of req){size+=part.length;if(size>8*1024*1024)return reply(413,{error:'Snapshot too large. Zoom in on the question.'});chunks.push(part);}
    let body;
    try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return reply(400,{error:'Invalid request.'});}
    if(!['codex','claude','anthropic'].includes(body?.provider)||typeof body.image!=='string'||!body.image.startsWith('iVBORw0KGgo'))return reply(400,{error:'Expected a PNG and supported backend.'});
    const {text,costUSD}=await answer(body.provider,body.image,req.url.split('/')[2]||'default');
    if(typeof text!=='string'||!text.trim())throw Error('The model returned an empty answer.');
    reply(200,{answer:text.trim().slice(0,4000),costUSD});
  }catch(error){reply(502,{error:error.name==='TimeoutError'?'The model timed out.':error.message});}
  finally{busy=false;}
});
server.requestTimeout=30000;
server.listen(3737,'127.0.0.1',()=>console.log('Margin bridge at '+localOrigin+'\nTablet pairing token: '+token));
