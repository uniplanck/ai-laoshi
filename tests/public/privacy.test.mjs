import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {validatePack} from '../../src/lib/ptpack.ts'
import {mistakeStats,matchedTrap} from '../../src/lib/mistakeStats.ts'
import {modelSelection,saveConnection,clearConnection,sendToModel} from '../../src/lib/modelLocal.ts'

const pt=validatePack(JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json')))
test('统计只包含已做题的章节标题、题号、课程、判定、耗时和序号，不附带原答或身份',()=>{
  const q=pt.items[0]
  const attempt={k:'try',mode:'num',itemId:q.id,ok:0,n:q.section,raw:q.traps[0].value+'|0.01',ms:1250,
    t:199999, note:'never-copy-note',email:'do-not-copy',ip:'192.0.2.31',key:'never-copy-model'}
  assert.equal(matchedTrap(pt,q.id,attempt.raw),0)
  const payload=mistakeStats(pt,{log:[attempt,{...attempt,ok:1,ms:2375},{...attempt,itemId:'foreign'}]})
  assert.equal(payload.questions.length,1)
  assert.deepEqual(payload.questions[0],{itemId:q.id,sectionTitle:pt.lecture.sections[0].title,attempts:[
    {correct:false,elapsedMs:1250,trap:1,misconception:1},
    {correct:true,elapsedMs:2375,trap:null,misconception:null},
  ]})
  assert.deepEqual(mistakeStats(pt).questions,[])
  assert.doesNotMatch(JSON.stringify(payload),/192\.0\.2|never-copy|199999|do-not-copy|email|key|raw|0\.01/)
  assert.throws(()=>mistakeStats({...pt,meta:{...pt.meta,id:'192.0.2.31'}}))
})
test('服务商绑定、密钥不进 URL 或正文、无后台、禁止跳转、清除后无请求',async t=>{
  const storage=new Map(), calls=[]
  const mock={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  const old=Object.fromEntries(['window','localStorage','fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
  t.after(()=>{for(const [k,d] of Object.entries(old)) if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]})
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:mock})
  globalThis.window={isSecureContext:true,dispatchEvent(){}}
  globalThis.fetch=async(url,init)=>{
    calls.push({url,init})
    return {ok:true,json:async()=>({choices:[{message:{content:'已收到本地测试'}}]})}
  }
  const message=[{role:'user',content:'问一个问题'}]
  const key1=crypto.randomUUID(),key2=crypto.randomUUID()
  assert.throws(()=>saveConnection('other','example',key1))
  saveConnection('deepseek','sample-model',key1)
  const first=modelSelection()
  assert.equal(calls.length,0)
  await sendToModel(message,first.recipient,new AbortController())
  saveConnection('openai','sample-model',key2)
  await assert.rejects(sendToModel(message,first.recipient,new AbortController()))
  await sendToModel(message,modelSelection().recipient,new AbortController())
  await assert.rejects(sendToModel([{role:'user',content:key2}],modelSelection().recipient,new AbortController()))
  clearConnection()
  assert.equal(modelSelection(),undefined)
  await assert.rejects(sendToModel(message,undefined,new AbortController()))
  assert.equal(storage.size,0)
  assert.deepEqual(calls.map(c=>new URL(c.url).host),['api.deepseek.com','api.openai.com'])
  for(const [i,call] of calls.entries()){
    assert.equal(call.init.headers.Authorization,'Bearer '+[key1,key2][i])
    assert.equal(call.init.redirect,'error')
    assert.equal(call.init.referrerPolicy,'no-referrer')
    assert.equal(call.init.credentials,'omit')
    for(const key of [key1,key2])assert.ok(!(call.url+call.init.body).includes(key))
  }
})
