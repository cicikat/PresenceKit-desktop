import { invoke } from '@tauri-apps/api/core';

export interface AvatarConfig {
  her: { path: string | null; dataUrl: string | null };
  you: { path: string | null; dataUrl: string | null; visible: boolean };
  dreamBackgrounds: Record<DreamBackgroundTone, DreamBackgroundAsset>;
  chatBackground: { path: string | null; dataUrl: string | null };
  privateCover?: DreamBackgroundAsset;
}

export type DreamBackgroundTone = 'day' | 'night';

export interface DreamBackgroundAsset {
  path: string | null;
  dataUrl: string | null;
}

interface AvatarsJson {
  her?: { path: string } | null;
  you?: { path: string | null; visible: boolean } | null;
  dream_background_day?: { path: string } | null;
  dream_background_night?: { path: string } | null;
  // Compatibility for the original single Dream background. It was designed against night mode.
  dream_background?: { path: string } | null;
  chat_background?: { path: string } | null;
  private_cover?: { path: string } | null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      resolve(dataUrl.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

class AvatarStore {
  private config: AvatarConfig = {
    her: { path: null, dataUrl: null },
    you: { path: null, dataUrl: null, visible: false },
    dreamBackgrounds: {
      day: { path: null, dataUrl: null },
      night: { path: null, dataUrl: null },
    },
    chatBackground: { path: null, dataUrl: null },
    privateCover: { path: null, dataUrl: null },
  };
  private listeners = new Set<(c: AvatarConfig) => void>();

  get(): AvatarConfig {
    return this.config;
  }

  subscribe(fn: (c: AvatarConfig) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap: AvatarConfig = {
      her: { ...this.config.her },
      you: { ...this.config.you },
      dreamBackgrounds: {
        day: { ...this.config.dreamBackgrounds.day },
        night: { ...this.config.dreamBackgrounds.night },
      },
      chatBackground: { ...this.config.chatBackground },
      privateCover: { ...this.config.privateCover! },
    };
    this.listeners.forEach(fn => fn(snap));
  }

  async init(): Promise<void> {
    try {
      const json = await invoke<string>('read_avatars_json');
      const data: AvatarsJson = JSON.parse(json);
      const herPath = data.her?.path ?? null;
      const youPath = data.you?.path ?? null;
      const visible = data.you?.visible ?? false;
      // The first useful avatar is emitted as soon as it is ready; backgrounds are
      // intentionally lower priority and never delay the preferences/chat header.
      const loadRole = async (path: string | null) => path ? invoke<string>('load_avatar', { path }).catch(() => null) : null;
      const [her, you] = await Promise.all([loadRole(herPath), loadRole(youPath)]);
      if (her && herPath) this.config.her = { path: herPath, dataUrl: her };
      if (you && youPath) this.config.you = { path: youPath, dataUrl: you, visible };
      if (her || you) this.emit();
      void Promise.all([
        this.loadPrivateCover(data.private_cover?.path),
        this.loadDreamBackground('day', data.dream_background_day?.path),
        this.loadDreamBackground('night', data.dream_background_night?.path ?? data.dream_background?.path),
        this.loadChatBackground(data.chat_background?.path),
      ]).then(() => this.emit());
    } catch {}
    if (!this.config.her.dataUrl && !this.config.you.dataUrl) this.emit();
  }

  private async loadDreamBackground(tone: DreamBackgroundTone, path?: string): Promise<void> {
    if (!path) return;
    try {
      const dataUrl = await invoke<string>('load_avatar', { path });
      this.config.dreamBackgrounds[tone] = { path, dataUrl };
    } catch {}
  }

  private async loadPrivateCover(path?: string): Promise<void> {
    if (!path) return;
    try { this.config.privateCover = { path, dataUrl: await invoke<string>('load_avatar', { path }) }; } catch {}
  }

  async setPrivateCover(blob: Blob): Promise<void> {
    const b64 = await blobToBase64(blob);
    const path = await invoke<string>('save_avatar', { role: 'private_cover', imageB64: b64 });
    const previous = this.config.privateCover;
    this.config.privateCover = { path, dataUrl: 'data:image/png;base64,' + b64 };
    try { await this.saveJson(); } catch (error) { this.config.privateCover = previous; throw error; }
    this.emit();
  }

  private async loadChatBackground(path?: string): Promise<void> {
    if (!path) return;
    try {
      const dataUrl = await invoke<string>('load_avatar', { path });
      this.config.chatBackground = { path, dataUrl };
    } catch {}
  }

  async setAvatar(role: 'her' | 'you', blob: Blob): Promise<void> {
    const b64 = await blobToBase64(blob);
    const dataUrl = `data:image/png;base64,${b64}`;
    const path = await invoke<string>('save_avatar', { role, imageB64: b64 });
    if (role === 'her') {
      this.config.her = { path, dataUrl };
    } else {
      this.config.you = { ...this.config.you, path, dataUrl };
    }
    await this.saveJson();
    this.emit();
  }

  async setYouVisible(visible: boolean): Promise<void> {
    this.config.you = { ...this.config.you, visible };
    await this.saveJson();
    this.emit();
  }

  async setDreamBackground(tone: DreamBackgroundTone, blob: Blob): Promise<void> {
    const b64 = await blobToBase64(blob);
    const dataUrl = `data:image/png;base64,${b64}`;
    const path = await invoke<string>('save_avatar', { role: `dream_background_${tone}`, imageB64: b64 });
    this.config.dreamBackgrounds[tone] = { path, dataUrl };
    await this.saveJson();
    this.emit();
  }

  async clearDreamBackground(tone: DreamBackgroundTone): Promise<void> {
    this.config.dreamBackgrounds[tone] = { path: null, dataUrl: null };
    await this.saveJson();
    this.emit();
  }

  async setChatBackground(blob: Blob): Promise<void> {
    const b64 = await blobToBase64(blob);
    const dataUrl = `data:image/png;base64,${b64}`;
    const path = await invoke<string>('save_avatar', { role: 'chat_background', imageB64: b64 });
    this.config.chatBackground = { path, dataUrl };
    await this.saveJson();
    this.emit();
  }

  async clearChatBackground(): Promise<void> {
    this.config.chatBackground = { path: null, dataUrl: null };
    await this.saveJson();
    this.emit();
  }

  private async saveJson(): Promise<void> {
    const data: AvatarsJson = {
      her: this.config.her.path ? { path: this.config.her.path } : null,
      you: { path: this.config.you.path, visible: this.config.you.visible },
      dream_background_day: this.config.dreamBackgrounds.day.path ? { path: this.config.dreamBackgrounds.day.path } : null,
      dream_background_night: this.config.dreamBackgrounds.night.path ? { path: this.config.dreamBackgrounds.night.path } : null,
      private_cover: this.config.privateCover?.path ? { path: this.config.privateCover.path } : null,
      chat_background: this.config.chatBackground.path ? { path: this.config.chatBackground.path } : null,
    };
    await invoke('write_avatars_json', { json: JSON.stringify(data) });
  }
}

export const avatarStore = new AvatarStore();
