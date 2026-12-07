export type ContextTurn = {replyId:string; thumbnail:string; caption:string};
export type BoardContext = {brief:string; carry:boolean; turns:ContextTurn[]};
const storageKey='margin.board-context.v1';
export function readContext():BoardContext {
  const empty={brief:'',carry:true,turns:[]};
  try {
    const item=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(!item)return empty;
    return {brief:String(item.brief||'').slice(0,320),carry:item.carry!==false,
      turns:Array.isArray(item.turns)?item.turns.filter((t:ContextTurn)=>t?.thumbnail?.startsWith('data:image/png;base64,') && typeof t.caption==='string' && typeof t.replyId==='string').slice(-2):[]};
  }catch{return empty;}
}
export function saveContext(context:BoardContext) {localStorage.setItem(storageKey,JSON.stringify(context));}
export function thumbnail(layer:HTMLCanvasElement) {
  const scale=Math.min(1,600/Math.max(layer.width,layer.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(layer.width*scale)); canvas.height=Math.max(1,Math.round(layer.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)return '';
  ctx.drawImage(layer,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/png');
}
