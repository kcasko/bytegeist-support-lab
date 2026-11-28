import { test } from "node:test";
import assert from "node:assert/strict";
import { createOpenGuard, runGuardedOpen } from "./openGuard.js";

// Deterministic deferred promise: the test decides the resolution order.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// Minimal model of the screen state App.jsx keeps.
function harness(guard) {
  const screen = { scenario: null, sessionId: "", starting: false, errors: [] };
  const open = (id, { load, session }) => {
    const token = guard.next();
    return runGuardedOpen(guard, token, {
      loadScenario: load ? () => load.promise : undefined,
      beginScenario: (s) => {
        const scenario = s ?? { id };
        screen.scenario = scenario.id;
        screen.sessionId = "";
        screen.starting = true;
        return scenario;
      },
      createSession: () => session.promise,
      applySession: (x) => { screen.sessionId = x.sessionId; },
      onLoadError: (e) => screen.errors.push("load:" + e.message),
      onSessionError: (e) => screen.errors.push("session:" + e.message),
      onSettled: () => { screen.starting = false; },
    });
  };
  const returnHome = () => {
    guard.invalidate();
    Object.assign(screen, { scenario: null, sessionId: "", starting: false });
  };
  return { screen, open, returnHome };
}

test("late session from an earlier open cannot overwrite the latest incident", async () => {
  const { screen, open } = harness(createOpenGuard());
  const aLoad = deferred(), aSession = deferred();
  const bLoad = deferred(), bSession = deferred();
  const a = open("dns-001", { load: aLoad, session: aSession });
  const b = open("s3-003", { load: bLoad, session: bSession });

  aLoad.resolve({ id: "dns-001" });
  bLoad.resolve({ id: "s3-003" });
  await flush();
  bSession.resolve({ sessionId: "session-B" });
  await flush();
  aSession.resolve({ sessionId: "session-A" }); // arrives last
  await Promise.all([a, b]);

  assert.equal(screen.scenario, "s3-003");
  assert.equal(screen.sessionId, "session-B");
  assert.equal(screen.starting, false);
  assert.deepEqual(screen.errors, []);
});

test("late scenario load from an earlier open is ignored entirely", async () => {
  const { screen, open } = harness(createOpenGuard());
  const aLoad = deferred(), aSession = deferred();
  const bLoad = deferred(), bSession = deferred();
  const a = open("dns-001", { load: aLoad, session: aSession });
  const b = open("s3-003", { load: bLoad, session: bSession });

  bLoad.resolve({ id: "s3-003" });
  await flush();
  bSession.resolve({ sessionId: "session-B" });
  await flush();
  aLoad.resolve({ id: "dns-001" }); // stale detail response
  aSession.resolve({ sessionId: "session-A" });
  await Promise.all([a, b]);

  assert.equal(screen.scenario, "s3-003");
  assert.equal(screen.sessionId, "session-B");
});

test("returning to the queue discards a pending open", async () => {
  const { screen, open, returnHome } = harness(createOpenGuard());
  const load = deferred(), session = deferred();
  const a = open("dns-001", { load, session });
  load.resolve({ id: "dns-001" });
  await flush();
  returnHome();
  session.resolve({ sessionId: "session-A" });
  await a;

  assert.equal(screen.scenario, null);
  assert.equal(screen.sessionId, "");
  assert.equal(screen.starting, false);
});

test("returning to the queue before the scenario loads opens nothing", async () => {
  const { screen, open, returnHome } = harness(createOpenGuard());
  const load = deferred(), session = deferred();
  const a = open("dns-001", { load, session });
  returnHome();
  load.resolve({ id: "dns-001" });
  session.resolve({ sessionId: "session-A" });
  await a;
  assert.equal(screen.scenario, null);
  assert.equal(screen.sessionId, "");
});

test("errors from a superseded open are not shown on the newer incident", async () => {
  const { screen, open } = harness(createOpenGuard());
  const aLoad = deferred(), aSession = deferred();
  const bSession = deferred();
  const a = open("dns-001", { load: aLoad, session: aSession });
  const b = open("s3-003", { session: bSession });
  bSession.resolve({ sessionId: "session-B" });
  aLoad.reject(new Error("timeout"));
  await Promise.all([a, b]);
  assert.deepEqual(screen.errors, []);
  assert.equal(screen.sessionId, "session-B");
});

test("a single uncontested open still works and reports its own errors", async () => {
  const { screen, open } = harness(createOpenGuard());
  const load = deferred(), session = deferred();
  const a = open("dns-001", { load, session });
  load.resolve({ id: "dns-001" });
  await flush();
  session.reject(new Error("Unable to create training session."));
  await a;
  assert.equal(screen.scenario, "dns-001");
  assert.deepEqual(screen.errors, ["session:Unable to create training session."]);
  assert.equal(screen.starting, false);
});
