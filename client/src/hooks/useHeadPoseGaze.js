import { useEffect, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { classifyFaceLandmarks } from '../utils/headPoseGaze';

const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = import.meta.env.VITE_FACE_LANDMARKER_MODEL || '/models/face_landmarker.task';
const CHECK_INTERVAL_MS = 500;

export function useHeadPoseGaze({ videoRef, enabled }) {
  const [state, setState] = useState({ status: 'Unavailable', headPose: 'Unavailable', gaze: 'Unavailable', error: '' });
  useEffect(() => {
    if (!enabled || !videoRef?.current) {
      setState({ status: 'Unavailable', headPose: 'Unavailable', gaze: 'Unavailable', error: enabled ? 'Candidate video is not ready.' : '' });
      return undefined;
    }
    let active = true;
    let timer;
    let landmarker;
    let pending = null;
    let pendingCount = 0;
    const requiredStableFrames = 2;
    setState({ status: 'Loading', headPose: 'Unavailable', gaze: 'Unavailable', error: '' });
    const inspect = () => {
      const video = videoRef.current;
      if (!active || !landmarker || !video || video.readyState < 2 || !video.videoWidth) return;
      try {
        const result = landmarker.detectForVideo(video, performance.now());
        const hasOneFace = result.faceLandmarks?.length === 1;
        const classified = hasOneFace ? classifyFaceLandmarks(result.faceLandmarks[0]) : { headPose: 'Unavailable', gaze: 'Unavailable' };
        if (!hasOneFace || classified.headPose === 'Unavailable' || classified.gaze === 'Unavailable') {
          pending = null;
          pendingCount = 0;
          setState(old => ({ ...old, status: 'Ready', ...classified, error: result.faceLandmarks?.length > 1 ? 'Multiple faces or an ambiguous frame.' : '' }));
          return;
        }
        const nextKey = `${classified.headPose}:${classified.gaze}`;
        if (pending === nextKey) pendingCount += 1;
        else { pending = nextKey; pendingCount = 1; }
        if (pendingCount >= requiredStableFrames) setState(old => ({ ...old, status: 'Ready', ...classified, error: '' }));
      } catch (error) {
        if (active) setState(old => ({ ...old, status: 'Unavailable', headPose: 'Unavailable', gaze: 'Unavailable', error: 'Landmark processing is unavailable.' }));
      }
    };
    (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
        landmarker = await FaceLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: MODEL_PATH }, runningMode: 'VIDEO', numFaces: 2, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
        if (!active) { landmarker.close(); return; }
        setState(old => ({ ...old, status: 'Ready', error: '' }));
        timer = window.setInterval(inspect, CHECK_INTERVAL_MS);
      } catch (error) {
        if (active) setState({ status: 'Unavailable', headPose: 'Unavailable', gaze: 'Unavailable', error: `Face-landmark model unavailable at ${MODEL_PATH}. These indicators are not used for risk scoring.` });
      }
    })();
    return () => { active = false; if (timer) window.clearInterval(timer); if (landmarker) landmarker.close(); };
  }, [enabled, videoRef]);
  return state;
}
