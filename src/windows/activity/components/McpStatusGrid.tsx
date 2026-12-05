/* ============================================================
 * McpStatusGrid — v5「一起做事」MCP 状态卡（工单 Phase 2.3）
 * 数据来自 GET /capabilities/mcp 的只读脱敏投影（state.read）：
 * connected 白卡 + 柔和阴影 + 绿点；未连接灰底虚线卡 + 灰点。
 * 只展示状态：无 URL、无命令、无任何管理面开关。后端读不到时
 * 呈现诚实的未接入态（说明 + 重试），不放假数据。
 * ============================================================ */

import { useCallback, useEffect, useState } from 'react';
import { loadMcpCapabilities, type McpServerStatus } from '../../../shared/api/capabilities';
import { useI18n } from '../../../shared/i18n';

type LoadState = 'loading' | 'ready' | 'error';

export function McpStatusGrid() {
  const { t } = useI18n();
  const [state, setState] = useState<LoadState>('loading');
  const [servers, setServers] = useState<McpServerStatus[]>([]);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setServers(await loadMcpCapabilities());
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <section aria-label={t('v5.mcp.title')}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, maxWidth: 1100, margin: '0 auto 12px' }}>
        <div>
          <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{t('v5.mcp.kicker')}</div>
          <h2 className="serif" style={{ fontSize: 18, fontWeight: 600, margin: '4px 0 0', color: 'var(--ink)' }}>{t('v5.mcp.title')}</h2>
        </div>
        <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{t('v5.mcp.hint')}</span>
      </div>

      {state === 'loading' && (
        <div style={{ maxWidth: 1100, margin: '0 auto', fontSize: 12.5, color: 'var(--ink-3)', padding: '10px 2px' }}>{t('v5.mcp.loading')}</div>
      )}

      {state === 'error' && (
        <div style={{
          maxWidth: 1100, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
          background: 'var(--paper-2)', border: '1px dashed var(--paper-edge)', borderRadius: 13, padding: '14px 16px',
        }}>
          <span style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.6 }}>{t('v5.mcp.unavailable')}</span>
          <button type="button" onClick={() => void load()} style={{
            padding: '6px 12px', borderRadius: 8, border: '1px solid var(--paper-edge)',
            background: 'var(--paper)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12,
          }}>{t('v5.mcp.retry')}</button>
        </div>
      )}

      {state === 'ready' && servers.length === 0 && (
        <div style={{ maxWidth: 1100, margin: '0 auto', fontSize: 12.5, color: 'var(--ink-3)', padding: '10px 2px' }}>{t('v5.mcp.empty')}</div>
      )}

      {state === 'ready' && servers.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 13, maxWidth: 1100, margin: '0 auto' }}>
          {servers.map(server => (
            <div key={server.name} style={server.connected ? {
              background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 13,
              padding: 16, display: 'flex', flexDirection: 'column', gap: 8,
              boxShadow: '0 6px 20px rgba(82,110,85,0.08)',
            } : {
              background: 'var(--paper-2)', border: '1px dashed var(--paper-edge)', borderRadius: 13,
              padding: 16, display: 'flex', flexDirection: 'column', gap: 8, opacity: 0.66,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span aria-hidden="true" style={{
                  width: 34, height: 34, borderRadius: 9, display: 'grid', placeItems: 'center',
                  background: server.connected ? 'var(--green-soft)' : 'var(--paper-3)',
                  color: server.connected ? 'var(--forest)' : 'var(--ink-3)', fontSize: 15,
                }}>✦</span>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px', borderRadius: 999,
                  background: server.connected ? 'var(--green-soft)' : 'var(--blue-soft)',
                  color: 'var(--ink-2)', fontSize: 10,
                }}>
                  <span aria-hidden="true" style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: server.connected ? '#5c9a5f' : 'var(--ink-4, #a8ada4)',
                  }} />
                  {server.connected ? t('v5.mcp.connected') : t('v5.mcp.disconnected')}
                </span>
              </div>
              <strong style={{ fontSize: 14, color: 'var(--ink)' }}>{server.display_name}</strong>
              <span style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.6 }}>
                {server.category}{server.connected && server.tool_count > 0 ? ` · ${server.tool_count} ${t('v5.mcp.toolsSuffix')}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
