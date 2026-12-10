import { invoke } from '@tauri-apps/api/core';

export type FileAgentMode = 'enabled' | 'paused' | 'disabled';

export interface FileAgentStatus {
  state: FileAgentMode;
  online: boolean;
  unrestricted: boolean;
  unrestricted_write: boolean;
  default_write: boolean;
  grants: { id: string; alias: string; write: boolean; note: string }[];
  recent: { id: string; task_id: string; path: string; diff: string; sha256: string;
    status: string; synced: boolean; undoable: boolean }[];
  action: [string, string] | null;
}

export const deviceFileAgent = {
  status: () => invoke<FileAgentStatus>('device_file_status'),
  mode: (mode: FileAgentMode) => invoke<void>('device_file_mode', { mode }),
  pick: (single: boolean, write: boolean) => invoke<void>('device_file_pick', { single, write }),
  grant: (id: string, write: boolean | null) => invoke<void>('device_file_grant', { id, write }),
  unrestricted: (enabled: boolean, write: boolean) => invoke<void>('device_file_unrestricted', { enabled, write }),
  setDefaultWrite: (write: boolean) => invoke<void>('device_file_default_write', { write }),
  grantNote: (id: string, note: string) => invoke<void>('device_file_grant_note', { id, note }),
  undo: (id: string) => invoke<void>('device_file_undo_local', { id }),
  undoTask: (taskId: string) => invoke<{ restored: number; error?: string }>('device_file_undo_task', { taskId }),
  clear: () => invoke<void>('device_file_clear'),
};
