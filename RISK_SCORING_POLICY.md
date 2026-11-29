# InterviewShield risk-scoring policy

Policy version: `risk-v3`

This score is a deterministic **review-priority indicator**, not a probability
and not a finding that a candidate cheated. Automated signals can have benign
explanations and require human review.

## Weights and caps

| Event type | Class | Severity | Weight | Per-type cap | Reasoning |
| --- | --- | --- | ---: | ---: | --- |
| `tab_hidden` | Weak | medium | 3 | 8 | A tab can be hidden for legitimate reasons. |
| `window_blur` | Weak | low | 2 | 8 | Focus can be lost accidentally or by normal OS behavior. |
| `fullscreen_exit` | Weak | medium | 5 | 10 | Fullscreen is browser-controlled and optional. |
| `possible_background_speech` | Weak, low confidence | medium | 0 | 0 | RMS activity cannot identify speech or a speaker. |
| `multiple_speakers` | Unavailable / unimplemented | medium | 0 | 0 | No speaker-identification detector is implemented; retained as context, never scored. |
| `camera_unavailable` | Availability only | low | 0 | 0 | Permission denial, ended tracks, and camera failures are not face absence and add no points. |
| `copy_attempt` | Weak | low | 5 | 10 | A shortcut indicates detection, not confirmed successful copying or misuse. |
| `paste_attempt` | Weak | low | 5 | 10 | A shortcut/event indicates detection, not content origin or misconduct. |
| `print_attempt` | Weak | low | 8 | 16 | A shortcut/event indicates an attempted print action, not successful printing. |
| `face_absent` | Context-dependent | medium | 5 per duration step | 15 | Confirmed after 3 seconds; adds 5 per 10 seconds of sustained absence, capped at 15 per episode. Repeated events sharing `episodeId` use the longest duration once. |
| `large_paste` | Context-dependent | medium | 8 | 16 | Paste does not prove where content came from. |
| `multiple_faces` | Potentially stronger indicator | high | 20 | 60 | Repeated detector indications warrant review but are not identity proof. |

Priority thresholds:

- `low`: score 0–19
- `medium`: score 20–59
- `high`: score 60–100, displayed as **Review recommended**

## Correlation and duplicate handling

- Exact duplicate event IDs are counted once.
- New client deliveries carry an event ID persisted in the event details; a
  repeat delivery with the same ID is ignored even after the short cooldown.
- Events without IDs use a deterministic fingerprint of event type, timestamp,
  and structured details.
- The existing server event service still applies its three-second same-type
  persistence cooldown.
- Session event writes are serialized in-process before applying that cooldown,
  preventing duplicate check/insert races in the current single-server deployment.
- New face-absence events carry a detector `episodeId` and `durationMs`; repeated
  events from one episode score once using the longest confirmed duration.
  Episodes shorter than 3 seconds are not scored. Historical confirmed rows
  without an episode ID retain the legacy 5-point contribution per persisted row.
- The backend calculates assessments from all persisted rows scoped to the
  authorized session. The recruiter UI displays that server assessment and does
  not calculate a parallel score.
- Realtime assessments are emitted only after persistence and recomputation
  succeed. Refresh recomputes the score from persisted rows.
- `tab_hidden` and `window_blur` are treated as one correlated context cluster
  with a combined maximum contribution of 8 points.
- When that cluster cap applies, the individual `tab_hidden` and `window_blur`
  evidence entries report zero effective contribution plus their raw contribution;
  `evidenceSummary.correlatedContext` reports the single effective capped
  contribution. This keeps the explanation totals consistent with the score.
- Every other event type has its own cap, preventing indefinite score growth.
- Unknown and malformed events are ignored and counted in `ignoredEventCount`;
  they do not create evidence or score.

## Explanation contract

`calculateRiskScore()` returns:

- `score`: integer from 0 through 100.
- `priority`: `low`, `medium`, or `high`.
- `reviewRecommended`: true only for high priority.
- `reasons`: human-readable reason objects with contributing event IDs where
  available.
- `evidenceSummary`: unique event count, ignored count, per-type counts,
  contributions, and caps.
- `limitations`: the non-proof limitation statement shown to recruiters.
- `policyVersion`: `risk-v3`.

The engine has no cross-session state. The server queries only the selected
authorized session's persisted events and also rejects explicitly mismatched
session IDs when a session scope is supplied.

## Answer-assistance review indicator

The answer panel has a separate derived indicator with policy version
`answer-assistance-v1`. It is not an AI detector and adds **0 additional risk
points**. Existing copy/paste/large-paste events retain their normal risk
weights; the derived indicator prevents that evidence from being scored again.

- Window: 15 seconds before the answer's persisted `submittedAt` timestamp.
- Required scope: matching `sessionQuestionId` in event details and the answer.
- Relevant evidence: `copy_attempt`, `paste_attempt`, and `large_paste`.
- Incident merge window: 1.5 seconds, so a paste shortcut and its large-paste
  browser event are explained as one incident.
- Missing timestamps, missing question identity, unknown events, and events from
  another question are excluded.
- Trigger wording: “Possible external assistance — review recommended”.
- No percentage or probability is displayed.
- Without sufficient matched evidence, the panel says “Insufficient evidence to
  assess AI assistance.”

This indicator does not establish AI authorship, external assistance, or
cheating. A paste event alone is only a low-confidence behavioral signal.
