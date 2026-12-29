import test from 'node:test';
import assert from 'node:assert/strict';
import {washTrain} from './solution.mjs';

test('sequential balances include the loading of every solvent charge',()=>{
  for (const [feed,F,K,charges] of [[10,1000,1,[[1000,2],[500,0]]],
    [0,500,2,[[250,8],[500,0],[100,2]]],[10,500,.5,[]],
    [2,1000,4,Array.from({length:50},(_,i)=>[40+i,i/100])]]) {
    const {remaining,extracts}=washTrain(feed,F,K,Object.freeze(charges.map(x=>Object.freeze(x))));
    assert.ok(Array.isArray(extracts));
    assert.equal(extracts.length,charges.length);
    let rest=feed;
    for (const [i,[S,L]] of charges.entries()) {
      const out=extracts[i];
      assert.ok(Number.isFinite(out));
      rest+=L-out;
      assert.ok(Math.abs(out-K*S*rest/F)<=1e-8);
    }
    assert.ok(Number.isFinite(remaining) && Math.abs(remaining-rest)<=1e-8);
  }
});
test('invalid flows and sparse inputs',()=>{
  for(const w of [null,Array(1),[Array(2)],[[1]],[[1,0,0]],[[1,0],[2,-1]],[[0,1]],[[1,Infinity]],Array(51).fill([1,0])])
    assert.equal(washTrain(0,1,1,w),null);
  for(const x of [[-1,1,1],[0,0,1],[0,1,101],[0,1,'1'],[NaN,1,1]])
    assert.equal(washTrain(...x,[]),null);
});
