const isStringQueue = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

export function normalizeQueue(queue) {
  if (!queue) return [];

  if (Array.isArray(queue)) {
    if (queue.every((item) => typeof item === 'string')) {
      return queue.map((employee) => ({ employee, joinedAt: new Date().toISOString() }));
    }

    if (queue.every((item) => item && typeof item === 'object' && typeof item.employee === 'string')) {
      return queue.map((item) => ({ employee: item.employee, joinedAt: item.joinedAt || new Date().toISOString() }));
    }
  }

  return [];
}

export function queueContains(queue, employee) {
  return queue.some((item) => item.employee === employee);
}

export function queueNames(queue) {
  return queue.map((item) => item.employee);
}

export function addQueueEntry(queue, employee) {
  if (!employee || queueContains(queue, employee)) return queue;
  return [...queue, { employee, joinedAt: new Date().toISOString() }];
}
