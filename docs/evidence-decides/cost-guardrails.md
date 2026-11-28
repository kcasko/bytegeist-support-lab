# Additional hardening: bounded AI usage

The second official review confirmed the grading finding F1 was remediated, but identified a separate cost/abuse risk on the public demo. This follow-up is intentionally scoped to demand control, not a new authentication system or a claim of complete security.

## Controls

- API Gateway HTTP API: default per-route throttling (10 requests/second, burst 20). More conservative overrides for session creation, final grading and coaching (2 requests/second, burst 6, 6 and 4 respectively). Gateway throttling is best effort, not a hard budget.
- Coaching: 30 attempted coaching requests per session, including failures. A DynamoDB conditional update reserves the slot before model invocation; existing sessions without a counter derive their initial count from previous recorded coaching turns.
- Daily admission: at most 300 coaching requests (raised from 150 on 2026-11-27; see below) and 100 final-feedback requests per UTC calendar day, across all public sessions. The existing session table stores separate TTL-enabled counter items, with atomic conditional increments. A full or unavailable counter prevents model calls. Counter items cannot act as learner sessions.
- Coach: at most two explicit model calls per admitted request (initial response plus one repair), no SDK retries and a shared 8-second client-side deadline. Final feedback already used one call, no SDK retries and an 8-second deadline.
- Final grading: commits the deterministic grade before requesting model admission; exhausting the daily allowance or encountering a quota-store failure does not invalidate the score.

The maximum application-level model attempts for requests admitted on one UTC day is 700 (300 x 2 + 100 x 1); it was 400 at the original 150 cap. Requests near midnight may complete the following day; an abort is not a promise that server-side processing or billing immediately stops. This bounds demand, not dollars. Other AWS resources, requests, tokens and accounts can still incur costs. A malicious user can consume the shared AI allowance and temporarily deny coaching to others. Terminal and grading remain available subject to normal API capacity. Failed or ambiguous reservations can consume quota conservatively. No budget alert, authentication or load test was added.

## Shared quota limitations

- The daily counters are global, not per visitor. With route throttling at 2 requests/second, one client can exhaust the 300 daily coaching admissions in roughly 150 seconds. Every later visitor that UTC day sees "today's AI coaching capacity" until midnight UTC (7 PM Eastern during standard time). Terminal commands, grading and replay keep working.
- The per-session slot is reserved before the daily slot. A request rejected only because the daily cap is full still uses one of that session's 30 coaching slots, including across a UTC rollover. This is an availability trade-off, not a cap bypass.
- Throttling and counters bound model demand. They are not identity, abuse detection or a dollar ceiling. The template does not configure an AWS Budget alarm.

## Daily cap change: 150 to 300 coaching requests (applied)

Prices were read from the AWS Price List API (us-east-1, on-demand) on 2026-11-27: Nova Micro input $0.035 per 1M tokens and output $0.14 per 1M tokens. CloudWatch `AWS/Bedrock` metrics for `amazon.nova-micro-v1:0` over the prior 14 days recorded 14 invocations, 16,955 input tokens and 1,247 output tokens. That is about 1,211 input and 89 output tokens per call. The sample is small and mixes coaching and final feedback. The raw capture is in [bedrock-usage-sample.json](bedrock-usage-sample.json).

| Daily coaching cap | Typical estimate (measured average, 1 call per request) | Stress scenario (2 attempts per request, assumed 14K input + 1,200 output tokens each) |
| --- | --- | --- |
| 150 (previous) | ~$0.008/day | ~$0.20/day |
| 300 (current) | ~$0.016/day | ~$0.39/day |

The stress scenario is an assumption, not a proven upper bound. The code caps the transcript characters, the number of history messages, learner message length and output tokens. It does not cap total input tokens, and earlier assistant replies in the history are not length-limited. Final feedback is a separate estimate (about $0.02/day at 100 requests, assuming ~4K input tokens). The model rate and the no-retry, two-attempt limits are enforced in code; the dollar figures are not. Lambda, API Gateway, DynamoDB and log charges are small but not included. The change is one constant (`COACH_DAILY_LIMIT`); atomic reservation, the 30-request per-session limit, throttling and model safeguards are unchanged. It doubles the admissions needed to fill the shared pool; one client can still exhaust it.

## Verification

The original 36 tests passed again, plus four targeted tests (40 total). A separate run against actual DynamoDB Local used mock Bedrock and verified that 12 concurrent attempts against a quota of 3 admit exactly 3, two competing requests for the last session slot admit exactly one, exhausted daily coaching quota prevents model calls, and exhausted final-feedback quota still permits deterministic grading and identical replays. All five legitimate scenario walkthroughs retained 100/100. SAM validation and the build passed.

Production quotas must not be exhausted merely to demonstrate them. Use a bounded live smoke test to verify normal coaching and grading, observe counter advancement via read-only DynamoDB access, and inspect deployed stage settings. The contention and cap tests intentionally run only against DynamoDB Local.

## Production verification

CloudFormation returned UPDATE_COMPLETE on November 26, 2026. The change set modified only two Lambda functions, the HTTP API and its stage, without replacements. Read-back confirmed every configured route throttle. The bounded 9-request live smoke passed: one coaching request reserved one session slot; both daily counters advanced; the legitimate scenario scored 100/100; identical replay returned the stored response; closed coaching was rejected. See [cost-guards-live.json](cost-guards-live.json). An independent source reviewer found no blocking issues; concurrency and exhaustion tests were deliberately local.
