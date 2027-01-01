import {useEffect,useRef,useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {providers,modelSelection,saveConnection,clearConnection,credentialEvent,type ProviderId} from '../lib/modelLocal'
import {openSettings} from '../lib/settings'

export function ModelKey(){
  const {server,refreshServerStatus,showToast}=useXunye()
  const dialog=useRef<HTMLDialogElement>(null)
  const form=useRef<HTMLFormElement>(null)
  const [selected,select]=useState<ProviderId>('deepseek')
  const [name,rename]=useState<string>(providers.deepseek.model)
  const [error,report]=useState('')
  useEffect(()=>{
    const refresh=()=>void refreshServerStatus()
    window.addEventListener(credentialEvent,refresh)
    return ()=>window.removeEventListener(credentialEvent,refresh)
  },[refreshServerStatus])
  function close(){form.current?.reset();report('');dialog.current?.close()}
  function open(){
    const choice=modelSelection()
    select(choice?.provider??'deepseek')
    rename(choice?.model??providers.deepseek.model)
    report('')
    dialog.current?.showModal()
  }
  return <>
    <button type="button" className="btn-link top-btn" data-model-entry onClick={open}>
      {server.connected?'模型设置':'填入你的模型 key'}
    </button>
    <dialog ref={dialog} className="public-dialog" aria-label="模型设置" onClose={()=>form.current?.reset()}>
      <form ref={form} autoComplete="off" onSubmit={e=>{
        e.preventDefault()
        const input=e.currentTarget.querySelector<HTMLInputElement>('input[type=password]')!
        try{saveConnection(selected,name,input.value);close();showToast('已保存到当前浏览器')}
        catch{report('无法保存。请检查输入、浏览器存储权限和安全连接。')}
      }}>
        <h2 className="t-title">模型设置</h2>
        <p>密钥保存在本机浏览器。提问时直接发给所选服务商，可能产生费用。请勿在共享设备上保存。</p>
        <p>可在设置的<button type="button" className="btn-link" onClick={()=>{close();openSettings('隐私')}}>隐私</button>页清除密钥。</p>
        <label>服务商<select className="input" data-provider value={selected} onChange={e=>{
          const id=e.target.value as ProviderId
          select(id);rename(providers[id].model)
          const input=form.current?.querySelector<HTMLInputElement>('input[type=password]')
          if(input)input.value=''
        }}>
          {Object.entries(providers).map(([id,p])=><option key={id} value={id}>{p.host}</option>)}
        </select></label>
        <label>模型名称<input className="input" data-model-name required value={name} onChange={e=>rename(e.target.value)} maxLength={80}/></label>
        <label>模型 key<input className="input" data-model-secret placeholder="在此粘贴模型 key" type="password" autoComplete="off" spellCheck={false} minLength={4} required maxLength={512}/></label>
        {error&&<p role="alert">{error}</p>}
        <footer className="guide-actions">
          <button className="btn" type="button" onClick={close}>取消</button>
          {server.connected&&<button className="btn" type="button" onClick={()=>{try{clearConnection();close()}catch{report('无法清除，请检查存储权限')}}}>清除密钥</button>}
          <button className="btn btn-primary">保存到本机</button>
        </footer>
      </form>
    </dialog>
  </>
}
