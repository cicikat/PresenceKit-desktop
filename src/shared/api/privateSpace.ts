import { captureRealitySession, invokeGated, isRealitySessionCurrent } from './authGate';
import { normalizeMemorySummaries, normalizeTodayMoments } from './privateSpaceData';
export type { MemorySummary, TodayMoment, TodayMoments } from './privateSpaceData';

/** The frozen Reality grant owns identity; UI never guesses an owner or character. */
async function readScoped(command: string) {
  const scope = await captureRealitySession();
  const response = await invokeGated<unknown>(command, { ownerId: scope.grant.owner_id, charId: scope.grant.char_id }, scope);
  if (!await isRealitySessionCurrent(scope)) throw new Error('session_scope_stale');
  return response;
}
export async function loadTodayMoments() { return normalizeTodayMoments(await readScoped('load_today_moments')); }
export async function loadPrivateMemories() { return normalizeMemorySummaries(await readScoped('load_private_memories')); }
