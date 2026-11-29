import { env, pipeline } from '@huggingface/transformers';
import { getLocalSpeechModelCapabilityMessage, LOCAL_SPEECH_MODEL, LOCAL_SPEECH_SAMPLE_RATE } from '../config/localSpeechModel';

// Keep model selection here so the smaller whisper-tiny.en can be restored by
// changing this one model id and the matching cache version.
const REMOTE_MODEL_PREFIX = 'https://huggingface.co/';

// The model is intentionally loaded from the explicit setup request and browser cache.
// Do not probe /models/... because Vite's SPA fallback can return index.html as HTTP 200.
env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;

let transcriber = null;
let loadingPromise = null;
let transcriptionQueue = Promise.resolve();
let modelCachePromise;

function getModelCache() {
  if (typeof caches === 'undefined') throw new Error('This browser does not provide the Cache API required for offline model reuse.');
  modelCachePromise ||= caches.open(LOCAL_SPEECH_MODEL.cacheName);
  return modelCachePromise;
}

env.customCache = {
  async match(request) {
    if (typeof request !== 'string' || !request.startsWith(REMOTE_MODEL_PREFIX)) return undefined;
    const response = await (await getModelCache()).match(request);
    const contentType = response?.headers.get('content-type') || '';
    if (response && contentType.includes('text/html')) throw new Error(`Cached model URL returned HTML: ${request}`);
    return response;
  },
  async put(request, response) {
    if (typeof request !== 'string' || !request.startsWith(REMOTE_MODEL_PREFIX)) return;
    await (await getModelCache()).put(request, response);
  },
};

function reportProgress(data) {
  const progress = Number.isFinite(data.progress) ? Math.min(99, Math.max(0, data.progress)) : null;
  self.postMessage({ type: 'progress', file: data.file, progress });
}

function friendlyLoadError(error) {
  const message = String(error?.message || error || '');
  if (message.startsWith('This browser ')) return message;
  if (message.toLowerCase().includes('failed to fetch') || message.toLowerCase().includes('networkerror') || error?.name === 'TypeError') {
    return 'The local Whisper model could not be downloaded. Connect to the internet, allow Hugging Face model downloads, then select Prepare local model again. Typed answers remain available.';
  }
  if (message.includes("Unexpected token '<'") || message.includes('<!doctype')) {
    return 'The local speech model returned HTML instead of JSON. Prepare the model again while online so its browser cache can be rebuilt.';
  }
  return `Local speech model initialization failed: ${message || 'unknown model error'}`;
}

async function loadModel(allowRemoteModels) {
  if (transcriber) {
    self.postMessage({ type: 'ready' });
    return;
  }
  if (loadingPromise) return loadingPromise;

  const capabilityMessage = getLocalSpeechModelCapabilityMessage();
  if (capabilityMessage) throw new Error(capabilityMessage);
  await getModelCache();
  env.allowRemoteModels = Boolean(allowRemoteModels);
  loadingPromise = pipeline('automatic-speech-recognition', LOCAL_SPEECH_MODEL.id, {
    device: 'wasm',
    dtype: LOCAL_SPEECH_MODEL.dtype,
    progress_callback: reportProgress,
  }).then((loaded) => {
    transcriber = loaded;
    env.allowRemoteModels = false;
    self.postMessage({ type: 'ready' });
  }).catch((error) => {
    loadingPromise = null;
    env.allowRemoteModels = false;
    throw error;
  });
  return loadingPromise;
}

async function transcribe(audio, id, sampleRate) {
  if (!transcriber) throw new Error('The local speech model is not ready.');
  if (!(audio instanceof Float32Array) || audio.length === 0) {
    throw new Error('No microphone audio samples were captured. Check microphone permissions and try again.');
  }
  if (sampleRate !== LOCAL_SPEECH_SAMPLE_RATE) {
    throw new Error(`Audio sample rate was ${sampleRate || 'unknown'} Hz; expected ${LOCAL_SPEECH_SAMPLE_RATE} Hz.`);
  }
  const durationSeconds = audio.length / sampleRate;
  self.postMessage({ type: 'transcribing', id, sampleCount: audio.length, sampleRate, durationSeconds });
  const result = await transcriber(audio, {
    return_timestamps: false,
    chunk_length_s: 30,
    stride_length_s: 5,
  });
  self.postMessage({ type: 'transcript', id, text: result.text?.trim() || '', durationSeconds });
}

self.onmessage = (event) => {
  const { type } = event.data || {};
  if (type === 'load') {
    void loadModel(event.data.allowRemoteModels).catch((error) => self.postMessage({ type: 'error', message: friendlyLoadError(error) }));
  }
  if (type === 'transcribe') {
    const audio = new Float32Array(event.data.audio);
    transcriptionQueue = transcriptionQueue
      .then(() => transcribe(audio, event.data.id, event.data.sampleRate))
      .catch((error) => self.postMessage({
        type: 'error',
        id: event.data.id,
        sampleCount: audio.length,
        sampleRate: event.data.sampleRate,
        message: error.message || 'Audio could not be transcribed locally.',
      }));
  }
};
