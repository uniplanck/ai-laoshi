import {gradeSlots,packSlots,unpackSlots,type SlotSpec} from './answerSlots.ts';
import {gradeVariantNumber} from './numeric.ts';
import {allowsNextDayVariants,type ScoreTier} from './scoreTier.ts';
type SlotVariant='base'|'r1'|'nextval'|'postfix'|'level-order';
export {hasExerciseCatalog,resolveExercise} from '#study-bank';
import type {LessonCard} from './lessonCards.ts';
import type {Drill,DrillProgress} from './drill.ts';

export type Exercise={
  key:SlotVariant|'variant'; id:string; drill:Drill; spec:SlotSpec; hint?:string;
  specialty?:boolean;
  card?:LessonCard;
};
export interface ExerciseMenu {
  current:Exercise;
  options:Exercise[];
  card?:LessonCard;
  chart?:string;
  table?:string[][];
}

export function exerciseChoices(menu:ExerciseMenu|undefined,tier:ScoreTier){
  return menu?.options.filter(x=>x!==menu.current && (x.key==='base' ||
    ((!x.specialty||tier==='ace') && (x.key!=='variant'||allowsNextDayVariants(tier)))))??[];
}

export function exerciseResult(item:Exercise,input:string){
  // 单项选择原文中的条件概率竖线是数学记号，只有多格才按分隔符拆开。
  if(item.spec.slots.length===1&&item.spec.slots[0].format==='text'&&input.trim()){
    return gradeSlots([input],item.spec,gradeVariantNumber)
  }
  const raw=unpackSlots(input);
  if(packSlots(raw)===undefined||raw.some(x=>!x.trim()))return;
  if(item.spec.kind!=='seq'&&raw.length!==item.spec.slots.length)return;
  if(item.key!=='postfix'&&raw.some((x,i)=>item.spec.slots[i]?.format!=='text'&&gradeVariantNumber(x,x)!==true))return;
  return gradeSlots(raw,item.spec,gradeVariantNumber);
}

export const MAX_TRIES=3;
export function recordExercise(state:DrillProgress,input:string,pass:boolean):DrillProgress {
  const tries=[...state.tries,input].slice(-MAX_TRIES);
  const reveal=pass||tries.length>=MAX_TRIES;
  return {...state,tries,open:true,input:pass?'':input,
    ...(reveal?{shown:true,result:pass?'passed':'shaky'}:{})};
}
