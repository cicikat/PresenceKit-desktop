import { invokeGated } from './authGate';

/** One MCP server's desensitized status, as frozen by the backend contract
 * (GET /capabilities/mcp, scope state.read): exactly these five fields —
 * never a URL, header, token or command. */
export interface McpServerStatus {
  name: string;
  display_name: string;
  category: string;
  connected: boolean;
  tool_count: number;
}

export function normalizeMcpServers(raw: unknown): McpServerStatus[] {
  const list = (raw as { servers?: unknown } | null)?.servers;
  if (!Array.isArray(list)) return [];
  const servers: McpServerStatus[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name) continue;
    const toolCount = Number(rec.tool_count);
    servers.push({
      name,
      display_name: typeof rec.display_name === 'string' && rec.display_name.trim() ? rec.display_name : name,
      category: typeof rec.category === 'string' && rec.category.trim() ? rec.category : 'general',
      connected: rec.connected === true,
      tool_count: Number.isFinite(toolCount) && toolCount > 0 ? Math.floor(toolCount) : 0,
    });
  }
  return servers;
}

export async function loadMcpCapabilities(): Promise<McpServerStatus[]> {
  const raw = await invokeGated<unknown>('load_mcp_capabilities');
  return normalizeMcpServers(raw);
}
