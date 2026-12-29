import {clientActions} from './actions'
import {useStartupLabel} from './Startup'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {PasswordToggle} from './PasswordField'
import {GlassButton,GlassCard} from '@/components/liquid-glass'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {sweepPage,sweepFrom} from '@/components/liquid-glass/glass-sweep'

type Problem = {field:'username'|'password', describe:()=>string}
export const gate = {
  open(){window.dispatchEvent(new Event('gate-open'))},
  close(success:boolean){window.dispatchEvent(new CustomEvent('gate-close',{detail:success}))},
}
function icon(id:string){
  return <svg className="i" aria-hidden="true"><use href={'#ri-'+id+'-line'}/></svg>
}
export function LoginForm(){
  const shell=useRef<HTMLDivElement>(null)
  const form=useRef<HTMLFormElement>(null)
  const effects=useRef<ReturnType<typeof clientActions.loginEffects>|null>(null)
  const generation=useRef(0)
  const [busy,setBusy]=useState(false)
  const [visible,setVisible]=useState(false)
  const [problem,setProblem]=useState<Problem>()
  const [,translate]=useState(0)
  useEffect(()=>{
    const refresh=()=>translate(n=>n+1)
    const open=()=>{
      effects.current??=clientActions.loginEffects(shell.current!)
      effects.current.start()
      refresh()
    }
    const close=(event:Event)=>{
      generation.current++
      effects.current?.stop((event as CustomEvent<boolean>).detail)
      form.current?.reset()
      setVisible(false)
      setBusy(false)
      setProblem(undefined)
    }
    const events=new AbortController()
    for(const [name,handler] of Object.entries({'gate-open':open,'gate-close':close,languageChanged:refresh,languageReady:refresh})){
      window.addEventListener(name,handler,{signal:events.signal})
    }
    return ()=>{events.abort();effects.current?.stop(false)}
  },[])
  function field(name:string){return form.current!.elements.namedItem(name) as HTMLInputElement}
  function fail(name:Problem['field'],describe:Problem['describe']){
    setBusy(false)
    setProblem({field:name,describe})
    effects.current?.wave('bad')
    field(name).focus()
    if(name==='password')field(name).select()
  }
  async function submit(event:FormEvent){
    event.preventDefault()
    if(busy||!i18n.isReady())return
    const name=field('username').value.trim()
    if(!name)return fail('username',()=>t('login.errEmptyUser'))
    if(!field('password').value)return fail('password',()=>t('login.errEmptyPass'))
    setProblem(undefined)
    setBusy(true)
    const owner=++generation.current
    const context={op:'account.login',endpoint:'auth.login',write:false}
    let result
    try{result=await api.login(name,field('password').value)}
    catch(error){
      if(owner===generation.current)fail('password',()=>clientActions.failureText({...context,error}))
      return
    }
    if(owner!==generation.current)return
    if(result.code!==0)return fail('password',()=>clientActions.failureText({...context,result}))
    const identity=api.token
    const change=()=>{
      if(owner!==generation.current||identity!==api.token||!identity){setBusy(false);return}
      clientActions.enterWorkbench(true,!result.data.password_changed)
      clientActions.showToast(t('login.welcomeName',{name}),'success')
    }
    const button=document.getElementById('login-submit')!
    if(!sweepPage({...sweepFrom(button),work:Promise.resolve(result),change}))change()
  }
  const label=useStartupLabel()
  const toggleText=visible?label('login.hidePassword','隐藏密码','Hide password'):label('login.showPassword','显示密码','Show password')
  const clear=label('common.clear','清除','Clear')
  return <div id="auth-card-shell" className="auth-card-shell" ref={shell}>
    <GlassCard className="w-full">
      <form ref={form} id="login-form" className="px-6 py-7" method="post" noValidate onSubmit={submit}
        onKeyDownCapture={event=>{
          // GlassInput restores tabIndex when filled. Skip its clear droplets in
          // both directions, leaving the browser in charge of the actual Tab.
          if(event.key==='Tab')event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-glass-drop]').forEach(button=>button.tabIndex=-1)
        }}
        onInput={()=>{setProblem(undefined);if(!busy)effects.current?.wave('accent')}}>
        <div id="auth-notice-wrap" className="auth-notice-wrap" role="status" aria-live="polite" aria-hidden="true">
          <div className="auth-notice-inner"><div id="auth-notice" className="auth-notice">{label('login.sessionExpired','登录已过期，请重新登录','Your session expired. Sign in again.')}</div></div>
        </div>
        <div className="auth-fields">
          <div className="auth-field">
            <label className="auth-label" htmlFor="username">{label('login.username','用户名','Username')}</label>
            <GlassInput size="lg" className="w-full" start={icon('user')} clearLabel={clear} id="username" name="username" type="text"
              defaultValue="admin" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              enterKeyHint="next" aria-describedby="login-error" aria-invalid={problem?.field==='username'}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&field('username').value.trim()&&!field('password').value){e.preventDefault();field('password').focus()}}}/>
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="password">{label('login.password','密码','Password')}</label>
            <GlassInput size="lg" className="w-full" start={icon('lock')} clearLabel={clear} id="password" name="password"
              type={visible?'text':'password'} required autoComplete="current-password" enterKeyHint="done"
              aria-describedby="login-error" aria-invalid={problem?.field==='password'}
              placeholder={label('login.passwordPlaceholder','请输入密码','Enter password')}
              end={<PasswordToggle id="toggle-pw" target="password" visible={visible} label={toggleText} change={setVisible}/>}/>
          </div>
        </div>
        <div id="auth-error-wrap" className={'auth-error-wrap'+(problem?' show':'')} role="alert" aria-live="assertive">
          <div className="auth-error-inner"><div id="login-error" className={'auth-error'+(problem?'':' hidden')}>{problem?.describe()}</div></div>
        </div>
        <GlassButton type="submit" id="login-submit" size="lg" disabled={busy} material="tinted" className="mt-6 w-full primary">
          {busy?label('login.loggingIn','正在登录','Verifying…'):label('login.loginButton','登录','Sign in')}
        </GlassButton>
      </form>
    </GlassCard>
  </div>
}
