import {MathText} from './MathText';
import { useId, useRef, useState, type CSSProperties } from 'react';
import { conventionHint, packSlots, splitSeq, unpackSlots, type Mark, type SlotResult, type SlotSpec } from '../lib/answerSlots.ts';

interface Props {
  spec: SlotSpec;
  values: string[];
  onChange: (values: string[]) => void;
  result?: SlotResult;
  disabled?: boolean;
  hideTrapWhy?: boolean;
}
const control: CSSProperties = {
  boxSizing: 'border-box', minWidth: 0, height: 44, fontSize: 16, color: 'var(--ink)',
  border: '1px solid var(--control)', borderRadius: 'var(--r-sm)', background: 'var(--surface)',
};
const invalid = (m?: Mark) => m === 'empty' || m === 'trap' || m === 'wrong';
const status = (m: Mark, earlierError: boolean) => {
  if (m === 'ok') return '对';
  if (m === 'follow') return earlierError ? '这步方法对，前面的数错了' : '方法对，沿用了前面的舍入值';
  if (m === 'empty') return '还没填';
  return '再试试';
};

function AnswerField({label, value, update, disabled, mark, feedback, text}: {
  text?: boolean;
  label: string; value: string; update: (value: string) => void; disabled?: boolean;
  mark?: Mark; feedback: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // 部分手机的小数键盘没有负号和分数线。
  function insert(sign: boolean) {
    const el = input.current;
    if (!el) return;
    const at = el.selectionStart ?? value.length;
    const negative = /^[−-]/.test(value);
    const next = sign ? (negative ? value.slice(1) : '-' + value)
      : value.slice(0, at) + '/' + value.slice(el.selectionEnd ?? at);
    update(next);
    el.focus();
    const caret = at + (sign && negative ? -1 : 1);
    requestAnimationFrame(() => el.setSelectionRange(Math.max(0, caret), Math.max(0, caret)));
  }
  return <div style={{minWidth:0,gridColumn:text && /税款|转出借方|结转贷方/.test(label)?'1/-1':undefined}}>
    <label htmlFor={id} style={{display:'block',marginBottom:4}}><MathText text={label}/></label>
    <div style={{display:'flex',gap:6}}>
      <input ref={input} id={id} placeholder={text?'填写答案':'分数、小数或百分数'} style={{...control,flex:'1 1 0',width:0,padding:'0 10px'}} type="text" inputMode={text?'text':'decimal'}
        value={value} disabled={disabled} autoComplete="off" spellCheck={false} aria-invalid={invalid(mark)}
        aria-describedby={feedback ? id+'-hint' : undefined} onChange={e=>update(e.target.value)} />
      {text ? label.includes('科目') && <button type="button" disabled={disabled}
        style={{...control,padding:'0 10px'}} aria-label={label+'插入明细分隔符'}
        onMouseDown={e=>e.preventDefault()} onClick={()=>{
          const el=input.current;
          const at=el?.selectionStart??value.length;
          update(value.slice(0,at)+'——'+value.slice(el?.selectionEnd??at));
          el?.focus();
          requestAnimationFrame(()=>el?.setSelectionRange(at+2,at+2));
        }} title="插入科目明细分隔符">明细</button> : ['±','/'].map((symbol,i)=><button type="button" key={symbol} disabled={disabled}
        style={{...control,flex:'0 0 44px',width:44,padding:0}} aria-label={label + (i ? '插入分数线' : '切换正负号')}
        onMouseDown={e=>e.preventDefault()} onClick={()=>insert(!i)}>{symbol}</button>)}
    </div>
    {feedback && <small id={id+'-hint'} style={{color:invalid(mark)?'var(--weak)':'var(--ink-2)'}}><MathText text={feedback}/></small>}
  </div>;
}

export function SubmittedSteps({spec,input,result}:{spec:SlotSpec;input?:string;result?:SlotResult}){
  if (!input || !result?.pass || spec.kind!=='chain') return null;
  const answers=unpackSlots(input);
  if(answers.length!==spec.slots.length || answers.some(v=>!v.trim()))return null;
  return <dl className="submitted-steps" data-submitted-slots aria-label="你填的答案">
    {spec.slots.map((s,i)=><div key={i} data-entry={s.format==='text'?'text':undefined}>
      <dt><MathText text={s.label}/></dt>
      <dd className="mono">{answers[i]} <span aria-hidden="true">✓</span></dd>
    </div>)}
  </dl>;
}

export function AnswerSlots({spec, values, onChange, result, disabled, hideTrapWhy}: Props) {
  const [draft, setDraft] = useState('');
  const [warning, setWarning] = useState('');
  const id = useId();
  const seq = spec.kind === 'seq';
  const singleText = !seq && spec.slots.length === 1 && spec.slots[0]?.format === 'text';
  const alternate = result?.otherConv;
  const first = result?.firstBad ?? -1;
  const hint = alternate ? conventionHint(alternate, spec.conv)
    : first >= spec.slots.length ? '多填了内容，请核对格数。'
    : seq && first >= 0 ? `请从第 ${first + 1} 项再看一遍。${hideTrapWhy ? '' : (result?.why ?? '')}` : '';
  function change(next: string[], text?: string) {
    const invalidInput = singleText
      ? (next[0]?.length ?? 0) > 120
      : packSlots(next) === undefined || (text && text.length > 120);
    if (invalidInput) {
      setWarning(singleText ? '请控制在 120 字内。' : '请控制在 120 字内，格内不能输入竖线。');
      return;
    }
    setWarning('');
    if (text !== undefined) setDraft(text);
    onChange(next);
  }
  return <div role="group" aria-label="填写答案" style={{display:'grid',gridTemplateColumns:spec.kind==='chain'?'repeat(auto-fit,minmax(min(100%,245px),1fr))':'minmax(0,1fr)',gap:12,minWidth:0}}>
    {seq ? <div>
      <label htmlFor={id} style={{display:'block',marginBottom:4}}>序列（用空格或逗号隔开）</label>
      <input id={id} style={{...control,width:'100%',padding:'0 10px'}} disabled={disabled}
        value={packSlots(splitSeq(draft)) === packSlots(values) ? draft : values.join(' ')}
        onChange={e=>change(splitSeq(e.target.value),e.target.value)}
        autoCapitalize="off" autoComplete="off" spellCheck={false}
        aria-invalid={!alternate && first >= 0} aria-describedby={id+'-status'} />
      {result && !alternate && !result.pass && <div role="list" aria-label="各项判定"
        style={{display:'flex',flexWrap:'wrap',gap:5,marginTop:6}}>
        {values.map((_,i)=>{
          // 按学生已填的长度排版。首错后的值和标准长度均不进入 DOM 或无障碍名称。
          const state=i<first?'对':i===first?'再试试':'待核';
          return <span key={i} role="listitem" aria-label={`第 ${i+1} 项，${state}`}
            style={{textAlign:'center',minWidth:18,color:i<first?'var(--ok)':i===first?'var(--weak)':'var(--ink-2)'}}>
            {i<first?'✓':i===first?'×':'·'}
          </span>;
        })}
      </div>}
    </div> : spec.slots.map((slot,i) => {
      const mark = result?.marks[i];
      const reason = !hideTrapWhy && first === i && result?.why ? '。' + result.why : '';
      return <AnswerField key={i} text={slot.format==='text'} label={slot.label} value={values[i] ?? ''} disabled={disabled}
        update={value=>change(spec.slots.map((_,j)=>i === j ? value : values[j] ?? ''))}
        mark={mark} feedback={mark ? status(mark,first >= 0 && first < i) + reason : ''} />;
    })}
    <div id={id+'-status'} role="status" style={{gridColumn:'1/-1',display:warning||hint||result?.pass?'block':'none'}}><MathText text={warning || hint || (result?.pass ? '已答对' : '')}/></div>
  </div>;
}
