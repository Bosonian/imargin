const config = (import.meta as unknown as {env:Record<string,string>}).env;
export const connectorOrigin = config.VITE_MARGIN_CONNECTOR_ORIGIN || '';
type Pair = {editor:string;model:string;expires:number};
const key='margin.subscription-pair.v1';
export function readPair():Pair|null {
  try {
    const hash=new URLSearchParams(location.hash.slice(1));
    if(hash.has('marginEditor')){
      history.replaceState(null,'',location.pathname+location.search);
      const editor=hash.get('marginEditor')||'', model=hash.get('marginModel')||'', expires=Number(hash.get('expires'));
      if(/^[a-f0-9]{64}$/.test(editor)&&/^[a-f0-9]{64}$/.test(model)&&expires>Date.now()){
        localStorage.setItem(key,JSON.stringify({editor,model,expires}));
        localStorage.setItem('margin.transport','subscription');
      }
    }
    const pair=JSON.parse(localStorage.getItem(key)||'null');
    return pair && pair.expires>Date.now()?pair:null;
  }catch{return null;}
}
export async function exchange(pair:Pair,path:string,method:string,body?:object){
  const res=await fetch(connectorOrigin+path,{method,headers:{Authorization:'Bearer '+pair.editor,...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Connector unavailable.');
  return data;
}
