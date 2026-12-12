import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import './fileDocument.css';

export function PreviewDownload({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  const label = t('chat.artifacts.download');
  return <button type="button" className="file-preview-icon" aria-label={label} title={label} onClick={onClick}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>
    </svg>
  </button>;
}

export function PreviewDialog({ filename, onClose, onDownload, children }: {
  filename: string; onClose: () => void; onDownload?: () => void; children: ReactNode;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const label = t('chat.artifacts.close');
  useLayoutEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    close.current?.focus();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog ref={dialog} className="file-preview-dialog" aria-label={filename} onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="file-preview-surface">
        <header className="file-preview-header">
          <strong title={filename}>{filename}</strong>
          {onDownload && <PreviewDownload onClick={onDownload} />}
          <button ref={close} type="button" className="file-preview-icon" aria-label={label} title={label} onClick={onClose}>×</button>
        </header>
        <div className="file-preview-body">{children}</div>
      </div>
    </dialog>, document.body,
  );
}
