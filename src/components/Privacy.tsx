import {useState,useRef} from 'react'
import {useXunye} from '../state/XunyeContext'
import {clearConnection,modelSelection} from '../lib/modelLocal'
import {mistakeStats} from '../lib/mistakeStats'
import {downloadBlob} from '../lib/export'
import {openSettings} from '../lib/settings'

export function PrivacyLink(){
  return <button className="btn-link" type="button" data-privacy onClick={()=>openSettings('隐私')}>隐私</button>
}

export function Privacy(){
  const [message,notify]=useState('')
  const model=modelSelection()
  function clear(){
    try{clearConnection();notify('已清除本机模型密钥。')}
    catch{notify('无法清除，请检查浏览器存储权限。')}
  }
  return <>
    <p>你的笔记、答题记录、进度都存在你自己的浏览器里。</p>
    <p>你的模型 key 只存在你自己的设备上，只发给你选的服务商，我们看不到。</p>
    <p>我们不收集你的姓名、邮箱、学校、位置。</p>
    <h3>模型密钥</h3>
    <p>密钥保存在当前浏览器的本地存储中。请勿在共享设备上保存。同源页面和有权限的扩展可能读取本地存储。</p>
    <p>使用联网生成时，浏览器将问题和所选上下文直接发给模型服务商。服务商可能收费。静态托管方会接收加载页面所必需的请求。</p>
    <p>{model?.recipient??'未保存密钥'}</p>
    <button className="btn" type="button" data-clear-model disabled={!model} onClick={clear}>清除模型密钥</button>
    {message&&<p role="status">{message}</p>}
    <h3>我的错题统计</h3>
    <MistakeExport/>
  </>
}

export function MistakeExport(){
  const {ws}=useXunye()
  const [text,setText]=useState('')
  const [message,notify]=useState('')
  const field=useRef<HTMLTextAreaElement>(null)
  const course=ws.study?.pack?.ptpack
  function exportData(){
    if(!course)return
    try{
      const body=JSON.stringify(mistakeStats(course,ws.learn),null,2)
      setText(body)
      downloadBlob('ai-laoshi-stats.json',new Blob([body],{type:'application/json'}))
      notify('已生成本地文件，未自动提交。')
      requestAnimationFrame(()=>field.current?.nextElementSibling?.scrollIntoView({block:'nearest'}))
    }catch{notify('统计生成失败，请核对课程包编号和浏览器下载权限。')}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(text);notify('统计已复制。')}
    catch{field.current?.select();notify('已选中，请使用系统复制快捷键。')}
  }
  return <>
    <p>只导出当前课程带练中做过的题，含课包编号、版本、章节标题、题号、正误、耗时（毫秒）和错因序号。已提交的自述会按原文导出，包含你自己写的话。不会导出答题格原值、笔记或密钥。请先核对内容，再决定是否分享。</p>
    {!course&&<p>请先打开一门课程，再导出统计。</p>}
    <button className="btn btn-primary" type="button" data-stats-download disabled={!course} onClick={exportData}>导出我的错题统计</button>
    <p>要不要提交给项目，由你决定。如愿分享，请先核对内容，再<a href="https://github.com/ynugyz/ai-laoshi/issues/new" target="_blank" rel="noopener noreferrer">到项目仓库开一个 Issue</a>（公开反馈帖），粘贴统计文本。任何人都能看到这条帖子。</p>
    {message&&<p role="status">{message}</p>}
    {text&&<>
      <textarea className="textarea" ref={field} readOnly aria-label="可复制的错题统计" data-stats-text rows={8} value={text}/>
      <button type="button" className="btn" data-stats-copy onClick={copy}>复制统计</button>
    </>}
  </>
}
