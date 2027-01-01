import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getStroke } from 'perfect-freehand';
import { IconDownload } from './Icons';
import { MathText } from './MathText';
import { usePenOnly } from './SettingsDialog';
import { uid } from '../lib/provenance';
import { DRAFT_DROP_EVENT } from '../lib/draftDrop';
import { validInkDoc } from '../lib/notebookBackup';
import {
  INK_PAGE_HEIGHT, INK_SIMPLIFY_TOLERANCE, INK_WARN_HEIGHT, INK_WIDTH,
  blankInk, boundsOf, collectSamples, decodePoints, displayInkHeight, drawExport, editInk,
  encodePoints, eraseAt, inkContentBottom, polygonToSvgPath, redoInk,
  savedInkHeight, strokeSizeFor, undoInk,
  type Bounds, type InkDocV1, type InkHistory, type InkPoint, type InkStroke,
} from '../lib/inkCodec';

type Tool = InkStroke['c'] | 'eraser';
type Draft = {
  id: number; pointer: string; start: number;
  startX: number; startY: number; maxDistPx: number;
  points: InkPoint[]; stroke?: InkStroke;
  erase: boolean; select: boolean; strokeTool: InkStroke['c']; size: 2 | 4 | 12; paper: InkDocV1;
};
type Point = { x: number; y: number };
type ScrollGesture = {
  ids: Set<number>;
  pinch?: { zoom: number; distance: number; anchor: Point; scaled: boolean };
  startY: number;
  lastY: number;
  lastTime: number;
  moved: boolean;
  velocity: number;
};
type Viewport = {
  width: number; height: number; scale: number; ratio: number;
  left: number; top: number; logicalLeft: number; logicalTop: number; dark: boolean;
};
type Props = {
  value?: InkDocV1;
  dark: boolean;
  onChange: (doc: InkDocV1) => boolean;
  notify: (message: string) => void;
  draftTarget?: string;
  stem?: string;
  notice?: string;
};
const tools = [['ink', '钢笔'], ['accent', '蓝笔'], ['hl', '荧光笔'], ['eraser', '整笔擦除']] as const;
const colors = {
  ink: ['#1f2328', '#e6edf3'], accent: ['#395eaa', '#98bcff'], hl: ['#f6be4380', '#f6be4375'],
};
const paintColor = (tool: Tool, dark: boolean) => colors[tool === 'eraser' ? 'ink' : tool][+dark];
const isInkDebug = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('inkdebug') === '1';
const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
let lastCopyAnnouncement = '';

function legacyCopyText(text: string): boolean {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0;pointer-events:none';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function outlinePolygon(points: InkPoint[], size: number) {
  /*! perfect-freehand
   * MIT License
   *
   * Copyright (c) 2021 Stephen Ruiz Ltd
   *
   * Permission is hereby granted, free of charge, to any person obtaining a copy
   * of this software and associated documentation files (the "Software"), to deal
   * in the Software without restriction, including without limitation the rights
   * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   * copies of the Software, and to permit persons to whom the Software is
   * furnished to do so, subject to the following conditions:
   *
   * The above copyright notice and this permission notice shall be included in all
   * copies or substantial portions of the Software.
   *
   * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   * SOFTWARE.
   */
  return getStroke(points, {
    size, thinning: size === 12 ? 0 : .24, smoothing: .38, streamline: .14,
    start: { cap: true, taper: 0 }, end: { cap: true, taper: 0 }, last: true,
    // 鼠标、被动笔或无压感 Pencil 上报固定压力，改用笔速模拟。
    simulatePressure: points.every(p => p[2] === .5),
  });
}

function outline(points: InkPoint[], size: number) {
  const polygon = outlinePolygon(points, size);
  const path = new Path2D();
  if (polygon.length) {
    path.moveTo(...polygon[0]);
    for (let i = 0; i < polygon.length; i++) {
      const [x, y] = polygon[i], next = polygon[(i + 1) % polygon.length];
      path.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
    }
    path.closePath();
  }
  return { path, box: boundsOf(polygon) };
}

/** 供整本 PDF 导出复用同一套笔迹轮廓算法，保持 perfect-freehand 仅留在手写动态分块。 */
export function strokeSvgPath(stroke: InkStroke): string {
  return polygonToSvgPath(outlinePolygon(decodePoints(stroke.pts), stroke.size));
}

const paths = new WeakMap<InkStroke, ReturnType<typeof outline>>();
function shape(stroke: InkStroke) {
  let result = paths.get(stroke);
  if (!result) {
    result = outline(decodePoints(stroke.pts), stroke.size);
    paths.set(stroke, result);
  }
  return result;
}

export async function inkFile(doc: InkDocV1, clip?: Bounds, wide=false): Promise<File | null> {
  const canvas = document.createElement('canvas');
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error();
    if (!drawExport(ctx, doc.strokes.map(shape), clip, wide)) return null;
    // 例如只框到一个大圆的中间：与包围盒相交，仍可能没有任何墨迹。
    if (clip && !ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(c => c < 255)) return null;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw Error();
    return new File([blob], '手写草稿.png', { type: 'image/png' });
  } finally { canvas.width = canvas.height = 0; }
}

const startHistory = (doc?: InkDocV1): InkHistory => ({ past: [], present: doc ?? blankInk(), future: [] });

export default function InkPad({ value, dark, onChange, notify, draftTarget, stem, notice }: Props) {
  const [history, setHistory] = useState(() => startHistory(value));
  const current = useRef(history);
  const [tool, setTool] = useState<Tool>('ink');
  const [penOnly, setPenOnly] = usePenOnly();
  const [exporting, setExporting] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [range, setRange] = useState<'page' | 'screen' | 'box'>();
  const [box, setBox] = useState<Bounds>();
  const [expanded, setExpanded] = useState(false);
  const [stemCollapsed, setStemCollapsed] = useState(false);
  const [inlineNotice, setInlineNotice] = useState('');
  const noticeTimer = useRef(0);
  const [displayHeight, setDisplayHeight] = useState(() => Math.max(INK_PAGE_HEIGHT, value?.h ?? INK_PAGE_HEIGHT));
  const displayHeightRef = useRef(displayHeight);
  displayHeightRef.current = displayHeight;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null);
  const dry = useRef<HTMLCanvasElement>(null), wet = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<Viewport>();
  const zoom = useRef(1);
  const [zoomLabel, setZoomLabel] = useState('');
  const frame = useRef(0);
  const motionFrame = useRef(0);
  const pinchFrame = useRef(0);
  const draft = useRef<Draft | null>(null);
  const tap = useRef<{ start: number; before: InkHistory } | null>(null);
  const activePenId = useRef<number | null>(null);
  const penCooldownUntil = useRef(0);
  const ignoredTouches = useRef(new Set<number>());
  const activeTouches = useRef(new Map<number, Point>());
  const scrollGesture = useRef<ScrollGesture | null>(null);
  const [debugOn] = useState(isInkDebug);
  const debugEvents = useRef<string[]>([]);
  const debugMoveCount = useRef(0);
  const debugPx = useRef('-');
  const debugRaf = useRef(0);
  const debugSampleTimer = useRef(0);
  const debugCopyTimer = useRef(0);
  const debugMounted = useRef(false);
  const [, setDebugTick] = useState(0);
  const [copyState, setCopyState] = useState<'' | 'ok' | 'err'>('');
  const [copyTip, setCopyTip] = useState('');
  const { present } = history;
  const scope = present.h <= 960 || !rangeOpen ? 'page' : range ?? (present.h >= 1920 ? 'screen' : 'page');
  const nearLimit = present.h >= INK_WARN_HEIGHT || inkContentBottom(present) >= INK_WARN_HEIGHT;

  function logDebug(entry: string, coalesceMove = false) {
    if (!debugOn) return;
    const list = debugEvents.current;
    if (coalesceMove) {
      debugMoveCount.current += 1;
      const item = `pm(n=${debugMoveCount.current})`;
      if (list.length && list[list.length - 1].startsWith('pm(')) {
        list[list.length - 1] = item;
      } else {
        list.push(item);
        if (list.length > 8) list.shift();
      }
      if (!debugRaf.current) {
        debugRaf.current = requestAnimationFrame(() => {
          debugRaf.current = 0;
          setDebugTick(n => n + 1);
        });
      }
      return;
    }
    debugMoveCount.current = 0;
    list.push(entry);
    if (list.length > 8) list.shift();
    setDebugTick(n => n + 1);
  }

  function sampleStaticPixels(): string {
    const layer = dry.current, page = paper.current;
    const last = current.current.present.strokes.at(-1);
    if (!layer || !page || !layer.width || !layer.height || !last) return '0/16';
    const cr = layer.getBoundingClientRect(), pr = page.getBoundingClientRect();
    if (!(cr.width > 0) || !(cr.height > 0) || !(pr.width > 0)) return '0/16';
    const pts = decodePoints(last.pts);
    if (!pts.length) return '0/16';
    const box = shape(last).box;
    const segs: number[] = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      segs.push(total);
    }
    const ctx = context(layer);
    const scale = pr.width / INK_WIDTH;
    let hit = 0;
    for (let k = 0; k < 16; k++) {
      let lx = pts[0][0], ly = pts[0][1];
      if (total > 0) {
        const target = total * (k + 0.5) / 16;
        let idx = 1;
        while (idx < segs.length - 1 && segs[idx] < target) idx++;
        const s0 = segs[idx - 1], s1 = segs[idx];
        const t = s1 > s0 ? (target - s0) / (s1 - s0) : 0;
        lx = pts[idx - 1][0] + (pts[idx][0] - pts[idx - 1][0]) * t;
        ly = pts[idx - 1][1] + (pts[idx][1] - pts[idx - 1][1]) * t;
      }
      lx = Math.min(box.right, Math.max(box.left, lx));
      ly = Math.min(box.bottom, Math.max(box.top, ly));
      const u = Math.round(((pr.left + lx * scale) - cr.left) * layer.width / cr.width);
      const v = Math.round(((pr.top + ly * scale) - cr.top) * layer.height / cr.height);
      if (u < 0 || v < 0 || u >= layer.width || v >= layer.height) continue;
      const x0 = Math.max(0, u - 2), y0 = Math.max(0, v - 2);
      const w = Math.min(layer.width, u + 3) - x0, h = Math.min(layer.height, v + 3) - y0;
      const data = ctx.getImageData(x0, y0, w, h).data;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 16) { hit++; break; }
      }
    }
    return `${hit}/16`;
  }

  function schedulePixelSample() {
    if (!debugOn) return;
    window.clearTimeout(debugSampleTimer.current);
    debugSampleTimer.current = window.setTimeout(() => {
      debugSampleTimer.current = 0;
      debugPx.current = sampleStaticPixels();
      setDebugTick(n => n + 1);
    }, 150);
  }

  async function copyDebug(text: string) {
    if (!text) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = legacyCopyText(text);
    }
    window.clearTimeout(debugCopyTimer.current);
    let msg = ok ? '已复制' : '复制失败';
    if (msg === lastCopyAnnouncement) msg += '\u00A0';
    lastCopyAnnouncement = msg;
    setCopyState(ok ? 'ok' : 'err');
    setCopyTip(msg);
    debugCopyTimer.current = window.setTimeout(() => {
      debugCopyTimer.current = 0;
      setCopyState('');
      setCopyTip('');
    }, 2000);
  }

  function report(message: string) {
    setInlineNotice(message);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setInlineNotice(''), 5000);
    notify(message);
  }
  function toggleExpand() {
    const dlg = dialogRef.current;
    if (!dlg) return;
    stopMotion();
    // 本轮滚动的 scroll 事件可能还没送达，切换布局前先记录真实位置。
    resize();
    if (dlg.open) {
      dlg.close();
      setExpanded(false);
    } else {
      dlg.showModal();
      setExpanded(true);
    }
  }

  function screenLogicalHeight() {
    const view = scroll.current, p = paper.current;
    if (!view || !p) return INK_PAGE_HEIGHT;
    const width = p.getBoundingClientRect().width;
    if (width <= 0 || view.clientHeight <= 0) return INK_PAGE_HEIGHT;
    return Math.ceil(view.clientHeight * INK_WIDTH / width);
  }
  function syncDisplayHeight(doc: InkDocV1) {
    const next = displayInkHeight(doc, screenLogicalHeight(), displayHeightRef.current);
    if (next !== displayHeightRef.current) {
      displayHeightRef.current = next;
      setDisplayHeight(next);
    }
  }

  function stopMotion() {
    cancelAnimationFrame(motionFrame.current);
    cancelAnimationFrame(pinchFrame.current);
    motionFrame.current = pinchFrame.current = 0;
  }
  function startInertia(initialVelocity: number) {
    stopMotion();
    if (Math.abs(initialVelocity) < 0.05) return;
    let v = Math.max(-4, Math.min(4, initialVelocity));
    let prevTime = performance.now();
    const step = (t: number) => {
      const view = scroll.current;
      if (!view || Math.abs(v) < 0.02) { motionFrame.current = 0; return; }
      const dt = Math.min(32, Math.max(1, t - prevTime));
      prevTime = t;
      const before = view.scrollTop;
      view.scrollTop = before + v * dt;
      if (Math.abs(view.scrollTop - before) < 0.01) { motionFrame.current = 0; return; }
      resize();
      v *= Math.exp(-dt / 280);
      motionFrame.current = requestAnimationFrame(step);
    };
    motionFrame.current = requestAnimationFrame(step);
  }

  // 手势只改变 CSS 纸张和视口。锚点、笔迹与框选均使用同一套 720 宽的纸面坐标。
  function paperPoint({ x, y }: Point): Point {
    const view = scroll.current!;
    const scale = paper.current!.getBoundingClientRect().width / INK_WIDTH;
    return { x: (view.scrollLeft + x) / scale, y: (view.scrollTop + y) / scale };
  }
  function zoomAt(requested: number, anchor: Point, center: Point) {
    const view = scroll.current, page = paper.current;
    if (!view || !page) return;
    const next = Math.min(3, Math.max(1, requested));
    if (next !== zoom.current) {
      zoom.current = next;
      page.style.width = 100 * next + '%';
      page.style.backgroundSize = `${22 * next}px ${22 * next}px`;
      setZoomLabel(next > 1.02 ? next.toFixed(next < 1.05 ? 2 : 1) + '×' : '');
    }
    const scale = page.getBoundingClientRect().width / INK_WIDTH;
    view.scrollLeft = next === 1 ? 0 : anchor.x * scale - center.x;
    view.scrollTop = anchor.y * scale - center.y;
    resize();
  }
  function resetZoom() {
    stopMotion();
    const view = scroll.current!;
    const center = { x: view.clientWidth / 2, y: view.clientHeight / 2 };
    const anchor = paperPoint(center);
    const from = zoom.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      zoomAt(1, anchor, center);
      return;
    }
    const start = performance.now();
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - start) / 190));
      zoomAt(1 + (from - 1) * (1 - t) ** 3, anchor, center);
      motionFrame.current = t < 1 ? requestAnimationFrame(step) : 0;
    };
    motionFrame.current = requestAnimationFrame(step);
  }

  function context(layer: HTMLCanvasElement) {
    // 静态层与实时层统一走同一浏览器合成队列，避免 Android Chrome SurfaceControl 透明前缓冲叠层遮挡静态层。
    return layer.getContext('2d')!;
  }
  function clear(layer: HTMLCanvasElement) {
    const ctx = context(layer);
    ctx.save(); ctx.resetTransform(); ctx.clearRect(0, 0, layer.width, layer.height); ctx.restore();
    return ctx;
  }
  function syncLayerTransform(layer: HTMLCanvasElement, vp: Viewport) {
    const rx = vp.width > 0 ? layer.width / vp.width : vp.ratio;
    const ry = vp.height > 0 ? layer.height / vp.height : vp.ratio;
    const ctx = context(layer);
    ctx.setTransform(vp.scale * rx, 0, 0, vp.scale * ry, -vp.left * rx, -vp.top * ry);
    return ctx;
  }
  function draw(doc: InkDocV1, trace = false) {
    const layer = dry.current!;
    if ((!layer.width || !layer.height || !viewport.current) &&
        scroll.current?.clientWidth && scroll.current?.clientHeight &&
        (paper.current?.getBoundingClientRect().width ?? 0) > 0) {
      resize();
    }
    clear(layer);
    const vp = viewport.current;
    const ctx = vp && layer.width && layer.height ? syncLayerTransform(layer, vp) : context(layer);
    const { a, d, e, f } = ctx.getTransform();
    let hit = 0;
    for (const stroke of doc.strokes) {
      const { path, box } = shape(stroke);
      if (box.bottom * d + f < 0 || box.top * d + f > layer.height ||
          box.right * a + e < 0 || box.left * a + e > layer.width) continue;
      ctx.fillStyle = paintColor(stroke.c, dark);
      ctx.fill(path);
      hit++;
    }
    if (trace) logDebug(`redraw(n=${doc.strokes.length},hit=${hit})`);
  }

  // 只分配可视区的两个像素缓冲区，加长纸面不会突破平板的 Canvas 尺寸上限。
  function resize() {
    const view = scroll.current, rect = paper.current?.getBoundingClientRect();
    if (!view || !rect) return;
    const width = view.clientWidth, height = view.clientHeight;
    const layers = [dry.current!, wet.current!];
    if (!width || !height || !rect.width) {
      // 左栏切到原文时组件仍挂载。只保留纸面位置和矢量对象，释放两张隐藏纹理。
      stopMotion();
      for (const layer of layers) {
        if (layer.width || layer.height) layer.width = layer.height = 0;
      }
      return;
    }
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const scale = rect.width / INK_WIDTH;
    const previous = viewport.current;
    // 浏览器在转屏或进出顶层时可能已夹紧 scrollTop，用上次绘制的纸面坐标恢复。
    const changed = previous && (!dry.current!.width || previous.width !== width || previous.height !== height);
    if (changed) {
      stopMotion();
      view.scrollLeft = zoom.current === 1 ? 0 : previous.logicalLeft * scale;
      view.scrollTop = previous.logicalTop * scale;
    }
    const left = view.scrollLeft, top = view.scrollTop;
    // 一帧内可同时收到手势、scroll 与 ResizeObserver，只绘制一次相同的视图。
    if (previous && !changed && previous.left === left && previous.top === top &&
        previous.scale === scale && previous.ratio === ratio && previous.dark === dark) return;
    const logicalLeft = previous && (changed || previous.left === left && previous.scale === scale)
      ? previous.logicalLeft : left / scale;
    const logicalTop = previous && (changed || previous.top === top && previous.scale === scale)
      ? previous.logicalTop : top / scale;
    viewport.current = { width, height, scale, ratio, left, top, logicalLeft, logicalTop, dark };
    const widthPx = Math.round(width * ratio), heightPx = Math.round(height * ratio);
    const rx = widthPx / width, ry = heightPx / height;
    for (const canvas of layers) {
      // 转屏时先缩短旧长边，避免分配瞬时的长边 × 长边中间纹理。
      if (canvas.height > heightPx) canvas.height = heightPx;
      if (canvas.width !== widthPx) canvas.width = widthPx;
      if (canvas.height !== heightPx) canvas.height = heightPx;
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      canvas.style.transform = `translate(${left}px, ${top}px)`;
      context(canvas).setTransform(scale * rx, 0, 0, scale * ry, -left * rx, -top * ry);
    }
    const active = draft.current;
    if (!active?.erase || active.select) draw(current.current.present);
    if (active && !active.select) {
      cancelAnimationFrame(frame.current);
      renderWet();
    } else clear(wet.current!);
    syncDisplayHeight(current.current.present);
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(resize);
    observer.observe(scroll.current!); observer.observe(paper.current!);
    // 内核恢复画布时位图与变换都已归零，CSS 尺寸可以完全不变。
    const layers = [dry.current!, wet.current!];
    const restore = () => { viewport.current = undefined; resize(); };
    for (const layer of layers) layer.addEventListener('contextrestored', restore);
    window.addEventListener('resize', resize);
    resize();
    return () => {
      observer.disconnect();
      for (const layer of layers) layer.removeEventListener('contextrestored', restore);
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      stopMotion();
    };
  }, [dark]);
  useLayoutEffect(() => { resize(); }, [expanded, stemCollapsed]);
  // 阻止 iPadOS「随手写」（Scribble）在纸面抢笔；卸载时清理提示定时器并关闭全屏框。
  useEffect(() => {
    const el = paper.current;
    const blockScribble = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    el?.addEventListener('touchmove', blockScribble, { passive: false });
    return () => {
      el?.removeEventListener('touchmove', blockScribble);
      window.clearTimeout(noticeTimer.current);
      window.clearTimeout(debugSampleTimer.current);
      window.clearTimeout(debugCopyTimer.current);
      cancelAnimationFrame(debugRaf.current);
      if (dialogRef.current?.open) dialogRef.current.close();
    };
  }, []);
  useLayoutEffect(() => {
    const firstMount = !debugMounted.current;
    debugMounted.current = true;
    // 同步拉回同编号的新版本时丢弃旧撤销栈，不能反写旧页。
    const prev = current.current.present;
    if (prev === value) {
      if (!firstMount) logDebug(`propSync(same,st=${prev.strokes.length})`);
      return;
    }
    if (!value && !prev.strokes.length && prev.h === 960) return;
    logDebug(!value || !value.strokes.length ? 'propReset:empty' : `propSync(diff,st=${value.strokes.length})`);
    cancelAnimationFrame(frame.current); frame.current = 0;
    draft.current = null; tap.current = null;
    activePenId.current = null;
    penCooldownUntil.current = 0;
    scrollGesture.current = null;
    activeTouches.current.clear();
    ignoredTouches.current.clear();
    stopMotion();
    viewport.current = undefined;
    current.current = startHistory(value);
    setHistory(current.current);
    resize();
    schedulePixelSample();
  }, [value]);

  function commit(next: InkHistory, sampleCount = 0) {
    const before = current.current;
    if (before === next) return;
    if (!validInkDoc(next.present)) {
      logDebug(`codec:reject(st=${next.present.strokes.length})`);
      report('这页草稿已满，请另建一篇笔记继续写'); draw(before.present, true); schedulePixelSample(); return;
    }
    if (!onChange(next.present)) {
      logDebug('onChange:reject');
      draw(before.present, true); schedulePixelSample(); return;
    }
    current.current = next;
    if (sampleCount > 0) logDebug(`commit(ok,pts=${sampleCount},st=${next.present.strokes.length})`);
    else logDebug(`commit(ok,st=${next.present.strokes.length})`);
    setHistory(next); draw(next.present, true);
    syncDisplayHeight(next.present);
    schedulePixelSample();
  }
  function draftStroke(active: Draft) {
    // 只在采样变化后重新编码。放大时继续收紧容差，实时层和提交共用同一条轮廓。
    return active.stroke ??= {
      id: uid('ink'), c: active.strokeTool, size: active.size,
      pts: encodePoints(active.points, INK_SIMPLIFY_TOLERANCE / zoom.current),
    };
  }
  function renderWet() {
    frame.current = 0;
    const active = draft.current;
    if (!active?.points.length) return;
    const ctx = clear(wet.current!);
    if (active.select) {
      setBox(boundsOf([active.points[0], active.points.at(-1)!]));
    } else if (active.erase) {
      draw(active.paper);
      const [x, y] = active.points.at(-1)!;
      ctx.strokeStyle = paintColor('ink', dark);
      ctx.beginPath(); ctx.arc(x, y, 10, 0, 2 * Math.PI); ctx.stroke();
    } else {
      ctx.fillStyle = paintColor(active.strokeTool, dark);
      ctx.fill(shape(draftStroke(active)).path);
    }
  }
  function collect(e: PointerEvent, scheduleDraw: boolean) {
    const active = draft.current;
    if (active?.id !== e.pointerId) return;
    const rect = paper.current!.getBoundingClientRect();
    const start = active.points.length;
    const sampleH = displayHeightRef.current;
    collectSamples(active.points, e, rect, sampleH);
    if (active.points.length !== start) active.stroke = undefined;
    if (!active.select && active.erase) {
      for (let i = start; i < active.points.length; i++) {
        const [x, y] = active.points[i], [a, b] = active.points[i - 1] ?? active.points[i];
        // 跨过窄笔画的快速橡皮也能命中，两次采样之间最多间隔一个半径。
        const n = Math.max(1, Math.ceil(Math.hypot(x - a, y - b) / 10));
        for (let j = 1; j <= n; j++) {
          active.paper = eraseAt(active.paper, [a + (x - a) * j / n, b + (y - b) * j / n], 10);
        }
      }
    }
    if (scheduleDraw && !frame.current) frame.current = requestAnimationFrame(renderWet);
  }
  function discardDraft() {
    cancelAnimationFrame(frame.current); frame.current = 0;
    if (draft.current?.select) setBox(undefined);
    draft.current = null;
    clear(wet.current!); draw(current.current.present);
  }
  function fingerPair(ids: Set<number>) {
    const [i, j] = ids;
    const a = activeTouches.current.get(i)!, b = activeTouches.current.get(j)!;
    const view = scroll.current!, r = view.getBoundingClientRect();
    return {
      x: (a.x + b.x) / 2 - r.left - view.clientLeft,
      y: (a.y + b.y) / 2 - r.top - view.clientTop,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }
  function updatePinch() {
    pinchFrame.current = 0;
    const g = scrollGesture.current;
    if (!g?.pinch) return;
    const pair = fingerPair(g.ids);
    const { zoom: start, distance, anchor } = g.pinch;
    const next = start * pair.distance / distance;
    const now = performance.now(), dt = Math.max(1, now - g.lastTime);
    if (Math.abs(pair.distance - distance) > 2) g.pinch.scaled = true;
    if (Math.abs(pair.y - g.startY) > 10) g.moved = true;
    g.velocity = dt < 120 ? .4 * g.velocity + .6 * (g.lastY - pair.y) / dt : 0;
    g.lastTime = now;
    g.lastY = pair.y;
    zoomAt(next, anchor, pair);
  }
  function endTouch(pointerId: number, allowInertia: boolean) {
    const g = scrollGesture.current;
    if (g?.ids.has(pointerId)) {
      // 抬指可能早于本帧绘制，只用之前采到的有效点结算双指位置。
      if (pinchFrame.current) {
        cancelAnimationFrame(pinchFrame.current);
        updatePinch();
      }
      activeTouches.current.delete(pointerId);
      g.ids.delete(pointerId);
      // 先抬起一指时，余指既不写字也不启动惯性。再落一指可从当前中点继续捏合。
      if (g.ids.size) {
        if (!allowInertia) g.moved = false;
        return true;
      }
      const launch = allowInertia && g.moved && performance.now() - g.lastTime < 100 &&
        (!g.pinch || (!g.pinch.scaled && zoom.current === 1));
      scrollGesture.current = null;
      if (launch) startInertia(g.velocity);
      return true;
    }
    activeTouches.current.delete(pointerId);
    return ignoredTouches.current.delete(pointerId);
  }
  function commitActiveDraft(active: Draft) {
    cancelAnimationFrame(frame.current); frame.current = 0;
    draft.current = null;
    const before = current.current;
    if (active.select) {
      setBox(active.points.length >= 2 ? boundsOf([active.points[0], active.points.at(-1)!]) : undefined);
    } else if (active.erase) {
      commit(editInk(before, active.paper));
    } else if (active.points.length) {
      const [x, y] = active.points[0];
      if (active.pointer === 'touch' && active.points.every(([u, v]) => (x - u) ** 2 + (y - v) ** 2 < 64)) {
        tap.current = { start: active.start, before };
      }
      const nextStrokes = [...active.paper.strokes, draftStroke(active)];
      const nextH = savedInkHeight(active.paper.h, inkContentBottom({ strokes: nextStrokes }));
      commit(editInk(before, { ...active.paper, h: nextH, strokes: nextStrokes }), active.points.length);
    } else {
      logDebug('discard:short');
      schedulePixelSample();
    }
    // 先交给静态层再释放实时层，避免低延迟画布先把字擦掉。
    clear(wet.current!);
  }
  function startDraft(target: HTMLDivElement, e: PointerEvent, now: number, erase: boolean) {
    ignoredTouches.current.delete(e.pointerId);
    if (e.pointerType !== 'touch') activeTouches.current.delete(e.pointerId);
    try { target.setPointerCapture(e.pointerId); } catch { /* 部分 WebView 不支持捕获 */ }
    const strokeTool: InkStroke['c'] = tool === 'eraser' ? 'ink' : tool;
    const width = paper.current?.getBoundingClientRect().width ?? 0;
    draft.current = {
      id: e.pointerId, pointer: e.pointerType, start: now,
      startX: e.clientX, startY: e.clientY, maxDistPx: 0,
      points: [],
      erase: erase || tool === 'eraser', select: scope === 'box', strokeTool,
      size: strokeSizeFor(strokeTool, width), paper: current.current.present,
    };
    logDebug(`pd(${e.pointerType || 'mouse'},id=${e.pointerId},p=${round2(e.pressure)})`);
    collect(e, true);
  }
  function down(event: ReactPointerEvent<HTMLDivElement>) {
    const e = event.nativeEvent;
    const now = performance.now();
    const pen = e.pointerType === 'pen';
    const touch = e.pointerType === 'touch';
    const erase = pen && (e.button === 5 || (e.buttons & 32) !== 0);
    const penContact = pen && (e.button === 0 || e.buttons > 0 || e.pressure > 0);
    if (!erase && !touch && !penContact && e.button !== 0) {
      logDebug(`ignore:button(${e.pointerType || 'mouse'},id=${e.pointerId},b=${e.button})`);
      return;
    }

    if (pen) {
      if(penContact&&!penOnly)setPenOnly(true,true);
      stopMotion();
      scrollGesture.current = null;
      for (const tid of activeTouches.current.keys()) ignoredTouches.current.add(tid);
      if (draft.current?.pointer === 'touch') {
        logDebug('discard:palm');
        discardDraft();
      }
      if (draft.current) {
        logDebug(`ignore:busy(pen,id=${e.pointerId})`);
        return;
      }
      event.preventDefault();
      activePenId.current = e.pointerId;
      const prev = tap.current;
      tap.current = null;
      if (prev && now - prev.start < 120) commit(prev.before);
      startDraft(event.currentTarget, e, now, erase);
      return;
    }

    if (touch) {
      const g = scrollGesture.current, active = draft.current;
      const palm = activePenId.current !== null || now < penCooldownUntil.current || (active && active.pointer !== 'touch');
      if (palm || g?.ids.size === 2 || (active && (now - active.start > 150 || active.maxDistPx >= 10))) {
        ignoredTouches.current.add(e.pointerId);
        logDebug(palm ? `ignore:palm(id=${e.pointerId})` : `ignore:touch(id=${e.pointerId})`);
        return;
      }
      stopMotion();
      event.preventDefault();
      ignoredTouches.current.delete(e.pointerId);
      activeTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const first = active?.id ?? g?.ids.values().next().value;
      if (first === undefined && !penOnly) {
        startDraft(event.currentTarget, e, now, false);
        return;
      }
      if (first === undefined && penOnly) logDebug(`ignore:penOnly(id=${e.pointerId})`);
      if (active) {
        logDebug('discard:pinch');
        discardDraft();
      }
      try { event.currentTarget.setPointerCapture(e.pointerId); } catch { /* 部分 WebView 不支持捕获 */ }
      const ids = new Set(first === undefined ? [e.pointerId] : [first, e.pointerId]);
      const pair = first === undefined ? null : fingerPair(ids);
      const y = pair?.y ?? e.clientY;
      scrollGesture.current = {
        ids, startY: y, lastY: y, lastTime: now, moved: false, velocity: 0,
        pinch: pair ? { zoom: zoom.current, distance: pair.distance, anchor: paperPoint(pair), scaled: false } : undefined,
      };
      return;
    }

    if (draft.current || scrollGesture.current) {
      logDebug(`ignore:busy(${e.pointerType || 'mouse'},id=${e.pointerId})`);
      return;
    }
    stopMotion();
    event.preventDefault();
    startDraft(event.currentTarget, e, now, false);
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const e = event.nativeEvent;
    if (e.pointerType === 'touch') {
      if (ignoredTouches.current.has(e.pointerId)) return;
      if (activeTouches.current.has(e.pointerId)) {
        activeTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      const g = scrollGesture.current;
      if (g && g.ids.has(e.pointerId)) {
        if (g.pinch) {
          // 两根手指各发一次 pointermove，合帧计算，避免错把平移中间态当成缩放。
          if (g.ids.size === 2 && !pinchFrame.current) pinchFrame.current = requestAnimationFrame(updatePinch);
          return;
        }
        const now = performance.now(), curY = e.clientY;
        if (!g.moved) {
          const dist = Math.abs(curY - g.startY);
          if (dist <= 10) return;
          g.moved = true;
          const excess = curY > g.startY ? dist - 10 : -(dist - 10);
          g.lastY = curY;
          g.lastTime = now;
          if (scroll.current) { scroll.current.scrollTop -= excess; resize(); }
          return;
        }
        const dy = g.lastY - curY;
        const dt = Math.max(1, now - g.lastTime);
        if (scroll.current && dy !== 0) { scroll.current.scrollTop += dy; resize(); }
        g.velocity = dt < 120 ? g.velocity * 0.4 + (dy / dt) * 0.6 : 0;
        g.lastY = curY;
        g.lastTime = now;
        return;
      }
    }
    const active = draft.current;
    if (active?.id === e.pointerId) {
      const dist = Math.hypot(e.clientX - active.startX, e.clientY - active.startY);
      if (dist > active.maxDistPx) active.maxDistPx = dist;
      const beforeLen = active.points.length;
      collect(e, true);
      if (active.points.length > beforeLen) logDebug('', true);
    }
  }
  function finish(event: ReactPointerEvent<HTMLDivElement>) {
    const e = event.nativeEvent;
    if (activePenId.current === e.pointerId) {
      activePenId.current = null;
      penCooldownUntil.current = performance.now() + 300;
    }
    const active = draft.current;
    if (active?.id === e.pointerId) {
      activeTouches.current.delete(e.pointerId);
      ignoredTouches.current.delete(e.pointerId);
      collect(e, false);
      logDebug(`pu(${e.pointerType || active.pointer},id=${e.pointerId},p=${round2(e.pressure)})`);
      commitActiveDraft(active);
      return;
    }
    if (e.pointerType === 'touch') endTouch(e.pointerId, true);
  }
  function interrupt(event: ReactPointerEvent<HTMLDivElement>) {
    const e = event.nativeEvent;
    // 丢失捕获时可能缺失 pointerType，以按下时记录的 id 为准。
    if (activePenId.current === e.pointerId) {
      activePenId.current = null;
      penCooldownUntil.current = performance.now() + 300;
    }
    const active = draft.current;
    if (active?.id === e.pointerId) {
      activeTouches.current.delete(e.pointerId);
      ignoredTouches.current.delete(e.pointerId);
      const tag = e.type === 'lostpointercapture' ? 'lpc' : 'pc';
      logDebug(`${tag}(${e.pointerType || active.pointer},id=${e.pointerId})`);
      // 被动笔可能按 touch 或 mouse 上报。双指和手掌已在上面排除，保留单笔的真实采样。
      // 中断坐标常为 (0,0)，不可再 collect。触摸中断也不能误提交擦除或框选。
      if (active.pointer === 'pen' || (!active.erase && !active.select)) {
        commitActiveDraft(active);
      } else {
        logDebug('discard:interrupt');
        discardDraft();
      }
      return;
    }
    endTouch(e.pointerId, false);
  }

  function triggerAiCheck() {
    if (exporting || !present.strokes.length) return;
    if (present.h > 960 && !rangeOpen) {
      setRange(present.h >= 1920 ? 'screen' : 'page');
      setBox(undefined);
      setRangeOpen(true);
      return;
    }
    void output(true);
  }

  async function output(ai: boolean) {
    if (exporting || !present.strokes.length) return;
    setExporting(true);
    try {
      let clip: Bounds | undefined;
      if (ai && scope === 'box') {
        if (!box || box.right - box.left < 2 || box.bottom - box.top < 2) {
          report('先在纸上拖出要核对的范围'); return;
        }
        clip = box;
      } else if (ai && scope === 'screen') {
        const view = scroll.current!;
        const start = paperPoint({ x: 0, y: 0 });
        const end = paperPoint({ x: view.clientWidth, y: view.clientHeight });
        clip = { left: start.x, right: end.x, top: start.y, bottom: end.y };
      }
      const file = await inkFile(present, clip, ai && !!draftTarget);
      if (!file) { report('这个范围没有笔迹，请重新选择'); return; }
      if (!paper.current || current.current.present !== present) return;
      if (ai) {
        if (dialogRef.current?.open) dialogRef.current.close();
        setRangeOpen(false);
        setBox(undefined);
        setRange(undefined);
      }
      if (ai && draftTarget) {
        const event = new CustomEvent(DRAFT_DROP_EVENT, { cancelable: true, detail: {file,extra:false,draftTarget} });
        if (window.dispatchEvent(event)) report('当前无法核对图片，手写草稿会保留在本节');
      } else if (ai) {
        const targets = document.querySelectorAll('[data-draft-drop]:not([data-disabled="true"])');
        if (targets.length !== 1) {
          report(targets.length ? '请只保留一道待核对的练习' : document.querySelector('[data-draft-drop]')
            ? '正在核对上一张草稿，请稍后再试' : '请先在带学中打开支持看图的练习，再从旁边的笔记发送');
          return;
        }
        window.dispatchEvent(new CustomEvent(DRAFT_DROP_EVENT, { detail: { file, extra: false } }));
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file); a.download = file.name;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch { report('草稿图片未生成，请稍后重试'); }
    finally { setExporting(false); }
  }

  const disabled = !present.strokes.length || exporting;
  const activeNotice = notice || inlineNotice;
  const debugSummary = debugOn ? (() => {
    const layer = dry.current, view = scroll.current;
    const w = layer?.width ?? 0, h = layer?.height ?? 0;
    const cw = view?.clientWidth ?? 0, ch = view?.clientHeight ?? 0;
    const dpr = typeof window !== 'undefined' ? round2(window.devicePixelRatio || 1) : 1;
    const z = round2(zoom.current);
    const top = Math.round(view?.scrollTop ?? 0);
    const trail = debugEvents.current.length ? debugEvents.current.join(' → ') : 'idle';
    return `V2.8h | penOnly=${penOnly ? 'on' : 'off'} | strokes=${present.strokes.length} | staticPx=${debugPx.current} | ${w}×${h}/${cw}×${ch} dpr=${dpr} zoom=${z}× top=${top}\n${trail}`;
  })() : '';
  return <dialog ref={dialogRef} className="ink-dialog" aria-label="手写草稿纸"
    data-ink-expanded={expanded ? 'true' : undefined}
    onCancel={() => { stopMotion(); resize(); }}
    onClose={e => { if (!e.currentTarget.open) { stopMotion(); setExpanded(false); } }}>
  <div className="ink-pad">
    <div className="ink-tools" role="group" aria-label="手写工具">
      <div className="ink-pens">
        {tools.map(([type, label]) => <button type="button" key={type} data-ink-tool={type}
          aria-label={label} title={label} aria-pressed={scope !== 'box' && tool === type}
          onClick={() => { setTool(type); if (scope === 'box') { setRange(undefined); setRangeOpen(false); } }}>
          {type === 'eraser' ?
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M3 13 13 3a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21H8l-5-5a2 2 0 0 1 0-3ZM7 9l8 8m-4 4h10"/>
            </svg> : <span style={{ backgroundColor: paintColor(type, dark) }} />}
        </button>)}
      </div>
      <button type="button" aria-label="撤销手写" title="撤销" disabled={!history.past.length}
        onClick={() => commit(undoInk(history))}>↶</button>
      <button type="button" aria-label="重做手写" title="重做" disabled={!history.future.length}
        onClick={() => commit(redoInk(history))}>↷</button>
      {zoomLabel && <button type="button" className="ink-reset" data-ink-reset
        aria-label={`缩放 ${zoomLabel}，复位到原大`} onClick={resetZoom}>{zoomLabel} · 复位</button>}
      <button type="button" className="ink-guard" role="switch" aria-label="仅电容笔书写" aria-checked={penOnly}
        title="双指缩放或移动纸面。仅笔尖时可单指滚纸，写不出来时可切换为可用手指。"
        onClick={() => setPenOnly(!penOnly)}><i />{penOnly ? '仅笔尖' : '可用手指'}</button>
      <button type="button" className="ink-expand" data-ink-expand aria-pressed={expanded}
        aria-label={expanded ? '收起全屏' : '放大写'} title={expanded ? '收起全屏' : '全屏放大写'}
        onClick={toggleExpand}>{expanded ? '收起' : '放大写'}</button>
    </div>
    {debugOn && <div className="ink-debug" data-ink-debug role="region" aria-label="手写真机诊断栏">
      <code className="ink-debug-text" data-ink-debug-text>{debugSummary}</code>
      <button type="button" className="ink-debug-copy" data-ink-debug-copy
        data-copied={copyState === 'ok' ? '' : undefined}
        data-failed={copyState === 'err' ? '' : undefined}
        onClick={() => void copyDebug(debugSummary)}>复制诊断</button>
      <span className="ink-debug-tip" role="status" data-ink-debug-tip
        data-visible={copyTip ? '' : undefined}
        data-error={copyState === 'err' ? '' : undefined}>{copyTip}</span>
    </div>}
    {activeNotice && <div className="ink-notice ink-notice--alert" role="status" data-ink-notice>{activeNotice}</div>}
    {nearLimit && <div className="ink-notice" role="status" data-ink-near-limit>快到本页上限，写完可另建一篇笔记继续</div>}
    {expanded && stem && <div className="ink-stem-bar" data-ink-stem-bar data-collapsed={stemCollapsed ? 'true' : undefined}>
      <div className="ink-stem-head">
        <span className="ink-stem-label">原题题干</span>
        <button type="button" className="ink-stem-toggle" data-ink-stem-toggle aria-expanded={!stemCollapsed}
          onClick={() => setStemCollapsed(v => !v)}>{stemCollapsed ? '展开题干' : '收起题干'}</button>
      </div>
      {!stemCollapsed && <div className="ink-stem-body" data-ink-stem-body><MathText text={stem} /></div>}
    </div>}
    <div className="ink-scroll" ref={scroll} onScroll={resize} onWheel={stopMotion}>
      <div className="ink-paper" ref={paper} style={{ aspectRatio: '720 / ' + displayHeight }}
        data-pen-only={penOnly} data-display-height={displayHeight} data-saved-height={present.h}
        aria-label="手写草稿纸" role="group"
        onPointerDown={down} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={interrupt}
        onLostPointerCapture={interrupt}
        onContextMenu={e => e.preventDefault()}>
        <canvas ref={dry} data-ink-static aria-label={'手写草稿，共 ' + present.strokes.length + ' 笔'} />
        <canvas ref={wet} data-ink-wet aria-hidden="true"/>
        {scope === 'box' && box && <span className="ink-box" style={{
          left: box.left / 7.2 + '%', top: box.top * 100 / displayHeight + '%',
          width: (box.right - box.left) / 7.2 + '%', height: (box.bottom - box.top) * 100 / displayHeight + '%',
        }} />}
        {!present.strokes.length && <span className="ink-hint">{penOnly?'仅笔尖模式，点上方开关可用手指写':'用鼠标、手指或笔直接写，双指缩放'}</span>}
      </div>
    </div>
    {rangeOpen && present.h > 960 && <div className="ink-range" role="group" aria-label="AI 核对范围" data-ink-range-bar>
      <span>核对范围</span>
      {([['page','整页'], ['screen','当前屏'], ['box','框选']] as const).map(([key, label]) =>
        <button type="button" key={key} data-ink-range={key} aria-pressed={scope === key}
          onClick={() => { setBox(undefined); setRange(key); }}>{label}</button>)}
      <button type="button" className="ink-range-confirm" data-ink-range-confirm disabled={disabled}
        onClick={() => void output(true)}>确认发送</button>
      <button type="button" className="ink-range-cancel" data-ink-range-cancel
        onClick={() => { setRangeOpen(false); setBox(undefined); setRange(undefined); }}>取消</button>
    </div>}
    <div className="ink-actions">
      <button type="button" disabled={disabled} data-ink-png aria-label="导出手写 PNG" title="导出手写 PNG"
        onClick={() => void output(false)}><IconDownload size={16}/><span>导出手写 PNG</span></button>
      <button type="button" disabled={disabled} data-ink-ai onClick={triggerAiCheck}>发给 AI 查草稿</button>
    </div>
  </div>
  </dialog>;
}
