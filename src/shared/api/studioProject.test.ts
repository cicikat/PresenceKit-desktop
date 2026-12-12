import { describe, expect, it, vi } from 'vitest';
import { getStudioSpace, listStudioSpaces } from './studio';
import { readStudioProject } from './studioProject';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('./authGate', () => ({ invokeGated: invoke }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'fixture-role' }) }));

const project = {
  version: 1, revision: 2, entry: '晨星.html',
  files: { '晨星.html': '<script src="scene.js"></script>', 'scene.js': 'const offline = true;' },
};
const items = Object.keys(project.files).map((ref, i) => ({ id: String(i), type: 'file', ref }));

describe('Studio project wire envelope', () => {
  it('reads only the detail opt-in projection matching the same visible space files', async () => {
    const detail = { id: 'studio', revision: 3, items, view_project_v1: project };
    invoke.mockResolvedValueOnce({ spaces: [detail] });
    expect((await listStudioSpaces())[0].view_project_v1).toBeUndefined();
    invoke.mockResolvedValueOnce(detail);
    expect((await getStudioSpace('studio'))?.view_project_v1).toEqual(project);
    invoke.mockResolvedValueOnce({ ...detail, items: [items[0]] });
    expect((await getStudioSpace('studio'))?.view_project_v1).toBeUndefined();
    invoke.mockResolvedValueOnce({ ...detail, items: [{ ...items[0], type:'artifact_ref' }, items[1]] });
    expect((await getStudioSpace('studio'))?.view_project_v1).toBeUndefined();
  });

  it.each([
    { version: 2 }, { revision: 4 }, { revision: 0 }, { entry: 'missing.html' }, { entry: 'scene.js' },
    { files: { ...project.files, 'scene.JS': '' } }, { files: { ...project.files, '../secret.css': '' } },
    { files: { ...project.files, 'AUX.txt': '' } }, { files: { ...project.files, 'CON.html': '' } },
    { files: { ...project.files, 'scene.js\n': '' } }, { files: { ...project.files, '晨星.html': ' ' } },
    { files: { ...project.files, 'scene.js': '星'.repeat(349525) } },
    { files: {...project.files, ...Object.fromEntries(Array.from({length:31}, (_,i) => [i+'.css','']))} },
    { url: 'https://external.invalid/' },
  ])('rejects unsupported or unsafe data %#', (patch) => {
    expect(readStudioProject({ ...project, ...patch }, 3)).toBeNull();
  });
});
