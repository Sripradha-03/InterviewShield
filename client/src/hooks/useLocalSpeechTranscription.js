import { useCallback, useEffect, useRef, useState } from 'react';
import { getLocalSpeechModelCapabilityMessage, LOCAL_SPEECH_MODEL, LOCAL_SPEECH_SAMPLE_RATE } from '../config/localSpeechModel';

const CAPTURE_CHUNK_SECONDS = 10;
const MIN_CHUNK_SECONDS = 0.75;
const MIN_AUDIO_RMS = 0.01;

function createWorker() {
  return new Worker(new URL('../workers/speechTranscriber.worker.js', import.meta.url), { type: 'module' });
}

function getPageCapabilityMessage() {
  if (typeof Worker === 'undefined') return 'This browser does not support module workers required for local Whisper transcription. No audio will be uploaded. Typed answers remain available.';
  return getLocalSpeechModelCapabilityMessage();
}

export function useLocalSpeechTranscription({ stream, onText }) {
  const workerRef = useRef(null);
  const captureRef = useRef(null);
  const recordingRef = useRef(false);
  const nextChunkId = useRef(1);
  const pendingChunks = useRef(0);
  const onTextRef = useRef(onText);
  const [modelStatus, setModelStatus] = useState('not-ready');
  const [modelProgress, setModelProgress] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { onTextRef.current = onText; }, [onText]);

  useEffect(() => {
    const capabilityMessage = getPageCapabilityMessage();
    if (capabilityMessage) {
      setModelStatus('error');
      setError(capabilityMessage);
      return undefined;
    }
    let worker;
    try { worker = createWorker(); }
    catch (workerError) {
      setModelStatus('error');
      setError(workerError?.message ? `Local speech worker could not start: ${workerError.message}. Typed answers remain available.` : 'Local speech worker could not start. Check browser worker support; typed answers remain available.');
      return undefined;
    }
    workerRef.current = worker;
    worker.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === 'progress') {
        setModelStatus('loading');
        if (message.progress !== null) setModelProgress(Math.min(99, message.progress));
      }
      if (message.type === 'ready') {
        setModelStatus('ready');
        setModelProgress(100);
        setError('');
        try { localStorage.setItem(LOCAL_SPEECH_MODEL.preparedKey, 'ready'); } catch { /* cache readiness still applies for this session */ }
      }
      if (message.type === 'transcribing') {
        setIsTranscribing(true);
        if (import.meta.env.DEV) {
          console.info('[speech-transcription] inference started', {
            sampleCount: message.sampleCount,
            sampleRate: message.sampleRate,
            durationSeconds: message.durationSeconds,
          });
        }
      }
      if (message.type === 'transcript') {
        pendingChunks.current = Math.max(0, pendingChunks.current - 1);
        if (message.text) onTextRef.current(message.text);
        if (import.meta.env.DEV) {
          console.info('[speech-transcription] inference finished', {
            durationSeconds: message.durationSeconds,
            hasText: Boolean(message.text),
          });
        }
        if (!pendingChunks.current) setIsTranscribing(false);
      }
      if (message.type === 'error') {
        pendingChunks.current = 0;
        setIsTranscribing(false);
        if (!recordingRef.current) setModelStatus('error');
        try { localStorage.removeItem(LOCAL_SPEECH_MODEL.preparedKey); } catch { /* storage is optional */ }
        setError(message.message || 'Local speech processing failed. Your existing text is preserved.');
      }
    };
    worker.onerror = (event) => {
      pendingChunks.current = 0;
      setIsTranscribing(false);
      setModelStatus('error');
      try { localStorage.removeItem(LOCAL_SPEECH_MODEL.preparedKey); } catch { /* storage is optional */ }
      if (import.meta.env.DEV) console.warn('[speech-transcription] worker failed', { message: event.message || 'unknown worker failure' });
      setError(event.message ? `Local speech worker error: ${event.message}` : 'Local speech processing is unavailable. Your existing text is preserved.');
    };
    return () => {
      stopRecording();
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const prepareModel = useCallback(() => {
    if (modelStatus === 'loading' || modelStatus === 'ready') return;
    const capabilityMessage = getPageCapabilityMessage();
    if (capabilityMessage) {
      setModelStatus('error');
      setError(capabilityMessage);
      return;
    }
    setError('');
    setModelProgress(0);
    setModelStatus('loading');
    let allowRemoteModels = true;
    try { allowRemoteModels = localStorage.getItem(LOCAL_SPEECH_MODEL.preparedKey) !== 'ready'; } catch { /* first setup remains allowed */ }
    try {
      if (!workerRef.current) throw new Error('The local speech worker could not be started. Reload the page and check browser worker support.');
      workerRef.current.postMessage({ type: 'load', allowRemoteModels });
    } catch (loadError) {
      setModelStatus('error');
      setError(loadError.message || 'The local speech model could not be started. Typed answers remain available.');
    }
  }, [modelStatus]);

  const sendChunk = useCallback((samples, sampleRate, force = false) => {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !samples.length || (!force && samples.length < sampleRate * MIN_CHUNK_SECONDS)) return;
    const source = samples instanceof Float32Array ? samples : Float32Array.from(samples);
    let energy = 0;
    let invalidSamples = 0;
    for (let index = 0; index < source.length; index += 1) {
      const sample = source[index];
      if (!Number.isFinite(sample)) {
        source[index] = 0;
        invalidSamples += 1;
        continue;
      }
      const boundedSample = Math.max(-1, Math.min(1, sample));
      source[index] = boundedSample;
      energy += boundedSample * boundedSample;
    }
    const rms = Math.sqrt(energy / source.length);
    if (rms < MIN_AUDIO_RMS) return;
    const ratio = LOCAL_SPEECH_SAMPLE_RATE / sampleRate;
    const audio = ratio === 1 ? source : new Float32Array(Math.round(source.length * ratio));
    if (ratio !== 1) {
      for (let index = 0; index < audio.length; index++) {
        const position = index / ratio;
        const left = Math.floor(position);
        const right = Math.min(left + 1, source.length - 1);
        const weight = position - left;
        audio[index] = source[left] * (1 - weight) + source[right] * weight;
      }
    }
    pendingChunks.current += 1;
    setIsTranscribing(true);
    const id = nextChunkId.current++;
    if (import.meta.env.DEV) {
      console.info('[speech-transcription] audio captured', {
        sampleCount: audio.length,
        sampleRate: LOCAL_SPEECH_SAMPLE_RATE,
        durationSeconds: audio.length / LOCAL_SPEECH_SAMPLE_RATE,
        invalidSamples,
      });
    }
    workerRef.current?.postMessage({
      type: 'transcribe',
      id,
      sampleRate: LOCAL_SPEECH_SAMPLE_RATE,
      audio: audio.buffer,
    }, [audio.buffer]);
  }, []);

  const stopRecording = useCallback(() => {
    const capture = captureRef.current;
    if (!capture) return;
    captureRef.current = null;
    recordingRef.current = false;
    capture.track?.removeEventListener('ended', capture.onTrackEnded);
    capture.processor.disconnect();
    capture.source.disconnect();
    capture.sink.disconnect();
    const remaining = capture.buffers;
    const remainingLength = capture.length;
    const combined = new Float32Array(remainingLength);
    let offset = 0;
    remaining.forEach((buffer) => { combined.set(buffer, offset); offset += buffer.length; });
    sendChunk(combined, capture.sampleRate, true);
    void capture.context.close();
    setIsRecording(false);
  }, [sendChunk]);

  const startRecording = useCallback(async () => {
    if (modelStatus !== 'ready' || captureRef.current) return;
    const track = stream?.getAudioTracks()[0];
    if (!track || track.readyState !== 'live') {
      setError('Microphone access is unavailable. Allow microphone access and try again.');
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      setError('This browser does not support local speech capture.');
      return;
    }
    try {
      const context = new AudioContextClass();
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const sink = context.createGain();
      sink.gain.value = 0;
      source.connect(processor);
      processor.connect(sink);
      sink.connect(context.destination);
      const capture = { context, source, processor, sink, track, sampleRate: context.sampleRate, buffers: [], length: 0 };
      capture.onTrackEnded = () => {
        if (captureRef.current !== capture) return;
        setError('Microphone access ended. Your existing transcript is preserved.');
        stopRecording();
      };
      track.addEventListener('ended', capture.onTrackEnded);
      processor.onaudioprocess = (event) => {
        if (captureRef.current !== capture) return;
        const input = event.inputBuffer.getChannelData(0);
        capture.buffers.push(new Float32Array(input));
        capture.length += input.length;
        if (capture.length >= capture.sampleRate * CAPTURE_CHUNK_SECONDS) {
          const combined = new Float32Array(capture.length);
          let offset = 0;
          capture.buffers.forEach((buffer) => { combined.set(buffer, offset); offset += buffer.length; });
          capture.buffers = [];
          capture.length = 0;
          sendChunk(combined, capture.sampleRate);
        }
      };
      captureRef.current = capture;
      recordingRef.current = true;
      setError('');
      setIsRecording(true);
    } catch (captureError) {
      if (import.meta.env.DEV) console.warn('[speech-transcription] capture could not start', { name: captureError?.name || 'Error', message: captureError?.message || 'unknown error' });
      setError('Local speech capture could not start. Your existing text is preserved.');
    }
  }, [modelStatus, sendChunk, stream]);

  const status = modelStatus === 'loading' ? 'loading' : isRecording ? 'recording' : isTranscribing ? 'transcribing' : modelStatus;
  return { status, modelProgress, error, prepareModel, startRecording, stopRecording, isRecording, isTranscribing };
}
