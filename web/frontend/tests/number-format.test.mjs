import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNumberSpanish, parseLocalizedNumber } from '../src/utils/numberFormat.ts';

test('localized number parsing preserves decimals and thousands separators', () => {
  assert.equal(parseLocalizedNumber('1.234,56'), 1234.56);
  assert.equal(parseLocalizedNumber('1234,56'), 1234.56);
  assert.equal(parseLocalizedNumber('1234.56'), 1234.56);
  assert.equal(parseLocalizedNumber('1.234'), 1234);
  assert.equal(parseLocalizedNumber('1.234.567'), 1234567);
});

test('localized number formatting keeps cents and invalid input is rejected', () => {
  assert.equal(formatNumberSpanish(1234.56), '1.234,56');
  assert.equal(parseLocalizedNumber('1.234,567'), null);
  assert.equal(parseLocalizedNumber('1.23.4'), null);
  assert.equal(parseLocalizedNumber(''), null);
});
