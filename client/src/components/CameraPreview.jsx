import { forwardRef, useEffect, useRef } from 'react';
import { mediaDebug, mediaDebugError } from '../utils/mediaDiagnostics';

const CameraPreview = forwardRef(function CameraPreview({ stream, muted = false, label = 'Camera preview', onPlaybackError }, forwardedRef) {
  const localRef = useRef(null);
  const ref = forwardedRef || localRef;
  const onPlaybackErrorRef = useRef(onPlaybackError);
  onPlaybackErrorRef.current = onPlaybackError;
  useEffect(() => {
    const video = ref.current;
    if (!video) {
      mediaDebug('video element ref not mounted', { label });
      return undefined;
    }
    let active = true;
    video.muted = muted;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream || null;
    const onLoadedMetadata = () => mediaDebug('video element metadata loaded', { label, hasAttachedStream: video.srcObject === stream, videoWidth: video.videoWidth, videoHeight: video.videoHeight, readyState: video.readyState });
    const onVideoError = () => mediaDebugError('video element reported a media error', video.error || new Error('Unknown media element error'));
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('resize', onLoadedMetadata);
    video.addEventListener('error', onVideoError);
    if (!stream) mediaDebug('video preview has no stream', { label });
    else {
      const tracks = stream.getTracks();
      mediaDebug('stream attached to video element', { label, muted, tracks: tracks.map(track => ({ kind: track.kind, readyState: track.readyState, enabled: track.enabled })) });
      video.play().then(() => mediaDebug('video playback started', { label, muted }))
        .catch(error => {
          mediaDebugError('video playback rejected', error);
          if (active) onPlaybackErrorRef.current?.(error);
        });
    }
    return () => {
      active = false;
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('resize', onLoadedMetadata);
      video.removeEventListener('error', onVideoError);
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [ref, stream, muted, label]);
  return <div className="video-box"><video ref={ref} autoPlay playsInline muted={muted} aria-label={label} /><span>{label}</span></div>;
});

export default CameraPreview;
