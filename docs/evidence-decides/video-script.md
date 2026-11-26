# Troubleshootception: timed narration and shot list

Draft preview with temporary offline synthetic narration. Replace with original recorded voice for submission. Historical baseline is a local reproduction; corrected application is captured live.

| Time | Scene | Narration |
| --- | --- | --- |
| 0:00-0:17 | 01-title | I built a troubleshooting lab to teach people how to solve IT problems. Then AWS handed me a support ticket for my own application. Assigned technician: me. Suspected root cause: also me. Welcome to Troubleshootception. |
| 0:17-0:34 | 02-purpose | As a software engineering student changing careers, I wanted a safe place to practice real IT troubleshooting. ByteGeist Support Lab uses simulated incidents, a terminal, and Amazon Bedrock coaching. Deterministic code assigns the grade, not the model. |
| 0:34-0:52 | 03-review | For the challenge, I ran the official AWS Agent Toolkit Well-Architected Review skill in Claude Code. It assessed fifty-seven framework questions and identified a misplaced trust boundary. The browser could claim it had run commands the server had never recorded. |
| 0:52-1:11 | 04-before | I reproduced the issue using the original Lambda handler. Correct written answers were worth eighty points. Add unverified troubleshooting claims and suddenly the score was one hundred, with zero server session reads. Apparently, trust me, bro was our evidence policy. |
| 1:11-1:35 | 05-architecture | The fix was not another AI model or a new database. Lambda now reads the matching, unexpired DynamoDB session. Only supported commands recorded by the server count. A conditional write commits one grade against that evidence, and optional Bedrock feedback comes afterward. An identical retry returns the saved grade. |
| 1:35-1:54 | 06-after | On the deployed application, correct written answers without recorded investigation now earn eighty, not a hundred. Even when the API receives the original unverified claims, the score stays eighty. Missing and nonexistent sessions are rejected. The browser no longer gets to grade its own homework. |
| 1:54-2:11 | 07-legitimate | Now compare that with a legitimate investigation in the same simulated incident. Four supported commands, correct written answers, and the learner earns the full hundred points. All five scenarios passed. We fixed the trust boundary without changing the learning experience. |
| 2:11-2:32 | 08-proof | Here are the receipts: thirty-six local regression tests, forty-three successful live API requests, five perfect legitimate walkthroughs, and desktop and mobile browser checks. This is a practice lab, not exam proctoring. The result is more meaningful feedback for learners, with no extra AWS service needed. |
| 2:32-2:50 | 09-close | The lab teaches learners to gather evidence, verify it, and then act. AWS reminded me to do the same thing. Incident resolved. Developer remains under observation. AI teaches. Code grades. Evidence decides. |

Preview runtime: 2:50. Final submission must remain under 3:00.
