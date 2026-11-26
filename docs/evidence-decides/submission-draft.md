# AI Teaches. Code Grades. Evidence Decides.

*An incident report on the IT training platform that needed its own troubleshooting lesson.*

I built ByteGeist Support Lab to teach aspiring IT professionals the difference between guessing and troubleshooting. Learners investigate simulated support tickets, collect evidence in a terminal, diagnose the issue, and propose a fix. Amazon Bedrock provides coaching, while deterministic code assigns the grade.

My rule was simple: **AI teaches. Code grades.**

Then I used the official AWS Agent Toolkit Well-Architected Review skill in Claude Code to inspect my own architecture. It surfaced a trust-boundary problem: my grading function was accepting the browser's description of the investigation instead of verifying the command history already stored on the server.

I treated it like an incident in my own lab. First, I reproduced the issue using the original Lambda code and a fictional DNS ticket. With correct written answers but no troubleshooting evidence, the learner earned 80/100. When the browser supplied unverified command claims, that became 100/100. No investigation had actually been recorded.

The problem was not the model. It was the architecture.

I kept the existing AWS serverless stack and made DynamoDB's session history the source of truth. The grading Lambda now verifies the session, counts only supported commands recorded on the server, and commits the deterministic grade using a conditional write before requesting optional Bedrock feedback. A retry can recover the committed grade without invoking the model again.

I repeated the tests using the actual application handlers and DynamoDB Local. The fabricated browser evidence earned zero troubleshooting points. Missing and nonexistent sessions were rejected before any model invocation. All five legitimate investigations still scored 100/100. Concurrent duplicate submissions produced a single committed grade and a single application-level coaching invocation.

The verification included 36 unit and regression tests, local DynamoDB integration, and frontend build and lint checks. The local tests used a stub for Bedrock, so the results demonstrate application behavior and database conditions, not live cloud latency or measured AWS cost savings.

This is still a practice lab, not a proctored exam. The change does not prevent learners from learning answers and trying again. It ensures the troubleshooting component rewards recorded evidence, not unsupported claims.

Support Lab teaches its learners to gather evidence, verify it, and only then reach a conclusion. The AWS Well-Architected Review reminded me to apply exactly the same discipline to my own software.

**AI teaches. Code grades. Evidence decides.**

Project: https://github.com/kcasko/bytegeist-support-lab

Publishing gate: add the verified deployment result and final demo link; do not present local results as live AWS measurements.
