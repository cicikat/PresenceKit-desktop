import type { ToolActivity } from '../../shared/api/toolActivity';

// Keep live work and failures visible even when the timeline is collapsed.
export function toolGroupStatus(items: ToolActivity[]): ToolActivity['status'] {
  for (const status of ['running', 'pending_confirmation', 'error', 'unknown'] as const) {
    if (items.some(item => item.status === status)) return status;
  }
  return 'success';
}