export const LOCAL_SPEECH_MODEL = {
  id: 'onnx-community/whisper-base.en',
  cacheName: 'interviewshield-transformers-cache-whisper-base-en-v1',
  preparedKey: 'interviewshield-whisper-base-en-prepared-v1',
  dtype: 'q4',
};

export const LOCAL_SPEECH_SAMPLE_RATE = 16000;

export function getLocalSpeechModelCapabilityMessage() {
  if (typeof caches === 'undefined' || typeof caches.open !== 'function') {
    return 'This browser does not support the Cache API required for local Whisper model caching. No audio will be uploaded. Typed answers remain available; use a supported browser for local speech-to-text.';
  }
  if (typeof fetch !== 'function' || typeof Response !== 'function') {
    return 'This browser is missing the local model fetch APIs required for local Whisper transcription. No audio will be uploaded. Typed answers remain available.';
  }
  return '';
}
