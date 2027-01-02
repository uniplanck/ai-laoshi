import {cleanLessonText} from '../lib/lessonText';
import { memo, useLayoutEffect, useRef, type ReactNode } from 'react';
import { splitMathTextSegments } from '../lib/mathText';

let renderer: Promise<typeof import('katex')['default']> | undefined;
export function loadRenderer() {
  return (renderer ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([module]) => module.default)
    .catch((err) => {
      renderer = undefined;
      throw err;
    }));
}

const Formula = memo(function Formula({ source, tex, display, start }: {
  source: string; tex: string; display: boolean; start: number;
}) {
  const root = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    let current = true;
    let observer: ResizeObserver | undefined;
    const keep=node.closest<HTMLElement>('.math-keep');
    const box=keep??node;
    let frame=0;
    const size = () => {
      if(!current||!node.isConnected)return;
      // 只对确实超出整行的公式开启局部滚动。标点按实际字形测量，短公式保持行内基线。
      if(!display && !box.closest('.reader-md-table')){
        const host=box.parentElement?.closest<HTMLElement>('p,li,td,th,h1,h2,h3,h4,dd,blockquote,.v27-point h3 > span:last-child,.v27-options button > span:last-child,.qa-answer,.coach-stem-body,.reader-cell');
        if(!host||!host.clientWidth)return;
        const css=getComputedStyle(host);
        const width=host.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
        const body=node.querySelector<HTMLElement>('.katex-html');
        if(!body||!body.getClientRects().length||width<=0)return;
        const tail=document.createRange();
        tail.selectNodeContents(box);
        tail.setStartAfter(node);
        const extra=keep?tail.getBoundingClientRect().width:0;
        const native=body.getBoundingClientRect().width/Number(box.style.getPropertyValue('--fit-inline')||1);
        const ratio=(width-extra-2)/native;
        const minScale=host.matches('.v27-point h3 > span:last-child') ? .80 : .88;
        const scale=ratio<1?Math.max(minScale,Math.floor(ratio*100)/100):1;
        if(scale===1)box.style.removeProperty('--fit-inline');
        else box.style.setProperty('--fit-inline',String(scale));
        box.toggleAttribute('data-math-wide',native*scale+extra>width);
      }
      if (box.scrollWidth > box.clientWidth + 2) {
        box.tabIndex = 0;
        box.dataset.tip = '长公式可横向滚动，聚焦后可用左右方向键';
        box.setAttribute('aria-description', box.dataset.tip);
      } else {
        box.removeAttribute('tabindex');
        delete box.dataset.tip;
        box.removeAttribute('aria-description');
      }
    };
    const queueSize=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(size);
    };
    const fallback = () => {
      if (!current) return;
      node.dataset.mathState = 'source';
      node.textContent = source;
    };
    fallback();
    void loadRenderer().then(katex => {
      if (!current) return;
      const options={displayMode:display,trust:false,throwOnError:false,strict:'ignore' as const,
        maxSize:20,maxExpand:1000,errorColor:'currentColor'};
      // 两个独立等式用宽空格并排时可分行，仍是同一原文选区。整条长式保持原有横向滚动。
      const equations=display?tex.split(/\\qquad\b/):[];
      if(equations.length>1 && equations.length<=4 && equations.every(s=>s.includes('=')&&!/\\(begin|end)\b/.test(s))){
        const rows=equations.map(s=>{
          const row=document.createElement('span');
          katex.render(s.trim(),row,options);
          return row;
        });
        if(rows.every(row=>!row.querySelector('.katex-error,[mathcolor="currentColor"]')))node.replaceChildren(...rows);
        else katex.render(tex,node,options);
      }else katex.render(tex,node,options);
      if (node.querySelector('.katex-error, [mathcolor="currentColor"]')) fallback();
      else node.dataset.mathState = 'rendered';
      if(display || node.closest('.reader,.qa-turn,.v27-bubble')) {
        observer = new ResizeObserver(queueSize);
        observer.observe(node);
        const formula = node.querySelector('.katex-display');
        if(!display && !box.closest('.reader-md-table')){
          const parent=box.parentElement?.closest('p,li,td,th,h1,h2,h3,h4,dd,blockquote,.v27-point h3 > span:last-child,.v27-options button > span:last-child,.qa-answer,.coach-stem-body,.reader-cell');
          if(parent)observer.observe(parent);
          void document.fonts.ready.then(queueSize);
        }
        if (formula) observer.observe(formula);
        size();
      }
    }).catch(fallback);
    return () => { current = false; cancelAnimationFrame(frame);observer?.disconnect(); };
  }, [source, tex, display]);
  return <span ref={root} className={display ? 'math-unit math-display' : 'math-unit'}
    data-math-source={source} data-math-start={start} data-math-end={start + source.length} />;
});

// 只替换两侧有空格的卡片分隔符，保持两个 UTF-16 位置，原文、代码、公式与导出不动。
function displayText(value: string) {
  return cleanLessonText(value).replace(/(?<=\s)::(?=\s)/g, '：\u200b');
}

/** React owns the boundary of each formula. Its children are managed solely by KaTeX. */
export const MathText = memo(function MathText({ text, offset = 0 }: { text: string; offset?: number }) {
  if (!text)return null;
  const segments = splitMathTextSegments(text);
  if (segments.length === 1 && segments[0].kind === 'text') return displayText(text);
  const nodes: ReactNode[] = [];
  for (const seg of segments) {
    if (seg.kind === 'text') {
      nodes.push(displayText(seg.text));
      continue;
    }
    const formula = (
      <Formula
        key={seg.tail ? undefined : seg.start}
        source={seg.source}
        tex={seg.tex}
        display={seg.display}
        start={offset + seg.start}
      />
    );
    if (seg.tail) {
      nodes.push(
        <span key={seg.start} className="math-keep">
          {formula}
          {seg.tail}
        </span>,
      );
    } else {
      nodes.push(formula);
    }
  }
  return nodes;
});
