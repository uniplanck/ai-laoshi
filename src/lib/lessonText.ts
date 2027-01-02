// Block ids are for matching the source, not part of the sentence a learner reads.
export function cleanLessonText(text:string){
  return text.replace(/[（(]\s*(?:依据|参见|见|引自)?\s*讲义\s*sec-\d+-\d+-[\w-]+[^()（）\n]*[）)]/gi,'')
    .replace(/[，,、；;]\s*(?:依据|参见|见|引自)?\s*讲义\s*sec-\d+-\d+-[\w-]+[^()（）\n]*(?=[）)])/gi,'')
    .replace(/\[\s*sec-\d+-\d+-[\w-]+\s*\]\s*/gi,'')
    .replace(/\bsec-\d+-\d+-[a-z][a-z0-9-]*\b/gi,'')
}

export function plainFormulaSpans(text:string){
  const spans=[]
  const pattern=/\boverline\(([A-Za-z∪∩\s]+)\)|\b([AC])_(?:\{(\w+)\}|(\d+|[a-z]))\^(?:\{(\w+)\}|(\d+|[a-z]))|P\(([A-ZĀ\u0304]{1,8})\)/g
  for(const m of text.matchAll(pattern)){
    let tex:string
    if(m[1])tex='\\overline{'+m[1].replace(/∪/g,'\\cup ').replace(/∩/g,'\\cap ')+'}'
    else if(m[2])tex=m[2]+'_{'+(m[3]??m[4])+'}^{'+(m[5]??m[6])+'}'
    else {
      const body=m[7].normalize('NFD')
      if(!body.includes('\u0304'))continue
      tex='P('+body.replace(/([A-Z])\u0304/g,'\\overline{$1}')+')'
    }
    spans.push({start:m.index!,end:m.index!+m[0].length,tex,display:false})
  }
  return spans
}
