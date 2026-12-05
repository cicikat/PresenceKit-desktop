// WebSocket 诊断（E0-06）：纯逻辑、无副作用 import，可直接单测。
// 只保留有界计数与关闭类别，不保存原始帧、不保存关闭 reason 原文
// （reason 可能含服务端文本，不进诊断快照）。

export type WsCloseCategory =
  | 'normal' | 'going_away' | 'protocol_error' | 'unsupported_data'
  | 'abnormal' | 'policy' | 'too_big' | 'server_error' | 'tls' | 'unknown';

/** 按 RFC 6455 关闭码归类；未知码归 unknown，不猜测。 */
export function classifyWsClose(code: number): WsCloseCategory {
  switch (code) {
    case 1000: return 'normal';
    case 1001: return 'going_away';
    case 1002: return 'protocol_error';
    case 1003: return 'unsupported_data';
    case 1006: return 'abnormal';
    case 1008: return 'policy';
    case 1009: return 'too_big';
    case 1011: return 'server_error';
    case 1015: return 'tls';
    default: return 'unknown';
  }
}

export interface WsDiagnosticsSnapshot {
  malformedFrames: number;
  malformedOverflow: number;
  sendFailures: number;
  closes: Partial<Record<WsCloseCategory, number>>;
  lastCloseCategory: WsCloseCategory | null;
  lastCloseCode: number | null;
}

/** 有界诊断计数器：畸形帧计数封顶，溢出单独计数，避免无界增长。 */
export class WsDiagnostics {
  static readonly MALFORMED_CAP = 1000;

  private malformedFrames = 0;
  private malformedOverflow = 0;
  private sendFailures = 0;
  private closes: Partial<Record<WsCloseCategory, number>> = {};
  private lastCloseCategory: WsCloseCategory | null = null;
  private lastCloseCode: number | null = null;

  recordMalformedFrame(): void {
    if (this.malformedFrames < WsDiagnostics.MALFORMED_CAP) {
      this.malformedFrames += 1;
    } else {
      this.malformedOverflow += 1;
    }
  }

  recordSendFailure(): void {
    this.sendFailures += 1;
  }

  recordClose(code: number): WsCloseCategory {
    const category = classifyWsClose(code);
    this.closes[category] = (this.closes[category] ?? 0) + 1;
    this.lastCloseCategory = category;
    this.lastCloseCode = code;
    return category;
  }

  snapshot(): WsDiagnosticsSnapshot {
    return {
      malformedFrames: this.malformedFrames,
      malformedOverflow: this.malformedOverflow,
      sendFailures: this.sendFailures,
      closes: { ...this.closes },
      lastCloseCategory: this.lastCloseCategory,
      lastCloseCode: this.lastCloseCode,
    };
  }
}
