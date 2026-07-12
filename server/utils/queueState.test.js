import { describe, expect, it } from 'vitest';
import { normalizeQueue, queueContains, queueNames, addQueueEntry } from './queueState.js';

describe('queue state helpers', () => {
  it('normalizes legacy string queues into queue entries', () => {
    const queue = normalizeQueue(['Aman', 'Priya']);

    expect(queue).toEqual([
      { employee: 'Aman', joinedAt: expect.any(String) },
      { employee: 'Priya', joinedAt: expect.any(String) }
    ]);
  });

  it('prevents duplicate queue entries and exposes names', () => {
    const queue = [];
    const afterFirst = addQueueEntry(queue, 'Neha');
    const afterDuplicate = addQueueEntry(afterFirst, 'Neha');

    expect(queueContains(afterDuplicate, 'Neha')).toBe(true);
    expect(queueNames(afterDuplicate)).toEqual(['Neha']);
  });
});
