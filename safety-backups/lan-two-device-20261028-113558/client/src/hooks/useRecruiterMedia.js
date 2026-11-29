import { useCallback, useEffect, useRef, useState } from 'react';

export function useRecruiterMedia(active) {
  const [stream, setStream] = useState(null);
  const [revision, setRevision] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const [microphoneOn, setMicrophoneOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const streamRef = useRef(null);
  streamRef.current = stream;

  const toggle = useCallback(async kind => {
    const isVideo = kind === 'video';
    const enabled = isVideo ? cameraOn : microphoneOn;
    setError('');
    if (enabled) {
      const old = streamRef.current;
      old?.getTracks().filter(track => track.kind === kind).forEach(track => { old.removeTrack(track); track.stop(); });
      setStream(old && old.getTracks().length ? new MediaStream(old.getTracks()) : null);
      if (isVideo) setCameraOn(false); else setMicrophoneOn(false);
      setRevision(value => value + 1);
      return;
    }
    if (!active) return;
    if (!navigator.mediaDevices?.getUserMedia) { setError('Camera and microphone access is not supported in this browser. Use a trusted HTTPS page.'); return; }
    setBusy(true);
    try {
      const captured = await navigator.mediaDevices.getUserMedia({ video: isVideo ? { facingMode: 'user' } : false, audio: isVideo ? false : true });
      const tracks = captured.getTracks();
      const combined = new MediaStream([...(streamRef.current?.getTracks() || []), ...tracks]);
      setStream(combined);
      if (isVideo) setCameraOn(true); else setMicrophoneOn(true);
      setRevision(value => value + 1);
    } catch (cause) {
      const device = isVideo ? 'camera' : 'microphone';
      setError(cause?.name === 'NotAllowedError' ? `Permission to use the ${device} was denied. Allow access in browser settings and retry.`
        : cause?.name === 'NotFoundError' ? `No ${device} was found. Connect or enable one and retry.`
          : cause?.name === 'NotReadableError' ? `The ${device} is busy or could not be opened. Close other apps using it and retry.`
            : `Could not start the ${device}. Check device permissions and availability, then retry.`);
    } finally { setBusy(false); }
  }, [active, cameraOn, microphoneOn]);

  useEffect(() => () => streamRef.current?.getTracks().forEach(track => track.stop()), []);
  useEffect(() => { if (!active) { streamRef.current?.getTracks().forEach(track => track.stop()); setStream(null); setCameraOn(false); setMicrophoneOn(false); } }, [active]);
  return { stream, revision, cameraOn, microphoneOn, busy, error, toggle };
}
