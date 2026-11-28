// Incident-opening generation guard.
//
// Opening an incident is two async steps (load scenario, create session).
// If the learner clicks another incident, or returns to the queue, before
// those finish, a late response must not overwrite the newer screen.
// Every open takes a new token; only the latest token may apply results.
export function createOpenGuard() {
  let current = 0;
  return {
    next: () => ++current,
    invalidate: () => {
      current += 1;
    },
    isCurrent: (token) => token === current,
  };
}

// Runs one guarded open. Callbacks fire only while `token` is still current.
// `loadScenario` is optional (restart/retry already has the scenario).
export async function runGuardedOpen(guard, token, {
  loadScenario,
  beginScenario,
  createSession,
  applySession,
  onLoadError,
  onSessionError,
  onSettled,
}) {
  let scenario;
  if (loadScenario) {
    try {
      scenario = await loadScenario();
    } catch (error) {
      if (guard.isCurrent(token)) onLoadError?.(error);
      return;
    }
    if (!guard.isCurrent(token)) return;
  }
  scenario = beginScenario ? beginScenario(scenario) : scenario;
  try {
    const session = await createSession(scenario);
    if (guard.isCurrent(token)) applySession(session);
  } catch (error) {
    if (guard.isCurrent(token)) onSessionError?.(error);
  } finally {
    if (guard.isCurrent(token)) onSettled?.();
  }
}
