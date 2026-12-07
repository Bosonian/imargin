import {connectorOrigin,readPair,exchange} from './subscription';
import {placeReply} from './placeReply';
import {readContext,saveContext,thumbnail,type BoardContext} from './boardContext';
import {drawingReply,captureForModel} from './drawing';
import {answerLayout,numericAnswer,revealInk} from './equationLayout';
import {ConnectionForm,loadConnection} from './Connection';
import {LiveInk} from './LiveInk';
import React, {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Excalidraw,convertToExcalidrawElements,CaptureUpdateAction} from '@excalidraw/excalidraw';
import type {ExcalidrawImperativeAPI,ExcalidrawInitialDataState} from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import './style.css';

const store='margin.scene.v1';
const ink='#273e3a';
function initial():ExcalidrawInitialDataState {
 let data:ExcalidrawInitialDataState={elements:[]};
 try { const saved=localStorage.getItem(store); if(saved)data=JSON.parse(saved); } catch{}
 return {...data,appState:{currentItemStrokeColor:ink,...data.appState,viewBackgroundColor:'#fffdf7',penMode:false},scrollToContent:false};
}
const scene=initial();
const returnedFromPairing=new URLSearchParams(location.hash.slice(1)).has('marginEditor');
const paired=readPair();
const pendingKey='margin.subscription-turn.v1';
type Turn = {
 id:string; view:{left:number;top:number;width:number;height:number}; position:ReturnType<typeof answerLayout>;
 scale:number; mini:string; context:BoardContext; history:BoardContext['turns']; expires:number;
};
function pendingTurn():Turn|null {
 try {const turn=JSON.parse(localStorage.getItem(pendingKey)||'null');return turn?.expires>Date.now()?turn:null;}catch{return null;}
}
function App(){
 const [api,setApi]=useState<ExcalidrawImperativeAPI|null>(null),[status,setStatus]=useState('Local notebook');
 const [toolsOpen, setToolsOpen] = useState(false);
 const fingers = useRef(new Map<number, {x: number; y: number}>());
 const fingerPan=useRef<{x:number;y:number;scrollX:number;scrollY:number}|null>(null);
 const penDown=useRef(false);
 useEffect(()=>{
   function release(event:PointerEvent){if(event.pointerType==='pen')penDown.current=false;}
   window.addEventListener('pointerup',release,true);window.addEventListener('pointercancel',release,true);
   return ()=>{window.removeEventListener('pointerup',release,true);window.removeEventListener('pointercancel',release,true);};
 },[]);
 const pinch = useRef<{distance: number; scale: number; anchorX: number; anchorY: number} | null>(null);

 function fingerPair() {
   const [a, b] = fingers.current.values();
   return {x: (a.x+b.x)/2, y: (a.y+b.y)/2, distance: Math.hypot(a.x-b.x, a.y-b.y)};
 }
 const paper = useRef<HTMLDivElement>(null);
 const pairing=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(returnedFromPairing&&paired)pairing.current?.showModal();},[]);
 const [connection,setConnection]=useState(loadConnection);
 const [mode,setMode]=useState(()=>{
   try {const saved=localStorage.getItem('margin.model-mode');return saved==='fast'||saved==='thinking'?saved:'default';}
   catch{return 'default';}
 });
 const [transport,setTransport]=useState(()=>localStorage.getItem('margin.transport')==='subscription'?'subscription':'bridge');
 const [turn,setTurn]=useState<Turn|null>(pendingTurn);
 const applying=useRef(false);
 const [linkFeedback,setLinkFeedback]=useState('');
 const handling=useRef<string|null>(null);
 function chooseTransport(value:string){setTransport(value);localStorage.setItem('margin.transport',value);}
 function finishTurn(){handling.current=null;localStorage.removeItem(pendingKey);setTurn(null);}
 const [thinking,setThinking]=useState(false);
 const [message,setMessage]=useState('');
 const request=useRef(false);
 const lastReply=useRef<string[]>([]);
 const [cost,setCost]=useState<number|null>(null);
 const contextDialog=useRef<HTMLDialogElement>(null);
 const [context,setContext]=useState(readContext);
 const currentContext=useRef(context);
 function updateContext(next:BoardContext) {
   currentContext.current=next;setContext(next);
   try{saveContext(next);}catch{setMessage('Board context is available for this session. Device storage is full.');}
 }
 function scrollBoard(direction:number) {
   if(!api)return;
   const state=api.getAppState();
   api.updateScene({appState:{scrollY:state.scrollY-direction*state.height*.88/state.zoom.value}});
 }
 async function addAnswer(answer:string,{id,view,position,scale,mini,context,history}:Turn,costUSD:number|null) {
   if(!api)return;
   if(api.getSceneElementsIncludingDeleted().some(e=>e.customData?.marginTurn===id))return;
     const room=position.align==='right'?position.right-view.left:view.left+view.width-position.fallback.x;
     const columns=Math.max(12,Math.min(48,Math.floor(room/(position.fallback.fontSize*.6))));
     const wrap=new RegExp('.{1,'+columns+'}(?:\\s|$)|.{1,'+columns+'}','gu');
     const lines=answer.trim().slice(0,4000).split('\n').flatMap((line:string)=>line.match(wrap)||['']);
     const number=position.inline ? numericAnswer(answer) : null;
     const place=number && position.inline ? position.inline : position.fallback;
     const drawing=drawingReply(answer,view);
     const result=drawing?.elements ?? convertToExcalidrawElements([{type:'text',...place,textAlign:number?'left':position.align,text:number ?? lines.join('\n'),fontFamily:5,strokeColor:'#1864ab'}]);
     const target={...place,align:number?'left' as const:position.align,right:position.right};
     const land=()=>placeReply(result,api.getSceneElements(),target,4/scale,drawing?.anchored);
     let reply=land();
     if(!drawing && !place.angle && paper.current){
       await revealInk(paper.current,api.getAppState(),{...place,x:reply[0].x,y:reply[0].y},number ?? lines.join('\n')).catch(()=>{});
       reply=land();
     }
     api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),...reply.map(e=>({...e,customData:{...e.customData,marginTurn:id}}))],captureUpdate:CaptureUpdateAction.IMMEDIATELY});
     lastReply.current=reply.map(e=>e.id);
     if(mini && JSON.stringify(currentContext.current)===JSON.stringify(context)){
       const caption=drawing ? reply.filter(e=>e.type==='text').map(e=>e.type==='text'?e.text:'').join(' · ') || 'Sketch added' : answer;
       updateContext({...context,turns:[...history,{replyId:reply[0].id,thumbnail:mini,caption:caption.slice(0,230)}].slice(-2)});
     }
     setCost(costUSD);
     setMessage('Answer added');
 }
 useEffect(()=>{
   if(!turn||!api||!paired)return;
   let stopped=false;let timer=0;
   handling.current=turn.id;
   async function poll(){
     if(stopped||!turn||!paired)return;
     try {
       if(Date.now()>=turn.expires){finishTurn();setMessage('Test link expired. Pair again in settings.');return;}
       const data=await exchange(paired,'/reply?id='+turn.id,'GET');
       if(stopped||handling.current!==turn.id)return;
       if(typeof data.answer==='string' && !applying.current){
         applying.current=true;
         try {await addAnswer(data.answer,turn,null);await Promise.resolve();pending.current?.();}
         catch(e){setMessage(e instanceof Error?e.message:'Could not add the reply.');}
         finally {applying.current=false;finishTurn();void exchange(paired,'/view?id='+turn.id,'DELETE').catch(()=>{});}
         return;
       }
     } catch(e) {
       if(stopped)return;
       if(e instanceof Error && /replaced|expired|Pair your/.test(e.message)){finishTurn();setMessage(e.message);return;}
       setMessage('Waiting to reconnect to the shared view…');
     }
     if(!stopped)timer=window.setTimeout(poll,document.hidden?6000:1600);
   }
   void poll();
   return ()=>{stopped=true;clearTimeout(timer);};
 },[turn,api]);
 async function ask() {
   if(!api || request.current)return;
   if(transport==='subscription'? !paired || paired.expires<=Date.now() : !connection.url){pairing.current?.showModal();return;}
   request.current=true;
   setThinking(true);setMessage('');
   const controller=new AbortController();
   const timeout=window.setTimeout(()=>controller.abort(),mode==='thinking'?190000:95000);
   try {
     const layer=paper.current?.querySelector<HTMLCanvasElement>('canvas.excalidraw__canvas.static');
     if(!layer?.width || !layer.height)throw Error('Could not capture the visible canvas.');
     const {scrollX,scrollY,width,height,zoom,selectedElementIds}=api.getAppState();
     const view={left:-scrollX,top:-scrollY,width:width/zoom.value,height:height/zoom.value};
     const position=answerLayout(api.getSceneElements(),{...view,right:view.left+view.width,bottom:view.top+view.height},zoom.value,selectedElementIds);
     const history=context.turns.filter(t=>api.getSceneElements().some(e=>e.id===t.replyId));
     const mini=context.carry?thumbnail(layer):'';
     const focus=position.focus;
     const focusHint=focus ? (focus.selected?'User selection':'Recent writing')+' near ('+
       Math.round((focus.x-view.left)*1000/view.width)+', '+Math.round((focus.y-view.top)*1000/view.width)+
       '). Use it as the focus when the page gives no other direction.' : '';
     const image=await captureForModel(layer,context.brief,context.carry?history:[],focusHint);
     const captured:Turn={id:crypto.randomUUID(),view,position,scale:zoom.value,mini,context,history,expires:paired?.expires||0};
     if(transport==='subscription'&&paired){
       await exchange(paired,'/view','POST',{image,id:captured.id});
       try{localStorage.setItem(pendingKey,JSON.stringify(captured));}catch{/* The tab can still receive the reply. */}
       setTurn(captured);setMessage('View shared. Ask in your connected chat.');return;
     }
     const response=await fetch(connection.url+(mode==='default'?'/ask':'/ask/'+mode),{method:'POST',redirect:'error',signal:controller.signal,
       headers:{'content-type':'application/json',Authorization:'Bearer '+connection.token},
       body:JSON.stringify({provider:connection.provider,image})});
     if(response.status===404 && mode!=='default')throw Error('Update the Mac bridge to use Fast or Thinking, or choose Default.');
     const data=await response.json();
     if(!response.ok)throw Error(data.error||'The bridge could not answer.');
     if(typeof data.answer!=='string'||!data.answer.trim())throw Error('The bridge returned no answer.');
     await addAnswer(data.answer,captured,typeof data.costUSD==='number'?data.costUSD:null);
   } catch(error) {
     setMessage(error instanceof TypeError && transport==='subscription'?'Could not reach the canvas connector.':error instanceof TypeError?'Could not reach the bridge. Check the address, private network and bridge computer.':error instanceof Error?error.message:'Could not get an answer.');
   } finally {clearTimeout(timeout);request.current=false;setThinking(false);}
 }
 function closeTools() {
   api?.updateScene({appState: {openMenu: null, openSidebar: null}});
   setToolsOpen(false);
 }

 function beginCanvasInput(event: React.PointerEvent<HTMLDivElement>) {
   if (!(event.target instanceof HTMLCanvasElement)) return;
   if (toolsOpen) closeTools();
   if(event.pointerType==='pen'){penDown.current=true;fingerPan.current=null;pinch.current=null;}
   const state = api?.getAppState();
   // Touch navigates from the first contact, including before the pen is detected.
   if (event.pointerType !== 'touch' || !state) return;
   event.preventDefault();
   event.stopPropagation();
   if(penDown.current)return;
   event.target.setPointerCapture(event.pointerId);
   fingers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
   fingerPan.current=fingers.current.size===1?{x:event.clientX,y:event.clientY,scrollX:state.scrollX,scrollY:state.scrollY}:null;
   if (fingers.current.size === 2) {
     const pair = fingerPair();
     const scale = state.zoom.value;
     pinch.current = {distance: Math.max(1, pair.distance), scale,
       anchorX: (pair.x-state.offsetLeft)/scale-state.scrollX,
       anchorY: (pair.y-state.offsetTop)/scale-state.scrollY};
   }
 }
 function moveFinger(event: React.PointerEvent<HTMLDivElement>) {
   if (!fingers.current.has(event.pointerId)) return;
   event.stopPropagation();
   fingers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
   const pan=fingerPan.current;
   if(api && pan && fingers.current.size===1 && !penDown.current){
     const dx=event.clientX-pan.x,dy=event.clientY-pan.y;
     if(Math.hypot(dx,dy)>8){const scale=api.getAppState().zoom.value;
       api.updateScene({appState:{scrollX:pan.scrollX+dx/scale,scrollY:pan.scrollY+dy/scale}});}
     return;
   }
   const start = pinch.current;
   if (!api || !start || fingers.current.size !== 2) return;
   const pair = fingerPair();
   const state = api.getAppState();
   const scale = Math.min(30, Math.max(0.1, start.scale * pair.distance / start.distance));
   api.updateScene({appState: {
     zoom: {value: scale as typeof state.zoom.value},
     scrollX: (pair.x-state.offsetLeft)/scale-start.anchorX,
     scrollY: (pair.y-state.offsetTop)/scale-start.anchorY,
   }});
 }
 function endFinger(event: React.PointerEvent<HTMLDivElement>) {
   if (!fingers.current.delete(event.pointerId)) return;
   event.stopPropagation();
   pinch.current = null;
   fingerPan.current=null;
   if(api && fingers.current.size===1 && !penDown.current){
     const [point]=fingers.current.values();
     const {scrollX,scrollY}=api.getAppState();
     fingerPan.current={...point,scrollX,scrollY};
   }
 }
 const pending=useRef<(()=>void)|null>(null), timer=useRef(0);
 useEffect(()=>{api?.setActiveTool({type:'freedraw'}); const flush=()=>pending.current?.(); window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',flush);return ()=>{flush();window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',flush);};},[api]);
 return <main><header><span className="mark">Ⅲ</span><strong>Margin</strong><small role="status">{status}</small>
 <button className="mode-toggle" aria-label="Writing tools" title="Writing tools" aria-expanded={toolsOpen}
   onClick={() => toolsOpen ? closeTools() : setToolsOpen(true)}>
   <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
     <path d="m4 20 1.2-5L16.8 3.4a1.8 1.8 0 0 1 2.5 0l1.3 1.3a1.8 1.8 0 0 1 0 2.5L9 18.8 4 20Z M14.8 5.4l3.8 3.8 M5.2 15l3.8 3.8"/>
   </svg>
 </button><button className="mode-toggle" aria-label="Connection settings" title="Connection settings" onClick={()=>pairing.current?.showModal()}>⚙</button>
 <button className="ask" disabled={!api || thinking || !!turn} onClick={ask}>{turn?"View shared":thinking ? "Sending…" : transport==="subscription"?"Share view":"Send"}</button></header>
 <dialog ref={contextDialog} aria-labelledby="context-heading">
 <div className="preview-heading"><h2 id="context-heading">Board context</h2><button onClick={()=>contextDialog.current?.close()}>Done</button></div>
 <div className="connection"><label>Goal or ground rules<textarea placeholder="What are we exploring? What should ideas respect?" maxLength={320} rows={3} value={context.brief} onChange={e=>updateContext({...context,brief:e.target.value})}/></label>
 <label className="carry"><input type="checkbox" checked={context.carry} onChange={e=>updateContext({...context,carry:e.target.checked,turns:[]})}/> Include the last two successful sends</label>
 <p>Send uses the visible paper as its focus. Earlier views and replies help connect ideas across the board.</p>
 {context.turns.length>0&&<button onClick={()=>updateContext({...context,turns:[]})}>Forget earlier sends</button>}</div>
 </dialog>
 <dialog ref={pairing} aria-labelledby="pairing-title">
   <div className="preview-heading"><h2 id="pairing-title">Connection settings</h2>
   <button onClick={()=>pairing.current?.close()}>Close</button></div>
   <label className="transport">Answer using<select value={transport} disabled={!!turn} onChange={e=>chooseTransport(e.target.value)}>
   <option value="bridge">Computer bridge</option>{connectorOrigin&&<option value="subscription">My AI subscription</option>}</select></label>
   {transport==='subscription'?<div className="connection">
   <p>Connect once per test hour. Share a view, then ask in Claude, ChatGPT, or Gemini. Your chat chooses the model.</p>
   <a href={connectorOrigin+'/pair'}>{paired && paired.expires>Date.now()?'Renew test link':'Pair this notebook'}</a>
   {paired && paired.expires>Date.now()&&<><label>Private connector URL<input readOnly type="password" aria-label="Private connector URL" value={connectorOrigin+'/c/'+paired.model} onFocus={e=>e.target.select()}/></label>
   <button onClick={async()=>{try{await navigator.clipboard.writeText(connectorOrigin+'/c/'+paired.model);setLinkFeedback('Link copied');}catch{setLinkFeedback('Select the URL above and copy it.');}}}>Copy connector URL</button>
   <span role="status">{linkFeedback}</span><p>Add this URL as a custom connector in your chat. Choose no authentication if prompted. Anyone with the link can read and answer the view you share until the link expires.</p></>}
   </div>:   <ConnectionForm value={connection} onSave={c=>{setConnection(c);pairing.current?.close();}}/>}
 </dialog>
 {turn && <aside className="ai-notice" role="status">{message||'Ask in your connected chat.'} <button onClick={async()=>{if(!paired||applying.current)return;try{await exchange(paired,"/view?id="+turn.id,"DELETE");finishTurn();setMessage("Shared view cleared");}catch(e){setMessage(e instanceof Error?e.message:"Could not clear the view.");}}}>Cancel share</button></aside>}
 {message && !turn && !thinking && <aside className="ai-notice" role="status">{message} {message==='Answer added'&&cost!==null&&<span>Estimated ${cost.toFixed(5)}</span>} {message==='Answer added'&&<button onClick={()=>{const group=api?.getSceneElements().filter(e=>lastReply.current.includes(e.id));if(group?.length)api?.scrollToContent(group,{animate:true});}}>Show answer</button>}<button aria-label="Dismiss message" onClick={()=>setMessage('')}>×</button></aside>}
 <section><div ref={paper} className="paper" data-tools-open={toolsOpen} onPointerDownCapture={beginCanvasInput}
   onPointerMoveCapture={moveFinger} onPointerUpCapture={endFinger}
   onPointerCancelCapture={endFinger} onLostPointerCapture={endFinger}>
 <Excalidraw excalidrawAPI={setApi} initialData={scene} onChange={(elements,state,files)=>{
 clearTimeout(timer.current);pending.current=()=>{try{localStorage.setItem(store,JSON.stringify({elements,files,appState:{currentItemStrokeWidth:state.currentItemStrokeWidth,currentItemStrokeColor:state.currentItemStrokeColor,scrollX:state.scrollX,scrollY:state.scrollY,zoom:state.zoom}}));setStatus('Saved on this device');}catch{setStatus('Device storage unavailable');}pending.current=null;};timer.current=window.setTimeout(()=>pending.current?.(),350);
 }}/><LiveInk api={api}/></div>
 <nav className="board-nav" aria-label="Board navigation"><button onClick={()=>contextDialog.current?.showModal()}>Board context</button>
 {transport!=="subscription"&&<select aria-label="Answer model" value={mode} disabled={thinking} onChange={e=>{
   const value=e.target.value;setMode(value);try{localStorage.setItem('margin.model-mode',value);}catch{}
 }}><option value="default">Default model</option><option value="fast">Fast</option><option value="thinking">Thinking</option></select>}
 <button aria-label="Scroll up" onClick={()=>scrollBoard(-1)}>↑</button><button aria-label="Scroll down" onClick={()=>scrollBoard(1)}>↓</button></nav>
 </section></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
