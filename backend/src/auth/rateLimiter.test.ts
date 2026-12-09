import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RateLimiter } from './rateLimiter.js';

test('counts within a window, then starts again when it ends', () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  assert.equal(limiter.record('a', 1000), 1);
  assert.equal(limiter.record('a', 1000), 2);
  assert.equal(limiter.record('b', 1000), 1);
  now = 999;
  assert.equal(limiter.record('a', 1000), 3);
  now = 1000;
  assert.equal(limiter.record('a', 1000), 1);
});

test('status says how long to wait, rounded up, and counts nothing', () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  limiter.record('a', 10_000);
  now = 2500;
  assert.deepEqual(limiter.status('a'), { count: 1, retryAfterSeconds: 8 });
  assert.deepEqual(limiter.status('a'), { count: 1, retryAfterSeconds: 8 });
  assert.deepEqual(limiter.status('nobody'), { count: 0, retryAfterSeconds: 0 });
  now = 10_000;
  assert.deepEqual(limiter.status('a'), { count: 0, retryAfterSeconds: 0 });
});

test('reset clears one key only, and prune forgets finished windows', () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  limiter.record('a', 1000);
  limiter.record('b', 5000);
  limiter.reset('a');
  assert.equal(limiter.status('a').count, 0);
  assert.equal(limiter.status('b').count, 1);
  now = 2000;
  limiter.prune();
  assert.equal(limiter.status('b').count, 1);
  now = 6000;
  limiter.prune();
  assert.equal(limiter.status('b').count, 0);
});
