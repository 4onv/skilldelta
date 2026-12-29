import test from 'node:test';
import assert from 'node:assert/strict';
import {stageCount} from './solution.mjs';

test('minimal count includes both ends of the search',()=>{
  for(const [e,target,cap,expected] of [[1,1,1,0],[1,.1,9,9],[1,.1,8,-1],
      [1+1e-10,.1,10,9],[1-1e-10,.1,10,10],[.5,.49,500,-1],
      [2,1/7,2,2],[100,1e-8,500,4],[.01,.999,1,1],[1,1/501,500,500],
      [1,.5-5e-13,1,1],[1,.5-2e-12,1,-1]])
    assert.equal(stageCount(e,target,cap),expected);
});
test('reject invalid arguments before accepting zero stages',()=>{
  for(const args of [[0,1,2],[1,0,2],[1,.5,1.5],[Infinity,1,3],[1,1,501],[1,1,0],[1,'1',1],[1,NaN,3]])
    assert.equal(stageCount(...args),null);
});
