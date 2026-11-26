# Troubleshootception: Incident report #0001

**AI Teaches. Code Grades. Evidence Decides.**

Status: remediation deployed and verified on AWS. Public submission pending.

## Review trigger and finding

The official AWS Agent Toolkit skill `aws-well-architected-review` ran in Claude Code on the Support Lab repository. Quick mode assessed 57/57 questions from a fresh, validated AWS framework manifest (261 best practices in the inventory, not individually assessed). The corpus came from AWS's live table-of-contents JSON on 2026-11-26 03:12:03 UTC. The review identified a grading trust-boundary issue under SEC11 (application security), SEC07 (data classification), and REL04 (prevent failures). The review was source-based; live AWS configuration was not asserted. Finding F1 was rated high risk. Previous project documentation acknowledged client-side grading limitations; the review prioritized them for remediation.

The baseline is commit `f4c233b8d4939e7324617560d35f37a622a98f02`. The original grading Lambda used client-provided command claims. A learner with correct written answers could receive 20 unearned troubleshooting points. Invalid sessions also reached the optional coaching path.

## Remediation

- The browser submits its session identifier and written answers; its transcript is not accepted as grading evidence.
- The grading Lambda performs a consistent read of the matching unexpired DynamoDB session. Only supported simulated commands recorded on the server count. Help, unsupported attempts, and duplicates do not inflate the score.
- A conditional write commits the deterministic grade once against the exact evidence snapshot; a concurrent evidence change must be retried rather than silently graded.
- Identical replays return the stored grade, while a different submission on the same session is rejected.
- Optional Bedrock feedback occurs only after the grade is committed, with a bounded request time and no SDK retries for final feedback. Model failure does not invalidate the score. Concurrent identical requests may see placeholder feedback until the first request finishes; the grade is identical.
- Submitted and expired sessions cannot record new commands or coaching state. The terminal recording path caps a session at 50 commands.
- IAM grants the submit Lambda only GetItem and UpdateItem on the existing session table, in addition to its existing scenario and Bedrock permissions. No new AWS service or database is required.

## Before and after (measured locally)

| Case | Before | After |
| --- | --- | --- |
| Browser claims all recommended commands; no actual recorded commands; written answers correct | 100/100, 20 unearned troubleshooting points | 80/100, 0 troubleshooting points, valid empty session |
| No session identifier | 200, grading and model path reached | 400, zero model calls |
| Nonexistent session identifier | 200, grading and model path reached | 404, zero model calls |
| Repeated submission | each accepted and model path reached | original grade returned, zero additional model calls |
| Actual supported walkthroughs | prior historical live test documented 100/100 on all five | all five 100/100 against DynamoDB Local, one model stub call despite concurrent submissions |

The before harness executes the unmodified historical Lambda with SDK transport stubs. The after integration uses the actual start-session, run-command, submit and coach handlers against AWS DynamoDB Local over loopback, with a Bedrock stub; it verifies real DynamoDB conditional-write semantics, including concurrent submits. Neither test calls cloud Bedrock. The 22 submit tests and 14 Buddy regression tests pass, along with frontend ESLint and production build. The test suite also covers wrong/expired sessions, unsupported and duplicate evidence, a changing transcript, database failure, model failure, and feedback persistence failure.

## Deployed verification

CloudFormation reached UPDATE_COMPLETE; Amplify deployment job 25 succeeded and the published HTML and updated JavaScript were verified. On 2026-11-26 UTC, the bounded live API harness passed 43 requests (including expected rejection responses). Unverified browser claims in a valid empty session earned 80/100, with 0/20 troubleshooting credit. Missing and nonexistent sessions returned 400 and 404 without returning the answer key. Identical submission retries returned the saved response; changed submissions and post-submission command/coach writes were rejected. Each of the five legitimate scenario walkthroughs earned 100/100 and returned coaching feedback. See [live-results.json](live-results.json).

Chromium browser QA exercised the incident queue, session creation, guided troubleshooting, submission and retry on a 1440 px desktop viewport; an iPhone 13 emulated viewport exercised submission without evidence and retry. Both passed, with no unexpected HTTP or page errors and no horizontal document overflow in the three tested views. Submission requests contained only sessionId, diagnosis and solution. See [browser/results.json](browser/results.json). These are scoped checks, not an exhaustive cross-browser or accessibility audit.

## Independent post-remediation review

A second official AWS Agent Toolkit skill invocation in Claude Code on 2026-11-26 assessed all 57 questions against a newly validated framework inventory. The review confirmed that finding F1 is remediated in the reviewed grading path, using source inspection and the recorded local and live evidence. SEC11, SEC07 and REL04 remain partially implemented overall. This is not an AWS certification or a claim that every finding is resolved. The reviewer did not rerun tests or query AWS; a separate local rerun confirmed 22 submit and 14 coach tests passed. Five existing scenario seed files were also verified in Git. See [post-review-evidence.json](post-review-evidence.json). The detailed security report remains private.

## Visual evidence

Historical reproduction (local, SDK transports stubbed):

![Historical result with unverified evidence](visuals/04-before.png)

![Before and after grading architecture](visuals/05-architecture.png)

Corrected live application:

![No evidence earns zero troubleshooting points](visuals/06-after.png)

![Recorded investigation earns full credit](visuals/07-legitimate.png)

## Reproduce

Run from the repository root after installing dependencies for each backend and frontend package. The baseline harness needs the historical commit in Git history.

```powershell
node backend/submit-scenario/reproduce-baseline.mjs
npm test --prefix backend/submit-scenario
npm test --prefix backend/coach-scenario
npm run lint --prefix frontend
npm run build --prefix frontend
sam validate --lint --template-file infrastructure/template.yaml --region us-east-1
```

For the integration, start AWS DynamoDB Local with Java 17+ in memory, using a fresh test instance. Then set `SUPPORTLAB_LOCAL_DDB=http://127.0.0.1:18765` and run `node backend/submit-scenario/integration-dynamodb-local.mjs`. It refuses non-loopback endpoints and uses synthetic credentials and disposable table names. Stop the local database afterward. See AWS's official DynamoDB Local documentation for installation.

## Limits and remaining risks

This is evidence integrity for a practice application, not exam proctoring or user authentication. Learners can still read the educational feedback, learn the answers, and retry with a new session; keyword-based diagnosis and resolution scoring remain unchanged. Rate limiting and overall coach-history growth are separate review findings. A coaching request already in progress at submission may still incur its model call, although it cannot mutate the closed session. No claim is made that all possible abuse or cost risks are solved. Old cached frontend bundles lack the required session ID and must be refreshed after a coordinated deployment. The live tests verify the exercised application paths under deployed IAM permissions; they do not establish exhaustive IAM correctness, measured cloud latency or actual AWS savings.

## Follow-up hardening

After the official follow-up review, we separately deployed [bounded AI usage and request throttling](cost-guardrails.md). The 40-test suite and local contention checks passed, and a bounded live smoke confirmed normal coaching, grading and quota persistence. The new controls limit demand; they are not authentication or a hard dollar budget.
