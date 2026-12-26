import type { RpgTranscriptEntry, RpgTurnResponse } from '../../../shared/api/dream-types';

export type Lane = 'character' | 'kp';
export type DraftKey = Lane | 'correction';

export function channels(entries: RpgTranscriptEntry[], lane: Lane) {
  return {
    publicRows:entries.filter(e=>e.lane==='shared'),
    privateRows:entries.filter(e=>e.lane===lane),
  };
}

export function accepted(response:RpgTurnResponse, correction:boolean) {
  return response.status==='partial' || (!response.error && response.ok!==false &&
    (response.status==='completed' || (correction && response.status===undefined)));
}

export function rolled(response:RpgTurnResponse) {
  return Array.isArray(response.dice_roll_ids) && response.dice_roll_ids.some(id=>typeof id==='string' && !!id);
}

export function failureKey(code:string) {
  switch(code) {
    case 'RPG_KP_TIMEOUT': return 'timeout';
    case 'RPG_KP_UNAVAILABLE': return 'offline';
    case 'RPG_KP_OUTPUT_INVALID': return 'invalid';
    case 'RPG_INVALID_SCENE_REFERENCE':
    case 'RPG_KNOWLEDGE_CONFLICT': return 'rejected';
    case 'RPG_COMMIT_UNCERTAIN':
    case 'RPG_SESSION_UNCERTAIN': return 'unknown';
    default: return 'failed';
  }
}
