import type { ChatLogEntry } from '../../shared/api/types';
import { isToolActivity, type ToolActivity } from '../../shared/api/toolActivity';
import { historyVisibleText } from './chatHistory';

// Old action_trace echoes carry a truncated result, not a user-facing summary.
// Only convert explicitly tagged narration; never reinterpret ordinary dialogue.
export function historyToolActivity(entry: ChatLogEntry, id: string, ts: number): ToolActivity | undefined {
  if (isToolActivity(entry.tool_activity)) return entry.tool_activity;
  if (entry.entry_kind !== 'narration' || entry.user) return undefined;
  const match = historyVisibleText(entry.assistant || '').trim().match(/^做了一件事[：:]\s*([a-zA-Z][\w.:-]{0,127})(?:\s+[—–-]\s*[\s\S]*)?$/);
  if (!match) return undefined;
  return {
    type: 'tool_activity', event_id: `legacy:${id}`, chain_id: `legacy:${id}`,
    char_id: 'legacy', source: 'reality', origin: 'autonomy', tool_name: match[1],
    // A truncated result cannot prove success or failure.
    status: 'unknown', ts: ts / 1000,
  };
}