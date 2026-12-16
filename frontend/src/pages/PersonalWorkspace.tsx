import React, {useEffect, useState} from 'react';

export async function accountRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {method, credentials:'same-origin', cache:'no-store',
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  const data = await res.json();
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Request failed');
  return data as T;
}
type Identity = {email:string; external_id?:string; email_verified?:boolean};
const cls = 'w-full border border-slate-300 dark:border-slate-700 rounded px-3 py-2 text-sm dark:bg-slate-900';
const button = 'bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold disabled:opacity-50';

export const AccountGate: React.FC<{children:React.ReactNode}> = ({children}) => {
  const [mode,setMode] = useState<'loading'|'local'|'personal'|'error'>('loading');
  const [user,setUser] = useState<Identity|null>(null);
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [register,setRegister] = useState(false);
  const [inviteRequired,setInviteRequired] = useState(false);
  const [inviteCode,setInviteCode] = useState('');
  const [mailAvailable,setMailAvailable] = useState(false);
  const [emailMode,setEmailMode] = useState<'verify'|'reset'|null>(null);
  const [code,setCode] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    accountRequest<{multiuser:boolean;email_available:boolean;invite_required?:boolean}>('/api/account/mode').then(async r=>{
      setMailAvailable(r.email_available);setInviteRequired(Boolean(r.invite_required));
      if (!r.multiuser) {setMode('local');return;}
      try {setUser(await accountRequest<Identity>('/api/account/me'));} catch {}
      setMode('personal');
    }).catch(()=>setMode('error'));
  },[]);
  if(mode==='local') return <>{children}</>;
  if(mode==='loading') return <div className="p-8">Loading CloudLoom…</div>;
  if(mode==='error') return <div className="p-8">Cannot reach CloudLoom. Check the backend and reload.</div>;
  if(user) return <><div className="flex items-center justify-end gap-3 px-6 py-2 bg-slate-900 text-white text-xs">
    <span>Personal workspace · {user.email}{user.email_verified?' · verified':''}</span>{mailAvailable&&!user.email_verified&&<button className="underline" onClick={async()=>{try{await accountRequest('/api/account/email/request/verify','POST',{email:user.email});setEmail(user.email);setEmailMode('verify');setUser(null);setNotice('Check your inbox for the verification code.');}catch(e){setError(String(e));}}}>Verify email</button>}<button className="underline" onClick={async()=>{
      try {await accountRequest('/api/account/logout','POST');window.location.assign('/');} catch(e){setError(String(e));}
    }}>Sign out</button>{error && <span>{error}</span>}</div>{children}</>;
  return <main className="min-h-screen grid place-items-center bg-slate-100 dark:bg-slate-950 p-6">
    <form className="w-full max-w-md bg-white dark:bg-slate-900 dark:text-white rounded-lg border p-8 space-y-4" onSubmit={async e=>{
      e.preventDefault();setBusy(true);setError('');
      try {
        if(emailMode){await accountRequest('/api/account/email/'+emailMode,'POST',{email,code,...(emailMode==='reset'?{password}:{})});setEmailMode(null);setRegister(false);setPassword('');setCode('');setNotice('Completed. Sign in with your account.');}
        else {const result=await accountRequest<{verification_required?:boolean}>('/api/account/'+(register?'register':'login'),'POST',{email,password,...(register&&inviteRequired?{invite_code:inviteCode}:{})});if(result.verification_required){setEmailMode('verify');setPassword('');setNotice('Check your email for a one-time code.');}else window.location.assign('/');}
      }
      catch(e){setError(e instanceof Error?e.message:'Sign in failed');}
      finally{setBusy(false);}
    }}>
      <h1 className="text-2xl font-bold">CloudLoom</h1><p className="text-sm text-slate-500">Your private cloud telemetry workspace.</p>
      <h2 className="font-semibold">{emailMode==='verify'?'Verify email':emailMode==='reset'?'Reset password':register?'Create account':'Sign in'}</h2>
      <label className="block text-sm">Email<input className={cls} type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
      {emailMode&&<label className="block text-sm">One-time code<input className={cls} value={code} onChange={e=>setCode(e.target.value)} required autoComplete="one-time-code"/></label>}
      {emailMode!=='verify'&&<label className="block text-sm">Password (at least 12 characters)<input className={cls} type="password" required minLength={12} maxLength={128} autoComplete={register||emailMode==='reset'?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
      {!emailMode&&register&&inviteRequired&&<label className="block text-sm">Registration invitation<input className={cls} type="password" required maxLength={256} value={inviteCode} onChange={e=>setInviteCode(e.target.value)} autoComplete="off"/></label>}
      {notice&&<p role="status" className="text-sm text-blue-600">{notice}</p>}
      {error&&<p role="alert" className="text-red-600 text-sm">{error}</p>}
      <button className={button+' w-full'} disabled={busy}>{emailMode?'Submit code':register?'Create workspace':'Sign in'}</button>
      <button type="button" className="text-blue-600 text-sm" onClick={()=>{setEmailMode(null);setRegister(emailMode?false:!register);setError('');setNotice('')}}>{emailMode?'Back to sign in':register?'Already registered? Sign in':'New user? Create account'}</button>
      {mailAvailable&&<div className="flex flex-wrap gap-3 text-sm">{(['verify','reset'] as const).map(p=><button key={p} type="button" disabled={busy||!email} className="text-blue-600 underline disabled:opacity-40" onClick={async()=>{setBusy(true);setError('');try{await accountRequest('/api/account/email/request/'+p,'POST',{email});setEmailMode(p);setCode('');setNotice('If eligible, a code will be sent.');}catch(e){setError(String(e));}finally{setBusy(false)}}}>{p==='verify'?'Send verification code':'Forgot password / send reset code'}</button>)}</div>}
    </form>
  </main>;
};

type Connection={role:string;region:string;bucket:string;prefix:string};
const blank:Connection={role:'',region:'eu-north-1',bucket:'',prefix:''};
export const PersonalAWS:React.FC<{onChange:()=>void}> = ({onChange})=>{
  const [active,setActive]=useState(false);
  const [external,setExternal]=useState('');
  const [config,setConfig]=useState<Connection>(blank);
  const [connected,setConnected]=useState(false);
  const [msg,setMsg]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{accountRequest<{multiuser:boolean}>('/api/account/mode').then(async m=>{
    if(!m.multiuser)return;setActive(true);
    const a=await accountRequest<{connection:Connection|null;external_id:string}>('/api/account/aws');
    setExternal(a.external_id);if(a.connection){setConfig(a.connection);setConnected(true);}
  }).catch(e=>setMsg(String(e)))},[]);
  if(!active)return null;
  return <form className="rounded-lg border dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-white p-5 space-y-3" onSubmit={async e=>{
    e.preventDefault();setBusy(true);setMsg('');
    try{await accountRequest('/api/account/aws','PUT',config);setConnected(true);setMsg('Role and bucket listing verified. Run real ingestion to confirm object access.');onChange();}
    catch(e){setMsg(String(e));}finally{setBusy(false);}
  }}>
    <h2 className="font-semibold">Your AWS connection · {connected?'Configured':'Not connected'}</h2>
    <p className="text-xs">Create a read-only IAM role trusting the CloudLoom operator identity with this unique external ID. Never enter AWS passwords or access keys.</p>
    <code className="block break-all text-xs select-all">{external}</code>
    {(['role','region','bucket','prefix'] as const).map(k=><label key={k} className="block text-sm capitalize">{k}<input required className={cls} value={config[k]} placeholder={k==='prefix'?'AWSLogs/123456789012/CloudTrail':k==='role'?'arn:aws:iam::123456789012:role/CloudLoomReadOnly':''} onChange={e=>setConfig({...config,[k]:e.target.value})}/></label>)}
    <button disabled={busy} className={button}>Verify and connect</button>
    {connected&&<button type="button" className="ml-3 text-red-600 text-sm" disabled={busy} onClick={async()=>{setBusy(true);try{await accountRequest('/api/account/aws','DELETE');setConnected(false);setConfig(blank);onChange();}catch(e){setMsg(String(e))}finally{setBusy(false)}}}>Disconnect</button>}
    {msg&&<p role="status" className="text-sm">{msg}</p>}
  </form>;
};

export const PersonalWazuh:React.FC=()=>{
  const [active,setActive]=useState(false);
  const [origin,setOrigin]=useState('real_aws');
  const [tokens,setTokens]=useState<{origin:string;created:number;staged_datasets:number;staged_events:number;last_staged:number|null}[]>([]);
  const [token,setToken]=useState('');
  const [msg,setMsg]=useState('');
  const [busy,setBusy]=useState(false);
  const refresh=async()=>setTokens(await accountRequest('/api/account/wazuh'));
  useEffect(()=>{accountRequest<{multiuser:boolean}>('/api/account/mode').then(async m=>{if(m.multiuser){setActive(true);await refresh();}}).catch(e=>setMsg(String(e)))},[]);
  if(!active)return null;
  return <section className="border rounded-lg p-5 space-y-3 dark:border-slate-700 dark:text-white">
    <h2 className="font-semibold">Connect your own Wazuh agent</h2>
    <p className="text-sm">Create a read-only token for the chosen log origin. Run the personal pull connector on a host with your enrolled Wazuh agent. No manager password required.</p>
    <label className="block text-sm">Log origin<select className={cls} value={origin} onChange={e=>{setOrigin(e.target.value);setToken('')}}><option value="real_aws">Real AWS</option><option value="synthetic">Synthetic — dedicated test environment only</option></select></label>
    <button className={button} disabled={busy} onClick={async()=>{setBusy(true);setToken('');setMsg('');try{const r=await accountRequest<{token:string}>('/api/account/wazuh','POST',{origin});setToken(r.token);await refresh();}catch(e){setMsg(String(e))}finally{setBusy(false)}}}>Create / rotate connector token</button>
    {token&&<div className="space-y-2"><p className="text-sm font-semibold">Copy this token now. It will not be displayed again.</p><code className="block break-all select-all">{token}</code><button className="text-blue-600 text-sm" onClick={()=>setToken('')}>Hide token</button></div>}
    {tokens.map(t=><div key={t.origin} className="flex justify-between text-sm"><span>{t.origin} · {t.staged_datasets} datasets / {t.staged_events} events staged (manager receipt not verified)</span><button disabled={busy} className="text-red-600" onClick={async()=>{try{await accountRequest('/api/account/wazuh/'+t.origin,'DELETE');setToken('');await refresh();}catch(e){setMsg(String(e))}}}>Revoke</button></div>)}
    <button className="text-sm text-blue-600 underline" onClick={()=>{refresh().catch(e=>setMsg(String(e)))}}>Refresh delivery status</button>
    <code className="block break-all text-xs">python integration/wazuh_personal.py --url {window.location.origin} --spool ./wazuh-spool --interval 60</code>
    <p className="text-xs">Set the connector token in the CLOUDLOOM_CONNECTOR_TOKEN environment variable; keep it private. Use a dedicated spool directory for each account and origin.</p>
    {msg&&<p role="status" className="text-sm">{msg}</p>}
  </section>;
};
