import test from 'node:test';
import assert from 'node:assert/strict';
import { sumPower } from './solution.mjs';

test('scale signed readings and preserve cancellation', () => {
  assert.equal(sumPower([]), '0');
  assert.equal(sumPower(Object.freeze(['001 MW','-999.999 kW','-0.999999 W'])), '1');
  assert.equal(sumPower(['-0.000001 MW','0.001 kW','-0 W']), '0');
  assert.equal(sumPower(['-1.0102 kW']), '-1010200000');
});
test('preserve the last microwatt', () => {
  assert.equal(sumPower(['9007199254.740993 W']), '9007199254740993');
  assert.equal(sumPower(['1'+'0'.repeat(40)+' MW']), '1'+'0'.repeat(52));
});
test('validate every field', () => {
  for (const item of [0,null,'1 W\n','-1. W','1.0000001 W','0w','+3 W','1  W',' 1 W','1\tW','.5 W','2e2 kW','1 mW'])
    assert.equal(sumPower(['1 W',item]), null);
  for (const bad of [null,{},'0 W',Array(1)]) assert.equal(sumPower(bad),null);
});
