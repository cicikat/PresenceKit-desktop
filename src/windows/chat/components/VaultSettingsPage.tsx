import { useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { VaultCredential } from '../../../shared/api/types';
import {
  createVaultCredential, deleteVaultCredential, listVaultCredentials,
  patchVaultCredential, revealVaultCredential,
} from '../../../shared/api/vault';
import { maskedSecretLabel, normalizeVaultKind } from '../../../shared/api/vaultModel';
import {
  CredentialFields, emptyCredentialForm, vaultGhostBtn, vaultKindLabel, vaultPrimaryBtn,
  type CredentialFormValues,
} from './CredentialFields';

function Switch({ active, disabled, onClick }: { active: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} aria-label="enabled" style={{
      width: 42, height: 22, borderRadius: 11, flexShrink: 0,
      background: active ? 'var(--accent-3)' : 'var(--paper-3)',
      border: '1px solid var(--paper-edge)',
      cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1,
      position: 'relative', padding: 0, transition: 'background 0.2s',
    }}>
      <span style={{
        position: 'absolute', top: 1, left: active ? 21 : 1,
        width: 18, height: 18, borderRadius: '50%',
        background: 'var(--paper)', boxShadow: '0 1px 3px var(--shadow-rgb-mix)',
        transition: 'left 0.2s',
      }} />
    </button>
  );
}

const eyeBtn: CSSProperties = {
  padding: '4px 10px', borderRadius: 'var(--radius-sm)', fontSize: 11,
  background: 'transparent', border: '1px solid var(--paper-edge)',
  color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit',
};

type EditorState =
  | { mode: 'create'; values: CredentialFormValues }
  | { mode: 'edit'; id: string; values: CredentialFormValues }
  | null;

/** Password vault management section (PR-4 §1.2), hosted in the
 * preferences panel like the other settings pages. Revealed plaintext is
 * held only in this component's state and dropped on hide/unmount; it is
 * never written to storage or logs. */
export function VaultSettingsPage() {
  const { t } = useI18n();
  const [items, setItems] = useState<VaultCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [editor, setEditor] = useState<EditorState>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setItems(await listVaultCredentials());
      setLoadError(null);
    } catch (e) {
      setLoadError(`${t('vault.loadFailed')}（${String(e)}）`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function toggleReveal(item: VaultCredential) {
    if (revealed[item.credential_id] !== undefined) {
      setRevealed(prev => {
        const next = { ...prev };
        delete next[item.credential_id];
        return next;
      });
      return;
    }
    setActionError(null);
    try {
      const secret = await revealVaultCredential(item.credential_id);
      setRevealed(prev => ({ ...prev, [item.credential_id]: secret }));
    } catch (e) {
      setActionError(`${t('vault.revealFailed')}（${String(e)}）`);
    }
  }

  async function toggleEnabled(item: VaultCredential) {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await patchVaultCredential(item.credential_id, { enabled: !item.enabled });
      setItems(prev => prev.map(row => row.credential_id === updated.credential_id ? { ...updated, secret_preview: row.secret_preview } : row));
    } catch (e) {
      setActionError(`${t('vault.updateFailed')}（${String(e)}）`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setActionError(null);
    try {
      await deleteVaultCredential(id);
      setConfirmDeleteId(null);
      setRevealed(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await refresh();
    } catch (e) {
      setActionError(`${t('vault.deleteFailed')}（${String(e)}）`);
    } finally {
      setBusy(false);
    }
  }

  function openEdit(item: VaultCredential) {
    setEditor({
      mode: 'edit',
      id: item.credential_id,
      values: {
        label: item.label,
        kind: normalizeVaultKind(item.kind),
        site_name: item.site_name,
        url: item.url,
        username: item.username,
        secret_value: '',
        notes: item.notes,
        enabled: item.enabled,
      },
    });
    setActionError(null);
  }

  async function handleSaveEditor() {
    if (!editor) return;
    if (!editor.values.label.trim()) {
      setActionError(t('vault.request.labelRequired'));
      return;
    }
    if (editor.mode === 'create' && !editor.values.secret_value) {
      setActionError(t('vault.request.secretRequired'));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      if (editor.mode === 'create') {
        await createVaultCredential({
          label: editor.values.label.trim(),
          secret_value: editor.values.secret_value,
          kind: editor.values.kind,
          site_name: editor.values.site_name,
          url: editor.values.url,
          username: editor.values.username,
          notes: editor.values.notes,
          enabled: editor.values.enabled,
        });
      } else {
        const patch: Parameters<typeof patchVaultCredential>[1] = {
          label: editor.values.label.trim(),
          kind: editor.values.kind,
          site_name: editor.values.site_name,
          url: editor.values.url,
          username: editor.values.username,
          notes: editor.values.notes,
          enabled: editor.values.enabled,
        };
        // Blank secret in edit mode means "keep the current one".
        if (editor.values.secret_value) patch.secret_value = editor.values.secret_value;
        await patchVaultCredential(editor.id, patch);
        setRevealed(prev => {
          const next = { ...prev };
          delete next[editor.id];
          return next;
        });
      }
      setEditor(null);
      await refresh();
    } catch (e) {
      setActionError(`${t('vault.saveFailed')}（${String(e)}）`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', alignContent: 'start', gap: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--ink)', marginBottom: 2 }}>{t('vault.title')}</div>
          <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.1, lineHeight: 1.6 }}>
            {t('vault.subtitle')}
          </div>
        </div>
        {!editor && (
          <button style={vaultGhostBtn} onClick={() => { setEditor({ mode: 'create', values: emptyCredentialForm() }); setActionError(null); }}>
            {t('vault.add')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="serif" style={{ color: 'var(--ink-3)', fontSize: 13 }}>{t('vault.loading')}</div>
      ) : loadError ? (
        <div className="mono" style={{ fontSize: 10.5, letterSpacing: 0.4, color: 'var(--danger)', lineHeight: 1.6 }}>{loadError}</div>
      ) : items.length === 0 && !editor ? (
        <div className="serif" style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>{t('vault.empty')}</div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {items.map(item => {
            const shown = revealed[item.credential_id];
            return (
              <div key={item.credential_id} style={{
                border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-md)',
                padding: '10px 12px', display: 'grid', gap: 6, background: 'var(--paper-2)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>{item.label}</span>
                  <span className="mono" style={{ fontSize: 9, letterSpacing: 0.8, color: 'var(--ink-3)', border: '1px solid var(--paper-edge)', borderRadius: 8, padding: '1px 6px' }}>
                    {vaultKindLabel(item.kind, t)}
                  </span>
                  <span className="mono" style={{ fontSize: 9, letterSpacing: 0.8, color: item.enabled ? 'var(--accent-3)' : 'var(--ink-4)' }}>
                    {item.enabled ? t('vault.enabled') : t('vault.disabled')}
                  </span>
                  <div style={{ flex: 1 }} />
                  <Switch active={item.enabled} disabled={busy} onClick={() => void toggleEnabled(item)} />
                </div>
                {(item.site_name || item.url || item.username) && (
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-3)', letterSpacing: 0.4, lineHeight: 1.6, wordBreak: 'break-all' }}>
                    {[item.site_name, item.url, item.username].filter(Boolean).join(' · ')}
                  </div>
                )}
                {item.notes && (
                  <div className="serif" style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.6 }}>{item.notes}</div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-2)', letterSpacing: shown !== undefined ? 0 : 2, wordBreak: 'break-all' }}>
                    {shown !== undefined ? shown : maskedSecretLabel(item.secret_preview)}
                  </span>
                  <button style={eyeBtn} onClick={() => void toggleReveal(item)}>
                    {shown !== undefined ? t('vault.hide') : t('vault.reveal')}
                  </button>
                  <div style={{ flex: 1 }} />
                  <button style={eyeBtn} onClick={() => openEdit(item)}>{t('vault.edit')}</button>
                  {confirmDeleteId === item.credential_id ? (
                    <>
                      <span style={{ fontSize: 11, color: 'var(--danger)' }}>{t('vault.deleteConfirm')}</span>
                      <button style={{ ...eyeBtn, color: 'var(--danger)', borderColor: 'var(--danger)' }} disabled={busy} onClick={() => void handleDelete(item.credential_id)}>
                        {t('vault.delete')}
                      </button>
                      <button style={eyeBtn} onClick={() => setConfirmDeleteId(null)}>{t('vault.cancel')}</button>
                    </>
                  ) : (
                    <button style={{ ...eyeBtn, color: 'var(--danger)' }} onClick={() => setConfirmDeleteId(item.credential_id)}>
                      {t('vault.delete')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editor && (
        <div style={{
          border: '1px dashed var(--paper-edge)', borderRadius: 'var(--radius-md)',
          padding: '14px 14px', display: 'grid', gap: 12,
        }}>
          <CredentialFields
            values={editor.values}
            onChange={values => setEditor({ ...editor, values })}
            secretHint={editor.mode === 'edit' ? t('vault.field.secretEditHint') : undefined}
            showEnabled
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button style={vaultGhostBtn} disabled={busy} onClick={() => setEditor(null)}>{t('vault.cancel')}</button>
            <button style={vaultPrimaryBtn} disabled={busy} onClick={() => void handleSaveEditor()}>
              {busy ? t('vault.saving') : t('vault.save')}
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="mono" style={{ fontSize: 10.5, letterSpacing: 0.4, color: 'var(--danger)', lineHeight: 1.6 }}>
          {actionError}
        </div>
      )}
    </div>
  );
}
