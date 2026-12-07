import React,{useEffect,useState} from 'react';

type Model={id:string;name:string};
type Account={connected:boolean;email:string;model:string;models:Model[]};
type Channel={postMessage:(input:object)=>Promise<unknown>};
const host=window as Window & {webkit?:{messageHandlers?:{marginPad?:Channel}}};
const channel=location.protocol==='margin:' ? host.webkit?.messageHandlers?.marginPad : undefined;
export const onPad=Boolean(channel);
async function call<T>(action:string,fields:object={}):Promise<T>{
  if(!channel)throw Error('Open the installed Margin app.');
  try{return await channel.postMessage({action,...fields}) as T;}
  catch(e){throw Error(e instanceof Error?e.message:String(e));}
}
export const askOnPad=(image:string,mode:string)=>call<{answer:string}>('ask',{image,mode});
export function PadSettings(){
  const [info,setInfo]=useState<Account|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function update(action:string,fields:object={}){
    setError('');setBusy(true);
    try{setInfo(await call<Account>(action,fields));}
    catch(e){
      setError(e instanceof Error?e.message:'Could not update the account.');
      if(action==='signOut')setInfo(await call<Account>('status').catch(()=>null));
    }
    finally{setBusy(false);}
  }
  useEffect(()=>{void update('status');},[]);
  return <div className="connection">
    <p>{info?.connected?'Using your ChatGPT plan. '+info.email:'Connect your ChatGPT plan to answer directly on this iPad.'}</p>
    {info?.connected && info.models.length>0&&<label>Model<select disabled={busy} value={info.model} onChange={e=>void update('selectModel',{model:e.target.value})}>{info.models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    {info?.connected && !info.models.length&&<button disabled={busy} onClick={()=>void update('loadModels')}>Choose a model</button>}
    {info?.connected&&<button disabled={busy} onClick={()=>void update('connect')}>Reconnect ChatGPT</button>}
    <button className="ask" disabled={busy} onClick={()=>void update(info?.connected?'signOut':'connect')}>{busy?'Working…':info?.connected?'Sign out':'Continue with ChatGPT'}</button>
    {error&&<p role="alert">{error}</p>}
  </div>;
}
