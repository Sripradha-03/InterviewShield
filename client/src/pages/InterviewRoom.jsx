import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../api/http';
import { useCamera } from '../hooks/useCamera';
import { useWebRTC } from '../hooks/useWebRTC';
import { useFaceDetection } from '../hooks/useFaceDetection';
import { useAudioMonitoring } from '../hooks/useAudioMonitoring';
import { useLocalSpeechTranscription } from '../hooks/useLocalSpeechTranscription';
import CameraPreview from '../components/CameraPreview';
import { SOCKET_URL } from '../config/runtime';
import { getShortcutEvent, isRecentShortcut } from '../utils/shortcutMonitoring';
import { mediaDebug } from '../utils/mediaDiagnostics';

const speechStatusLabels = { 'not-ready': 'Not ready', loading: 'Loading model', ready: 'Ready', recording: 'Recording', transcribing: 'Transcribing', error: 'Error' };

function isCurrentInvitationLink(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const answerUrl = new URL(value.trim());
    const currentUrl = new URL(window.location.href);
    return answerUrl.origin === currentUrl.origin
      && /^\/interview\/join\/[A-Za-z0-9_-]+$/.test(answerUrl.pathname)
      && answerUrl.pathname === currentUrl.pathname;
  } catch { return false; }
}

function SpeechControls({ status, progress, error, transcript, editing, isRecording, isTranscribing, onPrepare, onStart, onStop, onEdit, onClear }) {
  return <section className="notice"><strong>Local speech-to-text</strong><p>Speech recognition runs locally on this device. Audio is not uploaded. Only the answer text you submit is shared with the recruiter.</p><p className="status-line">Speech model: {speechStatusLabels[status] || 'Not ready'}</p>{status === 'loading' && <p><progress max="100" value={progress}/><small> {Math.round(progress)}%</small></p>}{status === 'not-ready' ? <button className="ghost" onClick={onPrepare}>Prepare local model</button> : null}{status === 'not-ready' && <p className="fineprint">The first setup downloads the local English model. If it is not cached and this device is offline, reconnect and prepare it before the interview.</p>}{error&&<p className="muted">{error}</p>}{status === 'error' && <p className="fineprint">Local transcription is unavailable on this browser. Typed answers remain available and continue to work.</p>}<div className="row-actions">{isRecording ? <button className="ghost" onClick={onStop}>Stop speaking</button> : <button className="ghost" disabled={status!=='ready'||isTranscribing} onClick={onStart}>Start speaking</button>}{isTranscribing&&<span className="muted">Transcribing locally…</span>}<button className="ghost" disabled={isRecording||isTranscribing} onClick={onEdit}>{editing?'Done editing':'Edit transcript'}</button><button className="ghost" disabled={!transcript||isRecording||isTranscribing} onClick={onClear}>Clear</button></div></section>;
}

export default function InterviewRoom({ code, user, onLogout }) {
  const token = localStorage.getItem('is_token');
  const [interview, setInterview] = useState(null); const [questions, setQuestions] = useState([]); const [answers, setAnswers] = useState({}); const [index, setIndex] = useState(0); const [socket, setSocket] = useState(null); const [ready, setReady] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState({}); const [saving, setSaving] = useState(false); const [saveFeedback, setSaveFeedback] = useState(''); const [identityReviewStatus, setIdentityReviewStatus] = useState('Not Started'); const [identityReviewError, setIdentityReviewError] = useState(''); const [identityChecking, setIdentityChecking] = useState(false); const [completed, setCompleted] = useState(false); const [ended, setEnded] = useState(false); const [cameraEnabled, setCameraEnabled] = useState(false); const [cameraAttempt, setCameraAttempt] = useState(0); const [cameraPlaybackError, setCameraPlaybackError] = useState(''); const [editingTranscript, setEditingTranscript] = useState(false);
  const { stream, status: cameraStatus, microphoneStatus, streamRevision, error: cameraError } = useCamera(cameraEnabled && !ended, cameraAttempt);
  const [peerPresent, setPeerPresent] = useState(false);
  const { remoteStream, connectionState, mediaConnected, mediaStats, error: mediaError } = useWebRTC({ socket, role: 'candidate', stream, streamRevision, peerPresent, active: !ended });
  const detectionVideoRef = useRef(null);
  const recruiterVideoRef = useRef(null);
  const recruiterAudioRef = useRef(null);
  const [recruiterAudioMuted, setRecruiterAudioMuted] = useState(false);
  const [recruiterPlaybackBlocked, setRecruiterPlaybackBlocked] = useState(false);
  const [recruiterMediaStatus, setRecruiterMediaStatus] = useState(null);
  const speechQuestionRef = useRef(null);
  const currentQuestionIdRef = useRef(null);
  const sessionIdRef = useRef(null);
  const current = questions[index];
  useEffect(() => {
    const audio = recruiterAudioRef.current;
    if (!audio) return undefined;
    audio.srcObject = remoteStream || null;
    audio.muted = recruiterAudioMuted;
    if (remoteStream?.getAudioTracks().some(track => track.readyState === 'live')) {
      audio.play().then(() => setRecruiterPlaybackBlocked(false)).catch(() => setRecruiterPlaybackBlocked(true));
    }
    return () => { if (audio.srcObject === remoteStream) audio.srcObject = null; };
  }, [remoteStream, recruiterAudioMuted]);
  useEffect(() => {
    let active = true;
    api(`/interviews/code/${encodeURIComponent(code)}`)
      .then(detail => {
        if (!active) return;
        setInterview(detail.interview);
        setQuestions(detail.questions);
        setCompleted(detail.interview.status === 'completed' || detail.interview.status === 'cancelled');
        setEnded(detail.interview.status === 'completed' || detail.interview.status === 'cancelled');
        return api(`/interviews/${detail.interview.id}/answers`).then(data => {
          if (!active) return;
          // Do not restore the invitation URL as an answer if an earlier client bug persisted it.
          // Leave the record untouched until the candidate explicitly saves a replacement.
          const restored = Object.fromEntries((data.answers || []).map(answer => [
            answer.sessionQuestionId,
            isCurrentInvitationLink(answer.answerText) ? '' : answer.answerText,
          ]));
          setAnswers(restored);
          setSaved(Object.fromEntries((data.answers || []).map(answer => [
            answer.sessionQuestionId,
            !isCurrentInvitationLink(answer.answerText),
          ])));
        });
      })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [code]);
  useEffect(() => {
    currentQuestionIdRef.current = current?.sessionQuestionId || null;
    sessionIdRef.current = interview?.id || null;
  }, [current?.sessionQuestionId, interview?.id]);
  useEffect(() => {
    const s = io(SOCKET_URL, { auth: { token } }); setSocket(s);
    s.on('connect', () => { mediaDebug('signaling socket connected', { role: 'candidate' }); s.emit('session:join', { sessionCode: code }, result => { if (result?.error) { setError(result.error); mediaDebug('session room join rejected', { role: 'candidate', status: result.status, ended: Boolean(result.ended) }); if (result.ended) setEnded(true); } else { setPeerPresent(Boolean(result.peerReady)); setRecruiterMediaStatus(result.peerMediaStatus || null); setReady(true); mediaDebug('authorized session room joined', { role: 'candidate', peerPresent: Boolean(result.peerReady) }); } }); });
    s.on('disconnect', reason => { setReady(false); setPeerPresent(false); mediaDebug('signaling socket disconnected', { role: 'candidate', reason }); });
    s.on('session:ended', () => { setEnded(true); setCompleted(true); setReady(false); setPeerPresent(false); });
    s.on('session:recruiter-media-status', status => setRecruiterMediaStatus(status));
    
    s.on('connect_error', err=>{ setError(err.message); mediaDebug('signaling socket connection failed', { message: err.message }); });
    return ()=>s.disconnect();
  }, [code, token]);
  const emitEvent = useCallback((eventType, details = {}) => {
    if (!socket?.connected || !ready) return;
    const eventId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    socket.emit('monitor:event', { eventType, eventId, details }, result => {
      if (result?.error && import.meta.env.DEV) console.warn('[monitoring] event persistence failed', { eventType, error: result.error });
    });
  }, [ready, socket]);
  const { error: faceDetectionError } = useFaceDetection({ videoRef: detectionVideoRef, stream, enabled: ready, onEvent: emitEvent });
  const { error: audioMonitoringError } = useAudioMonitoring({ stream, enabled: ready, onEvent: emitEvent });
  useEffect(() => {
    if (!socket?.connected || !ready || ended) return;
    const mediaStatus = { camera: cameraStatus, microphone: microphoneStatus };
    socket.emit('session:media-status', mediaStatus, result => {
      if (result?.error) mediaDebug('server rejected candidate media status', { reason: result.error });
      else mediaDebug('candidate media status sent', mediaStatus);
    });
  }, [socket, ready, ended, cameraStatus, microphoneStatus]);
  useEffect(() => {
    if (!ready || ended || !['muted', 'permission-denied', 'unsupported', 'ended', 'error'].includes(cameraStatus)) return;
    emitEvent('camera_unavailable', {
      cameraStatus,
      message: `Camera monitoring unavailable (${cameraStatus}); this is not scored as face absence.`,
    });
  }, [cameraStatus, emitEvent, ended, ready]);
  const submitIdentityFrame = useCallback(async () => {
    if (identityChecking) return;
    const video = detectionVideoRef.current;
    if (!interview?.id) { setIdentityReviewStatus('Unavailable'); setIdentityReviewError('The interview session is not ready for identity review.'); return; }
    if (!video || video.readyState < 2 || !video.videoWidth) {
      setIdentityChecking(true); setIdentityReviewStatus('Unavailable');
      const reasonCode = cameraError?.toLowerCase().includes('permission was denied') ? 'camera_permission_denied' : cameraError ? 'camera_unavailable' : 'camera_not_ready';
      try { const result = await api(`/interviews/${interview.id}/identity-verify/unavailable`, { method: 'POST', body: JSON.stringify({ reasonCode }) }); setIdentityReviewStatus(result.verificationStatus || 'Unavailable'); setIdentityReviewError(result.reason || 'No comparison was performed.'); socket?.emit('identity:result-ready'); }
      catch (e) { setIdentityReviewError(e.message || 'Camera is not ready; no identity comparison was performed.'); }
      finally { setIdentityChecking(false); }
      return;
    }
    setIdentityChecking(true); setIdentityReviewStatus('In Progress'); setIdentityReviewError('Processing one permitted camera frame on the InterviewShield server.');
    try {
      const maxWidth = 640; const scale = Math.min(1, maxWidth / video.videoWidth); const canvas = document.createElement('canvas'); canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale); canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const response = await api(`/interviews/${interview.id}/identity-verify`, { method: 'POST', body: JSON.stringify({ imageData: canvas.toDataURL('image/jpeg', 0.8), mimeType: 'image/jpeg' }) });
      setIdentityReviewStatus(response.verificationStatus || 'Review required'); setIdentityReviewError(response.reason || 'Identity review completed.'); socket?.emit('identity:result-ready');
    } catch (e) { setIdentityReviewStatus('Unable to verify'); setIdentityReviewError(e.message || 'The one-time identity review failed.'); }
    finally { setIdentityChecking(false); }
  }, [cameraError, identityChecking, interview?.id, socket]);
  useEffect(() => { if (!socket || !ready) return undefined; const request = () => { void submitIdentityFrame(); }; socket.on('identity:request', request); return () => socket.off('identity:request', request); }, [socket, ready, submitIdentityFrame]);
  const appendTranscript = useCallback((text) => { const questionId = speechQuestionRef.current; if (!questionId || !text) return; setAnswers(old=>({...old,[questionId]:`${old[questionId] ? `${old[questionId].trimEnd()} ` : ''}${text}`})); setSaved(old=>({...old,[questionId]:false})); }, []);
  const { status: speechStatus, modelProgress, error: speechError, prepareModel, startRecording, stopRecording, isRecording, isTranscribing } = useLocalSpeechTranscription({ stream, onText: appendTranscript });
  useEffect(() => {
    if (!ended) return;
    stopRecording();
    socket?.disconnect();
  }, [ended, socket, stopRecording]);
  useEffect(() => {
    if (!ready) return;
    const recentShortcuts = new Map();
    const emitShortcut = (eventType, details) => { recentShortcuts.set(eventType, Date.now()); emitEvent(eventType, details); };
    const visibility = () => { if (document.hidden) emitEvent('tab_hidden', { message: 'Interview page became hidden.' }); };
    const blur = () => emitEvent('window_blur', { message: 'Interview window lost focus.' });
    const fullscreen = () => { if (!document.fullscreenElement) emitEvent('fullscreen_exit', { message: 'Fullscreen is not active.' }); };
    const questionDetails = () => ({
      ...(currentQuestionIdRef.current ? { sessionQuestionId: currentQuestionIdRef.current } : {}),
      ...(sessionIdRef.current ? { sessionId: sessionIdRef.current } : {}),
    });
    const keydown = event => { const shortcut = getShortcutEvent(event); if (shortcut) emitShortcut(shortcut.eventType, { ...questionDetails(), detection: 'keyboard_shortcut', modifier: shortcut.modifier, key: shortcut.key }); };
    const copy = () => { if (!isRecentShortcut(recentShortcuts.get('copy_attempt'))) emitEvent('copy_attempt', { ...questionDetails(), detection: 'browser_event' }); };
    const paste = e => { if (!isRecentShortcut(recentShortcuts.get('paste_attempt'))) emitEvent('paste_attempt', { ...questionDetails(), detection: 'browser_event' }); const pasted = e.clipboardData?.getData('text') || ''; if (pasted.length >= 80) emitEvent('large_paste', { ...questionDetails(), characters: pasted.length, field: 'answer' }); };
    const beforePrint = () => { if (!isRecentShortcut(recentShortcuts.get('print_attempt'))) emitEvent('print_attempt', { ...questionDetails(), detection: 'browser_event' }); };
    document.addEventListener('visibilitychange', visibility); window.addEventListener('blur', blur); document.addEventListener('fullscreenchange', fullscreen); document.addEventListener('keydown', keydown); document.addEventListener('copy', copy); document.addEventListener('paste', paste); window.addEventListener('beforeprint', beforePrint);
    return ()=>{document.removeEventListener('visibilitychange',visibility);window.removeEventListener('blur',blur);document.removeEventListener('fullscreenchange',fullscreen);document.removeEventListener('keydown',keydown);document.removeEventListener('copy',copy);document.removeEventListener('paste',paste);window.removeEventListener('beforeprint',beforePrint);};
  }, [ready, socket]);
  async function saveAnswer() {
    if (!current || saving || ended) return false;
    const answerText = (answers[current.sessionQuestionId] || '').trim();
    if (!answerText) { setError('Add an answer before submitting.'); return false; }
    setSaving(true); setError(''); setSaveFeedback('');
    try {
      await api(`/interviews/${interview.id}/answers`, { method:'POST', body: JSON.stringify({ sessionQuestionId: current.sessionQuestionId, answerText }) });
      setSaved(old=>({...old,[current.sessionQuestionId]:true}));
      setSaveFeedback('Answer saved.');
      return true;
    }
    catch(e) { setError(e.message); return false; }
    finally { setSaving(false); }
  }
  async function enterFullscreen() { try { await document.documentElement.requestFullscreen(); } catch { /* browser may disallow it */ } }
  function beginSpeaking() { speechQuestionRef.current = current?.sessionQuestionId || null; void startRecording(); }
  function clearTranscript() { if (!current) return; setAnswers(old=>({...old,[current.sessionQuestionId]:''})); setSaved(old=>({...old,[current.sessionQuestionId]:false})); setEditingTranscript(false); }
  if (error && !interview) return <main className="page"><p className="error">{error}</p><button onClick={onLogout}>Sign out</button></main>;
  return <main className="page interview-room"><header className="topbar room-topbar"><div><p className="eyebrow">CANDIDATE INTERVIEW <span className="topbar-slash">/</span> FOCUSED MODE</p><h1>{interview?.title || 'Loading interview…'}</h1><p className="muted">Session <span className="session-code">{code}</span></p></div><div className="topbar-actions"><span className="workspace-status"><span className={`status-dot ${ready?'active':'waiting'}`}/>{mediaConnected?'Media connected':ready?'Waiting for media':'Connecting'}</span><button className="ghost" onClick={onLogout}>Sign out</button></div></header>
    {ended && <p className="success" role="status">This interview has ended. Camera and microphone access have been stopped.</p>}{cameraError && <p className="error">{cameraError}</p>}{mediaError && <p className="error">{mediaError}</p>}{error&&<p className="error">{error}</p>}<p className="fineprint">Identity review notice: if the recruiter requests a review, one permitted webcam frame is sent for comparison with the session's reference photo. The frame is not retained. Similarity is an aid for manual review, not proof of legal identity.</p>
    {completed ? <section className="panel completion-panel" aria-live="polite"><span className="completion-icon">✓</span><p className="eyebrow">{ended ? 'INTERVIEW ENDED' : 'INTERVIEW COMPLETE'}</p><h2>{ended ? 'This interview has ended.' : 'You have answered all questions.'}</h2><p className="muted">{ended ? 'Your saved answers remain available to the recruiter.' : 'Your answers have been submitted successfully.'}</p></section> : <div className="columns interview-columns"><section className="panel question-panel"><div className="question-progress"><span>QUESTION {index+1} OF {questions.length}</span><span>{questions.length ? Math.round(((index+1)/questions.length)*100) : 0}% complete</span><div><i style={{width:`${questions.length ? ((index+1)/questions.length)*100 : 0}%`}}/></div></div><div className="section-heading"><div><p className="eyebrow">{current?.questionType === 'spoken' ? 'SPOKEN QUESTION' : 'WRITTEN QUESTION'}</p><h2>{current?.category || 'Interview question'}</h2></div><span className="pill">{current?.difficulty}</span></div><p className="question-text">{current?.questionText || 'Loading questions…'}</p>{current?.questionType==='spoken'&&<SpeechControls status={speechStatus} progress={modelProgress} error={speechError} transcript={answers[current?.sessionQuestionId] || ''} editing={editingTranscript} isRecording={isRecording} isTranscribing={isTranscribing} onPrepare={prepareModel} onStart={beginSpeaking} onStop={stopRecording} onEdit={()=>setEditingTranscript(value=>!value)} onClear={clearTranscript}/>}<label className="answer-label">{current?.questionType==='spoken'?'Edit transcript / answer':'Your answer'}<textarea rows="10" value={answers[current?.sessionQuestionId] || ''} onChange={e=>{setAnswers(old=>({...old,[current.sessionQuestionId]:e.target.value}));setSaved(old=>({...old,[current.sessionQuestionId]:false}));setSaveFeedback('');}} placeholder={current?.questionType==='spoken'?'Your local transcript will appear here…':'Write your answer here…'} /></label><div className="row-actions"><button className="ghost" disabled={index===0||isRecording||isTranscribing} onClick={()=>setIndex(i=>i-1)}>Previous</button><span className={saveFeedback ? 'save-confirmation' : 'muted'} role="status">{saveFeedback || (saved[current?.sessionQuestionId]?'Saved':saving?'Saving…':'Remember to save your answer')}</span><button className="primary" disabled={saving||isRecording||isTranscribing||ended} onClick={async()=>{const didSave=await saveAnswer();if(!didSave)return;if(index<questions.length-1){setIndex(i=>i+1);return;}try{await api(`/interviews/${interview.id}/complete`,{method:'POST',body:'{}'});setCompleted(true);}catch(e){setError(e.message);}}}>{saving?'Saving…':index===questions.length-1?'Submit final answer':'Save & next'} <span aria-hidden="true">→</span></button></div><button className="ghost" onClick={enterFullscreen}>Enter fullscreen</button></section>
    <aside className="stack"><section className="panel recruiter-live-panel"><h3>Recruiter Live Video</h3><audio ref={recruiterAudioRef} autoPlay playsInline hidden aria-label="Recruiter live audio"/>{connectionState==="failed" ? <div className="video-placeholder" role="status">Recruiter media connection failed</div> : connectionState==="disconnected" ? <div className="video-placeholder" role="status">Reconnecting to recruiter…</div> : recruiterMediaStatus?.camera===false ? <div className="video-placeholder" role="status">Recruiter camera is off</div> : remoteStream?.getVideoTracks().some(track=>track.readyState==="live") ? <CameraPreview ref={recruiterVideoRef} stream={remoteStream} muted label="Recruiter live video" onPlaybackError={()=>{setRecruiterPlaybackBlocked(true);setRecruiterAudioMuted(true);}}/> : <div className="video-placeholder" role="status">{connectionState==="failed" ? "Recruiter media connection failed" : connectionState==="disconnected" ? "Reconnecting to recruiter…" : "Waiting for recruiter video…"}</div>}<p className="status-line" role="status">{connectionState==="connected" ? "Connected" : connectionState==="failed" ? "Connection failed" : connectionState==="disconnected" ? "Reconnecting" : `Connection ${connectionState}`} · {recruiterMediaStatus?.microphone===false ? "Recruiter microphone muted" : remoteStream?.getAudioTracks().some(track=>track.readyState==="live") ? "Recruiter microphone available" : "Recruiter microphone off"}</p>{recruiterPlaybackBlocked && <div><p className="muted">Browser blocked audio autoplay. Start playback to hear the recruiter.</p><button type="button" className="ghost" onClick={()=>{const audio=recruiterAudioRef.current;if(audio){audio.muted=false;audio.play().then(()=>{setRecruiterAudioMuted(false);setRecruiterPlaybackBlocked(false);}).catch(()=>setRecruiterPlaybackBlocked(true));}}}>Play recruiter audio</button></div>}<button type="button" className="ghost" aria-pressed={recruiterAudioMuted} disabled={!remoteStream?.getAudioTracks().some(track=>track.readyState==="live")} onClick={()=>{const next=!recruiterAudioMuted;setRecruiterAudioMuted(next);if(recruiterAudioRef.current){recruiterAudioRef.current.muted=next;if(!next) recruiterAudioRef.current.play().catch(()=>setRecruiterPlaybackBlocked(true));}}}>{recruiterAudioMuted ? "Unmute recruiter audio" : "Mute recruiter audio"}</button></section><section className="panel"><h3>Camera check</h3><p className="muted">Allow camera access for live recruiter video. The microphone is used for interview monitoring and local speech input. A one-time camera frame is sent only if the recruiter requests identity review.</p>{!stream && !ended && <button className="primary full" onClick={()=>{setCameraEnabled(true);setCameraAttempt(value=>value+1);}}>{cameraEnabled ? 'Retry camera access' : 'Enable camera and microphone'}</button>}{stream&&<CameraPreview ref={detectionVideoRef} stream={stream} muted label="Your camera preview" onPlaybackError={()=>setCameraPlaybackError('Camera stream exists but this browser could not start video playback. Retry camera access or use a supported browser.')}/>}<p className="status-line" role="status">Camera: {cameraStatus === 'ready' ? 'live preview ready' : cameraStatus === 'requesting-camera' ? 'requesting permission' : cameraStatus === 'permission-denied' ? 'permission denied' : cameraStatus === 'unsupported' ? 'unsupported' : cameraStatus === 'ended' ? 'video track ended' : cameraStatus === 'muted' ? 'temporarily unavailable' : cameraStatus === 'error' ? 'unavailable' : 'not started'}</p><p className="status-line" role="status">Microphone: {microphoneStatus === 'ready' ? 'live track available' : microphoneStatus === 'requesting' ? 'waiting for permission' : microphoneStatus === 'unavailable' ? 'unavailable' : 'not requested'}</p>{cameraPlaybackError && <p className="error">{cameraPlaybackError}</p>}<p className="muted">Your camera feed is shared with the recruiter during this interview. No video is recorded by this MVP.</p><p className="status-line">Identity review: {identityReviewStatus}</p>{identityReviewError&&<p className="muted">{identityReviewError}</p>}<button className="ghost full" onClick={enterFullscreen}>Enter fullscreen</button></section><section className="panel"><h3>Monitoring status</h3><p className="status-line"><span className="pulse-dot"/> Monitoring connection {ready?'active':'connecting'}</p><p className="muted">{mediaConnected ? `Candidate media is sending video (${mediaStats.outboundVideoFrames} encoded frames) and ${mediaStats.outboundAudioPackets ? 'audio packets' : 'no audio packets observed yet'}.` : `WebRTC ${connectionState}; video packets sent ${mediaStats.outboundVideoPackets}. Signaling does not confirm media.`} Relevant browser events are reviewed by the recruiter.</p>{faceDetectionError&&<p className="muted">{faceDetectionError}</p>}{audioMonitoringError&&<p className="muted">{audioMonitoringError}</p>}</section></aside></div>}
  </main>;
}
