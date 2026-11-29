# InterviewShield end-to-end audit

Audit performed against the current source tree on 2026-10-28. "Verified" below means source inspection plus the listed automated checks; it does not claim a live browser or database session.

## Inventory

- **Frontend entry and navigation:** `client/src/main.jsx`, `client/src/App.jsx`; conditional page selection for auth, recruiter dashboard, invitation join, and candidate interview. Pages: `Login.jsx`, `RecruiterDashboard.jsx`, `CandidateJoin.jsx`, `InterviewRoom.jsx`.
- **Frontend components/hooks:** `QuestionPicker.jsx`, `CameraPreview.jsx`, `AlertFeed.jsx`; `useCamera`, `useWebRTC`, `useFaceDetection`, `useAudioMonitoring`, `useHeadPoseGaze`, and `useLocalSpeechTranscription` under `client/src/hooks/`.
- **Frontend API/config:** `client/src/api/http.js`, `client/src/config/runtime.js`, `client/vite.config.js`; `client/.env` points to local HTTP API, Socket.IO, and frontend origins. No `client/.env.local` exists.
- **Backend entry and middleware:** `server/src/server.js`, `server/src/config/db.js`, `server/src/middleware/auth.js`, `server/src/sockets/index.js`.
- **Backend routes/services:** `server/src/routes/auth.js`, `questions.js`, `interviews.js`; event persistence/scoring and reference-photo/identity processing under `server/src/services/`.
- **HTTP endpoints:** `GET /api/health`; `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`; `GET /api/questions`; interviews: `POST /api/interviews`, `GET /api/interviews/mine`, `POST /api/interviews/:id/reference-photo`, `GET /api/interviews/:id/identity-status`, `POST /api/interviews/:id/identity-verify`, `POST /api/interviews/:id/invitation`, `GET /api/interviews/invitation/:token`, `POST /api/interviews/invitation/:token/join`, `GET /api/interviews/code/:code`, `POST /api/interviews/code/:code/join`, `POST /api/interviews/:id/answers`, `GET /api/interviews/:id/answers`, and the added `POST /api/interviews/:id/complete`.
- **Socket events:** client emits `session:join`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice`, `identity:request`, `identity:result-ready`, and `monitor:event`; server emits `session:peer-ready`, relays the WebRTC signal events within an authorized session room, sends `identity:request` / `identity:updated`, and broadcasts persisted `monitor:event:new` events.
- **MySQL entities in `database/schema.sql`:** `users`, `question_categories`, `questions`, `question_keywords`, `interview_sessions`, `interview_invitation_tokens`, `identity_reference_photos`, `session_questions`, `answers`, `answer_evaluations`, `monitoring_events`. `002_invitation_tokens.sql` and `003_identity_reference_photos.sql` are additive, idempotent table migrations; schema now includes the current reference-photo table for fresh installs.
- **Existing test inventory:** client Node tests cover selection, session payload/order, monitoring merges, shortcut events, head-pose/gaze classification, and invitation error mapping. Server Node tests cover auth middleware, session creation, answer persistence/ownership, monitoring persistence/scoring, answer-assistance review, reference-photo processing, and identity review; a socket join handshake test was added.

## Traceability matrix

| Feature / Flow | Frontend Component | API / Socket Event | Database | Current Status | Root Cause | Fix / Test |
|---|---|---|---|---|---|---|
| Startup and local HTTP | `main.jsx`, `App.jsx`, `config/runtime.js`, `vite.config.js` | `GET /api/health` | `SELECT 1` | Verified from config/source; live service check not available in this audit | Earlier local API base omitted `/api`; stale cert paths were in local env comments | `client/.env` now uses `http://localhost:4000/api`; obsolete local cert comments removed; backend startup and syntax checked |
| Signup/login/JWT | `Login.jsx`, `api/http.js` | `POST /api/auth/register`, `/api/auth/login`; `GET /api/auth/me` exists | `users` | Implemented; tests cover auth middleware, not database registration integration | Shared API base and backend `/api/auth` mount must agree | Route/payload verified in source; API helper supplies bearer token; signup stores `is_token` and `is_user`; prior API-prefix fix retained |
| Recruiter questions | `RecruiterDashboard.jsx`, `QuestionPicker.jsx`, `utils/questionSelection.js` | `GET /api/questions` | `questions`, `question_categories` | Read-only question bank implemented; no question CRUD route exists | CRUD is not part of this repository's API | Selection/filter/order utilities covered by client tests; backend excludes expected answers from the question-bank response |
| Interview creation | `RecruiterDashboard.jsx`, `QuestionPicker.jsx` | `POST /api/interviews`; follow-up `GET /api/interviews/code/:code` | `interview_sessions`, `session_questions` | Implemented and covered by mocked-pool route tests | Session and ordered question writes must persist together | Transaction and response-order confirmation present; order/empty-selection tests pass |
| Session listing/monitoring | `RecruiterDashboard.jsx`, `LivePanel`, `AlertFeed.jsx` | `GET /api/interviews/mine`, `/code/:code`; `session:join`, `monitor:event:new` | `interview_sessions`, `monitoring_events` | Implemented; live DB/browser view not exercised | Live history and live events merge in client; ownership required | Existing monitoring merge and backend ownership tests pass |
| Invitation and candidate assignment | `RecruiterDashboard.jsx`, `CandidateJoin.jsx` | `POST /:id/invitation`, `GET/POST /invitation/:token`, `POST /code/:code/join` | `interview_invitation_tokens`, `interview_sessions` | Implemented; live database invitation flow unverified | Secure token stores hash and assignment must be race-safe/idempotent | Conditional assignment and idempotent join handling verified by source; migration is additive |
| Candidate session privacy | `InterviewRoom.jsx` | `GET /code/:code`, Socket `session:join` | `interview_sessions`, `session_questions` | Fixed and covered by route/socket tests | Previously any authenticated candidate could fetch details for a session with no candidate assigned | Candidate must now match the assigned candidate; unauthorized-session test added; socket IDs compare numerically for MySQL/JWT type consistency |
| Answer save/resume | `InterviewRoom.jsx`, `RecruiterDashboard.jsx` | `POST /:id/answers`, `GET /:id/answers` | `answers` | Fixed; mocked-pool tests cover resume visibility and ownership | Candidate answer retrieval was recruiter-only; refresh discarded in-memory answer text | GET now authorizes assigned candidate or owning recruiter; candidate room restores persisted answers; test covers both access cases |
| Interview completion/status | `InterviewRoom.jsx`, recruiter session cards | `POST /:id/complete`; GET `/code/:code` and `/mine` report status | `answers`, `session_questions`, `interview_sessions` | Fixed; mocked-pool tests cover required answers and status transition | Completion existed only in browser `sessionStorage`; backend status never became completed | Completion is persisted only after every session question has an answer; completion and answer writes reject closed sessions; 409 and success tests pass |
| Webcam/WebRTC | `useCamera.js`, `useWebRTC.js`, `CameraPreview.jsx` | `session:join`, `session:peer-ready`, `webrtc:offer/answer/ice` | Session authorization only | Signaling implementation present; physical camera/network flow unverified | Existing peer readiness could arrive before WebRTC listeners were attached; ICE could arrive before remote description | Join acknowledgement now includes `peerReady`; handlers attach with socket; candidate offer is guarded against duplicates and early ICE is queued; handshake test passes |
| Face/multiple-face monitoring | `useFaceDetection.js` | `monitor:event` → `monitor:event:new` | `monitoring_events` | Implemented using bundled MediaPipe face detector; browser inference not exercised | Model load and browser camera permissions determine availability | UI surfaces model/permission errors; absence/multiple-face detections are persistence/scoring tested; remains a review signal, not proof |
| Audio monitoring | `useAudioMonitoring.js` | `possible_background_speech` through `monitor:event` | `monitoring_events` | Partial: local RMS activity heuristic only | No speaker diarization exists; `multiple_speakers` is accepted as a legacy event but not emitted by the current client | No fake detection added. A low-confidence “possible background speech” signal is documented in UI; multiple-speaker detection remains unsupported |
| Head pose/gaze | `useHeadPoseGaze.js`, `utils/headPoseGaze.js` | No risk event | Local processing only | Implemented as informational local landmark indicators; no risk score input | Approximate landmarks are not precise eye tracking | Classifier tests pass; UI labels indicators approximate; scoring tests confirm they do not alter risk |
| Identity review | Recruiter dashboard, `InterviewRoom.jsx`, `server/src/services/identityVerification.js` | `POST /:id/reference-photo`, `GET /:id/identity-status`, `POST /:id/identity-verify`, identity socket events | `identity_reference_photos`; private file storage | Implemented as one-time local model comparison; not live-tested | Existing DB setup instructions omitted required migration `003` | Current schema includes the table and README documents running migration 003 on existing DBs; threshold remains unapproved by default and result stays manual-review-only |
| Risk/review report | `RecruiterDashboard.jsx`, `AlertFeed.jsx`, `shared/riskScoring.js`, `shared/answerAssistanceReview.js` | Monitoring history via `/code/:code`, answer list via `/:id/answers` | `monitoring_events`, `answers` | Heuristic event risk and answer-assistance review implemented; not an automated interview grade | `answer_evaluations` table has no route or UI implementation | Scoring policy and tests cover deterministic limitations; no fabricated evaluations; automated answer grading remains unsupported |
| Responsive/error states | `styles.css`, `mobile.css`, `premium.css`, page components | N/A | N/A | Responsive rules and several loading/error states exist; browser visual QA not run | Browser/device rendering and console/network inspection require live browser | Build passes; run the manual checklist below on desktop and mobile widths |

## Verification boundaries

- `npm run build` and `npm test` run in `client`; `npm test` and Node syntax checks run in `server`.
- Route tests use in-memory pool stubs. No MySQL connection, migration, user data, or live candidate/recruiter session was changed during the audit.
- `answer_evaluations`, recording references/transcripts, and multiple-speaker detection are schema/planned capacity without a currently connected workflow.
- The face detector and landmark assets are present locally. Identity comparison uses local AuraFace/SCRFD model files, but the application threshold is intentionally not approved unless explicitly configured; an identity result remains a manual review aid.
- Full browser console/network checks, camera/microphone permission checks, real WebRTC, real MySQL persistence, and LAN device tests remain manual acceptance checks.

## Manual acceptance checklist

Start both processes in separate PowerShell terminals from the repository root:

```powershell
Set-Location "C:\Users\sripridha\Documents\final project\interviewshield\server"
npm.cmd run dev

# In a second PowerShell terminal
Set-Location "C:\Users\sripridha\Documents\final project\interviewshield\client"
npm.cmd run dev
```

Then verify in a browser without using production data:

1. Open `http://localhost:5173`; check sign-in and Create account forms render. Confirm signup request is `POST http://localhost:4000/api/auth/register` with `name`, `email`, `password`, and `role`.
2. Register test-only recruiter/candidate accounts in the local development database; sign out and confirm wrong-password login fails, correct login works, and sign-out returns to auth.
3. As recruiter, load the question bank; search/filter, select questions across subjects, reorder, clear a subject, create a session, and verify the selected order and session status.
4. Register a small test reference photo, generate an invitation, open it as the candidate, and verify another candidate cannot join the assigned session.
5. Join as the assigned candidate, save some answers, refresh, and verify saved answers restore. Save all questions and submit; confirm the candidate completion panel and recruiter `completed` status survive refresh.
6. With both clients connected, verify candidate video in the recruiter panel, identity-review request/response, and live monitoring event delivery. Deny camera/microphone once and check the visible fallback messages.
7. Check the recruiter event history and review score explanation; treat every monitoring signal as an indicator for human review, not proof.
8. At a narrow viewport, verify the question picker, answer editor, monitoring cards, and session controls remain reachable without horizontal clipping.

Do not use real candidate identities/photos for this local test. If the existing database predates this audit, apply `database/003_identity_reference_photos.sql` before step 4; it creates the missing table idempotently and does not reset data.
