export function integrate(samples, maxGap) {
  const integer = Number.isSafeInteger;
  if (!Array.isArray(samples) || !integer(maxGap) || maxGap <= 0) return null;
  let joules = 0n, covered = 0, skipped = 0, previous;
  for (const sample of samples) {
    if (!Array.isArray(sample) || sample.length !== 2) return null;
    const [time, power] = sample;
    if (!integer(time) || time < 0 || !(power === null || integer(power))) return null;
    if (previous) {
      const dt = time - previous[0];
      if (dt <= 0) return null;
      if (dt <= maxGap && previous[1] !== null) {
        joules += BigInt(dt) * BigInt(previous[1]);
        covered += dt;
      } else skipped += dt;
    }
    previous = sample;
  }
  return {joules:String(joules), covered, skipped};
}
