import { useEffect, useState } from 'react';
import { mediaDebug, mediaDebugError } from '../utils/mediaDiagnostics';

function cameraFailureMessage(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') return 'Camera permission was denied. Allow camera access in browser settings, then retry.';
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') return 'No camera was found. Connect or enable a camera and retry.';
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') return 'The camera is busy or could not be opened. Close other camera apps and retry.';
  if (error?.name === 'SecurityError' || error?.name === 'TypeError') return 'Camera access requires localhost or a trusted HTTPS page in a supported browser.';
  return 'Camera access failed. Check browser permissions and device availability, then retry.';
}

export function useCamera(enabled = true, retryKey = 0) {
  const [stream, setStream] = useState(null);
  const [status, setStatus] = useState('idle');
  const [microphoneStatus, setMicrophoneStatus] = useState('not-requested');
  const [streamRevision, setStreamRevision] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let mediaStream = null;
    let audioStream = null;
    if (!enabled) {
      setStream(null);
      setStatus('idle');
      setMicrophoneStatus('not-requested');
      setError('');
      return undefined;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      setError('This browser does not support camera and microphone access. Use localhost or a recent HTTPS browser.');
      return undefined;
    }

    setStatus('requesting-camera');
    setMicrophoneStatus('requesting');
    setError('');
    mediaDebug('requesting camera permission', { video: true, microphoneRequestedSeparately: true });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } }, audio: false })
      .then(async videoOnlyStream => {
        if (!active) {
          videoOnlyStream.getTracks().forEach(track => track.stop());
          return;
        }
        mediaStream = new MediaStream(videoOnlyStream.getVideoTracks());
        const videoTracks = mediaStream.getVideoTracks();
        videoTracks.forEach(track => track.addEventListener('ended', () => {
          if (!active) return;
          setStatus('ended');
          setError('The camera video track ended. Re-enable camera access to continue.');
          mediaDebug('camera video track ended', { readyState: track.readyState });
        }, { once: true }));
        videoTracks.forEach(track => {
          track.addEventListener('mute', () => {
            if (!active) return;
            setStatus('muted');
            setError('The camera track is temporarily unavailable. Face absence will not be reported until video resumes.');
            mediaDebug('camera video track muted by browser/device', { readyState: track.readyState, enabled: track.enabled });
          });
          track.addEventListener('unmute', () => {
            if (!active || track.readyState !== 'live') return;
            setStatus('ready');
            setError('');
            mediaDebug('camera video track resumed', { readyState: track.readyState, enabled: track.enabled });
          });
        });
        setStream(mediaStream);
        setStatus(videoTracks.some(track => track.readyState === 'live') ? 'ready' : 'ended');
        mediaDebug('camera stream acquired', { videoTracks: videoTracks.map(track => ({ kind: track.kind, readyState: track.readyState, enabled: track.enabled })) });

        try {
          audioStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          if (!active) {
            audioStream.getTracks().forEach(track => track.stop());
            return;
          }
          const audioTracks = audioStream.getAudioTracks();
          audioTracks.forEach(track => mediaStream.addTrack(track));
          setMicrophoneStatus(audioTracks.some(track => track.readyState === 'live') ? 'ready' : 'unavailable');
          setStreamRevision(value => value + 1);
          mediaDebug('microphone stream acquired', { audioTracks: audioTracks.map(track => ({ kind: track.kind, readyState: track.readyState, enabled: track.enabled })) });
          audioTracks.forEach(track => track.addEventListener('ended', () => {
            if (!active) return;
            setMicrophoneStatus('unavailable');
            setError('The microphone track ended. Video remains available; reconnect or allow microphone access for audio.');
            mediaDebug('microphone track ended', { readyState: track.readyState });
          }, { once: true }));
        } catch (microphoneError) {
          if (!active) return;
          setMicrophoneStatus('unavailable');
          const message = microphoneError?.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Video continues; recruiter audio and local speech input are unavailable.'
            : 'Microphone is unavailable. Video continues; recruiter audio and local speech input are unavailable.';
          setError(message);
          mediaDebugError('microphone permission or acquisition failed', microphoneError);
        }
      })
      .catch(cameraError => {
        if (!active) return;
        setStatus(cameraError?.name === 'NotAllowedError' ? 'permission-denied' : 'error');
        setMicrophoneStatus('not-requested');
        setError(cameraFailureMessage(cameraError));
        mediaDebugError('camera permission or acquisition failed', cameraError);
      });

    return () => {
      active = false;
      mediaDebug('stopping local media tracks', {
        trackStates: mediaStream?.getTracks().map(track => ({ kind: track.kind, readyState: track.readyState })) || [],
      });
      const tracks = new Set([...(mediaStream?.getTracks() || []), ...(audioStream?.getTracks() || [])]);
      tracks.forEach(track => track.stop());
    };
  }, [enabled, retryKey]);

  return { stream, status, microphoneStatus, streamRevision, error };
}
