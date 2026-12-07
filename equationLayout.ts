import {getCommonBounds} from '@excalidraw/excalidraw';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';

type Elements = ReturnType<ExcalidrawImperativeAPI['getSceneElements']>;
export type AnswerPosition = {x:number; y:number; fontSize:number; angle?:number};
type Box = {left:number; top:number; right:number; bottom:number};

export function answerLayout(elements:Elements, view:Box, zoom:number,selection:Readonly<Record<string,boolean>>={}) {
  const visible = elements.map(element => {
    const [left,top,right,bottom] = getCommonBounds([element]);
    return {element,left,top,right,bottom,w:right-left,h:bottom-top};
  }).filter(b=>b.right>=view.left && b.left<=view.right && b.bottom>=view.top && b.top<=view.bottom);
  const writers = visible.filter(b=>!b.element.customData?.marginReply &&
    (b.element.type==='freedraw'||b.element.type==='text'));
  const selected=visible.filter(b=>selection[b.element.id]);
  const pool=selected.length?selected:writers;
  const seed=pool.reduce<typeof pool[number]|undefined>((latest,b)=>
    !latest || b.element.updated>=latest.element.updated ? b : latest,undefined);
  const unit=1/zoom;
  let left=view.left+20*unit, right=left, bottom=view.top, angle=0, size=20*unit;
  let align:'left'|'center'|'right'='left';
  if(seed){
    let row=[seed];
    if(selected.length)row=selected;
    else if(seed.element.type==='freedraw'){
      // Follow adjacent strokes on this line. Stop at a column gutter or a separate row.
      const band=Math.max(9*unit,Math.min(46*unit,seed.h));
      const mid=(seed.top+seed.bottom)/2;
      const nearby=writers.filter(b=>b.element.type==='freedraw' &&
        Math.abs((b.top+b.bottom)/2-mid)<band*.85 && b.h<band*3.5).sort((a,b)=>a.left-b.left);
      const idx=nearby.indexOf(seed);
      if(idx>=0){
        let start=idx,end=idx;
        while(start>0 && nearby[start].left-nearby[start-1].right<band*2)start--;
        while(end+1<nearby.length && nearby[end+1].left-nearby[end].right<band*2)end++;
        row=nearby.slice(start,end+1);
      }
    }
    left=Math.max(view.left,Math.min(...row.map(b=>b.left)));
    right=Math.max(...row.map(b=>b.right));bottom=Math.max(...row.map(b=>b.bottom));
    if(seed.element.type==='text'){
      angle=seed.element.angle;align=seed.element.textAlign==='center'?'center':seed.element.textAlign==='right'?'right':'left';size=seed.element.fontSize;
    }else{
      const letters=row.filter(b=>b.h>5*unit);
      if(letters.length){
        const heights=letters.map(b=>b.h).sort((a,b)=>a-b);
        size=Math.min(36*unit,Math.max(14*unit,heights[Math.floor(heights.length/2)]));
      }
      if(letters.length>=3 && right-left>size*3){
        const mean=(values:number[])=>values.reduce((sum,n)=>sum+n,0)/values.length;
        const xs=letters.map(b=>(b.left+b.right)/2),ys=letters.map(b=>b.bottom);
        const mx=mean(xs),my=mean(ys);
        const slope=mean(xs.map((x,i)=>(x-mx)*(ys[i]-my)))/mean(xs.map(x=>(x-mx)**2));
        if(Math.abs(slope)<.4 && mean(xs.map((x,i)=>Math.abs(ys[i]-my-slope*(x-mx))))<size*.22)angle=Math.atan(slope);
      }
    }
  }else if(visible.length){
    left=Math.max(view.left, Math.min(...visible.map(b=>b.left)));
    bottom=Math.min(view.bottom, Math.max(...visible.map(b=>b.bottom)));
  }
  const fallback={x:left,y:bottom+Math.max(8*unit,size*.35),fontSize:size,angle};
  const candidates:AnswerPosition[]=[];
  function append(right:number, center:number, height:number) {
    // A filled-in equation or another object immediately to its right wins the space.
    if(visible.some(b=>b.right>right+height*.2 && b.left<right+height*2 &&
      b.top<center+height*.45 && b.bottom>center-height*.45)) return;
    candidates.push({x:right+height*.18, y:center-height*.63, fontSize:height});
  }
  for(const b of visible) {
    if(b.element.type==='text' && !b.element.angle && /^[\d\s.,()+*/×÷%^−+\-]+=$/.test(b.element.text.trim()))
      append(b.right,(b.top+b.bottom)/2,b.element.fontSize);
  }
  const bars=visible.filter(b=>['freedraw','line'].includes(b.element.type) &&
    b.w>=4/zoom && b.h<=b.w*.24 && b.left>=view.left && b.right<=view.right);
  for(const lower of bars) for(const upper of bars) {
    const gap=(lower.top+lower.bottom-upper.top-upper.bottom)/2;
    const w=Math.max(lower.w,upper.w);
    if(gap<w*.09 || gap>w*.85 || Math.min(lower.w,upper.w)<w*.5 ||
      Math.min(lower.right,upper.right)-Math.max(lower.left,upper.left)<w*.48)continue;
    const x=Math.min(lower.left,upper.left), center=(lower.bottom+upper.top)/2;
    const previous=visible.filter(b=>b!==upper && b!==lower && b.right<=x+w*.15 &&
      b.right>=x-w*4 && b.h>w*.4 && b.h<w*5 && b.top<=center+w*.25 && b.bottom>=center-w*.25)
      .sort((a,b)=>b.right-a.right)[0];
    if(previous)append(Math.max(lower.right,upper.right),center,Math.max(w*.7,previous.h));
  }
  const focus=seed ? {x:(seed.left+seed.right)/2,y:(seed.top+seed.bottom)/2,selected:selected.length>0} : null;
  return {fallback,align,right,focus,inline:candidates.length===1 ? candidates[0] : null};
}

// Older paired bridges may return a complete sentence for a simple sum.
export function numericAnswer(answer:string):string|null {
  const plain=answer.trim().replace(/\*\*/g,'').replace(/[.!]$/,'').trim();
  const result=plain.split(/(?:=|\bergibt\b|\bist\b|\bequals\b|\bis\b)\s*/i).pop()?.trim() || '';
  if(/^[+−-]?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?%?$/.test(result))return result;
  const en='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
  const de='null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn zwanzig'.split(' ');
  const n=Math.max(en.indexOf(result.toLowerCase()),de.indexOf(result.toLowerCase()));
  return n>=0 ? String(n) : null;
}

// Reveal one line of ink at a time, then hand the finished reply to the editor
// as one undoable text element. Navigation immediately finishes the reveal.
export async function revealInk(paper:HTMLElement, state:ReturnType<ExcalidrawImperativeAPI['getAppState']>,
  position:AnswerPosition, text:string) {
  if(matchMedia('(prefers-reduced-motion: reduce)').matches || !paper.animate)return;
  const x=(position.x+state.scrollX)*state.zoom.value, y=(position.y+state.scrollY)*state.zoom.value;
  if(x<0 || y<0 || x>=state.width || y>=state.height)return;
  const preview=document.createElement('div');
  preview.className='ink-reveal';preview.setAttribute('aria-hidden','true');
  Object.assign(preview.style,{left:x+'px',top:y+'px',fontSize:position.fontSize*state.zoom.value+'px'});
  const animations:Animation[]=[];
  const stop=()=>animations.forEach(animation=>animation.finish());
  try {
    paper.append(preview);
    let delay=0;
    for(const line of text.split('\n')){
      const row=document.createElement('div');row.textContent=line||' ';preview.append(row);
      const duration=Math.min(250,Math.max(120,line.length*9));
      animations.push(row.animate([{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0 0 0)'}],
        {duration,delay,fill:'both',easing:'linear'}));
      delay+=duration;
      if(delay>950)break;
    }
    window.addEventListener('pointerdown',stop,true);window.addEventListener('wheel',stop,true);
    await Promise.all(animations.map(a=>a.finished));
  } finally {
    window.removeEventListener('pointerdown',stop,true);window.removeEventListener('wheel',stop,true);
    preview.remove();
  }
}
