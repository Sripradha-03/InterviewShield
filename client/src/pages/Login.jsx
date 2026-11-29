import { useState } from 'react';
import { api } from '../api/http';
export default function Login({ onLogin }) {
  const invitationJoin = window.location.pathname.startsWith('/interview/join/');
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: invitationJoin ? 'candidate' : 'recruiter' });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const change = e => setForm({ ...form, [e.target.name]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const data = await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(form) });
      localStorage.setItem('is_token', data.token); localStorage.setItem('is_user', JSON.stringify(data.user)); onLogin(data.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <main className="auth-wrap"><div className="auth-aside"><span className="auth-aside-mark">IS</span><p className="eyebrow">INTERVIEWSHIELD</p><h2>Clarity under pressure.</h2><p>Structured interviews, respectful monitoring, and a workspace built for better signal.</p><span className="auth-aside-line"/></div><section className="panel auth-panel"><div className="brand-mark">IS</div><p className="eyebrow">INTERVIEWS WITH INTEGRITY</p><h1>InterviewShield</h1><p className="muted">{invitationJoin ? 'Sign in as a candidate to continue to your invitation.' : 'Technical interviews with transparent monitoring.'}</p>
    <div className="switch"><button className={mode==='login'?'active':''} onClick={()=>setMode('login')}>Sign in</button><button className={mode==='register'?'active':''} onClick={()=>setMode('register')}>Create account</button></div>
    <form onSubmit={submit} className="form">
      {mode==='register' && <label>Full name<input name="name" value={form.name} onChange={change} required /></label>}
      <label>Email<input type="email" name="email" value={form.email} onChange={change} required /></label>
      <label>Password<input type="password" name="password" value={form.password} onChange={change} minLength="8" required /></label>
      {mode==='register' && (invitationJoin ? <p className="muted">Account type: Candidate</p> : <label>Account type<select name="role" value={form.role} onChange={change}><option value="recruiter">Recruiter</option><option value="candidate">Candidate</option></select></label>)}
      {error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button>
    </form><p className="fineprint">Local development MVP. Monitoring alerts are indicators, not proof of misconduct.</p>
  </section></main>;
}
