import { describe, expect, it } from 'vitest';
import { WsDiagnostics, classifyWsClose } from './wsDiagnostics';

describe('classifyWsClose', () => {
  it('maps RFC 6455 codes to categories and unknowns to unknown', () => {
    expect(classifyWsClose(1000)).toBe('normal');
    expect(classifyWsClose(1001)).toBe('going_away');
    expect(classifyWsClose(1002)).toBe('protocol_error');
    expect(classifyWsClose(1006)).toBe('abnormal');
    expect(classifyWsClose(1008)).toBe('policy');
    expect(classifyWsClose(1011)).toBe('server_error');
    expect(classifyWsClose(1015)).toBe('tls');
    expect(classifyWsClose(4000)).toBe('unknown');
  });
});

describe('WsDiagnostics', () => {
  it('counts closes by category and keeps the last close', () => {
    const diagnostics = new WsDiagnostics();
    diagnostics.recordClose(1006);
    diagnostics.recordClose(1006);
    diagnostics.recordClose(1000);
    const snapshot = diagnostics.snapshot();
    expect(snapshot.closes).toEqual({ abnormal: 2, normal: 1 });
    expect(snapshot.lastCloseCategory).toBe('normal');
    expect(snapshot.lastCloseCode).toBe(1000);
  });

  it('bounds malformed counting and tracks overflow separately', () => {
    const diagnostics = new WsDiagnostics();
    for (let i = 0; i < WsDiagnostics.MALFORMED_CAP + 5; i += 1) {
      diagnostics.recordMalformedFrame();
    }
    const snapshot = diagnostics.snapshot();
    expect(snapshot.malformedFrames).toBe(WsDiagnostics.MALFORMED_CAP);
    expect(snapshot.malformedOverflow).toBe(5);
  });

  it('counts send failures', () => {
    const diagnostics = new WsDiagnostics();
    diagnostics.recordSendFailure();
    expect(diagnostics.snapshot().sendFailures).toBe(1);
  });
});
