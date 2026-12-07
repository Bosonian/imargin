import React, {useState} from 'react';

const key='margin.connection.v1';
export type Connection={url:string; token:string; provider:string};
export function loadConnection():Connection {
  try {const saved=localStorage.getItem(key);if(saved){
    const c=JSON.parse(saved);
    if(localStorage.getItem('margin.confirm-provider') && c.provider==='anthropic')return {url:'',token:'',provider:'codex'};
    return c;
  }} catch {}
  return {url:'',token:'',provider:'codex'};
}
export function ConnectionForm({value,onSave}:{value:Connection;onSave:(c:Connection)=>void}) {
  const [draft,setDraft]=useState(value);
  const [error,setError]=useState('');
  const [checking,setChecking]=useState(false);
 async function submit(e:React.FormEvent) {
    e.preventDefault();
    try {
      const url=new URL(draft.url);
      if((url.protocol!=='https:' && url.origin!=='http://127.0.0.1:3737') || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw Error();
      const config={...draft,url:url.origin,token:draft.token.trim()};
      if(config.token.length<24)throw Error();
      setChecking(true);setError('');
      let status;
      try {
        const response=await fetch(config.url+'/status',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+config.token},signal:AbortSignal.timeout(15000)});
        status=await response.json();
        if(!response.ok){setError(status.error||'Bridge refused the connection.');return;}
      } catch {setError('Bridge unreachable. Check its address and open the private network on this tablet.');return;}
      if(!status[config.provider]){setError('The bridge is connected. Sign in to this provider on the bridge computer, or select another.');return;}
      try{localStorage.setItem(key,JSON.stringify(config));localStorage.removeItem('margin.confirm-provider');}catch{}
      onSave(config);
    } catch {setError('Enter the private HTTPS address and the full pairing token printed by the bridge.');} finally {setChecking(false);}
  }
  return <form className="connection" onSubmit={submit}>
    <p>Send captures the visible canvas. Your paired computer runs the model and Margin draws the reply here. <a href="https://github.com/Bosonian/imargin/tree/main/bridge">Bridge source and setup guide</a></p>
    <label>Bridge address<input type="url" required placeholder="https://computer.tailnet.ts.net" value={draft.url} onChange={e=>setDraft({...draft,url:e.target.value})}/></label>
    <label>Pairing token<input type="password" autoComplete="off" required value={draft.token} onChange={e=>setDraft({...draft,token:e.target.value})}/></label>
    <label>Answer with<select value={draft.provider} onChange={e=>setDraft({...draft,provider:e.target.value})}>
    <option value="codex">Codex CLI on your computer</option><option value="claude">Claude Code</option><option value="anthropic">Anthropic API (separately billed)</option></select></label>
    {error&&<p role="alert">{error}</p>}<button className="ask" disabled={checking}>{checking?"Checking…":"Pair bridge"}</button>
  </form>;
}
