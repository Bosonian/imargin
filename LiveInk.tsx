import {useEffect, useRef} from 'react';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';

type Sample = {x: number; y: number; time: number};

// Draw only the tip while the editor's frame-scheduled vector stroke catches up.
// The editor still receives the original input and owns pressure, history and saving.
export function LiveInk({api}: {api: ExcalidrawImperativeAPI | null}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const layer = ref.current;
    const paper = layer?.parentElement;
    if (!layer || !paper || !api) return;
    const ctx = layer.getContext('2d', {desynchronized: true});
    if (!ctx) return;
    let pointer: number | null = null;
    let points: Sample[] = [];
    let left = 0, top = 0, width = 1;
    let dirty: [number, number, number, number] | null = null;
    let cleanup = 0;
    function clear() {
      if (dirty) ctx!.clearRect(...dirty);
      dirty = null;
    }
    function start(e: PointerEvent) {
      const state = api!.getAppState();
      if (e.pointerType !== 'pen' || e.button !== 0 || !e.isPrimary || e.shiftKey ||
          !(e.target instanceof HTMLCanvasElement) || state.viewModeEnabled ||
          state.activeTool.type !== 'freedraw') return;
      cancelAnimationFrame(cleanup);
      clear();
      const bounds = layer!.getBoundingClientRect();
      left = bounds.left;
      top = bounds.top;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.ceil(bounds.width * scale), h = Math.ceil(bounds.height * scale);
      if (layer!.width !== w || layer!.height !== h) {
        layer!.width = w;
        layer!.height = h;
      }
      ctx!.setTransform(scale, 0, 0, scale, 0, 0);
      ctx!.strokeStyle = state.currentItemStrokeColor;
      ctx!.globalAlpha = state.currentItemOpacity / 100;
      ctx!.lineCap = ctx!.lineJoin = 'round';
      width = state.currentItemStrokeWidth * state.zoom.value * 2;
      pointer = e.pointerId;
      points = [{x: e.clientX-left, y: e.clientY-top, time: e.timeStamp}];
    }
    function move(e: PointerEvent) {
      if (pointer !== e.pointerId || !(e.buttons & 1)) return;
      const events = e.getCoalescedEvents?.();
      for (const sample of events?.length ? events : [e]) {
        points.push({x: sample.clientX-left, y: sample.clientY-top, time: sample.timeStamp});
      }
      while (points.length > 2 && points[1].time < e.timeStamp - 32) points.shift();
      clear();
      ctx!.lineWidth = Math.max(0.5, width * (0.5 + e.pressure));
      ctx!.beginPath();
      ctx!.moveTo(points[0].x, points[0].y);
      let minX=points[0].x, maxX=minX, minY=points[0].y, maxY=minY;
      for (const {x,y} of points) {
        ctx!.lineTo(x,y);
        minX=Math.min(minX,x); maxX=Math.max(maxX,x);
        minY=Math.min(minY,y); maxY=Math.max(maxY,y);
      }
      ctx!.stroke();
      const pad = ctx!.lineWidth + 2;
      dirty = [minX-pad, minY-pad, maxX-minX+2*pad, maxY-minY+2*pad];
    }
    function finish(e: PointerEvent) {
      if (pointer !== e.pointerId) return;
      pointer = null;
      points = [];
      cleanup = requestAnimationFrame(clear);
    }
    const moveEvent = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove';
    paper.addEventListener('pointerdown', start, true);
    window.addEventListener(moveEvent, move as EventListener, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    return () => {
      paper.removeEventListener('pointerdown', start, true);
      window.removeEventListener(moveEvent, move as EventListener, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      cancelAnimationFrame(cleanup);
      clear();
    };
  }, [api]);
  return <canvas className="live-ink" ref={ref} aria-hidden="true" />;
}
