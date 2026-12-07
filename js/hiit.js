// Pure HIIT interval math. Position is derived from elapsed time only, so it is
// correct after any amount of app suspension.

export const HIIT_LIMITS = {
  warmup: [0, 1800],
  work: [5, 900],
  recovery: [0, 900],
  rounds: [1, 50],
  cooldown: [0, 1800],
};

export const DEFAULT_HIIT = { warmup: 300, work: 30, recovery: 90, rounds: 8, cooldown: 300 };

export function validateHiitConfig(config) {
  const errors = {};
  for (const [key, [min, max]] of Object.entries(HIIT_LIMITS)) {
    const value = Number(config?.[key]);
    if (!Number.isInteger(value) || value < min || value > max) errors[key] = `${min}–${max}`;
  }
  return errors;
}

export function normalizeHiitConfig(config) {
  const out = {};
  for (const [key, [min, max]] of Object.entries(HIIT_LIMITS)) {
    const value = Math.round(Number(config?.[key]));
    out[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : DEFAULT_HIIT[key];
  }
  return out;
}

export function buildHiitPhases(config) {
  const c = normalizeHiitConfig(config);
  const phases = [];
  if (c.warmup > 0) phases.push({ kind: 'warmup', label: 'Warm-up', sec: c.warmup, round: 0 });
  for (let round = 1; round <= c.rounds; round++) {
    phases.push({ kind: 'work', label: 'Work', sec: c.work, round });
    if (round < c.rounds && c.recovery > 0) phases.push({ kind: 'recovery', label: 'Recovery', sec: c.recovery, round });
  }
  if (c.cooldown > 0) phases.push({ kind: 'cooldown', label: 'Cool-down', sec: c.cooldown, round: c.rounds });
  return phases;
}

export const hiitTotalSec = (config) => buildHiitPhases(config).reduce((sum, p) => sum + p.sec, 0);

export function hiitPosition(config, elapsedMs) {
  const c = normalizeHiitConfig(config);
  const phases = buildHiitPhases(c);
  const totalMs = phases.reduce((sum, p) => sum + p.sec, 0) * 1000;
  let cursor = 0;
  for (let i = 0; i < phases.length; i++) {
    const phaseMs = phases[i].sec * 1000;
    if (elapsedMs < cursor + phaseMs) {
      const phase = phases[i];
      const completedRounds = phase.kind === 'work' ? phase.round - 1 : phase.kind === 'warmup' ? 0 : phase.round;
      return {
        done: false,
        phaseIndex: i,
        phase,
        phaseCount: phases.length,
        phaseRemainingMs: cursor + phaseMs - elapsedMs,
        phaseDurationMs: phaseMs,
        totalRemainingMs: totalMs - elapsedMs,
        totalMs,
        rounds: c.rounds,
        currentRound: phase.round,
        roundsRemaining: c.rounds - completedRounds,
      };
    }
    cursor += phaseMs;
  }
  return {
    done: true, phaseIndex: phases.length, phase: null, phaseCount: phases.length, phaseRemainingMs: 0,
    phaseDurationMs: 0, totalRemainingMs: 0, totalMs, rounds: c.rounds, currentRound: c.rounds, roundsRemaining: 0,
  };
}
