import { describe, expect, it, vi } from 'vitest';
import { getStudioSpace, listStudioSpaces } from './studio';
import { readStudioView } from './studioView';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('./authGate', () => ({ invokeGated: invoke }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'fixture-role' }) }));

const placement = { item_id: 'note', preview: 'title', span: 1 };
const section = { title: 'Letters', items: [placement] };
const valid = { version: 1, revision: 2, title: 'Mail', theme: 'rose', columns: 2, sections: [section] };
const detail = { id: 'fixture', revision: 3, items: [{ id: 'note', type: 'note', data: { text: 'Full text' } }], view_v1: valid };

describe('Studio published view decoder', () => {
  it('keeps ordered references from the authorized detail and canonicalizes colors', async () => {
    invoke.mockResolvedValueOnce({ ...detail, view_v1: { ...valid, accent: '#aabbcc', background: '#171b26', foreground: '#fdedcc' } });
    const space = await getStudioSpace('fixture');
    expect(space?.view_v1).toEqual({ ...valid, accent: '#AABBCC', background: '#171B26', foreground: '#FDEDCC' });
    expect(space?.items?.[0].data?.text).toBe('Full text');
    expect(invoke).toHaveBeenLastCalledWith('get_studio_space', { spaceId: 'fixture', charId: 'fixture-role' });
  });

  it.each([
    { version: 2 }, { revision: 4 }, { revision: 0 }, { title: '😸'.repeat(81) }, { columns: 5 }, { theme: 'custom' },
    { sections: [] }, { sections: Array(13).fill(section) }, { sections: [{ ...section, items: [] }] },
    { sections: [{ ...section, items: [placement, placement] }] },
    { sections: [{ ...section, items: [{ ...placement, item_id: 'hidden' }] }] },
    { sections: [{ ...section, items: [{ ...placement, span: 3 }] }] },
    { sections: [{ ...section, items: [{ ...placement, preview: 'unsafe' }] }] },
    { sections: [{ ...section, items: [{ ...placement, ref: 'private' }] }] },
    { interactive: { code: 'fetch()' } }, { background: '#AAAAAA' }, { foreground: '#AAAAAA' },
    { accent: '#123456\n' }, { accent: 'url(https://fixture.invalid)' },
  ])('falls back on rejected projection %j', async patch => {
    invoke.mockResolvedValueOnce({ ...detail, view_v1: { ...valid, ...patch } });
    const space = await getStudioSpace('fixture');
    expect(space?.view_v1).toBeUndefined();
    expect(space?.items?.[0].data?.text).toBe('Full text');
  });

  it('ignores list projections, unsupported or missing items, and another detail id', async () => {
    invoke.mockResolvedValueOnce({ spaces: [detail] });
    expect((await listStudioSpaces())[0].view_v1).toBeUndefined();
    invoke.mockResolvedValueOnce({ ...detail, items: [{ ...detail.items[0], type: 'future' }] });
    expect((await getStudioSpace('fixture'))?.view_v1).toBeUndefined();
    invoke.mockResolvedValueOnce({ ...detail, id: 'another-space' });
    expect(await getStudioSpace('fixture')).toBeNull();
  });

  it('accepts up to 80 Unicode characters and rejects duplicate visible ids', () => {
    expect(readStudioView({ ...valid, title: '😸'.repeat(80) }, 3, ['note'])?.title).toHaveLength(160);
    expect(readStudioView(valid, 3, ['note', 'note'])).toBeNull();
  });
});
