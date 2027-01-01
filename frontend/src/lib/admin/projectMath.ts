type Phase = {
  baseline_sp: number;
  added_sp: number;
  done_sp: number;
  blocker_open: boolean;
  pert?: { o: number; m: number; p: number } | null;
};

/** PERT inputs estimate remaining calendar days. Velocity is SP per day. */
export function calculate(
  phases: Phase[],
  velocity: number | null,
  today = new Date(),
) {
  let baseline = 0,
    added = 0,
    done = 0,
    blockers = 0;
  let mean = 0,
    variance = 0,
    completeEstimates = true;
  for (const phase of phases) {
    const { baseline_sp, added_sp, done_sp, pert } = phase;
    if (
      ![baseline_sp, added_sp, done_sp].every(
        (x) => Number.isFinite(x) && x >= 0,
      )
    ) {
      throw new RangeError("Puanlar sonlu ve negatif olmayan sayılar olmalı.");
    }
    const size = baseline_sp + added_sp;
    baseline += baseline_sp;
    added += added_sp;
    // Excess points in one phase cannot finish another phase.
    done += Math.min(done_sp, size);
    if (phase.blocker_open) blockers++;
    if (done_sp >= size) continue;
    if (
      !pert ||
      ![pert.o, pert.m, pert.p].every(Number.isFinite) ||
      pert.o < 0 ||
      pert.o > pert.m ||
      pert.m > pert.p
    ) {
      completeEstimates = false;
      continue;
    }
    mean += (pert.o + 4 * pert.m + pert.p) / 6;
    variance += ((pert.p - pert.o) / 6) ** 2;
  }
  const scope = baseline + added;
  const remaining = Math.max(0, scope - done);
  const baselinePct = baseline
    ? (100 *
        phases.reduce(
          (sum, p) => sum + Math.min(p.done_sp, p.baseline_sp),
          0,
        )) /
      baseline
    : 0;
  const dynamicPct = scope ? (100 * done) / scope : 0;
  const displayPct = blockers ? Math.min(dynamicPct, 95) : dynamicPct;
  const expectedDays = completeEstimates ? mean : null;
  const velocityDays =
    velocity !== null && Number.isFinite(velocity) && velocity > 0
      ? remaining / velocity
      : null;
  // Independent sequential phases. Round only the final UTC date offset.
  function dateAt(z: number) {
    if (expectedDays === null) return null;
    const date = new Date(today.getTime());
    date.setUTCDate(
      date.getUTCDate() + Math.ceil(expectedDays + z * Math.sqrt(variance)),
    );
    return Number.isFinite(date.getTime())
      ? date.toISOString().slice(0, 10)
      : null;
  }
  return {
    baseline,
    added,
    scope,
    done,
    remaining,
    baselinePct,
    dynamicPct,
    displayPct,
    blockers,
    expectedDays,
    velocityDays,
    p50: dateAt(0),
    p84: dateAt(1),
    p95: dateAt(1.645),
  };
}
