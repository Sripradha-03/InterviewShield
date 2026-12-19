# InterviewShield – AI-Powered Virtual Interview Integrity System

**InterviewShield** is a web-based interview monitoring and integrity platform designed to make remote technical interviews more structured, transparent and reliable. It combines computer vision, local speech recognition, browser activity monitoring and real-time communication to help recruiters review potential irregularities during online interviews.

The platform provides separate recruiter and candidate interfaces, interview creation, question management, answer submission, live monitoring and an explainable risk-assessment mechanism.

> **Project status:** Working local development MVP. Some advanced AI features are experimental or awaiting model assets and validation. This project is not production-ready proctoring software.

## Table of Contents

- [Problem Statement](#problem-statement)
- [Objectives](#objectives)
- [Key Features](#key-features)
- [AI and Machine Learning Components](#ai-and-machine-learning-components)
- [System Architecture](#system-architecture)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [How the System Works](#how-the-system-works)
- [Risk Assessment](#risk-assessment)
- [Database Design](#database-design)
- [Installation and Setup](#installation-and-setup)
- [Testing](#testing)
- [Privacy and Security](#privacy-and-security)
- [Current Limitations](#current-limitations)
- [Future Enhancements](#future-enhancements)

---

## 1. Problem Statement

Online technical interviews have become increasingly common, but remote interview environments introduce several challenges:

- Candidate impersonation and identity verification concerns.
- Multiple people appearing in the candidate's camera feed.
- Candidates leaving the interview window or switching browser tabs.
- Copying, pasting or printing interview content.
- Difficulty identifying suspicious background activity.
- Lack of centralized monitoring and transparent evidence for recruiters.
- Manual evaluation and monitoring challenges during remote interviews.

Traditional online interview platforms often provide limited monitoring capabilities.

InterviewShield addresses these challenges by integrating real-time browser monitoring, camera-based indicators, speech transcription and an explainable review-priority scoring mechanism.

## 2. Objectives

- Develop a centralized platform for recruiters to create and manage technical interviews.
- Provide separate authentication and workflows for recruiters and candidates.
- Monitor candidate camera availability and multiple-face activity.
- Integrate local speech-to-text processing for spoken answers.
- Detect browser activity such as tab switching, focus loss and copy-paste attempts.
- Provide real-time monitoring events to recruiters.
- Generate an explainable risk score based on detected events.
- Maintain session-based records of questions, answers and monitoring events.
- Support remote interviews across devices using secure HTTPS and WebRTC.

## 3. Key Features

### 3.1 Role-Based Authentication

- Separate recruiter and candidate registration and login.
- JWT-based authentication.
- Password hashing using bcryptjs.
- Protected backend routes.
- Session ownership and authorization checks.

### 3.2 Interview Management

Recruiters can:

- Create technical interview sessions.
- Select questions from a predefined question bank.
- Organize and reorder questions.
- Generate candidate invitation links.
- Monitor interview sessions.
- Review candidate answers and monitoring events.

### 3.3 Candidate Interview Interface

Candidates can:

- Join interviews using invitation links.
- View assigned technical questions.
- Submit typed answers.
- Record spoken answers.
- Use typed-answer functionality as a fallback.
- Complete assigned interview sessions.

### 3.4 Camera-Based Monitoring

The system integrates browser camera access and computer-vision-based monitoring.

Implemented monitoring capabilities include:

- Face absence detection.
- Multiple-face detection.
- Camera availability monitoring.
- Camera preview through WebRTC.
- Monitoring event generation and reporting.

The system records monitoring indicators rather than treating them as conclusive proof of misconduct.

### 3.5 Identity Verification Workflow

The platform includes a reference-photo-based identity review workflow.

- Recruiters can register a reference photograph for an interview session.
- Reference images are validated and stored privately on the server.
- A candidate camera frame can be submitted for a one-time identity review.
- The backend includes an ArcFace-based face comparison pipeline.
- Face alignment and normalized embedding comparison are supported by the identity service.

**Important:** The production similarity threshold has not been approved through a validation study. Therefore, the system does not claim verified identity matches by default.

### 3.6 Head-Pose and Gaze Indicators

The frontend includes a MediaPipe-based head-pose and gaze processing integration.

The intended indicators include:

- Facing forward.
- Head turned.
- Head tilted.
- Looking near the screen.
- Gaze away.

These are approximate informational indicators, not reliable attention detection or proof of suspicious behaviour.

The required Face Landmarker model asset must be supplied locally for this functionality to become available.

### 3.7 Local Speech-to-Text

InterviewShield integrates the Whisper Tiny English model through Transformers.js.

Features include:

- Browser-based speech-to-text processing.
- Local model preparation.
- Audio recording through the browser.
- Speech transcription using a browser worker.
- Local model caching for subsequent use.
- Typed-answer fallback.

The audio is processed locally in the candidate's browser. Only the edited answer text is submitted through the answer API.

### 3.8 Browser Activity Monitoring

The platform monitors selected browser events, including:

- Tab visibility changes.
- Window focus loss.
- Fullscreen exit.
- Copy attempts.
- Paste attempts.
- Print attempts.
- Large paste events.

These events are sent to the backend and displayed in the recruiter's monitoring interface.

### 3.9 Real-Time Monitoring Dashboard

Recruiters can access:

- Candidate webcam preview.
- Monitoring event feed.
- Candidate answers.
- Interview session information.
- Risk assessment results.
- Identity review status.

Socket.IO is used for real-time event communication, while WebRTC provides candidate-to-recruiter video streaming.

---

## 4. AI and Machine Learning Components

InterviewShield combines machine-learning integrations with rule-based monitoring and event analysis.

| Component | Technology | Purpose |
|---|---|---|
| Speech recognition | Whisper Tiny English | Convert spoken answers into text |
| Face detection | MediaPipe integration | Identify face presence and multiple-face activity |
| Identity comparison | ArcFace pipeline | Compare candidate and reference-face embeddings |
| Face landmarks | MediaPipe Face Landmarker | Support head-pose and approximate gaze indicators |
| Risk assessment | Custom JavaScript engine | Calculate review-priority scores |
| Answer-assistance review | Rule-based analysis | Identify relevant copy-paste evidence around answer submission |

### Speech Recognition

The Whisper Tiny English model is integrated using Transformers.js.

The model is prepared in the browser and executes through a browser worker. Its purpose is to convert candidate speech into editable text without requiring continuous remote audio processing.

### Computer Vision

MediaPipe-based computer vision integration supports face monitoring and multiple-face detection.

The identity-review pipeline also includes face alignment and ArcFace embedding comparison, subject to model availability and validation.

### Rule-Based Risk Assessment

A custom risk-scoring engine evaluates monitoring events using predefined weights, event limits, duplicate handling and severity categories.

The result is an explainable review-priority score rather than a machine-learning prediction.

---

## 5. System Architecture

The application follows a client-server architecture.

### Frontend Layer
- React-based recruiter and candidate interfaces.
- Camera and microphone access.
- Browser event monitoring.
- Local speech recognition.
- WebRTC video communication.

### Backend Layer
- Node.js and Express REST API.
- JWT authentication and authorization.
- Interview and question management.
- Monitoring-event processing.
- Risk-score calculation.
- Identity-review services.
- Socket.IO communication.

### Database Layer
- MySQL relational database.
- User accounts.
- Interview sessions.
- Questions and categories.
- Candidate answers.
- Monitoring events.
- Invitation tokens.
- Reference-photo metadata.

### Communication Flow

1. Recruiter creates an interview session.
2. Backend stores session and selected questions.
3. Recruiter generates an invitation link.
4. Candidate joins through the invitation.
5. Candidate camera and microphone are accessed with permission.
6. Browser monitoring events are generated.
7. Backend validates and stores relevant events.
8. Risk assessment is recalculated.
9. Recruiter dashboard receives updated information.
10. Candidate answers are stored and made available to the recruiter.

---

## 6. Technology Stack

### Frontend
- React.js
- JavaScript
- Vite
- HTML5
- CSS3

### Backend
- Node.js
- Express.js
- REST APIs
- Socket.IO

### AI / ML and Computer Vision
- Hugging Face Transformers.js
- Whisper Tiny English
- MediaPipe Tasks Vision
- ArcFace-based identity comparison pipeline
- ONNX-based model integration

### Database
- MySQL 8+
- MySQL2

### Authentication and Communication
- JSON Web Tokens (JWT)
- bcryptjs
- WebRTC
- Socket.IO

### Development and Testing
- Visual Studio Code
- Git and GitHub
- MySQL Workbench
- Node.js built-in testing framework

---

## 7. Project Structure

```text
InterviewShield/
│
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── api/
│   │   ├── config/
│   │   └── utils/
│   ├── public/
│   ├── test/
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── sockets/
│   │   └── server.js
│   ├── test/
│   └── package.json
│
├── database/
│   ├── schema.sql
│   ├── seed.sql
│   └── migrations/
│
├── shared/
│   └── riskScoring.js
│
├── tools/
│
├── README.md
├── TESTING.md
├── IDENTITY_AND_GAZE_FEATURES.md
└── RISK_SCORING_POLICY.md
```

*The structure above is a simplified architectural overview.*

---

## 8. How the System Works

### Recruiter Workflow

1. Register or log in using a recruiter account.
2. Create an interview session.
3. Select technical questions.
4. Register a reference photograph when using the identity-review workflow.
5. Generate a candidate invitation link.
6. Monitor the candidate's interview.
7. Review answers, monitoring events and risk assessments.

### Candidate Workflow

1. Open the invitation link.
2. Register or log in using a candidate account.
3. Join the assigned interview.
4. Allow camera and microphone permissions.
5. View and answer technical questions.
6. Submit typed or transcribed answers.
7. Complete the interview.

### Real-Time Communication

Socket.IO handles authenticated session communication, monitoring-event updates and WebRTC signaling.

WebRTC is used to transmit the candidate's webcam stream to the recruiter dashboard.

---

## 9. Risk Assessment

InterviewShield uses a custom rule-based risk-scoring engine.

The scoring engine considers monitoring events and assigns predefined weights with per-event limits.

Examples:

| Monitoring event | Weight |
|---|---:|
| Tab hidden | 3 |
| Window blur | 2 |
| Fullscreen exit | 5 |
| Copy attempt | 5 |
| Paste attempt | 5 |
| Print attempt | 8 |
| Face absent | 5 per duration step |
| Large paste | 8 |
| Multiple faces | 20 |

The engine also includes duplicate-event handling and correlated-event limits.

### Risk Priority Levels

| Score | Priority |
|---|---|
| 0–19 | Low |
| 20–59 | Medium |
| 60–100 | High – Review recommended |

The risk score is calculated from persisted monitoring events and is accompanied by explanations of contributing signals.

**Important:** A high score does not establish cheating. Browser events and camera indicators can have legitimate explanations and must be reviewed by a human.

For the complete scoring methodology, see [RISK_SCORING_POLICY.md](RISK_SCORING_POLICY.md).

---

## 10. Database Design

InterviewShield uses MySQL for persistent application data.

The database includes entities for:

- Users and authentication.
- Question categories.
- Technical questions.
- Question keywords.
- Interview sessions.
- Invitation tokens.
- Identity reference-photo metadata.
- Session-specific questions.
- Candidate answers.
- Answer evaluations.
- Monitoring events.

The schema and seed data are maintained in the `database/` directory.

---

## 11. Installation and Setup

### Prerequisites

- Node.js 20 or later.
- MySQL 8 or later.
- npm.
- Git.
- A modern browser with camera and microphone support.

### Step 1: Clone the Repository

```bash
git clone https://github.com/Sripradha-03/InterviewShield.git

cd InterviewShield
```

### Step 2: Configure the Database

Open MySQL Workbench or MySQL CLI and execute:

```sql
SOURCE /absolute/path/to/InterviewShield/database/schema.sql;

SOURCE /absolute/path/to/InterviewShield/database/seed.sql;
```

For an existing database that predates the identity reference-photo table, apply the required migration:

```sql
SOURCE database/003_identity_reference_photos.sql;
```

### Step 3: Configure the Backend

```bash
cd server
```

Create your environment file using the example:

```powershell
Copy-Item .env.example .env
```

Configure the database credentials, JWT secret and other required environment variables in `server/.env`.

Install dependencies and start the server:

```bash
npm install

npm run dev
```

### Step 4: Configure the Frontend

Open another terminal:

```bash
cd client

npm install

npm run dev
```

Open the Vite development URL displayed in the terminal, usually:

```text
http://localhost:5173
```

### Step 5: Verify the Backend

```text
http://localhost:4000/api/health
```

The backend health endpoint should respond successfully when the server is running.

### Step 6: Run the Application

- Open the frontend in a browser.
- Create a recruiter account.
- Create an interview.
- Generate an invitation link.
- Open the invitation using a separate candidate account.
- Test the interview workflow.

For cross-device camera and microphone access, configure trusted HTTPS on the local network. Refer to the existing project setup documentation for certificate and LAN instructions.

---

## 12. Testing

InterviewShield uses Node.js built-in testing facilities.

Run frontend tests:

```bash
cd client
npm test
npm run build
```

Run backend tests:

```bash
cd server
npm test
```

Additional manual testing is necessary for:

- Camera and microphone permissions.
- WebRTC video streaming.
- HTTPS and cross-device access.
- MySQL integration.
- Local Whisper model preparation and transcription.
- Face detection.
- Browser activity monitoring.
- Candidate answer submission.

See [TESTING.md](TESTING.md) for the detailed test coverage and verification instructions.

---

## 13. Privacy and Security

Privacy is an important consideration in InterviewShield.

- Passwords are hashed before storage.
- Protected APIs use JWT authentication.
- Interview access is restricted using session ownership checks.
- Invitation tokens are stored as SHA-256 hashes.
- Reference photographs are stored privately on the server.
- Candidate webcam frames used for identity review are not persisted by that feature.
- Local speech transcription keeps audio processing in the candidate's browser.
- CORS is restricted to configured origins.

The application requires camera and microphone permissions from the browser.

---

## 14. Current Limitations

InterviewShield is currently a local development MVP and has limitations:

- It is not a production-ready proctoring solution.
- Reliable speaker identification and multiple-speaker detection are not implemented.
- AI-generated-answer detection is not implemented.
- The identity-verification threshold requires validation and approval.
- The MediaPipe Face Landmarker asset must be supplied locally for head-pose and gaze processing.
- Browser-based monitoring cannot capture every possible user action.
- Whisper Tiny English may have transcription limitations in noisy environments and with different accents.
- TURN server configuration and production deployment are not yet included.

All automated monitoring results should be treated as indicators requiring human review.

---

## 15. Future Enhancements

- Complete and validate face identity verification.
- Integrate and validate head-pose and gaze estimation.
- Explore reliable speaker diarization and multiple-speaker detection.
- Improve AI-assisted answer review with validated methods.
- Introduce more comprehensive interview analytics.
- Add advanced candidate performance evaluation.
- Improve deployment and scalability.
- Strengthen security, authorization and production monitoring.

---

## 16. Project Information

**Project Name:** InterviewShield  
**Category:** Artificial Intelligence, Machine Learning, Computer Vision and Full-Stack Development  
**Project Type:** Web-Based Interview Integrity and Monitoring Platform

**GitHub Repository:**  
https://github.com/Sripradha-03/InterviewShield

---

*InterviewShield aims to combine practical AI integrations and real-time web technologies to improve transparency and reliability in remote technical interviews.*
