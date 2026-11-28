# Troubleshootception: timed narration and shot list

ElevenLabs stock Roger narration (temporary voice; can be replaced by original recording). Actual footage is labeled. Historical baseline is local reproduction. Captions are aligned to local speech-recognition word timestamps; final human listening and caption review are pending. Loading footage was removed and the legitimate investigation is shown at 1.5x playback.

| Time | Scene | Narration |
| --- | --- | --- |
| 0:00-0:16 | 01-title | I built a troubleshooting lab to teach people how to solve IT problems. Then AWS handed me a support ticket for my own application. Assigned technician: me. Suspected root cause: also me. Welcome to Troubleshootception. |
| 0:16-0:34 | 02-purpose | As a software engineering student changing careers, I wanted a safe place to practice real IT troubleshooting. ByteGeist Support Lab offers five simulated incidents, a terminal, and Amazon Bedrock coaching. The AI teaches. Deterministic code assigns the grade. |
| 0:34-0:53 | 03-review | For the challenge, I ran the official AWS Agent Toolkit Well-Architected Review skill in Claude Code. It assessed fifty-seven framework questions. One finding stood out: the grading service trusted command claims from the browser, instead of checking what the server actually recorded. |
| 0:53-1:13 | 04-before | I reproduced the problem with the original Lambda handler, using local test doubles. Correct written answers earned eighty points. Add unverified command claims? Suddenly, one hundred out of one hundred. Zero server session reads. Apparently, trust me, bro, was our evidence policy. |
| 1:13-1:36 | 05-architecture | The fix didn't need another AI model or database. Lambda now reads the matching, unexpired DynamoDB session. Only supported commands recorded by the server count. A conditional write commits the grade before optional Bedrock feedback. An identical retry returns the saved grade. Even if the model fails, the grade survives. |
| 1:36-1:55 | 06-after | Same written answers. Same unverified claims. But now, eighty out of one hundred, with zero troubleshooting points. Missing sessions are rejected. The browser no longer gets to grade its own homework. This matters because collecting evidence is the entire point of troubleshooting. |
| 1:55-2:11 | 07-legitimate | Now watch a legitimate investigation. Four recorded commands, correct written answers, and the learner earns the full hundred points. All five scenarios passed. The fix rewards the investigation without changing how people learn. |
| 2:11-2:33 | 08-proof | Here are the receipts. Thirty-six tests and forty-three live API checks verified the grading fix. A second official review confirmed that specific finding was remediated. Additional cost guardrails brought the suite to forty passing tests, plus nine live smoke checks. No new cloud service. No claim of perfect security. |
| 2:33-2:50 | 09-close | The lab teaches learners to gather evidence, verify it, and then act. AWS reminded me to do the same thing. Incident resolved. Developer remains under observation. AI teaches. Code grades. Evidence decides. |

Preview runtime: 2:50. Final submission must remain under 3:00.

## Evidence attribution, 1:36-1:55 (v2 cut)

The narration is unchanged. The visuals now separate two different tests:

- **On-screen card (first 4 seconds):** "AFTER / ARCHIVED LIVE API CHECK", sourced to `live-results.json, 2026-11-26 (API request)`. That API request sent the same unverified command claims and got 80/100 with 0/20 troubleshooting. The corrected browser no longer sends claims at all, so the "same unverified claims" line refers only to this card.
- **Browser clip:** labelled "SEPARATE LIVE BROWSER DEMO / NO COMMANDS RUN / BROWSER SENDS ONLY SESSION + ANSWERS". It shows the same 0/20 troubleshooting outcome from an ordinary submission with no investigation.

Rendered by `_review/evidence-decides/video-captures/final-qa-attribution.py` to `Troubleshootception-QA-v2.mp4`. It runs 170.834 s, the same as the previous cut, and the earlier `Troubleshootception-QA.mp4` is preserved.
