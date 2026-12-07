import assert from 'node:assert/strict';
import test from 'node:test';
import escapeLiteral from './solution.mjs';

test('preserves empty strings, Unicode, and ordinary punctuation', () => {
  for (const value of ['', 'crème 🍐', 'A/B = #9,\nnext line']) {
    assert.equal(escapeLiteral(value), value);
  }
});

test('rejects non-strings without coercion', () => {
  for (const value of [undefined, null, 9, {}, new String('text')]) {
    assert.throws(() => escapeLiteral(value), TypeError);
  }
});

test('escapes regex operators and matches the full literal', () => {
  const input = '[az].*(x|y)?+\\^' + '{$}';
  const pattern = new RegExp('^(?:' + escapeLiteral(input) + ')$', 'u');
  assert.equal(pattern.test(input), true);
  assert.equal(pattern.test('[az]x*(x|y)?+'), false);
  for (const char of '|\\{}()[]^$+*?.') assert.equal(escapeLiteral(char), '\\' + char);
});

test('hyphen uses a hex escape valid inside and outside Unicode classes', () => {
  assert.equal(escapeLiteral('-'), '\\x2d');
  assert.equal(new RegExp('^' + escapeLiteral('-') + '$', 'u').test('-'), true);
  const characterClass = new RegExp('^[' + escapeLiteral('a-z') + ']$', 'u');
  assert.equal(characterClass.test('-'), true);
  assert.equal(characterClass.test('m'), false);
});
