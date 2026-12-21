export function sumPower(values) {
  if (!Array.isArray(values)) return null;
  let total = 0n;
  for (const value of values) {
    if (typeof value !== 'string') return null;
    const fields = /^(-?)([0-9]+)(?:\.([0-9]{1,6}))? (W|kW|MW)$/.exec(value);
    if (!fields) return null;
    const [, sign, whole, fraction = '', unit] = fields;
    total += BigInt(sign + whole + fraction.padEnd(6, '0')) * {W:1n,kW:1000n,MW:1000000n}[unit];
  }
  return String(total);
}
