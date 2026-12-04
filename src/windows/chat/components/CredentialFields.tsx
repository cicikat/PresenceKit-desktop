import type { CSSProperties } from 'react';
import { useI18n } from '../../../shared/i18n';
import type { MessageKey } from '../../../shared/i18n/locales/zh-CN';
import { VAULT_KINDS, normalizeVaultKind } from '../../../shared/api/vaultModel';
import type { VaultCredentialKind } from '../../../shared/api/types';

export interface CredentialFormValues {
  label: string;
  kind: VaultCredentialKind;
  site_name: string;
  url: string;
  username: string;
  secret_value: string;
  notes: string;
  enabled: boolean;
}

export function emptyCredentialForm(): CredentialFormValues {
  return {
    label: '', kind: 'password', site_name: '', url: '', username: '',
    secret_value: '', notes: '', enabled: true,
  };
}

export const vaultInputStyle: CSSProperties = {
  width: '100%', padding: '7px 10px', boxSizing: 'border-box',
  border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-sm)',
  background: 'var(--paper-2)', color: 'var(--ink)',
  fontFamily: 'inherit', fontSize: 12.5,
};

export const vaultGhostBtn: CSSProperties = {
  padding: '6px 14px', borderRadius: 'var(--radius-sm)', fontSize: 12,
  background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
  color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit',
};

export const vaultPrimaryBtn: CSSProperties = {
  ...vaultGhostBtn,
  background: 'var(--accent-3)', color: 'var(--paper)', borderColor: 'transparent',
};

const KIND_KEY: Record<VaultCredentialKind, MessageKey> = {
  password: 'vault.kind.password',
  api_key: 'vault.kind.api_key',
  token: 'vault.kind.token',
  cookie: 'vault.kind.cookie',
  ssh_key: 'vault.kind.ssh_key',
  other: 'vault.kind.other',
};

export function vaultKindLabel(kind: string, t: (key: MessageKey) => string): string {
  return t(KIND_KEY[normalizeVaultKind(kind)]);
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 5 }}>
      <span className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.1 }}>{label}</span>
      {children}
    </label>
  );
}

/** Shared credential form fields. The secret input is always type=password
 * and its value lives only in the parent component's state. */
export function CredentialFields({
  values, onChange, secretHint, showEnabled,
}: {
  values: CredentialFormValues;
  onChange: (next: CredentialFormValues) => void;
  secretHint?: string;
  showEnabled: boolean;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<CredentialFormValues>) => onChange({ ...values, ...patch });
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px', gap: 10 }}>
        <Field label={t('vault.field.label')}>
          <input style={vaultInputStyle} value={values.label} onChange={e => set({ label: e.target.value })} autoComplete="off" />
        </Field>
        <Field label={t('vault.field.kind')}>
          <select
            style={vaultInputStyle}
            value={values.kind}
            onChange={e => set({ kind: normalizeVaultKind(e.target.value) })}
          >
            {VAULT_KINDS.map(kind => (
              <option key={kind} value={kind}>{t(KIND_KEY[kind])}</option>
            ))}
          </select>
        </Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field label={t('vault.field.siteName')}>
          <input style={vaultInputStyle} value={values.site_name} onChange={e => set({ site_name: e.target.value })} autoComplete="off" />
        </Field>
        <Field label={t('vault.field.url')}>
          <input style={vaultInputStyle} value={values.url} onChange={e => set({ url: e.target.value })} autoComplete="off" />
        </Field>
      </div>
      <Field label={t('vault.field.username')}>
        <input style={vaultInputStyle} value={values.username} onChange={e => set({ username: e.target.value })} autoComplete="off" />
      </Field>
      <Field label={secretHint ? `${t('vault.field.secret')} · ${secretHint}` : t('vault.field.secret')}>
        <input
          style={vaultInputStyle}
          type="password"
          value={values.secret_value}
          onChange={e => set({ secret_value: e.target.value })}
          autoComplete="new-password"
        />
      </Field>
      <Field label={t('vault.field.notes')}>
        <textarea
          style={{ ...vaultInputStyle, resize: 'vertical', minHeight: 52 }}
          value={values.notes}
          onChange={e => set({ notes: e.target.value })}
        />
      </Field>
      {showEnabled && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--ink-2)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={values.enabled}
            onChange={e => set({ enabled: e.target.checked })}
          />
          {t('vault.field.enabled')}
        </label>
      )}
    </div>
  );
}
