export function washTrain(feed, carrier, K, washes) {
  const valid = (x,a,b) => Number.isFinite(x) && x>=a && x<=b;
  if (!valid(feed,0,100) || !valid(carrier,1,10000) || !valid(K,.01,100) ||
      !Array.isArray(washes) || washes.length>50) return null;
  let remaining=feed;
  const extracts=[];
  for (const pair of washes) {
    if (!Array.isArray(pair) || pair.length!==2 || !valid(pair[0],1,10000) || !valid(pair[1],0,100)) return null;
    const total=remaining+pair[1];
    remaining=total/(1+K*pair[0]/carrier);
    extracts.push(total-remaining);
  }
  return {remaining,extracts};
}
