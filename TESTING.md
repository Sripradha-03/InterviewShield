# InterviewShield regression testing

Phase 1 uses Node's built-in `node:test` runner. No test dependency, database, migration, seed, or environment change is required.

## Automated commands

From PowerShell:

```powershell
cd "C:\Users\sripridha\Documents\final project\interviewshield\client"
npm.cmd test
npm.cmd run build

cd ..\server
npm.cmd test
node --check src/server.js
node --check src/routes/interviews.js
node --check src/routes/questions.js
node --check src/sockets/index.js
node --check src/services/eventService.js
```

The server route tests invoke the existing Express router directly and replace only the imported MySQL pool methods with in-memory fakes. They run with test concurrency set to 1 because the fake pool is process-global. They do not connect to MySQL or mutate the schema.

## Automated coverage

- Client question-selection toggling, duplicate prevention, subject clearing, filtering, and reorder behavior.
- Client historical/live monitoring event merge, newest-first ordering, and duplicate delivery handling.
- Monitoring event allow-list and severity mapping.
- Monitoring same-session same-event-type three-second cooldown.
- Candidate session ownership for answer submission.
- Recruiter ownership for answer retrieval.
- Answer resubmission updating the existing in-memory answer record.
- Cross-session question rejection.
- Recruiter-selected question order becoming `question_order` 1, 2, 3 during session creation.
- Deterministic risk score behavior for empty, weak, correlated, context-dependent,
  persistent multiple-face, duplicate, malformed, ordered, bounded, and isolated
  event fixtures.
- Shortcut monitoring detection for Control/Command+C, V, and P, repeated-key
  suppression, browser-event duplicate suppression, server allow-listing, and
  persistence through the existing event service.
- Answer-assistance review behavior for clean answers, close question-matched
  paste evidence, incident merging, stale/future evidence, session/question
  isolation, malformed events, and insufficient-evidence states.

## Risk-scoring policy

The weights, caps, priority thresholds, correlation rule, limitations, and result
fields are documented in `RISK_SCORING_POLICY.md`. The implementation is shared by
the server service and recruiter dashboard through `shared/riskScoring.js`.

## Manual browser/device verification still required

The automated tests do not replace live checks for:

1. Camera/microphone permissions and failure messages.
2. Candidate-to-recruiter WebRTC video over trusted HTTPS/LAN.
3. Real MediaPipe face-absence and multiple-face detection.
4. Browser tab, focus, fullscreen, and large-paste event generation.
5. Local Whisper model preparation, cached reload, transcription quality, and typed fallback.
6. Recruiter monitoring counters when switching between two real sessions.
7. Empty, loading, and failed API states in a real browser.
8. Candidate answer saving and recruiter polling against a real MySQL instance.
9. Browser-specific copy, paste, and print behavior, including context-menu or
   browser-menu actions that may not fire the same keyboard events.

Do not treat an automated mocked-pool result as confirmation of live MySQL or phone/WebRTC behavior.

## Identity and camera indicators

- `client/test/headPoseGaze.test.js` covers safe missing-landmark handling and deterministic informational classification.
- `server/test/referencePhoto.test.js` covers supported image signatures, malformed data, and absence of filesystem paths from validation results.
- Identity comparison is not verified by automated tests because no face-verification model is present; the UI reports `Verification unavailable` rather than fabricating a match.
- Real reference-photo upload, MySQL migration, Face Landmarker loading, browser video processing, and physical-device camera/WebRTC behavior require manual validation.
- The official Face Landmarker asset is expected at `client/public/models/face_landmarker.task`; verify the URL, non-zero file size, and browser request status before treating model initialization as complete.
