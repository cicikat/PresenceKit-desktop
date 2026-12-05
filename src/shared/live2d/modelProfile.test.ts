import { describe, expect, it } from 'vitest';
import { availableProfile, directiveAction, expressionFor, findNativeMotion, listNativeMotions, protectedParameters, readModelProfile } from './modelProfile';

describe('asset-owned Live2D capabilities', () => {
  it('keeps exact asset overlay IDs while filtering malformed mask entries', () => {
    const profile = readModelProfile({ version: 1, drawableVisibility: {
      defaultHidden: ['glass2', 9], byExpression: { glasses: ['penguin', null], invalid: false },
    } });
    expect(profile?.drawableVisibility).toEqual({
      defaultHidden: ['glass2'], byExpression: { glasses: ['penguin'], invalid: [] },
    });
    expect(readModelProfile({ version: 1 })?.drawableVisibility).toBeUndefined();
  });
  it('keeps speech off the body lane while preserving explicit gesture and posture priority', () => {
    const profile = readModelProfile({ version: 1, actions: {
      speaking: { loop: 'talk' }, nod: { enter: 'nod' }, lean: { loop: 'lean' },
    } });
    expect(directiveAction(profile, null)).toBeNull();
    for (const speaking of [true, false]) {
      expect(directiveAction(profile, { speaking })).toBeNull();
      expect(directiveAction(profile, { speaking, gesture: 'nod', posture: 'lean' })).toBe('nod');
      expect(directiveAction(profile, { speaking, gesture: 'missing', posture: 'lean' })).toBe('lean');
    }
    expect(directiveAction(null, { speaking: true, gesture: 'nod' })).toBeNull();
    expect(profile?.actions.speaking).toEqual({ enter: undefined, loop: 'talk', exit: undefined });
  });
  it('addresses empty groups precisely without random selection', () => {
    const motions = listNativeMotions({ '': [{ File: 'nod' }, { File: 'shake' }], Idle: [{ File: 'idle' }] });
    expect(findNativeMotion(motions, 'shake')).toEqual({ group: '', index: 1, file: 'shake' });
    expect(findNativeMotion(motions, 'missing')).toBeNull();
  });
  it('only exposes mapped expressions actually present on the model', () => {
    const profile = readModelProfile({ version: 1, expressions: { happy: 'weixiao.exp3.json', sad: 'absent' } });
    expect(expressionFor(profile, 'happy', ['weixiao.exp3.json'])).toBe('weixiao.exp3.json');
    expect(expressionFor(profile, 'sad', ['weixiao.exp3.json'])).toBeNull();
    expect(readModelProfile({ version: 99 })).toBeNull();
  });
  it('protects only the active authored curves and expression parameters', () => {
    const profile = readModelProfile({ version: 1, preserveNativeParameters: true,
      motionParameters: { nod: ['ParamAngleY'], idle: ['ParamBreath'] },
      expressionParameters: { smile: ['ParamMouthForm'] } });
    expect([...protectedParameters(profile, 'nod', 'smile')]).toEqual(['ParamAngleY', 'ParamMouthForm']);
    expect(protectedParameters(null, 'nod', 'smile').size).toBe(0);
  });
  it('does not advertise actions or touch reactions with missing dependencies', () => {
    const profile = readModelProfile({ version: 1,
      actions: { nod: { enter: 'nod' }, lean: { enter: 'on', exit: 'missing-off' } },
      hitAreas: { head: 'nod', hand: 'lean' }, expressions: { happy: 'missing-smile' } });
    const result = availableProfile(profile, [{ file: 'nod', group: '', index: 0 }], []);
    expect(Object.keys(result!.actions)).toEqual(['nod']);
    expect(result!.hitAreas).toEqual({ head: 'nod' });
    expect(result!.expressions).toEqual({});
  });
});
