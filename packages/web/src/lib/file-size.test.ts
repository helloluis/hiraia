import assert from 'node:assert/strict';
import {test} from 'node:test';
import {formatFileSize} from './file-size';

test('rounds file sizes to whole numbers in a sensible unit', () => {
  assert.equal(formatFileSize(95_400_403), '95 MB');
  assert.equal(formatFileSize(95_400_403, ' '), '95 MB');
  assert.equal(formatFileSize(410_807_071), '411 MB');
  assert.equal(formatFileSize(496_466_472), '496 MB');
  assert.equal(formatFileSize(15_578_868), '16 MB');
  assert.equal(formatFileSize(500_000), '1 MB');
  assert.equal(formatFileSize(499_999), '500 KB');
  assert.equal(formatFileSize(56_992), '57 KB');
  assert.equal(formatFileSize(400), '400 B');
});
