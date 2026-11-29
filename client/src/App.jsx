import { useState } from 'react';
import Login from './pages/Login';
import RecruiterDashboard from './pages/RecruiterDashboard';
import CandidateJoin from './pages/CandidateJoin';
import InterviewRoom from './pages/InterviewRoom';

export default function App() {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('is_user') || 'null'); } catch { return null; } });
  const [sessionCode, setSessionCode] = useState('');
  function logout() { localStorage.removeItem('is_token'); localStorage.removeItem('is_user'); setUser(null); setSessionCode(''); }
  const invitationToken = window.location.pathname.match(/^\/interview\/join\/([A-Za-z0-9_-]+)$/)?.[1] || '';
  if (!user) return <Login onLogin={setUser}/>;
  if (user.role === 'recruiter') return <RecruiterDashboard user={user} onLogout={logout}/>;
  if (invitationToken && !sessionCode) return <CandidateJoin token={invitationToken} onJoin={setSessionCode} onLogout={logout}/>;
  if (sessionCode) return <InterviewRoom code={sessionCode} user={user} onLogout={logout}/>;
  return <CandidateJoin onJoin={setSessionCode} onLogout={logout}/>;
}
