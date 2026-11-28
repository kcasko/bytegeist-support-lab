<!-- Published 2026-11-28: https://builder.aws.com/project/3MiqnD7ZrWx6gMWourytrtjOWR0/troubleshootception-the-troubleshooting-lab-that-needed-troubleshooting -->

*AI teaches. Code grades. Evidence decides.*

**Incident #0001**

- Reported issue: Suspiciously perfect grades.
- Assigned technician: Me.
- Suspected root cause: Also me.

I built ByteGeist Support Lab because I wanted aspiring IT professionals like myself to have somewhere safe to practice troubleshooting. The lab gives learners five simulated IT incidents, a terminal, and an AI troubleshooting buddy powered by Amazon Bedrock. The buddy teaches; deterministic code grades the diagnosis, resolution, and investigation.

Then AWS challenged me to troubleshoot the troubleshooting application.

Welcome to Troubleshootception.

**Watch the 2:17 before-and-after** ([YouTube](https://youtu.be/kaQChSyiIw0))

## The perfect score that shouldn't exist

For the challenge, I ran the official AWS Agent Toolkit `aws-well-architected-review` skill in Claude Code. The skill invocation and validated framework inventory are recorded in [review-evidence.json](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/review-evidence.json). The review assessed all 57 framework questions using a freshly validated inventory. Assessed, not passed: most came back partially implemented, which is about right for a student project. One high-risk finding stood out: the scoring Lambda trusted command claims from the browser instead of verifying the server's own session history (SEC11, SEC07 and REL04).

I had previously acknowledged the limitations of client-side grading evidence, but the review connected that weakness to security and reliability and gave me a concrete remediation target. I chose this recommendation first because a troubleshooting lab that rewards an investigation that never happened undermines its own educational purpose. Fixing it mattered more than adding another feature.

I reproduced the issue against the original Lambda handler using local SDK stubs. Correct written answers without investigation earned 80/100. With unverified browser claims, the same answers earned 100/100. The handler never read a server session.

![Before: the original Lambda awarded 100/100, including 20/20 troubleshooting credit, with zero server session reads](https://raw.githubusercontent.com/kcasko/bytegeist-support-lab/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/visuals/04-before.png)

Apparently, "trust me, bro" isn't an architectural best practice.

## Stop letting the browser grade its own homework

The existing architecture already had what I needed: API Gateway, Lambda, DynamoDB session records and Amazon Bedrock. I did not need another database or another AI model.

The browser now sends a session identifier and the learner's written answers. Lambda validates the matching, unexpired DynamoDB session and awards troubleshooting credit only for supported simulated commands recorded on the server. A conditional write commits one deterministic grade against the verified evidence before optional Bedrock feedback runs. Identical retries recover the stored grade; conflicting submissions are rejected.

![Before and after grading flow: the browser no longer supplies evidence; Lambda reads the DynamoDB session and commits a grade before optional Bedrock feedback](https://raw.githubusercontent.com/kcasko/bytegeist-support-lab/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/visuals/05-architecture.png)

If Bedrock fails, the committed grade survives. The submit Lambda's new permissions are limited to reading and updating the existing session table.

## The receipts

| Test | Before | After |
| --- | --- | --- |
| Correct answers plus unverified browser claims | 100/100; 20 unearned evidence points | 80/100; 0 evidence points |
| Missing or nonexistent session | Accepted | Rejected |
| Identical repeat submission | Grading and coaching path repeated | Saved grade returned |
| Legitimate investigations | Prior walkthroughs succeeded | All five still earn 100/100 |

The before results came from the unmodified historical Lambda with SDK transports stubbed. After local validation with DynamoDB Local and a Bedrock stub, I deployed the fix and ran the bounded live AWS API checks: 43/43 requests behaved as expected. All five legitimate scenarios earned 100/100. Desktop Chromium and an emulated iPhone 13 viewport also passed browser checks, along with 36 local unit and regression tests.

![After: the same written answers on the live AWS deployment score 80/100 with 0/20 verified troubleshooting](https://raw.githubusercontent.com/kcasko/bytegeist-support-lab/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/visuals/06-after.png)

![Regression check: a real investigation with four recorded commands still earns 100/100](https://raw.githubusercontent.com/kcasko/bytegeist-support-lab/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/visuals/07-legitimate.png)

The local concurrent-submission test confirmed one grade commit and one application-level model invocation. I have not measured cloud cost savings, and this is not an exam-proctoring system. It is a practice lab where learners should receive credit for the evidence they actually collect.

A second run of the official review skill confirmed that the original grading trust-boundary finding was remediated. It did not declare the whole architecture secure; the related questions still have other open items.

## One more support ticket

The follow-up review also raised a separate concern about public AI demand. I added API throttling, atomic per-session and daily AI request limits, and bounded model calls. The deterministic grade remains available when optional AI feedback is unavailable. Four additional unit tests, real DynamoDB Local quota-contention checks, and nine bounded live API requests verified the follow-up. This bounds model demand, not dollars.

A final hardening pass rejected malformed request bodies and whitespace-only answers before database access and fixed a frontend race when opening incidents. That release passed 68 local tests and 17 bounded live API requests ([release verification](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/release-verification.json)).

Incident #0002: Prevent the AWS bill from becoming the next troubleshooting scenario.

## Incident resolved

I built a help desk simulator and somehow became my own support ticket.

The lab teaches learners to gather evidence, verify it, and then act. The AWS review reminded me to hold my own architecture to the same standard. The benefit is better learning feedback, not a bigger cloud architecture.

**AI teaches. Code grades. Evidence decides.**

Developer remains under observation.

Video: [youtu.be/kaQChSyiIw0](https://youtu.be/kaQChSyiIw0)

Live application: [supportlab.casko.dev](https://supportlab.casko.dev/)

Source and evidence (frozen release commit `2e0c729`): [github.com/kcasko/bytegeist-support-lab](https://github.com/kcasko/bytegeist-support-lab/tree/2e0c7296d7e98946bfaeb31731eb7019503ef7d8)

[Incident report](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/incident-report.md) | [Original review evidence](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/review-evidence.json) | [Historical baseline](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/before.json) | [Live verification](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/live-results.json) | [Second review](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/post-review-evidence.json) | [Cost-control verification](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/cost-guards-live.json) | [Release verification](https://github.com/kcasko/bytegeist-support-lab/blob/2e0c7296d7e98946bfaeb31731eb7019503ef7d8/docs/evidence-decides/release-verification.json)
