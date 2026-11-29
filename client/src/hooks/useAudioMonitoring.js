import { useEffect, useState } from 'react';

const SAMPLE_INTERVAL_MS = 250;
const QUIET_PAUSE_MS = 2500;
const SUSTAINED_ACTIVITY_MS = 1500;
const RECOVERY_QUIET_MS = 1200;
const ALERT_COOLDOWN_MS = 15000;
const MIN_ACTIVITY_RMS = 0.035;

function devLog(...args) {
  if (import.meta.env.DEV) console.info('[audio-monitoring]', ...args);
}

export function useAudioMonitoring({ stream, enabled, onEvent }) {
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled || !stream) return undefined;

    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack || audioTrack.readyState !== 'live') {
      setError('Audio monitoring is unavailable because no live microphone track was found.');
      return undefined;
    }

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      setError('Audio monitoring is unavailable in this browser.');
      return undefined;
    }

    let active = true;
    let timer;
    let audioContext;
    let source;
    let analyser;
    let quietStartedAt = null;
    let speechStartedAt = null;
    let pauseReady = false;
    let episodeAlerted = false;
    let lastAlertAt = 0;
    let noiseFloor = 0.01;

    const inspectAudio = () => {
      if (!active || !analyser || audioTrack.readyState !== 'live') return;
      try {
        const samples = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, sample) => {
          const normalized = (sample - 128) / 128;
          return sum + normalized * normalized;
        }, 0) / samples.length);
        const now = Date.now();
        const activityThreshold = Math.max(MIN_ACTIVITY_RMS, noiseFloor * 2.5);
        const speechLikeActivity = rms >= activityThreshold;

        if (!speechLikeActivity) {
          noiseFloor = noiseFloor * 0.9 + rms * 0.1;
          if (quietStartedAt === null) quietStartedAt = now;
          if (now - quietStartedAt >= QUIET_PAUSE_MS && !episodeAlerted) pauseReady = true;
          speechStartedAt = null;
          if (episodeAlerted && now - quietStartedAt >= RECOVERY_QUIET_MS) {
            episodeAlerted = false;
            pauseReady = false;
            devLog('audio activity condition cleared');
          }
          return;
        }

        if (speechStartedAt === null) speechStartedAt = now;
        if (pauseReady && !episodeAlerted && now - speechStartedAt >= SUSTAINED_ACTIVITY_MS && now - lastAlertAt >= ALERT_COOLDOWN_MS) {
          onEvent('possible_background_speech', {
            confidence: 'low',
            activityDurationMs: now - speechStartedAt,
            pauseDurationMs: quietStartedAt ? now - quietStartedAt : QUIET_PAUSE_MS,
            message: 'Sustained audio activity began after a quiet pause; this does not identify the speaker.',
          });
          lastAlertAt = now;
          episodeAlerted = true;
          devLog('emitted possible_background_speech', { rms, activityThreshold });
        }
        quietStartedAt = null;
        pauseReady = false;
      } catch (analysisError) {
        console.warn('[audio-monitoring] analysis failed', analysisError);
      }
    };

    const start = async () => {
      try {
        audioContext = new AudioContextClass();
        source = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.8;
        source.connect(analyser);
        await audioContext.resume();
        if (!active) return;
        setError('');
        devLog('local audio activity monitor ready');
        timer = window.setInterval(inspectAudio, SAMPLE_INTERVAL_MS);
      } catch (startError) {
        console.error('[audio-monitoring] could not start local analysis', startError);
        if (active) setError('Audio monitoring is unavailable. Webcam and interview monitoring are still active.');
      }
    };

    void start();
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
      source?.disconnect();
      analyser?.disconnect();
      if (audioContext && audioContext.state !== 'closed') void audioContext.close();
    };
  }, [enabled, onEvent, stream]);

  return { error };
}
