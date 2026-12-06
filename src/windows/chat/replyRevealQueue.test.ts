import { expect, it } from 'vitest';
import { ReplyRevealQueue } from './replyRevealQueue';

it('allows exactly one unfinished bubble, in transcript order rather than registration order', () => {
  const queue = new ReplyRevealQueue();
  queue.update('third', 3, false);
  queue.update('first', 1, false);
  queue.update('second', 2, false);
  expect(queue.canReveal('first')).toBe(true);
  expect(queue.canReveal('second')).toBe(false);
  expect(queue.canReveal('third')).toBe(false);
  queue.update('first', 1, true);
  expect(queue.canReveal('second')).toBe(true);
  expect(queue.canReveal('third')).toBe(false);
  queue.update('second', 2, true);
  expect(queue.canReveal('third')).toBe(true);
});

it('releases a stopped/unmounted predecessor and respects inserted history positions', () => {
  const queue = new ReplyRevealQueue();
  queue.update('first', 4, false);
  queue.update('next', 5, false);
  queue.update('first', 10, false);
  queue.update('next', 11, false);
  expect(queue.canReveal('next')).toBe(false);
  queue.remove('first');
  expect(queue.canReveal('next')).toBe(true);
});