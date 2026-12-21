import test from 'node:test';
import assert from 'node:assert/strict';
import { integrate } from './solution.mjs';

test('include measured zero in coverage', () => {
  const samples = Object.freeze([[1,0],[6,4],[8,null],[10,-3],[15,9],[21,5]].map(Object.freeze));
  assert.deepEqual(integrate(samples,5), {joules:'-7',covered:12,skipped:8});
});
test('left endpoint, long gaps, exact energy and empty windows', () => {
  for (const values of [[],[[7,1]]]) assert.deepEqual(integrate(values,1),{joules:'0',covered:0,skipped:0});
  assert.deepEqual(integrate([[0,Number.MAX_SAFE_INTEGER],[3,null]],3),
    {joules:'27021597764222973',covered:3,skipped:0});
  assert.deepEqual(integrate([[1,7],[11,8],[12,null]],2),{joules:'8',covered:1,skipped:10});
});
test('validate order, durations and trailing sample', () => {
  for (const bad of [0,-1,1.1,Infinity,'2',2**53]) assert.equal(integrate([],bad),null);
  for (const bad of [null,{},Array(1),[[-1,0]],[[1,0],[0,1]],[[1,0],[1,0]],[[0,2],[1,NaN]],
      [[1,'0']],[[1,0,2]],[[1]],[[1.2,0]],[[2**53,1]],[[1,2**53]],[[1,undefined]]])
    assert.equal(integrate(bad,2),null);
});
