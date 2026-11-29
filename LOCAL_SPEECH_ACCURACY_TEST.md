# Local speech accuracy comparison

This procedure compares `onnx-community/whisper-tiny.en` and
`onnx-community/whisper-base.en` on the same locally recorded English sample.
Do not commit the recording.

1. Write a 20–30 second reference transcript before recording. Use ordinary interview speech with a few numbers or technical terms.
2. Record one WAV sample locally using the browser's candidate microphone capture, Windows Sound Recorder, or Audacity. Keep the file on the device and do not upload it.
3. In `client/src/workers/speechTranscriber.worker.js`, run the sample with the current `whisper-base.en` model. Record the editable transcript and the browser console's sample count, sample rate, and duration diagnostics.
4. To compare `tiny.en`, change `id` and the cache/prepared-key values in `client/src/config/localSpeechModel.js` to `onnx-community/whisper-tiny.en` and distinct tiny names. Prepare the model again, then run the identical sample.
5. Normalize both hypotheses and the reference to lowercase, remove punctuation, and collapse whitespace. Count substitutions, deletions, and insertions using the standard minimum-edit-distance alignment.

For a repeatable calculation, run this from `client/`:

```powershell
node scripts/calculate-wer.mjs "reference transcript here" "model transcript here"
```

WER is:

```text
WER = (substitutions + deletions + insertions) / reference word count
```

Compare the two WER values, total transcription time, and whether the browser remains responsive. A lower WER on one sample is not a general accuracy guarantee. Repeat with several samples and quiet/noisy conditions before choosing the larger model for all candidates.

Expected diagnostics for valid input include a 16,000 Hz sample rate, a non-zero sample count, and a duration matching the recording. The analyzer never logs raw audio or transcript text.
