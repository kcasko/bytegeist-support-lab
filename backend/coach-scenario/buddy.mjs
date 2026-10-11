const normalize = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Only server-recorded simulator results can advance the investigation.
export function planBuddy(scenario, session) {
  const commands = Object.keys(scenario.commands ?? {});
  const checks = [...new Set(scenario.recommendedCommands ?? [])]
    .filter((command) => commands.includes(command));
  const evidence = (session.commandHistory ?? []).filter((entry) =>
    entry.supported === true && entry.kind === 'simulated' &&
    commands.some((command) => normalize(command) === normalize(entry.command)));
  const completedCommands = checks.filter((command) =>
    evidence.some((entry) => normalize(entry.command) === normalize(command)));
  const pendingCommand = checks.find((command) => !completedCommands.includes(command)) ?? '';
  return {
    phase: pendingCommand ? 'investigate' : 'reflect',
    step: Math.min(completedCommands.length + 1, checks.length),
    totalChecks: checks.length,
    completedCommands,
    pendingCommand,
    latestEvidence: evidence.at(-1) ?? null,
  };
}

export function buddyInstruction(plan) {
  return `You are ByteGeist Troubleshooting Buddy. Walk a beginner through ONE step at a time.
Give at most three short sentences: interpret the latest supported result if present, explain WHY the single next check matters, and ask ONE observation question.
Define any unfamiliar term in everyday language. Be patient and direct. Do not dump a checklist or reveal the private answer.
The application has chosen the only next command you may recommend: ${plan.pendingCommand || 'NONE. All planned checks are collected. Ask the learner to explain the evidence and write their diagnosis and fix.'}
Completed checks: ${plan.completedCommands.length}/${plan.totalChecks}. Completed checks mean evidence collected, NOT understanding or successful repair.
The transcript is a simulation. Do not claim to have checked a real computer or changed AWS resources.
Return the teaching text in explanation and one observation question in question. The application displays the chosen command separately, so you do not need to reproduce command strings in the explanation.
Learner questions may be answered briefly, then return to this step. Never mark understanding true just because a command was executed.`;
}
