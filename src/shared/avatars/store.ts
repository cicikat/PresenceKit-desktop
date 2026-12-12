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

  private initialRead?: Promise<void>;
  private writes: Promise<void> = Promise.resolve();

  init(): Promise<void> {
    return this.initialRead ??= this.readInitial().catch(error => {
      this.initialRead = undefined;
      throw error; // Never overwrite unreadable metadata with an empty snapshot.
    });
  }

  private async readInitial() {
    const data: AvatarsJson = JSON.parse(await invoke<string>('read_avatars_json'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid image preferences');
    const load = async (path?: string | null): Promise<DreamBackgroundAsset> => {
      if (!path || typeof path !== 'string') return { path: null, dataUrl: null };
      return { path, dataUrl: await invoke<string>('load_avatar', { path }).catch(() => null) };
    };
    const [her, you] = await Promise.all([load(data.her?.path), load(data.you?.path)]);
    this.config = { ...this.config, her, you: { ...you, visible: data.you?.visible === true } };
    this.emit(); // Render portraits first; queued writes wait for all paths.
    const [day, night, privateCover, chatBackground] = await Promise.all([
      load(data.dream_background_day?.path), load(data.dream_background_night?.path ?? data.dream_background?.path),
      load(data.private_cover?.path), load(data.chat_background?.path),
    ]);
    this.config = { ...this.config, dreamBackgrounds: { day, night }, privateCover, chatBackground };
    this.emit();
  }

  private update(change: (next: AvatarConfig) => Promise<void> | void): Promise<void> {
    const write = this.writes.then(async () => {
      await this.init();
      const next: AvatarConfig = { ...this.config, dreamBackgrounds: { ...this.config.dreamBackgrounds } };
      await change(next);
      await this.saveJson(next);
      this.config = next;
      this.emit();
    });
    this.writes = write.catch(() => {});
    return write;
  }

  private async saveImage(role: string, blob: Blob): Promise<DreamBackgroundAsset> {
    const imageB64 = await blobToBase64(blob);
    const path = await invoke<string>('save_avatar', { role, imageB64 });
    return { path, dataUrl: 'data:image/png;base64,' + imageB64 };
  }

  setPrivateCover(blob: Blob) {
    return this.update(async next => { next.privateCover = await this.saveImage('private_cover', blob); });
  }

  setAvatar(role: 'her' | 'you', blob: Blob) {
    return this.update(async next => {
      const image = await this.saveImage(role, blob);
      if (role === 'her') next.her = image;
      else next.you = { ...next.you, ...image };
    });
  }

  setYouVisible(visible: boolean) {
    return this.update(next => { next.you = { ...next.you, visible }; });
  }

  setDreamBackground(tone: DreamBackgroundTone, blob: Blob) {
    return this.update(async next => {
      next.dreamBackgrounds[tone] = await this.saveImage('dream_background_' + tone, blob);
    });
  }

  clearDreamBackground(tone: DreamBackgroundTone) {
    return this.update(next => { next.dreamBackgrounds[tone] = { path: null, dataUrl: null }; });
  }

  setChatBackground(blob: Blob) {
    return this.update(async next => { next.chatBackground = await this.saveImage('chat_background', blob); });
  }

  clearChatBackground() {
    return this.update(next => { next.chatBackground = { path: null, dataUrl: null }; });
  }

  private async saveJson(config: AvatarConfig) {
    const data: AvatarsJson = {
      her: config.her.path ? { path: config.her.path } : null,
      you: { path: config.you.path, visible: config.you.visible },
      dream_background_day: config.dreamBackgrounds.day.path ? { path: config.dreamBackgrounds.day.path } : null,
      dream_background_night: config.dreamBackgrounds.night.path ? { path: config.dreamBackgrounds.night.path } : null,
      private_cover: config.privateCover?.path ? { path: config.privateCover.path } : null,
      chat_background: config.chatBackground.path ? { path: config.chatBackground.path } : null,
    };
    await invoke('write_avatars_json', { json: JSON.stringify(data) });
  }
}

export const avatarStore = new AvatarStore();
