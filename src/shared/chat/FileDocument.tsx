import {injectPreviewZoom} from '../chatAppearance';
import {lazy, Suspense, useMemo, useState} from 'react';
import './fileDocument.css';
import {AssistantMarkdown} from './AssistantMarkdown';
import {useI18n} from '../i18n';
import type {TextPreview} from '../filePreview';

export const OfflineProjectPreview = lazy(() => import('./OfflineProject').then(m => ({ default: m.OfflineProject })));

// Build static documents inside an inert template, never the host DOM.
export function staticDocument(source:string, thumbnail = false) {
  const tree=document.implementation.createHTMLDocument('');
  tree.documentElement.innerHTML=source;
  let interactive = Boolean(tree.querySelector('script,canvas,iframe,object,embed'));
  tree.querySelectorAll('*').forEach(element => {
    for (const attribute of Array.from(element.attributes)) {
      if (/^on/i.test(attribute.name)) { interactive = true; element.removeAttributeNode(attribute); }
    }
  });
  tree.querySelectorAll('base,meta[http-equiv],script,iframe,frame,object,embed,link,template,portal,fencedframe,animate,animateMotion,animateTransform,set').forEach(e=>e.remove());
  tree.querySelectorAll('form').forEach(e=>{e.removeAttribute('action');e.setAttribute('inert','');});
  tree.querySelectorAll('button,input,select,textarea').forEach(e=>e.setAttribute('disabled',''));
  tree.querySelectorAll('a,area').forEach(e=>{e.removeAttribute('href');e.removeAttribute('target');e.removeAttribute('xlink:href');});
  const csp="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none';";
  const headPolicy=tree.createElement('meta'); headPolicy.httpEquiv='Content-Security-Policy'; headPolicy.content=csp; tree.head.prepend(headPolicy);
  const scroll=tree.createElement('style');
  scroll.textContent='html,body{scrollbar-width:thin}html{overflow-y:auto!important}';
  if (thumbnail) {
    scroll.textContent += 'html{overflow:hidden!important}*,*::before,*::after{animation-play-state:paused!important;transition:none!important}';
    tree.querySelectorAll('audio,video').forEach(media => media.removeAttribute('autoplay'));
  }
  tree.head.append(scroll);
  return {html:'<!doctype html>'+tree.documentElement.outerHTML,interactive};
}
export function PreviewFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return <div className="file-preview-status" role="status">
    {t('filePreview.liveUnavailable')}
    <button type="button" onClick={onRetry} style={{ marginInlineStart: 8, font: 'inherit',
      color: 'var(--ink)', background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
      borderRadius: 6, padding: '3px 9px', cursor: 'pointer' }}>{t('common.retry')}</button>
  </div>;
}

function HtmlDocument({ filename, content, themeFontSize }: TextPreview) {
  const { t } = useI18n();
  const [failure, setFailure] = useState(false);
  const doc = useMemo(() => staticDocument(themeFontSize ? injectPreviewZoom(content, themeFontSize) : content), [content, themeFontSize]);
  const files = useMemo(() => ({ 'index.html': content }), [content]);
  return <div className="file-document">
    {doc.interactive && !failure ? (
      <div className="file-document-live">
        <Suspense fallback={<div className="file-preview-status" role="status">{t('common.loading')}</div>}>
          <OfflineProjectPreview entry="index.html" files={files} onFailure={() => setFailure(true)} />
        </Suspense>
      </div>
    ) : <>
      {failure && <PreviewFallback onRetry={() => setFailure(false)} />}
      <iframe className="file-document-frame" sandbox="" referrerPolicy="no-referrer" title={filename} srcDoc={doc.html} />
    </>}
  </div>;
}

export function FileDocument(props: TextPreview) {
  if (props.kind === 'html') return <HtmlDocument {...props} />;
  return <div className="file-document-reading" tabIndex={0} aria-label={props.filename}>
    {props.kind === 'text' ? <pre>{props.content}</pre> : <AssistantMarkdown variant="document" disableLinks text={props.content}/>}
  </div>;
}
