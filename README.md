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
For same-computer HTTP development, open the Vite URL (usually http://localhost:5173). For another device, follow the HTTPS LAN instructions below.

## 3a. Phase 1 phone/LAN setup

The recruiter can select an interview and choose **Generate / copy candidate link**. The link contains a random one-time-at-a-time invitation token; the database stores only its SHA-256 hash. Generating a new link revokes the previous link for that session, and links expire after seven days. Candidates must still sign in or register with the existing candidate account flow.

On the development computer, identify its current Wi-Fi IPv4 address (`ipconfig`). The checked-in local configuration uses `10.187.13.99`; replace that value in both `.env` files and the certificate command if the address changes. A phone's `localhost` refers to the phone, so API and Socket.IO requests must use the development computer's LAN address. This project configures both servers to bind to `0.0.0.0` for LAN access, while CORS allows only explicit origins.

Generate a local HTTPS certificate whose subject alternative name includes the LAN IP. The script refuses to overwrite existing certificates:

```powershell
cd "C:\Users\sripridha\Documents\final project\interviewshield-backup-20261028-104800"
pwsh -NoProfile -File .\tools\create-lan-cert.ps1 -LanAddress 10.187.13.99
```

The generated certificate files are ignored by Git. Keep `interviewshield-lan-key.pem` private. The certificate authority private key is generated only in memory and is not saved. Trust the public root certificate on the development computer:

```powershell
Import-Certificate -FilePath .\certs\interviewshield-lan-root.cer -CertStoreLocation Cert:\CurrentUser\Root
```

On Android, copy `certs\interviewshield-lan-root.cer` to the phone (USB example: `adb push .\certs\interviewshield-lan-root.cer /sdcard/Download/InterviewShield-LAN-CA.cer`), then use **Settings → Security → Encryption & credentials → Install a certificate → CA certificate** (labels vary by device). Confirm the lock credential and verify the InterviewShield development CA appears in user credentials. Install this CA on every device that opens the HTTPS site. Never bypass a certificate warning.

The local `.env` files are configured to use one `VITE_SERVER_ORIGIN` for both REST and Socket.IO. Review the addresses and certificate paths; edit existing `.env` files rather than copying templates over them. Start/restart both servers after changing environment files:

```powershell
cd "C:\Users\sripridha\Documents\final project\interviewshield-backup-20261028-104800\server"
npm.cmd run dev

# In a second PowerShell window
cd "C:\Users\sripridha\Documents\final project\interviewshield-backup-20261028-104800\client"
npm.cmd run dev
```

Use these URLs:

- Recruiter computer: `https://10.187.13.99:5173`
- Candidate Android phone: the same URL
- Backend health check: `https://10.187.13.99:4000/api/health`
- API: `https://10.187.13.99:4000/api`
- Socket.IO (automatically uses secure WebSocket over HTTPS): `https://10.187.13.99:4000`

The phone and computer must be on the same Wi-Fi. The frontend uses HTTPS and the configured server origin uses HTTPS too; Socket.IO therefore negotiates secure WebSocket. WebRTC retains the existing STUN configuration and authenticated peer-pair signaling. On a same-Wi-Fi network, browsers can also use ICE host candidates; TURN is not configured and should only be added if testing shows the network blocks peer connectivity.

Allow the development ports through Windows Firewall only on the Private network profile (run PowerShell as Administrator if required):

```powershell
New-NetFirewallRule -DisplayName "InterviewShield Vite HTTPS LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173 -Profile Private
New-NetFirewallRule -DisplayName "InterviewShield API HTTPS LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4000 -Profile Private
```

Camera and microphone access on another device require the trusted HTTPS frontend. Keep `CLIENT_ORIGINS` restricted to exact origins such as `https://10.187.13.99:5173` plus localhost development origins. Do not disable browser security or expose the server broadly. Same-computer HTTP development remains available with localhost URLs.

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
