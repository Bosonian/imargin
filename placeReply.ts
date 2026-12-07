import {getCommonBounds} from '@excalidraw/excalidraw';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';

type Elements=ReturnType<ExcalidrawImperativeAPI['getSceneElements']>;
export type Landing={x:number;y:number;align:'left'|'center'|'right';right:number};

// Move the complete reply together. Checking actual rendered bounds includes
// rotation, multiline text, and the internal spacing of a generated diagram.
export function placeReply(elements:Elements, existing:Elements, target:Landing, gap:number, fixed=false){
  const [left,top,right,bottom]=getCommonBounds(elements);
  const w=right-left,h=bottom-top;
  const x=target.align==='right'?target.right-w:target.align==='center'?(target.x+target.right-w)/2:target.x;
  let y=target.y;
  if(!fixed){
    const obstacles=existing.map(e=>getCommonBounds([e]))
      .filter(([a,,b])=>a<x+w+gap&&b>x-gap)
      .sort((a,b)=>a[1]-b[1]);
    for(const [,t,,b] of obstacles){
      if(t>=y+h+gap)break;
      if(b+gap>y)y=b+gap;
    }
  }
  return elements.map(e=>({...e,x:e.x+(fixed?0:x-left),y:e.y+(fixed?0:y-top),customData:{...e.customData,marginReply:true}}));
}
