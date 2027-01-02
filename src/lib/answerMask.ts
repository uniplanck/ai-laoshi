import {gradeNumber,gradeVariantNumber,numberValue} from './numeric.ts';
import type {Slot,SlotSpec} from './answerSlots.ts';
import {mathSpans} from './mathText.ts';
import {plainFormulaSpans} from './lessonText.ts';

export type PracticePriorTurn={question:string;answer?:string};
export type AnswerLeakGuard={
  stem:string;
  answer?:string;
  spec?:SlotSpec;
  slotInput?:string;
  solvedSlots?:readonly number[];
  priorTurns?:readonly PracticePriorTurn[];
};

export const SPOILER_BLANK='[留给你亲手算出的最后得数]';
export const TEXT_SPOILER_BLANK='[请自行判断]';
const blank=SPOILER_BLANK;
const number=/[+＋−\-－]?(?:\\[dt]?frac\s*\{\s*[+\-−]?\d+\s*\}\s*\{\s*\d+\s*\}|[0-9０-９]+\s*(?:[\/／⁄]\s*[0-9０-９]+|÷\s*[0-9０-９]+(?!\s*[=＝≈+\-＋－×*÷]))|(?:[0-9０-９]*[.．])?[0-9０-９]+(?:[eE][+\-]?\d{1,3})?)(?:\s*\\?[%％])?|负?[零〇一二两三四五六七八九十百千]+(?:分之\s*[零〇一二两三四五六七八九十百千0-9０-９]+)?(?:[点.．][零〇一二两三四五六七八九0-9０-９]+)?/gu;
const studentNumber=/[+＋−\-－]?(?:\\[dt]?frac\s*\{\s*[+\-−]?\d+\s*\}\s*\{\s*\d+\s*\}|[0-9０-９]+\s*[\/／⁄÷]\s*[0-9０-９]+|(?:[0-9０-９]*[.．])?[0-9０-９]+(?:[eE][+\-]?\d{1,3})?)(?:\s*\\?[%％])?|负?[零〇一二两三四五六七八九十百千]+(?:分之\s*[零〇一二两三四五六七八九十百千0-9０-９]+)?(?:[点.．][零〇一二两三四五六七八九0-9０-９]+)?/gu;

function chinese(raw:string) {
  const digits='零一二三四五六七八九';
  const [integer,part]=raw.replaceAll('〇','零').replaceAll('两','二').split('点');
  let total=0,carry=0;
  for(const c of integer) {
    if(digits.includes(c))carry=carry*10+digits.indexOf(c);
    else { total+=(carry||1)*({十:10,百:100,千:1000}[c]??NaN);carry=0; }
  }
  return String(total+carry)+(part?'.'+[...part].map(c=>digits.indexOf(c)).join(''):'');
}
export function normalizeNumericToken(raw:string) {
  if(raw.length>100)return '';
  if(/[\u4e00-\u9fa5]/u.test(raw)) {
    // 先把分母、分子与小数点作为一个值读完，避免把百分数拆成两个独立整数。
    const normalized=raw.normalize('NFKC').replace(/\s+/g,'').replace('.', '点')
      .replace(/\d/g,d=>'零一二三四五六七八九'[Number(d)]);
    const [d,n]=normalized.replace(/^负/,'').split('分之');
    const denominator=chinese(d);
    return (raw.startsWith('负')?'-':'')+(!n?denominator:denominator==='100'?chinese(n)+'%':chinese(n)+'/'+denominator);
  }
  const s=raw.normalize('NFKC').replace(/\s+/g,'').replace(/\\%/g,'%').replace(/[⁄／÷]/g,'/').replace('−','-')
    .replace(/\\[dt]?frac\{([+\-]?\d+)\}\{(\d+)\}/,'$1/$2');
  if(!/[eE]/.test(s))return s;
  const n=Number(s.replace('%',''));
  return Number.isFinite(n)?String(n)+(s.endsWith('%')?'%':''):s;
}
const value=normalizeNumericToken;

export function parseStudentNumbers(text:string):Array<{raw:string;at:number;value:string}> {
  const out:Array<{raw:string;at:number;value:string}>=[];
  for(const m of text.matchAll(studentNumber)) {
    const raw=m[0];
    const at=m.index??0;
    const v=normalizeNumericToken(raw);
    if(v)out.push({raw,at,value:v});
  }
  return out;
}

export function matchesSlotValue(candidate:string,slot:Slot):boolean {
  const trimmed=candidate.normalize('NFKC').trim();
  if(!trimmed)return false;
  if(slot.format==='text') {
    const canon=(s:string)=>s.normalize('NFKC').replace(/\s+/g,'').replace(/（/g,'(').replace(/）/g,')');
    const target=canon(trimmed);
    return [slot.key,...(slot.aliases??[])].some(name=>canon(name)===target);
  }
  const normalized=normalizeNumericToken(trimmed);
  if(!normalized)return false;
  const a=numberValue(normalized),b=numberValue(slot.key);
  if(a&&b) {
    if(a.n*b.d===b.n*a.d)return true;
    if(slot.decimals!==undefined && a.round && a.d>=100n && a.d===10n**BigInt(slot.decimals)) {
      return gradeNumber(normalized,slot.key)===true;
    }
    return false;
  }
  return gradeVariantNumber(normalized,slot.key)===true;
}

function validSolvedIntermediateSet(spec:SlotSpec|undefined,solvedSlots?:readonly number[]):Set<number> {
  if(!spec || spec.kind==='seq' || spec.slots.length<=1 || !solvedSlots?.length)return new Set();
  const limit=spec.slots.length-1;
  return new Set(solvedSlots.filter(i=>Number.isInteger(i)&&i>=0&&i<limit));
}

// 只把结论中的同值数视为剧透。题干复述、步骤号和角标不能被当作学生的最终答案。
function sensitive(raw:string,at:number,text:string,shared:boolean) {
  const before=text.slice(Math.max(0,at-32),at).split(/[，。！？；\n]/).at(-1)??'';
  const after=text.slice(at+raw.length,at+raw.length+12);
  if(before.endsWith('[')&&/^[\]|]/.test(after))return false;
  const conclusion=/(?:答案|结果|得数|因此|所以|最后|最终|算出|求得|可得|填入|直接填|应为|即为|指向|落在|选出|得到|等于|化简后|根键|上下?限|下限)/.test(before);
  if(!conclusion&&(/第\s*$/.test(before)||/^\s*(?:步|个条件|条边|种方法|项已知|组数据)/.test(after)))return false;
  if(!conclusion&&/(?:已知|给出|题设|题干|题中|圈出)/.test(before))return false;
  const says=/(?:为|是|填|取|选|得|即|[=＝≈])\s*[$「“(（]*\s*$/.test(before);
  if(/^[零〇一二两三四五六七八九十百千]+$/.test(raw)&&!conclusion&&!says&&
      !/^[\s，。；,！?？$]*$/.test(after))return false;
  return !shared||conclusion||says;
}
function expandTextTargets(rawNames:string[],stemText:string){
  const out=new Set(rawNames);
  const add=(part:string)=>{
    const s=part.trim();
    if(s.length<2||stemText.includes(s))return;
    out.add(s);
  };
  for(const name of rawNames){
    if(name.length<2)continue;
    // 提取选项中的等价别名（如“Ā ∪ B̄（即 overline(AB)）”“左乘，即 PA”）与显式公式片段，避免首步提示只写等价形式时漏打码。
    const paren=name.match(/^(.+?)\s*[（(]\s*(?:即|也就是|亦即)\s*([^）)]+?)\s*[）)]\s*$/);
    if(paren){add(paren[1]);add(paren[2]);}
    const clause=name.match(/[，,]\s*即\s*([^\s，。；,]+)$/);
    if(clause)add(clause[1]);
    for(const sp of mathSpans(name)){
      add(name.slice(sp.start,sp.end));
      const ov=sp.tex.trim().match(/^\\overline\{([^{}]+)\}$/);
      if(ov){
        const inner=ov[1].replace(/\\cup\s*/g,'∪').replace(/\\cap\s*/g,'∩').trim();
        if(/^[A-Za-z∪∩\s]+$/.test(inner))add(`overline(${inner})`);
      }
    }
    for(const sp of plainFormulaSpans(name)){
      add(name.slice(sp.start,sp.end));
      if(sp.tex.startsWith('\\overline{'))add(`$${sp.tex}$`);
    }
  }
  return [...out].sort((a,b)=>b.length-a.length);
}

export function maskSpoilerAnswer(
  answerText:string,
  targetAnswer:string|undefined,
  stemText:string,
  noSpoiler:boolean,
  spec?:SlotSpec,
  solvedSlots?:readonly number[],
) {
  if(!noSpoiler)return {text:answerText,maskedCount:0};
  let text=answerText.replace(/算式不符[，,]\s*应为[^，。！？；\n]*/g,'算式不符');
  let maskedCount=0;
  const solvedSet=validSolvedIntermediateSet(spec,solvedSlots);
  const groups=spec?[
    spec.slots.filter((_,i)=>!solvedSet.has(i)).map(s=>s.key),
    ...(spec.alt??[]).map(a=>a.keys.filter((_,i)=>!solvedSet.has(i))),
  ]:[];
  // 科目含全角括号，学生可能用半角键入。长明细优先，避免只遮总账而露出单位。已答对的中间文字格不再遮蔽。
  const solvedTextNames=new Set(
    spec?.slots.filter((s,i)=>s.format==='text'&&solvedSet.has(i)).flatMap(s=>[s.key,...(s.aliases??[])])??[],
  );
  const unsolvedTextNames=spec?.slots.filter((s,i)=>s.format==='text'&&!solvedSet.has(i))
    .flatMap(s=>[s.key,...(s.aliases??[])])??[];
  const unsolvedTextSet=new Set(unsolvedTextNames);
  const names=expandTextTargets(
    unsolvedTextNames.filter(n=>unsolvedTextSet.has(n)||!solvedTextNames.has(n)),
    stemText,
  );
  for(const name of names){
    const pattern=[...name].map(c=>/[（(]/.test(c)?'[（(]':/[）)]/.test(c)?'[）)]':c.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&')).join('\\s*');
    // 单字母选项只在明确“选 A / 答案为 B”等选项结论语境中遮蔽，避免破坏英文词、变量或 LaTeX 命令。
    // 短纯英文公式别名（如 PA）须加词边界，避免误伤英文单词或 LaTeX 命令。
    // 遮住独立方向和“填借”等结论，保留“借款”“贷款”等业务描述。
    const token=/^[A-Ha-h]$/.test(name)
      ? '(?<=(?:选|选择|应选|故选|答案(?:为|是)?|填|选项)\\s*[「“"\'（(]?)\\b'+pattern+'\\b(?![_\\^])'
      : /^[A-Za-z]{2,4}$/.test(name)
        ? '(?<![\\\\A-Za-z0-9_])'+pattern+'(?![A-Za-z0-9_])'
        : name==='借'||name==='贷'
          ? '(?:(?<![\\p{L}\\p{N}])|(?<=[填写选为是记作]))'+pattern+'(?![\\p{L}\\p{N}])'
          : pattern;
    text=text.replace(new RegExp(token,'gu'),()=>{maskedCount++;return TEXT_SPOILER_BLANK});
  }
  if(spec?.kind==='seq')for(const list of [spec.slots.map(s=>s.key),...(spec.alt??[]).map(a=>a.keys)]) {
    // 先整体保护序列，尤其是没有数值末格的后缀式。不要把单个字母或运算符当成答案。
    if(list.length<2)continue;
    const literal=list.map(k=>k.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&'));
    const pattern=new RegExp(literal.join('[\\s,，、;；]*'),'gu');
    text=text.replace(pattern,()=>{maskedCount++;return blank});
  }
  const targets=[...new Set([targetAnswer,...groups.flat()])].filter((k):k is string=>
    !!k&&gradeNumber(k,k)===true);
  if(!targets.length)return {text,maskedCount};
  const givens=(stemText.match(number)??[]).map(value);
  const known=new Set(targets.filter(k=>givens.some(n=>gradeNumber(n,k)===true)));
  const clean=text.replace(number,(raw:string,at:number)=>{
    const n=value(raw);
    if(!targets.some(k=>gradeNumber(n,k)===true&&sensitive(raw,at,text,known.has(k))))return raw;
    maskedCount++;
    return blank;
  });
  return {text:clean.replace(/(\[留给你亲手算出的最后得数\])(?:[，、, ]*(?:也就是|也等于|或|和)?\s*\1)+/g,'$1'),maskedCount};
}
