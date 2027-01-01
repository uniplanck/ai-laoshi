import {lessonHits,toQuestion,type CheckSpec} from './guideCheck.ts'
import {findQuote,type PTPack} from './ptpack.ts'
import type {Chunk,Doc,QuizQuestion,WorkspaceState} from './types.ts'

// Use the book's own questions. Only include questions whose source still
// resolves in this copy of the lecture. Prefer a different section each time.
export function packQuiz(pt:PTPack,ws:WorkspaceState,docs:Doc[],chunks:Chunk[],book:string):QuizQuestion[]{
  const first:QuizQuestion[]=[],extra:QuizQuestion[]=[]
  for(const section of pt.lecture.sections){
    const node=ws.guide?.nodes.find(n=>n.id===section.id)
    if(!node)continue
    const hits=lessonHits(node,docs,chunks,book)
    const items=pt.items.filter(q=>q.section===section.id&&(q.kind==='single'||q.kind==='cloze'))
    let taken=false
    for(const item of items){
      const quote=findQuote(section,item.source_quote)
      if(!quote || !hits.some(hit=>hit.text.includes(quote)))continue
      const spec:CheckSpec={stem:item.stem,quote,answer:item.answers[0],
        ...(item.kind==='single'?{type:'single',options:item.options!}:{type:'cloze',acceptedAnswers:item.answers})}
      if(spec.type==='single'&&!spec.options?.includes(spec.answer))continue
      const question=toQuestion(spec,hits,chunks)
      question.explanation=item.solution.map(s=>s.step).join('\n')||quote
      const group=taken?extra:first
      group.push(question)
      taken=true
      if(first.length===5)return first
    }
  }
  return [...first,...extra].slice(0,5)
}
