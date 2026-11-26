# Additional hardening: bounded AI usage

The second official review confirmed the grading finding F1 was remediated, but identified a separate cost/abuse risk on the public demo. This follow-up is intentionally scoped to demand control, not a new authentication system or a claim of complete security.

## Controls

- API Gateway HTTP API: default per-route throttling (10 requests/second, burst 20). More conservative overrides for session creation, final grading and coaching (2 requests/second, burst 6, 6 and 4 respectively). Gateway throttling is best effort, not a hard budget.
- Coaching: 30 attempted coaching requests per session, including failures. A DynamoDB conditional update reserves the slot before model invocation; existing sessions without a counter derive their initial count from previous recorded coaching turns.
- Daily admission: at most 150 coaching requests and 100 final-feedback requests per UTC calendar day, across all public sessions. The existing session table stores separate TTL-enabled counter items, with atomic conditional increments. A full or unavailable counter prevents model calls. Counter items cannot act as learner sessions.
- Coach: at most two explicit model calls per admitted request (initial response plus one repair), no SDK retries and a shared 8-second client-side deadline. Final feedback already used one call, no SDK retries and an 8-second deadline.
- Final grading: commits the deterministic grade before requesting model admission; exhausting the daily allowance or encountering a quota-store failure does not invalidate the score.

The maximum application-level model attempts for requests admitted on one UTC day is 400 (150 x 2 + 100 x 1). Requests near midnight may complete the following day; an abort is not a promise that server-side processing or billing immediately stops. This bounds demand, not dollars. Other AWS resources, requests, tokens and accounts can still incur costs. A malicious user can consume the shared AI allowance and temporarily deny coaching to others. Terminal and grading remain available subject to normal API capacity. Failed or ambiguous reservations can consume quota conservatively. No budget alert, authentication or load test was added.

## Verification

The original 36 tests passed again, plus four targeted tests (40 total). A separate run against actual DynamoDB Local used mock Bedrock and verified that 12 concurrent attempts against a quota of 3 admit exactly 3, two competing requests for the last session slot admit exactly one, exhausted daily coaching quota prevents model calls, and exhausted final-feedback quota still permits deterministic grading and identical replays. All five legitimate scenario walkthroughs retained 100/100. SAM validation and the build passed.

Production quotas must not be exhausted merely to demonstrate them. Use a bounded live smoke test to verify normal coaching and grading, observe counter advancement via read-only DynamoDB access, and inspect deployed stage settings. The contention and cap tests intentionally run only against DynamoDB Local.

## Production verification

CloudFormation returned UPDATE_COMPLETE on November 26, 2026. The change set modified only two Lambda functions, the HTTP API and its stage, without replacements. Read-back confirmed every configured route throttle. The bounded 9-request live smoke passed: one coaching request reserved one session slot; both daily counters advanced; the legitimate scenario scored 100/100; identical replay returned the stored response; closed coaching was rejected. See [cost-guards-live.json](cost-guards-live.json). An independent source reviewer found no blocking issues; concurrency and exhaustion tests were deliberately local.
