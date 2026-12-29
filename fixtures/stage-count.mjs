export function stageCount(E, target, cap) {
  if (!Number.isFinite(E) || E<.01 || E>100 || !Number.isFinite(target) ||
      target<1e-8 || target>1 || !Number.isInteger(cap) || cap<1 || cap>500) return null;
  let sum=1;
  for (let n=0;n<=cap;n++) {
    if (1/sum<=target+1e-12) return n;
    sum=1+E*sum;
  }
  return -1;
}
