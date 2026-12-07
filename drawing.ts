import type {ContextTurn} from './boardContext';
import {convertToExcalidrawElements} from '@excalidraw/excalidraw';

type Sketch=NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];
export type Viewport={left:number;top:number;width:number;height:number};

export function drawingReply(raw:string, view:Viewport) {
  const clean=raw.trim().replace(/^\x60{3}(?:text|plaintext)?\s*/i,'').replace(/\s*\x60{3}$/,'');
  const [header,...commands]=clean.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(header!=='DRAW' && header!=='ANNOTATE')return null;
  const invalid=()=>new Error('The model returned an incomplete drawing. Tap Send to try again.');
  if(!commands.length || commands.length>80)throw invalid();
  const scale=view.width/1000;
  const shapes:Sketch[]=commands.map(command=>{
    const [kind,...args]=command.split(/\s+/);
    const coords=args.slice(0,kind==='TEXT'?2:args.length).map(Number);
    if(coords.length<2 || coords.length%2 || coords.some((n,i)=>!Number.isFinite(n)||n<0||n>(i%2?view.height/scale+1:1001)))throw invalid();
    const [x,y,x2,y2]=coords;
    const base={x:view.left+x*scale,y:view.top+y*scale,strokeColor:'#1864ab',strokeWidth:1.6*scale};
    if(kind==='TEXT' && args.length>=3)return {...base,type:'text',text:args.slice(2).join(' ').slice(0,200),fontFamily:5,fontSize:23*scale};
    if((kind==='BOX'||kind==='OVAL') && coords.length===4 && x2>x && y2>y)
      return {...base,type:kind==='BOX'?'rectangle':'ellipse',width:(x2-x)*scale,height:(y2-y)*scale};
    if((kind==='PATH'||kind==='ARROW') && coords.length>=4 && coords.length<=200){
      const points:[number,number][]=[];
      for(let i=0;i<coords.length;i+=2)points.push([(coords[i]-x)*scale,(coords[i+1]-y)*scale]);
      return {...base,type:kind==='PATH'?'line':'arrow',points};
    }
    throw invalid();
  });
  return {elements:convertToExcalidrawElements(shapes), anchored:header==='ANNOTATE'};
}

// The installed bridge accepts an image and returns plain text. Put the response
// format in a separate footer so all visible paper pixels retain their positions.
export async function captureForModel(layer:HTMLCanvasElement, brief:string, turns:ContextTurn[], focusHint:string) {
  const bottom=Math.round(1000*layer.height/layer.width);
  const instructions=[
    'Brainstorm with the writer using the notes, sketches, arrows and questions above. Reply in their language.',
    'Follow a specific request first. Even with only fragments, extend a concrete idea on the page.',
    'Offer a fresh direction, link two ideas, or suggest a small experiment. Be specific and brief.',
    'Treat earlier blue replies as context. Build on what is new and avoid repeating the existing notes.',
    'When a visual link helps, use DRAW on its own first line, followed by short editable labels and arrows.',
    'Use ANNOTATE instead of DRAW only when pointing to existing ink at exact coordinates. Otherwise the app places the group.',
    'Put new ideas in nearby open space. For prose, use plain text. For an unfinished calculation, give the result.',
    'Then one command per line, using the paper above: x=0..1000 left to right, y=0..'+bottom+' top to bottom.',
    'BOX x1 y1 x2 y2 or OVAL x1 y1 x2 y2 (top-left and bottom-right corners).',
    'PATH x1 y1 x2 y2 ... or ARROW x1 y1 x2 y2. TEXT x y label. Use empty space unless annotating.',
  ];
  const contextLines=(label:string,value:string)=>(label+value.replace(/\s+/g,' ')).match(/.{1,78}(?:\s|$)|.{1,78}/gu)||[];
  if(focusHint)instructions.push(focusHint);
  if(brief.trim())instructions.push(...contextLines('Board brief: ',brief.trim()));
  if(turns.length)instructions.push('References below are earlier turns, oldest first. Focus on the current paper above; draw only there.');
  const image=document.createElement('canvas');
  image.width=layer.width;
  const size=Math.max(14,Math.round(image.width/84));
  const row=size*1.5, historyHeight=Math.min(image.width*0.42,560);
  const captions=turns.map(t=>contextLines('Earlier reply: ',t.caption.slice(0,230)));
  image.height=Math.ceil(layer.height+row*(instructions.length+1)+captions.reduce((sum,c)=>sum+historyHeight+row*(c.length+1),0));
  const ctx=image.getContext('2d');if(!ctx)throw Error('Could not capture the canvas.');
  ctx.fillStyle='white';ctx.fillRect(0,0,image.width,image.height);
  ctx.drawImage(layer,0,0);ctx.fillStyle='#283b33';ctx.font=size+'px sans-serif';
  instructions.forEach((s,i)=>ctx.fillText(s,8,layer.height+(i+1)*size*1.5,image.width-16));
  let top=layer.height+row*(instructions.length+1);
  // Current paper is already copied. Panning during thumbnail decoding cannot change its coordinates.
  for(const [index,turn] of turns.entries()){
    const pic=new Image();pic.src=turn.thumbnail;
    try{await pic.decode();const scale=Math.min((image.width-16)/pic.width,historyHeight/pic.height);
      ctx.drawImage(pic,8,top,pic.width*scale,pic.height*scale);}catch{}
    top+=historyHeight;
    for(const line of captions[index]){top+=row;ctx.fillText(line,8,top,image.width-16);}
    top+=row;
  }
  const png=image.toDataURL('image/png');
  if(!png.startsWith('data:image/png;'))throw Error('Could not capture the canvas.');
  return png.split(',')[1];
}
