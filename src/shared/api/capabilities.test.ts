import { describe, expect, it } from 'vitest';
import { normalizeMcpServers } from './capabilities';

describe('normalizeMcpServers', () => {
  it('keeps only the frozen whitelist fields and drops sensitive extras', () => {
    const servers = normalizeMcpServers({
      servers: [
        {
          name: 'notes',
          display_name: 'Notes',
          category: 'files',
          connected: true,
          tool_count: 4,
          url: 'http://secret.example',
          headers: { Authorization: 'Bearer x' },
          command: 'run-me',
        },
      ],
    });
    expect(servers).toEqual([
      { name: 'notes', display_name: 'Notes', category: 'files', connected: true, tool_count: 4 },
    ]);
    expect(Object.keys(servers[0])).not.toContain('url');
  });

  it('defaults display_name/category and clamps tool_count', () => {
    const servers = normalizeMcpServers({ servers: [{ name: 'web', connected: 1, tool_count: -2 }] });
    expect(servers).toEqual([
      { name: 'web', display_name: 'web', category: 'general', connected: false, tool_count: 0 },
    ]);
  });

  it('returns an empty list for malformed payloads', () => {
    expect(normalizeMcpServers(null)).toEqual([]);
    expect(normalizeMcpServers({})).toEqual([]);
    expect(normalizeMcpServers({ servers: [{ display_name: 'no-name' }, null, 'x'] })).toEqual([]);
  });
});
