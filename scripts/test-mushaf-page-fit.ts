import assert from 'node:assert/strict';
import { fitScaleForText } from '../src/mushaf-surface/pageFit';

assert.equal(fitScaleForText(200, 180), 1, 'text with safe whitespace remains at its source size');
assert.equal(fitScaleForText(200, 198), 1, 'text with the safety inset preserved stays at its source size');
assert.ok(Math.abs(fitScaleForText(200, 250) - 0.794) < 0.002, 'long lines scale uniformly to the safe width');
assert.ok(Math.abs(fitScaleForText(200, 500) - 0.397) < 0.001, 'extreme lines scale below the former lower bound to fit');
assert.equal(fitScaleForText(10, 100, 20), 0, 'no safe width never produces a negative or overflowing scale');
assert.equal(fitScaleForText(0, 500), 1, 'unmeasurable hidden boxes are retried after layout');

for (const [containerWidth, contentWidth] of [[200, 500], [320, 900], [10, 100]]) {
  const scale = fitScaleForText(containerWidth, contentWidth);
  assert.ok(contentWidth * scale <= Math.max(0, containerWidth - 1.5) + 1e-9, 'scaled text remains within the safe width');
}

console.log('Mushaf QCF page-fit boundary checks: PASS');
