import {useEffect, useRef, useState} from 'react';
import type { QaTurn, QuizAnswer, QuizQuestion } from '../lib/types';
import { initialQuizAnswer, isQuizAnswerAnswered, isQuizAnswerCorrect } from '../lib/quiz';
import { activeNode, guideState, lessonTurn, nodeChanged } from '../lib/guide';
import { finishQuestions } from '../lib/guideReview';
import { progressAfterSkip } from '../lib/guideProgress';
import { guideMistakes } from '../lib/guideRequest';
import { applyTry } from '../lib/guideCheck';
import { lessonStart, revealLesson } from '../lib/lessonPosition';
import { readSettings } from '../lib/settings';
import { onboarding } from '../lib/onboarding';
import { isRecallRedoDue, isRedoDue, leaveStep, nextStep } from '../lib/coach';
import { clearLessonPage } from '../lib/studyPrefs';
import { useXunye } from '../state/XunyeContext';
import { MathText } from './MathText';

export function CheckInput({question,value,change}:{question:QuizQuestion;value:QuizAnswer;change:(answer:QuizAnswer)=>void}) {
  return <fieldset className="guide-choice">
    <legend><MathText text={question.stem}/></legend>
    {question.options.length?question.options.map((text,i)=>
      <label key={i} data-chosen={value===i||undefined}>
        <input type="radio" name={question.id} checked={value===i} value={i} onChange={()=>change(i)}/>
        <span className="mono">{String.fromCharCode(65+i)}</span><MathText text={text}/>
      </label>):<input className="input" aria-label="填空答案" maxLength={120} autoComplete="off"
        value={String(value)} onChange={e=>change(e.target.value)} />}
  </fieldset>;
}

export function GuideCheck({turn,coach,onRecall,embeddedCheck}:{turn:QaTurn;coach?:boolean;embeddedCheck?:boolean;onRecall?:()=>void}) {
  const {ws,docs,chunks,activeNotebookId,mutateWs,teach,qaPending,openQuiz,startGivenQuiz,server,followSection}=useXunye();
  const guide=ws.guide,node=activeNode(ws);
  const check=turn.check;
  const [value,setValue]=useState<QuizAnswer>(()=>check?initialQuizAnswer(check.question):'');
  const box=useRef<HTMLDivElement>(null);
  const submitted=useRef(false);
  useEffect(()=>{
    if(!submitted.current)return;
    submitted.current=false;
    if(check && (check.tries.length===2 || isQuizAnswerCorrect(check.question,check.tries[0]))) onboarding.record('lesson');
    box.current?.querySelector<HTMLElement>('input, .btn-primary, button')?.focus({preventScroll:true});
    box.current?.scrollIntoView({block:'nearest'});
  },[check?.tries.length]);
  if(!guide||guide.paused||!node||turn.aborted||lessonTurn(ws,node)!==turn||nodeChanged(node,docs))return null;
  const index=guide.nodes.indexOf(node),next=guide.nodes[index+1],busy=!!qaPending;
  const attempts=check?.tries??[];
  const showCheck=!embeddedCheck&&!turn.drill && !!check && (attempts.length>0 || turn.revealed===false || (readSettings().lessonQuiz==='on'&&!node.doneAt));
  const waiting=showCheck && guideState(ws,node)==='check';
  const mistakes=next&&!next.lesson?guideMistakes(ws):[];
  const right=check&&attempts.length>0&&isQuizAnswerCorrect(check.question,attempts.at(-1));
  const coachPlan = coach && !!guide.plan?.ids.length;
  const coachNextId = coachPlan ? nextStep(leaveStep(guide), Date.now()) : undefined;
  const redoPending = coachPlan && isRedoDue(node) && turn.drill?.result === 'shaky';
  const recallRedoDue = coachPlan && !turn.drill && isRecallRedoDue(node);
  const passedBase=ws.learn?.log.some(e=>e.k==='try'&&e.n===node.id&&e.lv===0&&e.ok===1)
  const drillInProgress = !!turn.drill && (redoPending || (!passedBase&&(!turn.drill.shown || !turn.drill.result)));
  const label=coachPlan ? (recallRedoDue && !onRecall ? '重读过了，下一步' : coachNextId ? '下一步' : '今天收工') : (next?'下一节：'+next.title:'完成这一节');
  const known=guide.nodes.filter(n=>n.mark==='shaky' && n.doneAt).length;
  const complete=!coachPlan && guide.nodes.every(n=>n.doneAt);
  const final=complete?finishQuestions(ws,docs):[];
  const pending=guide.nodes.find(n=>!n.doneAt&&n.id!==node.id);
  function advance(){
    if(!guide||!node)return;
    onboarding.record('lesson');
    if(coachPlan){
      const now=Date.now();
      const updated=leaveStep(guide,now,{clearShaky:Boolean(recallRedoDue && !onRecall)});
      const targetId=nextStep(updated,now);
      if(targetId){
        const moved={...updated,at:targetId,paused:false};
        mutateWs(prev=>({...clearLessonPage(prev,node.id),guide:moved}));
        const target=moved.nodes.find(n=>n.id===targetId);
        if(target && !lessonTurn({...ws,guide:moved},target))void teach(moved);
        else {
          if(target)followSection(target);
          requestAnimationFrame(()=>{
            const current=document.querySelector<HTMLElement>('[data-guide-current]');
            if(current)revealLesson(lessonStart(current));
          });
        }
      } else {
        mutateWs(prev=>({...clearLessonPage(prev,node.id),guide:{...updated,paused:true}}));
      }
      return;
    }
    const updated=progressAfterSkip(guide,index);
    const target=next??pending;
    const moved={...updated,at:target?.id??node.id};
    mutateWs(prev=>({...clearLessonPage(prev,node.id),guide:moved}));
    if(target && !lessonTurn({...ws,guide:moved},target))void teach(moved);
    else {
      if(target)followSection(target);
      requestAnimationFrame(()=>{
        const current=document.querySelector<HTMLElement>('[data-guide-current]');
        if(current)revealLesson(lessonStart(current));
      });
    }
  }
  return <div className="guide-controls" ref={box} data-guide-current tabIndex={-1}>
    {check && showCheck && <form className="guide-check" onSubmit={e=>{
      e.preventDefault();
      if(!waiting||busy||!isQuizAnswerAnswered(check.question,value))return;
      submitted.current=true;
      mutateWs(prev=>applyTry(prev,value,activeNotebookId,docs,chunks));
      setValue(initialQuizAnswer(check.question));
    }}>
      <div className="t-meta">{check.question.id.startsWith('local-guide-')?'本机出题':'AI 出题'} · 本机判分</div>
      {waiting ? <CheckInput question={check.question} value={value} change={setValue}/> :
        <div><MathText text={check.question.stem}/></div>}
      <div role="status" aria-live="polite">
        {waiting && attempts.length===1 && <><p>再试一次 · <MathText text={check.hint||'再看一眼标出的原句'}/></p>
          <blockquote><MathText text={check.question.sourceQuote??check.question.citation.text}/></blockquote></>}
        {!waiting && <><strong>{right?(attempts.length===1?'答对了 · 已过':'第二次答对 · 不稳'):attempts.length===2?'两次没答对 · 不稳':'看过'}</strong>
          <p>答案　<MathText text={check.question.answerText??check.question.options[check.question.answer]??''}/></p>
          <blockquote><MathText text={check.question.sourceQuote??check.question.citation.text}/></blockquote></>}
      </div>
      {waiting && <button className="btn btn-primary" data-guide-submit type="submit"
        disabled={busy||!isQuizAnswerAnswered(check.question,value)}>对答案</button>}
    </form>}
    {mistakes.length>0 && <details className="guide-mistakes t-meta">
      <summary>下一节会带上 {mistakes.length} 条未掌握错因，查看内容</summary>
      {mistakes.map((text,i)=><p key={i}>{text}</p>)}
    </details>}
    <div className="lesson-actions">
      {complete && !next ? <>
        <span>{guide.nodes.length} 节走完，{known} 节不稳</span>
        <button className="btn btn-primary" disabled={busy} onClick={()=>{onboarding.record('lesson');final.length?startGivenQuiz(final,"finish"):openQuiz()}}>{final.length?"用这 "+final.length+" 节出题":"打开自测"}</button>
      </> : recallRedoDue && onRecall ? <>
        <button type="button" className="btn btn-primary coach-main-btn" data-coach-recall-open disabled={busy}
          onClick={onRecall}>合上，再说一句</button>
        <button type="button" className="btn-link" disabled={busy} data-guide-next data-coach-finish={coachPlan && !coachNextId ? 'true' : undefined}
          onClick={advance}>跳过这一步（明天再背）</button>
      </> : <>
        <button type="button" className={waiting||(coachPlan?drillInProgress:(turn.drill&&!turn.drill.shown))?'btn-link':(recallRedoDue?'btn btn-primary coach-main-btn':'btn btn-primary')} disabled={busy} data-guide-next data-coach-finish={coachPlan && !coachNextId ? 'true' : undefined}
          onClick={advance}>{coachPlan ? (drillInProgress && coachNextId ? '跳过这一步' : label) : (!next && pending?'回到未学：'+pending.title:label)}</button>
        {coachPlan && onRecall && <button type="button" className="btn-link" data-coach-recall-open disabled={busy}
          onClick={onRecall}>合上，说一句</button>}
      </>}
      {!coachPlan && server.connected && <button type="button" className="btn-link" disabled={busy}
        onClick={()=>void teach(guide,{repeat:true})}>再讲细一点</button>}
    </div>
  </div>;
}
