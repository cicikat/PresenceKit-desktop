import { useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { CredentialRequestPayload } from '../../../shared/api/types';
import { cancelVaultRequest, createVaultCredential } from '../../../shared/api/vault';
import { normalizeVaultKind } from '../../../shared/api/vaultModel';
import {
  CredentialFields, vaultGhostBtn, vaultPrimaryBtn,
  type CredentialFormValues,
} from './CredentialFields';

/** High-priority fill-in dialog for a WS `credential_request` event
 * (PR-4 §1.2). Mirrors the video_call_invite wiring in AppRoot: the WS
 * layer only delivers the event, this dialog owns the user's decision.
 * The typed secret lives only in this component's state and is cleared
 * when the dialog closes; submit/cancel failures stay visible here. */
export function CredentialRequestDialog({
  request, onClose,
}: {
  request: CredentialRequestPayload;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<CredentialFormValues>({
    label: request.label ?? '',
    kind: normalizeVaultKind(request.kind),
    site_name: request.site_name ?? '',
    url: request.url ?? '',
    username: request.username ?? '',
    secret_value: '',
    notes: request.notes ?? '',
    enabled: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!values.label.trim()) { setError(t('vault.request.labelRequired')); return; }
    if (!values.secret_value) { setError(t('vault.request.secretRequired')); return; }
    setBusy(true);
    setError(null);
    try {
      await createVaultCredential({
        label: values.label.trim(),
        secret_value: values.secret_value,
        kind: values.kind,
        site_name: values.site_name,
        url: values.url,
        username: values.username,
        notes: values.notes,
        enabled: true,
        credential_request_id: request.credential_request_id,
      });
      setValues(prev => ({ ...prev, secret_value: '' }));
      onClose();
    } catch (e) {
      setError(`${t('vault.request.submitFailed')}（${String(e)}）`);
      setBusy(false);
    }
  }

  async function handleReject() {
    setBusy(true);
    setError(null);
    try {
      await cancelVaultRequest(request.credential_request_id);
      onClose();
    } catch (e) {
      setError(`${t('vault.request.cancelFailed')}（${String(e)}）`);
      setBusy(false);
    }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'oklch(0.20 0.04 60 / 0.5)',
      backdropFilter: 'blur(6px)', zIndex: 200, display: 'flex',
    }}>
      <div style={{
        margin: 'auto', width: 'min(480px, 92vw)', maxHeight: '90vh', overflowY: 'auto',
        background: 'var(--paper)', border: '1px solid var(--paper-edge)',
        borderRadius: 'var(--radius-lg)', boxShadow: '0 30px 80px var(--shadow-rgb-mix)',
        padding: '20px 22px', display: 'grid', gap: 14,
      }}>
        <div>
          <div className="serif" style={{ fontSize: 16.5, fontWeight: 600, color: 'var(--ink)' }}>
            {t('vault.request.title')}
          </div>
          <div className="serif" style={{ fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.7, marginTop: 4 }}>
            {t('vault.request.intro')}
          </div>
          {request.site_name && (
            <div className="mono" style={{ fontSize: 10, color: 'var(--ink-3)', letterSpacing: 1, marginTop: 6 }}>
              {request.site_name}
            </div>
          )}
        </div>
        <CredentialFields values={values} onChange={setValues} showEnabled={false} />
        {error && (
          <div className="mono" style={{ fontSize: 10.5, letterSpacing: 0.4, color: 'var(--danger)', lineHeight: 1.6 }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button style={vaultGhostBtn} disabled={busy} onClick={() => void handleReject()}>
            {t('vault.request.reject')}
          </button>
          <button style={vaultPrimaryBtn} disabled={busy} onClick={() => void handleSave()}>
            {busy ? t('vault.saving') : t('vault.request.saveAndEnable')}
          </button>
        </div>
      </div>
    </div>
  );
}
