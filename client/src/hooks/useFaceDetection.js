import { useEffect, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';

const CHECK_INTERVAL_MS = 750;
const ABSENCE_THRESHOLD_MS = 3000;
const MULTIPLE_FACE_CONFIRMATION_CHECKS = 2;
const ALERT_COOLDOWN_MS = 10000;

const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = '/models/blaze_face_short_range.tflite';

function devLog(...args) {
  if (import.meta.env.DEV) console.info('[face-detection]', ...args);
}

export function useFaceDetection({ videoRef, stream, enabled, onEvent }) {
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled || !stream) return undefined;

    let active = true;
    let detector;
    let timer;
    let absenceStartedAt = null;
    let absenceEpisodeId = null;
    let lastAbsenceAlertAt = 0;
    let multipleFaceChecks = 0;
    let lastMultipleFaceAlertAt = 0;

    const emitDetectionEvent = (eventType, details) => {
      onEvent(eventType, details);
      devLog('emitted', eventType, details);
    };

    const inspectFrame = () => {
      const video = videoRef.current;
      const liveVideo = stream.getVideoTracks().some(track => track.readyState === 'live' && track.enabled && !track.muted);
      if (!liveVideo || !video || video.readyState < 2 || !video.videoWidth) {
        absenceStartedAt = null;
        absenceEpisodeId = null;
        return;
      }
      if (!active || !detector) return;

      try {
        const result = detector.detectForVideo(video, performance.now());
        const faceCount = result.detections?.length || 0;
        const now = Date.now();

        if (faceCount === 0) {
          if (absenceStartedAt === null) {
            absenceStartedAt = now;
            absenceEpisodeId = `${now}-${Math.random().toString(36).slice(2, 10)}`;
          }
          if (now - absenceStartedAt >= ABSENCE_THRESHOLD_MS && now - lastAbsenceAlertAt >= ALERT_COOLDOWN_MS) {
            emitDetectionEvent('face_absent', { message: 'No face detected in the candidate camera frame.', durationMs: now - absenceStartedAt, episodeId: absenceEpisodeId });
            lastAbsenceAlertAt = now;
          }
        } else {
          absenceStartedAt = null;
          absenceEpisodeId = null;
        }

        if (faceCount > 1) {
          multipleFaceChecks += 1;
          if (multipleFaceChecks >= MULTIPLE_FACE_CONFIRMATION_CHECKS && now - lastMultipleFaceAlertAt >= ALERT_COOLDOWN_MS) {
            emitDetectionEvent('multiple_faces', { message: 'More than one face detected in the candidate camera frame.', faceCount });
            lastMultipleFaceAlertAt = now;
          }
        } else {
          multipleFaceChecks = 0;
        }
      } catch (detectionError) {
        absenceStartedAt = null;
        absenceEpisodeId = null;
        devLog('frame inspection failed; absence timer reset', detectionError);
      }
    };

    const start = async () => {
      try {
        devLog('loading local face detector model');
        const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
        detector = await FaceDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_PATH },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.5,
        });
        if (!active) {
          detector.close();
          return;
        }
        setError('');
        devLog('face detector ready');
        timer = window.setInterval(inspectFrame, CHECK_INTERVAL_MS);
      } catch (loadError) {
        console.error('[face-detection] model could not be loaded', loadError);
        if (active) setError('Face detection is unavailable. Camera monitoring is still active.');
      }
    };

    void start();
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
      if (detector) detector.close();
    };
  }, [enabled, onEvent, stream, videoRef]);

  return { error };
}
