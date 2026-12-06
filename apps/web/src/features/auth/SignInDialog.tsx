import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { liveApi } from '../production/api';
import { Modal, Notice, useSubmit } from '../production/ui';

export function SignInDialog({ onSignedIn, onClose, message }: { onSignedIn: () => Promise<void>; onClose: () => void; message?: string }) {
  const [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const submit = useSubmit();
  const account = useRef<HTMLInputElement>(null);
  const errorId=useId(), helpId=useId();
  useEffect(() => { account.current?.focus(); }, []);
  return <Modal title="登录 RE:FORM" onClose={() => { if (!submit.busy) onClose(); }}>
      <div className="kin-signin-form">
        <span className="live-eyebrow"><LockKeyhole size={14} />团队工作区</span>
        <p className="kin-signin-intro">登录后继续处理模型与修复任务。</p>
        {message && <Notice tone="info">{message}</Notice>}
        <form aria-busy={submit.busy} onSubmit={event => submit.run(event, async () => { await liveApi.login(username.trim(), password); setPassword(''); await onSignedIn(); })}>
          <label className="live-field">账号<input ref={account} name="username" autoComplete="username" value={username} onChange={e => {setUsername(e.target.value);submit.setError('');}} aria-describedby={submit.error?`${errorId} ${helpId}`:helpId} aria-invalid={submit.error.startsWith('账号或密码不正确')||undefined} required maxLength={64} disabled={submit.busy} /></label>
          <label className="live-field">密码<input name="password" type="password" autoComplete="current-password" value={password} onChange={e => {setPassword(e.target.value);submit.setError('');}} aria-describedby={submit.error?`${errorId} ${helpId}`:helpId} aria-invalid={submit.error.startsWith('账号或密码不正确')||undefined} required maxLength={128} disabled={submit.busy} /></label>
          {submit.error && <Notice id={errorId}>{submit.error}</Notice>}
          <button className="live-btn live-login-submit" disabled={submit.busy || !username.trim() || !password}>{submit.busy ? '正在验证账号' : '进入工作区'}<ArrowRight size={17} /></button>
        </form>
        <div id={helpId} className="kin-signin-help">账号由团队管理员开通。忘记密码请联系管理员重置。</div>
      </div>
  </Modal>;
}
