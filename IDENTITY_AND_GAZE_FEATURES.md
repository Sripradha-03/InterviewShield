# Identity and camera-indicator features

## Current implementation

Recruiters can register one JPEG, PNG, or WebP reference photo for an exact interview session. The upload is sent only to the authenticated InterviewShield server, validated using image-content signatures, limited to 600 KB by default, stored under `server/private/reference-photos`, and linked through `identity_reference_photos`. Raw image bytes are not stored in MySQL, URLs, Socket.IO messages, or logs.

The recruiter dashboard shows the reference-photo state and blocks invitation generation until a photo is registered. Existing sessions created before migration `003_identity_reference_photos.sql` must be migrated before this workflow can be used.

The repository now includes an isolated, git-ignored AuraFace/SCRFD model directory and a server-side comparison service. The recruiter can request one one-time review after the candidate has joined; the candidate captures one frame from the existing camera stream and the server retrieves the private reference photo, requires exactly one face in each image, aligns both faces with the validated ArcFace five-point pipeline, and compares normalized embeddings locally. Candidate responses never include the raw similarity; the recruiter-only identity-status response may show raw cosine similarity with an explicit “not a probability” label.

The production threshold remains unresolved. Unless `IDENTITY_VERIFICATION_THRESHOLD_APPROVED=true` and a bounded `IDENTITY_VERIFICATION_THRESHOLD` are configured after an approved validation study, the result is `Review required`, never proof of identity. Missing models, unavailable photos, invalid frames, multiple faces, and failed inference are reported as separate honest states. Identity review is not added to risk scoring and no live frame or embedding is persisted by this feature.

## Head-pose and gaze indicators

`client/src/hooks/useHeadPoseGaze.js` uses the installed `@mediapipe/tasks-vision` package version `3.8.1` and expects a local Face Landmarker asset at `/models/face_landmarker.task`, configurable with `VITE_FACE_LANDMARKER_MODEL`. The official MediaPipe sample identifies this compatible asset URL: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`. The current repository does not include that asset because the official download could not be resolved in this environment, so the dashboard safely displays `Unavailable`. No second webcam stream is opened.

When the compatible local landmark asset is supplied, the hook processes the recruiter’s existing remote video at a controlled interval and exposes only `Facing forward`, `Head turned`, `Head tilted`, or `Unavailable`, plus `Looking near screen`, `Gaze away`, or `Unavailable`. These are approximate informational indicators, not precise eye tracking, attention detection, identity proof, or cheating evidence.

They are not emitted as monitoring events and are not passed to `shared/riskScoring.js` or answer-assistance review. Identity status is also separate from the risk score.

## Migration and setup

From the project root, apply the additive migration with the existing MySQL account:

```powershell
mysql -u root -p interviewshield < database\003_identity_reference_photos.sql
```

Do not commit `server/private/reference-photos`, uploaded images, or any local landmark model asset. For head-pose/gaze processing, download the official asset and verify it is non-empty:

```powershell
cd C:\Users\India\Desktop\interviewshield-local-mvp\interviewshield
$url = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
Invoke-WebRequest -Uri $url -OutFile client\public\models\face_landmarker.task
Get-Item client\public\models\face_landmarker.task | Select-Object FullName,Length
Get-FileHash client\public\models\face_landmarker.task -Algorithm SHA256
```

The repository uses the MediaPipe Tasks Vision JavaScript package under its published package/license terms; review the model asset’s official terms before redistribution. Place the verified file at `client/public/models/face_landmarker.task` and optionally set `VITE_FACE_LANDMARKER_MODEL`.

## Privacy and limitations

The reference image is private server-side data associated with one recruiter-owned session. Candidate webcam frames are not persisted. The reference photo is not publicly served. Replacing a photo uses a random internal filename and removes only the previous file for that same session after the database update.

Because the model threshold and provenance/licensing review remain unresolved, a registered photo normally produces `Pending` until a recruiter requests a review, then `Review required` after local comparison. `Match — review recommended` is only available if an explicitly approved experimental threshold is configured. This status is an identity-review signal, not identity proof.

## Verification

Automated tests cover image-content validation and deterministic landmark-classification safety. They do not prove real face verification, MySQL migration execution, browser model loading, or physical-device camera/WebRTC behavior. The current run did not install or load the real task asset because DNS resolution for `storage.googleapis.com` was unavailable.

Manual checks required: apply migration 003; upload a valid reference photo; join the exact invitation from a candidate device; confirm recruiter-only authorization; click “Request one-time identity review”; verify one candidate frame is checked and the recruiter sees `Review required` plus raw cosine similarity marked as non-probabilistic; test no-face and multiple-face failures; supply the landmark asset and test forward/turned/tilted/gaze states; confirm identity/head-gaze changes do not appear in monitoring history or change risk scores; and regression-test WebRTC, answer polling, scrolling, local Whisper, and invitations.
