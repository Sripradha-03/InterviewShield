# InterviewShield Objective Gap Audit

**Project:** `C:\Users\India\Desktop\interviewshield-local-mvp\interviewshield`  
**Audit type:** Read-only repository audit  
**Audit date:** 2026-10-25  
**Scope:** Source code, configuration templates, database schema/seed files, local model assets, documentation, and declared test/build scripts.

## Executive summary

InterviewShield is a local-first interview MVP with working code paths for:

- Candidate/recruiter authentication and role checks.
- Recruiter-owned interview sessions and approved question selection.
- Candidate invitation tokens with hashed persistence, expiry, and revocation.
- Candidate camera/microphone capture with permission and failure messages.
- One-way candidate-to-recruiter WebRTC preview.
- Local MediaPipe face detection for face absence and multiple-face indicators.
- Browser visibility, focus, fullscreen, and large-paste event reporting.
- Local browser Whisper transcription using `onnx-community/whisper-base.en`.
- Local microphone signal-energy monitoring with a deliberately low-confidence possible-background-speech event.
- Socket.IO event delivery, MySQL event persistence, historical retrieval, and recruiter-side counters.
- Session-scoped answer persistence with update-on-resubmit and recruiter polling.
- HTTPS/LAN configuration templates and documentation.

The repository does **not** implement identity verification against a reference identity, eye gaze, head pose, facial-expression analysis, real multiple-speaker detection/diarization, remote-access detection, AI-generated-answer detection, a risk-score engine, persisted risk scores, a final analytics report, Docker configuration, or automated application tests.

No files were edited except this requested audit report. No dependencies were installed. No migrations, seeds, database writes, or environment changes were run.

## Status definitions used

- **IMPLEMENTED AND VERIFIED:** The repository contains the implementation and there is direct executable/test evidence in this audit or an explicit repeatable verification artifact.
- **IMPLEMENTED BUT NOT VERIFIED:** The implementation is present in source/configuration, but this audit did not execute the live path or a corresponding automated test.
- **PARTIALLY IMPLEMENTED:** Some related behavior exists, but the objective is incomplete, deliberately conservative, or missing a required capability.
- **NOT IMPLEMENTED:** No functional source/model/configuration path was found.
- **BLOCKED BY MISSING DEPENDENCY OR CONFIGURATION:** The intended path is present but cannot operate without a missing dependency/configuration. This status is used only when the missing item is the direct blocker.

Because this was a read-only audit and no live database, browser, phone, or production deployment was exercised, most runtime features are classified as **IMPLEMENTED BUT NOT VERIFIED**, even where the source implementation is clear.

---

# A. Candidate verification

## A1. Face presence detection

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/hooks/useFaceDetection.js`
  - Imports `FaceDetector` and `FilesetResolver` from `@mediapipe/tasks-vision`.
  - Loads local WASM from `/mediapipe/wasm`.
  - Loads local model `/models/blaze_face_short_range.tflite`.
  - Runs `detector.detectForVideo(video, performance.now())` every 750 ms.
  - Counts `result.detections?.length || 0`.
  - Emits `face_absent` after 3 seconds without a detection.
  - Includes `durationMs` in the event details.
  - Uses a 10-second alert cooldown.
- `client/public/models/blaze_face_short_range.tflite`: local BlazeFace model asset exists.
- `client/public/mediapipe/wasm/`: local MediaPipe runtime assets exist.
- `client/src/pages/InterviewRoom.jsx`: enables the hook after the Socket.IO session is ready and passes the existing camera preview video ref.
- `server/src/services/eventService.js`: accepts `face_absent`, assigns medium severity, persists the event.
- `server/src/sockets/index.js`: receives and broadcasts the event.

### Working in code

The face detector is local, uses the candidate webcam stream, and sends a structured event through the existing monitoring path. It is an indicator of absence, not identity proof.

### Missing or unverified

- No live browser/device test was executed during this audit.
- Accuracy under lighting, camera angle, occlusion, and low-end mobile performance is not established.
- No automated detector test exists.

### Dependencies/blockers

The dependency and local model assets are present. Runtime verification requires a browser with camera access and a working session.

### Smallest safe implementation plan

No implementation is required to satisfy the existing face-absence capability. Add a focused browser/manual acceptance test and document supported browser/device limits before changing detector logic.

---

## A2. Multiple-person detection

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/hooks/useFaceDetection.js`
  - Reads the number of detections.
  - Requires two consecutive checks with `faceCount > 1`.
  - Emits `multiple_faces` with `faceCount`.
  - Uses a 10-second alert cooldown.
- `server/src/services/eventService.js`
  - Allows `multiple_faces).
  - Maps it to high severity.
- `client/src/components/AlertFeed.jsx`
  - Labels it “Multiple faces detected.”
- `client/src/pages/RecruiterDashboard.jsx`
  - Displays a separate multiple-faces counter and latest face-count metric.

### Working in code

The existing implementation detects multiple bounding-box results from BlazeFace and reports the observed count in event details.

### Missing or unverified

- No live two-person test was performed in this audit.
- Detection accuracy and false-positive behavior are not measured.
- It does not identify who the people are.

### Dependencies/blockers

MediaPipe assets and dependency are present. Runtime browser/camera access is required.

### Smallest safe implementation plan

Keep the current detector. Add a repeatable manual test with one face, two faces, and temporary occlusion; record browser/device results without changing event semantics.

---

## A3. Identity verification against a reference identity

**Status: NOT IMPLEMENTED**

### Evidence

- No reference-image upload, enrollment, face embedding, face-recognition model, identity-match route, or identity-match result was found.
- `client/src/hooks/useFaceDetection.js` only counts detections; it does not compare facial identity.
- `FACE_DETECTION_IMPLEMENTATION.txt` explicitly states the model is not used for identity recognition.
- Existing `users` records contain name, email, password hash, and role only; there is no reference-face field in `database/schema.sql`.

### Working in code

No identity verification path exists.

### Missing

- Consent and enrollment flow.
- Secure reference-image handling.
- Local or server-side embedding/matching model.
- Match threshold and failure policy.
- Privacy, retention, deletion, and false-match handling.
- Session integration.

### Dependencies/blockers

A suitable privacy-preserving face-recognition capability and product consent decision are missing. Adding this would be a separate high-risk feature, not a small detector tweak.

### Smallest safe implementation plan

First define consent, reference-image retention, false-match handling, and whether matching must remain local. Then add an isolated enrollment/match feature with explicit acceptance tests. Do not reuse BlazeFace as an identity model.

---

## A4. Camera permission and camera failure handling

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/hooks/useCamera.js`
  - Checks `navigator.mediaDevices?.getUserMedia`.
  - Requests `video: { facingMode: { ideal: 'user' } }, audio: true`.
  - Reports unsupported-browser, permission-denied, and unavailable/HTTPS messages.
  - Stops tracks on cleanup.
- `client/src/pages/InterviewRoom.jsx`
  - Displays camera errors and explains that the camera is needed for the demo.
- `README.md`
  - Documents HTTPS, Android CA trust, Windows Firewall, and phone testing.

### Working in code

The candidate requests the front-facing camera by default and receives an explicit failure message. Camera tracks are reused by WebRTC and monitoring.

### Missing or unverified

- No actual Android permission-denial, reload, device-switch, or HTTPS test was run during this audit.
- No camera-switch control was found.
- Browser-specific camera behavior is not automated.

### Dependencies/blockers

Phone camera/microphone behavior depends on trusted HTTPS, browser permissions, Wi-Fi reachability, and device support.

### Smallest safe implementation plan

Manually test permission grant/deny, reload, camera unavailable, and HTTPS trust on a real Android phone. Add a camera-switch UI only if it is required by product scope.

---

# B. Behavioral analysis

## B1. Eye-gaze or eye-movement indicators

**Status: NOT IMPLEMENTED**

### Evidence

- No eye-landmark model, gaze estimator, eye-aspect-ratio calculation, gaze event type, or eye-related route/UI code was found.
- The only vision implementation is `useFaceDetection.js`, which counts faces.

### Missing

Eye landmarks, gaze direction, calibration, thresholds, event persistence, and recruiter presentation.

### Dependencies/blockers

A suitable local face-landmark/eye model and a false-positive policy are missing.

### Smallest safe implementation plan

Evaluate a local landmark model separately. Define the product output as a cautious indicator, not a conclusion, before adding events.

---

## B2. Head-pose estimation

**Status: NOT IMPLEMENTED**

### Evidence

- No head-pose calculation, facial landmarks, pitch/yaw/roll fields, or head-pose monitoring event exists.

### Missing

Landmark detection, pose estimation, smoothing, thresholds, event contract, and UI.

### Dependencies/blockers

A pose-capable local model and calibration/validation data are missing.

### Smallest safe implementation plan

Add only after selecting and testing a local model on target laptop and phone hardware. Keep it separate from the existing face-count detector.

---

## B3. Facial-expression analysis

**Status: NOT IMPLEMENTED**

### Evidence

- No expression model, emotion classifier, expression event, or expression UI exists.
- The BlazeFace model is a face detector, not an expression classifier.

### Missing

Model, privacy/ethics policy, output definitions, thresholds, storage, and validation.

### Dependencies/blockers

No model or validated interpretation is present. This should not be inferred from face detection.

### Smallest safe implementation plan

Treat as out of scope until the product defines a defensible use case and obtains a local model with validation evidence.

---

## B4. Real detector outputs versus placeholders

**Status: IMPLEMENTED BUT NOT VERIFIED for face count; NOT IMPLEMENTED for gaze/pose/expression**

### Evidence

- Face outputs are generated by `FaceDetector.detectForVideo`; they are not static UI values.
- The event summary in `RecruiterDashboard.jsx` derives counts from actual event objects.
- No source path exists for gaze, head pose, or expression outputs.

### Conclusion

Face absence and multiple-face indicators are real detector outputs in source. No UI-only placeholders were found for the other behavioral features; they are absent rather than simulated.

---

# C. Audio

## C1. Local Whisper speech-to-text

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/config/localSpeechModel.js`
  - Model: `onnx-community/whisper-base.en`.
  - Sample rate: 16,000 Hz.
  - Cache name and prepared key are defined.
  - Capability checks require Cache API, `fetch), and `Response).
- `client/src/workers/speechTranscriber.worker.js`
  - Uses Transformers.js `pipeline('automatic-speech-recognition', ...)`.
  - Uses WASM inference and `dtype: 'q4'`.
  - Sets `env.allowLocalModels = false), `env.useBrowserCache = false), and a custom browser Cache API.
  - Keeps audio in the worker/browser and sends only transcript text back to the page.
- `client/src/hooks/useLocalSpeechTranscription.js`
  - Creates a module worker.
  - Captures microphone samples locally.
  - Chunks and resamples to 16 kHz.
  - Preserves typed-answer fallback on model/API failure.
- `client/src/pages/InterviewRoom.jsx`
  - Exposes prepare/start/stop/edit/clear controls for spoken questions.
- `client/package.json`: `@huggingface/transformers` version 3.8.1.
- `LOCAL_SPEECH_ACCURACY_TEST.md` documents a local WER procedure but no recorded results are stored.

### Working in code

The local-only path is implemented, including offline browser caching and typed-answer fallback. There is no cloud transcription API or raw audio upload path.

### Missing or unverified

- No live transcription run was performed in this audit.
- No stored WER results or automated transcription tests exist.
- Phone performance and browser cache compatibility remain device-dependent.

### Dependencies/blockers

Transformers.js, browser Cache API, Web Worker, WASM, microphone access, and initial model download are required. The dependencies and worker exist; a supported secure browser and initial model preparation are required at runtime.

### Smallest safe implementation plan

Do not change the implementation before collecting multi-device accuracy/performance measurements using the existing WER procedure. Add automated capability checks only if a concrete browser failure is reproduced.

---

## C2. Microphone activity detection

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/hooks/useAudioMonitoring.js`
  - Uses the existing microphone track and Web Audio API.
  - Calculates local RMS energy from an analyser.
  - Uses 250 ms sampling, adaptive noise floor, and cooldown/recovery.
  - Does not record or upload audio.
- `client/src/pages/InterviewRoom.jsx`: enables it after the session is ready.

### Working in code

Local audio energy is measured without a cloud service or raw-audio persistence.

### Missing or unverified

- No live browser/device test in this audit.
- No automated audio fixture test.
- It is not speech recognition and cannot establish speaker identity.

### Dependencies/blockers

Requires a live microphone track and `AudioContext)/`webkitAudioContext`.

### Smallest safe implementation plan

Run the documented manual quiet/activity/recovery test on supported browsers. Do not present RMS activity as speech certainty.

---

## C3. Background speech detection

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `useAudioMonitoring.js` emits `possible_background_speech` after:
  - At least 2.5 seconds of quiet.
  - At least 1.5 seconds of sustained activity.
  - A 15-second alert cooldown.
- Payload includes `confidence: 'low'`, activity duration, pause duration, and a message stating it does not identify the speaker.
- `server/src/services/eventService.js` accepts and assigns medium severity.
- `AUDIO_MONITORING_IMPLEMENTATION.txt` explicitly limits the feature to a local signal-energy indicator.

### Working in code

A conservative low-confidence audio-activity event exists.

### Missing

It cannot distinguish candidate speech from background speech, music, keyboard/fan noise, or ordinary candidate speech. It is therefore not a reliable background-speaker detector.

### Dependencies/blockers

No speech-separation or speaker-identification model is present.

### Smallest safe implementation plan

Keep the current name and low-confidence semantics. If a stronger feature is required, evaluate local voice-activity/speaker models separately and preserve privacy/no-upload constraints.

---

## C4. Multiple-speaker detection or diarization

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `server/src/services/eventService.js` allows `multiple_speakers` and maps it to medium severity.
- `client/src/components/AlertFeed.jsx` has a label for it.
- No client code emits `multiple_speakers`.
- `AUDIO_MONITORING_IMPLEMENTATION.txt` explicitly says the MVP cannot count speakers and intentionally does not emit this event.

### Missing

A real speaker-count/diarization model, local inference path, validation, and event producer.

### Dependencies/blockers

A suitable browser-capable local model and sufficient mobile performance are missing.

### Smallest safe implementation plan

Do not enable the existing event type as if it were functional. First validate a local diarization approach and define error/false-positive handling.

---

## C5. Real models and tests

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- Real local models/assets exist for Whisper and BlazeFace.
- `client/scripts/calculate-wer.mjs` is a utility, not an automated test runner.
- `client/package.json` has only `dev`, `build), and `preview).
- `server/package.json` has `dev`, `start), and `seed:question-bank).
- No project-level automated test script or test suite was found outside dependency `node_modules`.

### Conclusion

The model implementations exist, but repeatable automated validation is missing.

---

# D. System and misuse monitoring

## D1. Tab visibility changes

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/pages/InterviewRoom.jsx` registers `visibilitychange).
- When `document.hidden) is true, it emits `tab_hidden`.
- `server/src/services/eventService.js` accepts the type and maps it to medium severity.
- `AlertFeed.jsx` labels it “Browser tab became hidden.”

### Missing or unverified

No live tab-switch test or automated browser test was run.

### Smallest safe implementation plan

Run a manual two-browser test and confirm one session receives only its own event.

---

## D2. Window focus loss

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `InterviewRoom.jsx` registers `window.addEventListener('blur', blur)).
- Emits `window_blur).
- Backend accepts it and assigns low severity.

### Limitation

A browser blur can occur for ordinary reasons and is only an indicator.

---

## D3. Fullscreen exit

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `InterviewRoom.jsx` listens for `fullscreenchange).
- Emits `fullscreen_exit) when `document.fullscreenElement) is absent.
- A fullscreen button calls `document.documentElement.requestFullscreen()).
- Backend accepts the event and maps it to medium severity.

### Limitation

Fullscreen is optional and browser-controlled; no enforcement exists.

---

## D4. Copy/paste or large-paste detection

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `InterviewRoom.jsx` listens to the document `paste) event.
- Reads clipboard text and emits `large_paste) only when pasted text length is at least 80 characters.
- Details include character count and field `answer).
- `eventService.js` accepts `large_paste) and maps it to medium severity.

### Missing

- No copy event detection.
- No small-paste detection.
- No prevention/blocking.
- No distinction between candidate-authored copied material and benign content.
- No live verification in this audit.

### Smallest safe implementation plan

Document the exact current behavior as “large paste indicator.” If broader coverage is required, add separate event semantics rather than changing the existing event meaning.

---

## D5. Remote-access indicators

**Status: NOT IMPLEMENTED**

### Evidence

- No remote-desktop API, process inspection, browser extension signal, WebRTC peer metadata check, or remote-access event was found.
- Browser JavaScript cannot reliably inspect host processes in a normal secure browser.

### Missing

Detection strategy, event model, consent, and platform-specific implementation.

### Dependencies/blockers

A normal web frontend cannot reliably provide host-level remote-access detection. This would require a separately installed native agent or browser extension, with major security and deployment implications.

### Smallest safe implementation plan

Do not claim this capability. If required, define a separate supported-agent product boundary instead of adding unreliable browser heuristics.

---

## D6. AI-generated-answer detection

**Status: NOT IMPLEMENTED**

### Evidence

- No AI-detection model, classifier, endpoint, prompt/provenance check, or UI result exists.
- Local Whisper only converts local speech to editable text; it is not an answer-origin detector.
- Question keywords/expected answers exist in the schema, but no AI-generated-answer detector or scoring consumer was found.

### Missing

Detection definition, model, false-positive policy, local privacy path, evidence model, and UI.

### Dependencies/blockers

No validated reliable detector is present. Any implementation would be probabilistic and should not be represented as proof.

### Smallest safe implementation plan

First define whether the goal is answer similarity/evaluation or provenance detection. Keep these separate. Do not add a “cheating detected” label based on unsupported heuristics.

---

# E. Real-time monitoring and risk

## E1. Socket.IO event flow

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `server/src/sockets/index.js`
  - JWT-authenticates sockets in `io.use`.
  - `session:join` validates session code and recruiter/candidate membership.
  - Stores `socket.data.sessionId), role, and code.
  - Relays `webrtc:offer`, `webrtc:answer), and `webrtc:ice) only within the session room.
  - Accepts candidate `monitor:event).
  - Calls `recordEvent).
  - Broadcasts stored events as `monitor:event:new) to the session room.
- `client/src/pages/InterviewRoom.jsx`: connects with JWT, joins by session code, and emits monitoring events.
- `client/src/pages/RecruiterDashboard.jsx`: joins the selected session and listens for `monitor:event:new).

### Missing or unverified

No live socket/WebRTC test was performed during this audit.

---

## E2. Event persistence and historical retrieval

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `database/schema.sql`: `monitoring_events) stores session ID, user ID, event type, severity, JSON details, and timestamp.
- `server/src/services/eventService.js`: inserts the event and returns its stored row.
- `server/src/routes/interviews.js`, `GET /api/interviews/code/:code): retrieves up to 100 events for an authorized recruiter and returns no events to candidates.
- `RecruiterDashboard.jsx): loads historical events when a session is selected and merges live events.
- `AlertFeed.jsx): renders historical/live event objects.

### Limitations

- Historical retrieval is limited to the newest 100 events.
- No pagination or export report exists.
- No database execution was performed in this audit.

---

## E3. Duplicate-event handling

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `server/src/services/eventService.js):
  - Suppresses any same-type event for the same session within the last 3 seconds using `DATE_SUB(NOW(), INTERVAL 3 SECOND)`.
  - This is not payload-aware and does not use a unique event key.
- `RecruiterDashboard.jsx):
  - `mergeEvents) deduplicates by event ID where available.
  - Uses event type/timestamp/details as a fallback.
  - Sorts newest first.

### Missing or unverified

- Server dedupe can suppress distinct same-type events within three seconds.
- Server dedupe does not prevent duplicate events outside the three-second window.
- No automated duplicate-delivery test exists.
- No live verification was performed.

### Smallest safe implementation plan

Keep the server’s existing conservative cooldown unless product requirements demand event-level idempotency. Add focused tests around same-type cooldown and client historical/live merge before changing persistence semantics.

---

## E4. Per-session counters

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `client/src/pages/RecruiterDashboard.jsx`, `MonitoringSummary):
  - Counts each supported event type only among the selected session’s loaded events.
  - Resets through the `LivePanel) key/session selection and historical-event replacement.
  - Shows latest face count from real `faceCount) details when available.
- `server/src/routes/interviews.js): historical event query filters by session ID.
- `database/schema.sql): monitoring events have `session_id).

### Missing or unverified

- No live database/browser validation.
- Counters reflect the loaded history limit (up to 100), not an all-time aggregate if more than 100 events exist.
- No server-side aggregate endpoint.

### Smallest safe implementation plan

For MVP use, validate with empty, one-event, multi-event, and session-switch cases. Add server aggregates only if all-time accuracy beyond 100 events is required.

---

## E5. Risk score calculation and exact formula

**Status: NOT IMPLEMENTED**

### Evidence

- No risk-score function, formula, aggregate score route, or score state was found.
- `MonitoringSummary) displays event counts only.
- `eventService.js) assigns categorical severity but does not calculate a numeric risk score.
- `database/schema.sql) has no risk-score column/table.
- `README.md) states risk scoring is not part of the current scope.

### Missing

Feature definitions, weights, time window, dedupe policy, confidence treatment, score formula, explainability, persistence, and UI.

### Dependencies/blockers

Product policy and validation are required before implementation. A risk score must not imply misconduct proof.

### Smallest safe implementation plan

Define a versioned formula and acceptance fixtures first. Implement a pure server-side calculator with tests, then expose session-scoped read-only results to recruiters. Do not infer a score from UI counts without an approved formula.

---

## E6. Severity thresholds and score updates

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `server/src/services/eventService.js) has a fixed event-type mapping:
  - `tab_hidden`: medium
  - `window_blur`: low
  - `fullscreen_exit`: medium
  - `large_paste`: medium
  - `face_absent`: medium
  - `multiple_faces`: high
  - `possible_background_speech`: medium
  - `multiple_speakers`: medium
- Severity is stored with each event and shown by `AlertFeed.jsx).

### Missing

- No numeric threshold system.
- No cumulative score.
- No real-time score update.
- No persisted score history.
- No score display.

### Smallest safe implementation plan

Treat current severity as event classification only. Add a separate risk engine after formula approval; do not overload severity with numeric risk.

---

## E7. Score persistence and recruiter visibility

**Status: NOT IMPLEMENTED**

### Evidence

- `monitoring_events) stores severity but no session score.
- `interview_sessions) has no score fields.
- Recruiter UI displays event counters/history and answers, not a numeric score or score history.
- `answer_evaluations) contains score fields but no route or UI consumes them.

### Smallest safe implementation plan

Add a separate score model only after product approval and migration review. Preserve existing event rows and make the score explainable.

---

# F. Dashboard and deployment

## F1. Recruiter dashboard and session isolation

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `server/src/routes/interviews.js):
  - `GET /api/interviews/mine) filters `interview_sessions.recruiter_id).
  - `GET /api/interviews/:id/answers) checks recruiter ownership.
  - `GET /api/interviews/code/:code) permits only the owning recruiter or assigned candidate.
- `server/src/sockets/index.js):
  - Checks recruiter identity against `recruiter_id).
  - Checks candidate identity against `candidate_id).
  - Uses session-specific rooms.
- `RecruiterDashboard.jsx):
  - Selects one interview and scopes answers/events to the selected session.

### Missing or unverified

- No live authorization test was executed.
- No automated route authorization tests exist.

---

## F2. Answer persistence and refresh

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `server/src/routes/interviews.js), `POST /api/interviews/:id/answers):
  - Requires candidate role.
  - Validates session ID, session-question ID, answer text, and maximum length.
  - Checks candidate ownership.
  - Checks the question belongs to the session.
  - Uses parameterized queries.
  - Uses `ON DUPLICATE KEY UPDATE) to update an existing answer.
- `database/schema.sql):
  - `answers) stores session, session question, candidate, answer text/transcript fields, and timestamp.
  - Unique key: `(candidate_id, session_question_id)).
- `RecruiterDashboard.jsx):
  - Fetches answers through `GET /api/interviews/:id/answers).
  - Polls every two seconds while a session is active.
- `InterviewRoom.jsx):
  - Sends current `sessionQuestionId) and answer text.
  - Does not advance on save failure.
  - Shows save feedback and completion after the final successful save.

### Missing or unverified

- No live MySQL persistence test in this audit.
- No automated endpoint test.
- Existing answer route returns question text but not category or question type, so the recruiter answer panel cannot accurately label text versus spoken answers without a backward-compatible backend projection change.

---

## F3. Final session report or analytics

**Status: NOT IMPLEMENTED**

### Evidence

- No final-report route, export, aggregate query, score summary, or report page was found.
- The recruiter dashboard has live event history, counters, and answer cards, but no final report state.

### Missing

Session summary, answer completion overview, event totals over all history, optional evaluation results, export, and report authorization.

### Smallest safe implementation plan

Define report contents first. Reuse existing session/answer/event tables and add a read-only recruiter report endpoint/UI without changing candidate flows.

---

## F4. HTTPS/LAN configuration

**Status: IMPLEMENTED BUT NOT VERIFIED**

### Evidence

- `server/src/server.js):
  - Selects HTTPS when `HTTPS_CERT_FILE) and `HTTPS_KEY_FILE) are configured.
  - Binds to `HOST), defaulting to `0.0.0.0).
  - Uses explicit `CLIENT_ORIGINS) for CORS.
  - Creates Socket.IO on the same HTTPS server.
- `client/vite.config.js):
  - Supports configurable certificate/key files.
  - Supports configurable `VITE_DEV_HOST).
- `client/src/config/runtime.js):
  - Uses `VITE_API_URL), `VITE_SOCKET_URL), and `VITE_FRONTEND_ORIGIN).
- `client/.env.example), `server/.env.example), and `README.md):
  - Document nip.io hostname, trusted mkcert CA, HTTPS, WSS-compatible URLs, Android trust, and Windows Firewall commands.
- `.gitignore):
  - Ignores `.env), `certs/), `*.pem), and `*.key).

### Missing or unverified

- No actual phone certificate installation, LAN reachability, browser permission, or WebRTC test was performed in this audit.
- The templates are tied to the documented `192.168.0.200) example; the user must update hostname/certificate/origins when the LAN IP changes.
- Trusted local HTTPS and Android CA installation are operational prerequisites.

### Smallest safe implementation plan

No code change is required for the documented setup. Perform a real two-device test and update environment values/certificate SANs only when the active LAN address changes.

---

## F5. Docker configuration and production deployment readiness

**Status: NOT IMPLEMENTED**

### Evidence

- No `Dockerfile), `docker-compose.yml), container orchestration config, production reverse proxy config, or deployment workflow was found.
- `README.md) explicitly describes a local MVP and says deployment is not implemented.

### Missing

Container images, production secrets/configuration, TLS termination, database provisioning, migrations, health checks, persistence, logging, rate limiting, deployment instructions, and CI/CD.

### Dependencies/blockers

A deployment target and production security requirements are not defined.

### Smallest safe implementation plan

Treat deployment as a separate phase after local functional validation. Do not introduce Docker while the objective audit is still read-only.

---

## F6. Frontend/backend build and tests

**Status: PARTIALLY IMPLEMENTED**

### Evidence

- `client/package.json) declares:
  - `npm run dev)
  - `npm run build)
  - `npm run preview)
- `server/package.json) declares:
  - `npm run dev)
  - `npm start)
  - `npm run seed:question-bank)
- No test script is declared in either package file.
- No project-owned automated test/spec files were found outside `node_modules).
- `README.md) references frontend build and backend static/import checks, but this audit did not execute them.

### What is verified in this audit

Repository inspection only. No build, server start, database connection, browser test, phone test, migration, or seed execution was performed.

### Missing

Automated unit, route-authorization, event-dedupe, answer-persistence, Socket.IO, and browser integration tests.

### Smallest safe implementation plan

Add focused tests without changing runtime behavior:

1. Pure event/severity/dedupe tests.
2. Route authorization tests using a test database or mocked pool.
3. Answer upsert/session-isolation tests.
4. Client component tests for session switching, loading/error/empty states.
5. Manual two-device HTTPS/WebRTC acceptance test.

---

# Cross-objective implementation matrix

| Proposed objective | Current classification | Evidence-backed conclusion |
|---|---|---|
| 1. Candidate Verification & Multi-Person Detection | **PARTIALLY IMPLEMENTED** | Face absence and multiple-face detection exist; identity verification does not. |
| 2. Behavioral & Audio Analysis | **PARTIALLY IMPLEMENTED** | Local Whisper and RMS audio activity exist; gaze, pose, expression, and real speaker analysis do not. |
| 3. System & AI Misuse Detection | **PARTIALLY IMPLEMENTED** | Tab/focus/fullscreen/large-paste indicators exist; remote-access and AI-generated-answer detection do not. |
| 4. Real-Time Monitoring & Risk Scoring | **PARTIALLY IMPLEMENTED** | Real-time events, persistence, history, counters, and severity exist; numeric risk scoring does not. |
| 5. Dashboard and Multi-Platform Deployment | **PARTIALLY IMPLEMENTED** | Recruiter dashboard and documented LAN HTTPS exist; final analytics, Docker, and production deployment do not. |

---

# Priority roadmap

## Priority 0 — Validate existing MVP paths before adding features

**Dependencies:** Running MySQL, backend, frontend, trusted HTTPS setup, recruiter and candidate accounts.

Acceptance tests:

1. Recruiter can create a session with selected questions.
2. Candidate invitation validates, joins only the assigned session, and rejects invalid/revoked/expired tokens.
3. Candidate camera/microphone permission grant and denial show correct states.
4. Candidate webcam reaches the recruiter over the documented LAN HTTPS setup.
5. One face produces no absence/multiple-face alert.
6. Face absence and two-face conditions produce the expected event types/severity.
7. Tab hidden, blur, fullscreen exit, and large paste events appear only in the selected session.
8. Candidate answers persist, resubmission updates the same answer, and recruiter polling shows the answer.
9. Local Whisper works after preparation where the browser supports the required APIs; typed answers remain available where it does not.
10. Session switching resets event/answer displays correctly.

## Priority 1 — Add automated regression coverage

**Dependencies:** Test framework decision and test database/mocking strategy.

Acceptance tests:

- Event-type severity mapping is exact.
- Same-type cooldown behavior is exact.
- Client event merge does not duplicate historical/live events.
- Recruiter ownership and candidate session authorization reject cross-session access.
- Answer upsert cannot cross session or candidate boundaries.
- Empty, loading, and failed states are distinct.

## Priority 2 — Define and implement a risk model

**Dependencies:** Product-approved weights, time window, confidence treatment, severity semantics, and explanation requirements.

Acceptance tests:

- A documented fixture produces an exact score.
- Duplicate/cooldown events do not inflate score unexpectedly.
- Scores are session-scoped and recruiter-authorized.
- Score updates are visible in real time and/or on refresh.
- The UI explains contributing events and does not present the score as proof of misconduct.

## Priority 3 — Evaluate identity verification only if required

**Dependencies:** Consent policy, reference-image lifecycle, local model, threshold validation, and retention policy.

Acceptance tests:

- Enrolled identity matches in controlled conditions.
- Different person is rejected at an approved threshold.
- No reference image or embedding is exposed to unauthorized users.
- Camera/model failures degrade safely without silently claiming identity verification.

## Priority 4 — Evaluate behavioral/audio expansion

Suggested order:

1. Local face landmarks for head pose.
2. Eye/gaze indicators.
3. Audio voice-activity/speaker separation.
4. Facial-expression analysis only with a clearly justified product use case.

Acceptance tests must measure false positives on laptop and target Android devices and preserve local-only audio/video privacy.

## Priority 5 — Final report and deployment

**Dependencies:** Stable event/risk semantics, production threat model, target hosting environment, database operations, and TLS strategy.

Acceptance tests:

- Recruiter can view/export only owned sessions.
- Report totals reconcile with stored event/answer rows.
- Deployment has health checks, secret management, database persistence, TLS, logging, and rollback instructions.
- No production deployment is claimed from the current local-only configuration.

---

# Recommended build order

1. Manually validate the existing camera, WebRTC, event, answer, invitation, and local Whisper flows.
2. Add automated regression tests for authorization, answers, event persistence, dedupe, and client state.
3. Define a versioned explainable risk formula and implement it separately from event severity.
4. Decide whether identity verification is truly required; if yes, implement consent-first enrollment and matching.
5. Evaluate local behavioral and speaker-analysis models only after measurement on target devices.
6. Build a final recruiter report using the existing session/event/answer data.
7. Add Docker and production deployment only after the local MVP behavior is stable.

## Short summary

Already implemented in source:

- Authentication and role-based authorization.
- Recruiter session creation and multi-subject question selection.
- Invitation links with hashed tokens, expiry, and revocation.
- Camera/microphone permission handling.
- One-way WebRTC webcam streaming.
- Local BlazeFace face-absence and multiple-face indicators.
- Browser tab/focus/fullscreen/large-paste monitoring.
- Local Whisper Base English transcription with local browser caching.
- Local RMS microphone activity and low-confidence possible-background-speech events.
- Socket.IO delivery, MySQL event persistence, session history, counters, and severity labels.
- Session-scoped answer persistence, upsert behavior, and recruiter polling.
- HTTPS/LAN configuration documentation.

Missing:

- Reference-identity verification.
- Eye gaze, head pose, facial-expression analysis.
- Reliable background-speaker identification or diarization.
- Remote-access indicators.
- AI-generated-answer detection.
- Numeric risk scoring, score history, and score persistence.
- Final analytics/reporting.
- Docker and production deployment.
- Automated project-owned tests.

Recommended order:

**Validate current flows → add regression tests → define/implement risk scoring → decide identity verification → evaluate behavioral/audio models → add final reports → productionize deployment.**

The audit is complete. No implementation changes were made, and the project is ready for approval before feature work begins.

