# InterviewShield — local MVP

A local-first technical interview platform starter with recruiter/candidate accounts, prebuilt questions, text answers, session IDs, browser-event alerts, and a one-way candidate webcam preview over WebRTC.

## Requirements
- Node.js 20+
- MySQL 8+
- Two browser windows on the same computer for the original local demo; a phone on the same Wi-Fi for Phase 1 cross-device interviews

## 1. Create the database
Run the SQL files in order using MySQL Workbench or the MySQL CLI:

```sql
SOURCE /absolute/path/to/interviewshield/database/schema.sql;
SOURCE /absolute/path/to/interviewshield/database/seed.sql;
```

`schema.sql` includes the current identity reference-photo table. For an existing database created before that table was added, run `database/003_identity_reference_photos.sql` once in MySQL Workbench; it uses `CREATE TABLE IF NOT EXISTS` and does not delete existing records.

## 2. Configure the backend
```bash
cd server
copy .env.example .env
npm install
npm run dev
```
Edit `server/.env` with your MySQL credentials and a long random JWT secret.

## 3. Start the frontend
Open another PowerShell terminal:
```bash
cd client
npm install
npm run dev
```
Open the Vite URL (usually http://localhost:5173).

## 3a. Phase 1 phone/LAN setup

The recruiter can select an interview and choose **Generate / copy candidate link**. The link contains a random one-time-at-a-time invitation token; the database stores only its SHA-256 hash. Generating a new link revokes the previous link for that session, and links expire after seven days. Candidates must still sign in or register with the existing candidate account flow.

For a phone, `localhost` means the phone itself, not the development PC. This setup uses `interviewshield.192.168.0.200.nip.io`, which resolves to the PC's LAN IP without editing the Android hosts file. The HTTPS certificate must include that exact hostname.

Install mkcert on Windows and create a local certificate authority and certificate:

```powershell
winget install --id FiloSottile.mkcert -e
mkcert -install
cd "C:\Users\sripridha\Documents\final project\interviewshield"
New-Item -ItemType Directory -Force certs | Out-Null
mkcert -cert-file certs\interviewshield.pem -key-file certs\interviewshield-key.pem interviewshield.192.168.0.200.nip.io 192.168.0.200 localhost 127.0.0.1 ::1
```

The generated `certs/` directory is ignored by Git. Keep the private key private. Copy the environment templates, or update the existing local files to match:

```powershell
cd "C:\Users\sripridha\Documents\final project\interviewshield\client"
Copy-Item .env.example .env -Force
cd ..\server
Copy-Item .env.example .env -Force
```

Start the backend and frontend with the HTTPS settings:

```powershell
cd "C:\Users\sripridha\Documents\final project\interviewshield\server"
npm.cmd run dev

# In a second PowerShell window
cd "C:\Users\sripridha\Documents\final project\interviewshield\client"
npm.cmd run dev
```

Use these URLs:

- Recruiter laptop: `https://interviewshield.192.168.0.200.nip.io:5173`
- Candidate Android phone: the same URL
- Backend health check: `https://interviewshield.192.168.0.200.nip.io:4000/api/health`
- API: `https://interviewshield.192.168.0.200.nip.io:4000/api`
- Socket.IO: `wss://interviewshield.192.168.0.200.nip.io:4000`

The client environment uses HTTPS API and Socket.IO URLs, so the HTTPS frontend does not make mixed-content HTTP requests. Socket.IO keeps its normal certificate verification; no `rejectUnauthorized: false` or browser security bypass is used.

Trust the mkcert CA on Android before opening the candidate link:

```powershell
$caRoot = (mkcert -CAROOT).Trim()
Get-Item (Join-Path $caRoot 'rootCA.pem')
# Optional USB transfer when Android platform-tools/adb is installed:
adb push (Join-Path $caRoot 'rootCA.pem') /sdcard/Download/InterviewShield-rootCA.crt
```

If using USB transfer, on Android open **Settings → Security and privacy → More security settings → Install from device storage → CA certificate** (wording varies by Android version), select `InterviewShield-rootCA.crt`, and confirm the lock-screen credential. If using another transfer method, copy the same `rootCA.pem` file to the phone first. Verify in the Android certificate/user-credentials screen that the InterviewShield development CA is installed before opening the HTTPS URL. Never proceed through a certificate warning or install a certificate from an untrusted source.

The phone and laptop must be on the same Wi-Fi, and the Windows network must be Private. The `nip.io` hostname resolves to `192.168.0.200`; if the Wi-Fi blocks external DNS, configure the router's local DNS with the same hostname or use a local DNS/mDNS name and regenerate the certificate for that name.

Allow the development ports through Windows Firewall only on the Private network profile (run PowerShell as Administrator if required):

```powershell
New-NetFirewallRule -DisplayName "InterviewShield Vite HTTPS LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173 -Profile Private
New-NetFirewallRule -DisplayName "InterviewShield API HTTPS LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4000 -Profile Private
```

Camera and microphone access generally require a secure context. The trusted HTTPS setup above provides that secure context. Keep `CLIENT_ORIGINS` restricted to the exact HTTPS frontend origin plus the localhost origins needed for local development; do not disable browser security or expose the server broadly. To restore the original localhost HTTP setup, remove the HTTPS certificate variables from both `.env` files and use `http://localhost:5173`, `http://localhost:4000/api`, and `http://localhost:4000`.

## 4. Prepare local speech-to-text
Spoken questions use the English-only `onnx-community/whisper-tiny.en` model through Transformers.js in a browser worker. The candidate must click **Prepare local model** before recording a spoken answer. The first preparation downloads the model into the browser's local cache and shows progress; later preparation can load that cache while offline. Transcription keeps remote model loading disabled after setup.

The initial model setup requires network access. To use spoken transcription offline, prepare the model once in the same browser profile before the interview, then verify it by disconnecting the network and loading the cached model. Audio chunks remain in the candidate's browser and worker; only the edited answer text is submitted through the existing answer API.

## 5. Demo flow
1. Register one account with the Recruiter role.
2. Sign in as recruiter and create an interview.
3. Select the interview, generate/copy the candidate invitation link, and confirm the link is shown in the dashboard.
4. On a separate phone connected to the same Wi-Fi, open the link, register/sign in as Candidate, and verify an invalid or previously replaced token is rejected.
5. On the phone, allow camera/microphone access and confirm the candidate sees the interview questions and typed-answer fallback.
6. The recruiter opens that interview's dashboard to see the candidate preview, answers and event feed.

The repository does not claim real-phone camera or WebRTC support until this manual two-device test has been completed. The frontend build and backend static/import checks are automated; mobile browser permissions, HTTPS trust, Wi-Fi routing, and WebRTC must be tested on the actual phone and PC network.

For the demo, the recruiter and candidate must use separate accounts. This is a development MVP, not production-ready authentication or proctoring software.

## Current scope
Implemented: role-based account flow, session creation/joining, prebuilt text/spoken question selection, text and local English speech-to-text answer submission, browser visibility/focus/fullscreen/paste event reporting, local face-absence/multiple-face alerts, conservative local audio-activity monitoring, live event feed, and one-way WebRTC webcam preview.

Not implemented yet: reliable speaker identification or multiple-speaker detection, AI-generated-answer detection, production-grade session authorization/rate limiting, and deployment. Audio/video is not recorded by this starter. Browser events and automated detections are indicators, not proof of cheating; audio monitoring measures local activity and cannot identify who is speaking. Whisper tiny.en is a lightweight local MVP and may be slower or less accurate on low-end devices, noisy rooms, accents, or long answers.
