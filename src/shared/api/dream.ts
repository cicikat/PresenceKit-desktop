import { galleries, storyGraph } from './dreamGallery';
import { invokeGated } from './authGate';
import type {
  DreamState, RpgRules,
  DreamEnterOptions,
  DreamEnterResponse,
  DreamChatResponse,
  DreamExitResponse,
  DreamWakeResponse,
  DreamResumeResponse,
  DreamSettings,
  DreamSettingsResponse,
  DreamSettingsUpdateRequest,
  DreamStats,
  DreamArchiveListResponse,
  DreamArchiveDetailResponse,
  DreamGroupState,
  DreamGroupChatResponse,
  DreamPresetOption,
  DreamScenarioOption,
  DreamCapabilities, RpgState, RpgTranscript, RpgTurnResponse,
} from './dream-types';
import { normalizeDreamArchiveDetail, normalizeDreamArchiveList } from './dream-replay';
import { normalizeRpgTranscript } from './rpg-normalization';

const DREAM_SETTINGS_TIMEOUT_MS = 5000;

async function withDreamSettingsTimeout<T>(request: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Dream settings 请求超时')), DREAM_SETTINGS_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

function publicRules(raw: unknown): RpgRules | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw !== 'object') return 'unsupported';
  const { version, id, direction, damage } = raw as Record<string, unknown>;
  if (version !== 1) return 'unsupported';
  if (id === 'light' || id === 'd100' || id === 'd20' || id === 'survival') return { version, id };
  if (id !== 'custom') return 'unsupported';
  if (direction === undefined && damage === undefined) return { version, id };
  if ((direction !== 'low' && direction !== 'high') || typeof damage !== 'number'
      || !Number.isInteger(damage) || damage < 1 || damage > 5) return 'unsupported';
  return { version, id, direction, damage };
}

export async function dreamGetState(): Promise<DreamState> {
  const state = await invokeGated<DreamState>('dream_get_state');
  if (state?.rpg_rules !== undefined) state.rpg_rules = publicRules(state.rpg_rules);
  const party = state?.rpg_party;
  if (party) {
    const cards = [party.player, party.character];
    if (party.version !== 1 || !cards.every(c => c && typeof c.job === 'string' && typeof c.trait === 'string'
      && Array.isArray(c.statuses) && c.statuses.every(s => typeof s === 'string')
      && [c.hp, c.sanity, c.attributes?.body, c.attributes?.mind, c.attributes?.agility,
        c.skills?.observe, c.skills?.persuade, c.skills?.fight].every(Number.isInteger))) {
      delete state.rpg_party;
    } else {
      delete party.character.background;
    }
  }
  if (state?.galleries) state.galleries = galleries(state.galleries);
  if (state?.scenario?.graph) state.scenario = { ...state.scenario, graph: storyGraph(state.scenario.graph) };
  return state;
}

export const dreamGetCapabilities = () => invokeGated<DreamCapabilities>('dream_get_capabilities');
export const dreamRpgState = async () => {
  const { session } = await invokeGated<{ session: RpgState | null }>('dream_rpg_state');
  if (!session?.dream_id || !Number.isInteger(session.scene_revision)) throw Error('当前跑团已结束');
  return session;
};
export const dreamRpgTranscript = async (before?: string | null, limit = 50, dreamId?: string | null): Promise<RpgTranscript> => normalizeRpgTranscript(await invokeGated<unknown>('dream_rpg_transcript', { before: before ?? null, limit, dreamId: dreamId ?? null }));
export const dreamRpgTurn = (body: Record<string, unknown>) => invokeGated<RpgTurnResponse>('dream_rpg_turn', { body });
export const dreamRpgCorrection = (body: Record<string, unknown>) => invokeGated<RpgTurnResponse>('dream_rpg_correction', { body });

export function previewDream(body:Record<string,unknown>) {
  return invokeGated<{session_spec:NonNullable<DreamState['session_spec']>}>('dream_scene_action',
    {fork:true,body:{...body,preview:true}});
}

export function retryDreamOpening(dream_id:string) {
  return invokeGated('dream_scene_action',{fork:true,body:{dream_id,retry_opening:true}});
}

export function reviseDream(body: Record<string,unknown>) {
  return invokeGated('dream_scene_action', {fork:false,revise:true,body});
}

export async function dreamEnter(options: DreamEnterOptions & { session_choices?:Record<string,unknown>; cast?: import('./worldCast').CastChoice } = {}): Promise<DreamEnterResponse> {
  if (options.session_choices && Object.keys(options.session_choices).length)
    return invokeGated<DreamEnterResponse>('dream_scene_action', {fork:true,body:options});
  if (options.dream_mode === 'rpg'  && options.script_id && options.rpg_party) {
    return invokeGated<DreamEnterResponse>('dream_scene_action', { fork: true,
      body: { dream_mode: 'rpg', script_id: options.script_id, rpg_party: options.rpg_party } });
  }
  if (options.dream_mode === 'scenario' && options.script_id && options.scenario_graph_version === 1) {
    return invokeGated<DreamEnterResponse>('dream_scene_action', { fork: true,
      body: { dream_mode: 'scenario', script_id: options.script_id, scenario_graph_version: 1 } });
  }
  return invokeGated<DreamEnterResponse>('dream_enter', {
    entryReason: options.entry_reason ?? null,
    dreamMode: options.dream_mode ?? 'sandbox',
    scriptId: options.script_id ?? null,
    ...(options.cast ? {cast: options.cast} : {}),
  });
}

export async function dreamChat(message: string, version?: {dream_id:string;expected_revision:number;msg_id?:string}): Promise<DreamChatResponse> {
  if (version) return invokeGated<DreamChatResponse>('dream_scene_action',{fork:false,body:{message,...version}});
  return invokeGated<DreamChatResponse>('dream_chat', { message });
}

export async function dreamExit(): Promise<DreamExitResponse> {
  return invokeGated<DreamExitResponse>('dream_exit');
}

/** Soft retention gate — call instead of dreamExit() when user taps WAKE. */
export async function dreamWake(dreamId?: string | null): Promise<DreamWakeResponse> {
  return invokeGated<DreamWakeResponse>('dream_wake', { dreamId: dreamId ?? null });
}

/** Resume dream after soft retention — user chose to stay. */
export async function dreamResume(dreamId?: string | null): Promise<DreamResumeResponse> {
  return invokeGated<DreamResumeResponse>('dream_resume', { dreamId: dreamId ?? null });
}

export async function dreamGetSettings(): Promise<DreamSettings> {
  return withDreamSettingsTimeout(invokeGated<DreamSettings>('dream_get_settings'));
}

export async function dreamGetStats(): Promise<DreamStats> {
  return invokeGated<DreamStats>('dream_get_stats');
}

export async function dreamListArchive(options: {
  offset?: number;
  limit?: number;
  char_id?: string;
} = {}): Promise<DreamArchiveListResponse> {
  const raw = await invokeGated<unknown>('dream_list_archive', {
    offset: options.offset ?? 0,
    limit: options.limit ?? 20,
    charId: options.char_id ?? null,
  });
  return normalizeDreamArchiveList(raw);
}

export async function dreamGetArchive(dreamId: string, charId?: string): Promise<DreamArchiveDetailResponse> {
  const raw = await invokeGated<unknown>('dream_get_archive', {
    dreamId,
    charId: charId ?? null,
  });
  const detail = normalizeDreamArchiveDetail(raw);
  if (!detail) throw new Error('dream_archive_invalid_response');
  return detail;
}

export async function dreamUpdateSettings(update: DreamSettingsUpdateRequest, target?: DreamSettings): Promise<DreamSettingsResponse> {
  return withDreamSettingsTimeout(invokeGated<DreamSettingsResponse>('dream_update_settings', {
    charId: target?.char_id, etag: target?.etag,
    enableDreamLorebook: update.enable_dream_lorebook ?? null,
    memoryAccess: update.memory_access ?? null,
    boundaryLevel: update.boundary_level ?? null,
    worldLayer: update.world_layer ?? null,
    lucidMode: update.lucid_mode ?? null,
    jailbreakPresets: update.jailbreak_presets ?? null,
    display: update.display ?? null,
  }));
}

export async function dreamGroupGetState(groupId: string): Promise<DreamGroupState> {
  return invokeGated<DreamGroupState>('dream_group_get_state', { groupId });
}

export async function dreamGroupEnter(groupId: string): Promise<DreamEnterResponse> {
  return invokeGated<DreamEnterResponse>('dream_group_enter', { groupId });
}

export async function dreamGroupChat(groupId: string, message: string): Promise<DreamGroupChatResponse> {
  return invokeGated<DreamGroupChatResponse>('dream_group_chat', { groupId, message });
}

export async function dreamGroupExit(groupId: string): Promise<DreamExitResponse> {
  return invokeGated<DreamExitResponse>('dream_group_exit', { groupId });
}

export async function dreamGroupGetSettings(groupId: string): Promise<DreamSettings> {
  return withDreamSettingsTimeout(invokeGated<DreamSettings>('dream_group_get_settings', { groupId }));
}

export async function dreamGroupUpdateSettings(groupId: string, update: DreamSettingsUpdateRequest): Promise<DreamSettingsResponse> {
  return withDreamSettingsTimeout(invokeGated<DreamSettingsResponse>('dream_group_update_settings', {
    groupId,
    enableDreamLorebook: update.enable_dream_lorebook ?? null,
    boundaryLevel: update.boundary_level ?? null,
    worldLayer: update.world_layer ?? null,
    jailbreakPresets: update.jailbreak_presets ?? null,
    perChar: update.per_char ?? null,
  }));
}

export async function dreamListPresets(): Promise<DreamPresetOption[]> {
  const raw = await invokeGated<unknown>('dream_list_presets');
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray((raw as { presets?: unknown[] }).presets)
      ? (raw as { presets: unknown[] }).presets
      : []);
  return list.flatMap(item => {
    if (typeof item === 'string') return [{ id: item, label: item }];
    if (!item || typeof item !== 'object') return [];
    const value = item as { id?: unknown; name?: unknown; label?: unknown };
    const id = typeof value.id === 'string' ? value.id : typeof value.name === 'string' ? value.name : null;
    if (!id) return [];
    return [{ id, label: typeof value.label === 'string' ? value.label : id }];
  });
}

export async function dreamListWorlds(): Promise<DreamPresetOption[]> {
  const raw = await invokeGated<unknown>('dream_list_worlds');
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray((raw as { worlds?: unknown[] }).worlds)
      ? (raw as { worlds: unknown[] }).worlds
      : []);
  return list.flatMap(item => {
    if (typeof item === 'string') return [{ id: item, label: item }];
    if (!item || typeof item !== 'object') return [];
    const value = item as { id?: unknown; name?: unknown; label?: unknown };
    const id = typeof value.id === 'string' ? value.id : typeof value.name === 'string' ? value.name : null;
    return id ? [{ id, label: typeof value.label === 'string' ? value.label : id }] : [];
  });
}

export async function dreamListScenarios(): Promise<DreamScenarioOption[]> {
  const raw = await invokeGated<unknown>('dream_list_scenarios');
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { scenarios?: unknown[] }).scenarios)
    ? (raw as { scenarios: unknown[] }).scenarios
    : [];
  return list.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const value = item as { id?: unknown; title?: unknown; graph_version?: unknown; rpg_points?: unknown; rpg_rules?: unknown; source?: unknown };
    if (typeof value.id !== 'string' || !value.id ||
      (value.graph_version !== undefined && value.graph_version !== 1)) return [];
    return [{
      id: value.id,
      ...(value.rpg_rules !== undefined ? { rpg_rules: publicRules(value.rpg_rules) } : {}),
      ...(typeof value.rpg_points === 'number' && Number.isInteger(value.rpg_points)
        && value.rpg_points >= 6 && value.rpg_points <= 12 ? { rpg_points: value.rpg_points } : {}),
      ...(value.graph_version === 1 ? { graph_version: 1 as const } : {}),
      title: typeof value.title === 'string' && value.title ? value.title : value.id,
      source: typeof value.source === 'string' ? value.source : 'user',
    }];
  });
}
