import { getActiveCharacterInfo, subscribeActiveCharacter } from '../../activeCharacter';
import { onClientConfigChange } from '../../api/config';
import { onAuthInvalidChange } from '../../api/authGate';
import { loadGardenState } from '../../api/backend';
import { normalizeGardenState } from '../../api/stateResponseNormalization';
import type { StateEngine } from '../../state/store';
import { PresenterController } from './base';
import type { GardenPresenterCommands, GardenPresenterSnapshot } from './types';

const GARDEN_REFRESH_MS = 30_000;

export class GardenPresenterController extends PresenterController<GardenPresenterSnapshot, GardenPresenterCommands> {
  private timer: ReturnType<typeof setInterval> | null = null;
  private run = 0;
  private identityOff: (() => void)[] = [];

  constructor(private readonly engine: StateEngine, private readonly now: () => number = Date.now) {
    super({ schemaVersion: 1, garden: null, loading: true, error: null, lastUpdated: null, source: 'empty', updatedAt: now() }, { refresh: () => undefined });
    this.commands.refresh = () => { void this.refresh(); };
    let character = getActiveCharacterInfo().id;
    const invalidate = () => {
      this.run++;
      this.setSnapshot({ ...this.snapshot, garden: null, lastUpdated: null, source: 'empty', loading: true, error: null, updatedAt: this.now() });
      if (this.consumerCount > 0 && !this.isPaused) void this.refresh();
    };
    this.identityOff = [onClientConfigChange(invalidate), onAuthInvalidChange(invalid => {
      if (invalid) {
        this.run++;
        this.setSnapshot({ ...this.snapshot, garden: null, lastUpdated: null, source: 'empty', loading: false, error: null, updatedAt: this.now() });
        return;
      }
      invalidate();
    }), subscribeActiveCharacter(info => {
      if (info.id !== character) { character = info.id; invalidate(); }
    })];
    void this.engine;
  }

  override dispose(): void {
    this.identityOff.forEach(off => off()); this.identityOff = [];
    super.dispose();
  }

  protected onStart(): void {
    const run = ++this.run;
    this.timer = setInterval(() => { void this.refresh(); }, GARDEN_REFRESH_MS);
    this.timerActive = true;
    if (this.snapshot.lastUpdated === null || this.now() - this.snapshot.lastUpdated >= GARDEN_REFRESH_MS || this.snapshot.error || this.snapshot.loading) void this.refresh(run);
  }

  protected onStop(): void {
    this.run += 1;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.timerActive = false;
  }

  private async refresh(expectedRun = this.run): Promise<void> {
    this.setSnapshot({ ...this.snapshot, loading: true, error: null, updatedAt: this.now() });
    try {
      const garden = normalizeGardenState(await loadGardenState());
      if (!garden) throw new Error('花园状态响应格式无效');
      if (expectedRun !== this.run) return;
      const updatedAt = this.now();
      this.setSnapshot({ schemaVersion: 1, garden, loading: false, error: null, lastUpdated: updatedAt, source: 'garden-api', updatedAt });
    } catch (error) {
      if (expectedRun !== this.run) return;
      this.setSnapshot({ ...this.snapshot, loading: false, error: String(error), source: this.snapshot.garden ? 'garden-api' : 'empty', updatedAt: this.now() });
    }
  }
}
