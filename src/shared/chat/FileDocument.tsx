import {injectPreviewZoom} from '../chatAppearance';
import {useMemo, useState} from 'react';
import {AssistantMarkdown} from './AssistantMarkdown';
import {useI18n} from '../i18n';
import type {TextPreview} from '../filePreview';

// Build static documents inside an inert template, never the host DOM.
export function staticDocument(source:string) {
  const tree=document.implementation.createHTMLDocument('');
  tree.documentElement.innerHTML=source;
  const interactive=!!tree.querySelector('script,canvas,iframe,object,embed') || Array.from(tree.querySelectorAll('*')).some(e=>Array.from(e.attributes).some(a=>/^on/i.test(a.name)));
  const dependent=Array.from(tree.querySelectorAll('[src],[href],link')).some(e=>{
    const v=e.getAttribute('src') || e.getAttribute('href') || '';
    return v!=='' && !v.startsWith('#') && !v.startsWith('data:');
  });
  tree.querySelectorAll('base,meta[http-equiv],script,iframe,frame,object,embed,link').forEach(e=>e.remove());
  tree.querySelectorAll('form').forEach(e=>{e.removeAttribute('action');e.setAttribute('inert','');});
  tree.querySelectorAll('button,input,select,textarea').forEach(e=>e.setAttribute('disabled',''));
  tree.querySelectorAll('a,area').forEach(e=>{e.removeAttribute('href');e.removeAttribute('target');e.removeAttribute('xlink:href');});
  const csp="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none';";
  const headPolicy=tree.createElement('meta'); headPolicy.httpEquiv='Content-Security-Policy'; headPolicy.content=csp; tree.head.prepend(headPolicy);
  return {html:'<!doctype html>'+tree.documentElement.outerHTML,interactive,dependent};
}
export function FileDocument({filename,kind,content,themeFontSize,forceSource=false,showSource=false}:{forceSource?:boolean;showSource?:boolean}&TextPreview) {
  const {t}=useI18n();const [source,setSource]=useState(false);
  const doc=useMemo(()=>kind==='html'&&!forceSource?staticDocument(themeFontSize ? injectPreviewZoom(content,themeFontSize) : content):null,[kind,content,themeFontSize,forceSource]);
  return <div style={{minHeight:0,overflow:'auto',flex:1}}>
    {showSource && kind==='html' && <button type="button" onClick={()=>setSource(!source)}>{t(source?'v5.studio.file.renderHtml':'v5.studio.file.viewSource')}</button>}
    {doc && !source && (doc.interactive || doc.dependent) && <div role="status">{t(doc.interactive?'filePreview.static':'filePreview.dependencies')}</div>}
    {forceSource || source || kind==='text' ? <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{content}</pre> :
      doc ? <iframe sandbox="" referrerPolicy="no-referrer" title={filename} srcDoc={doc.html} style={{width:'100%',height:340,border:0,background:'#fff'}}/> :
      <AssistantMarkdown variant="document" disableLinks text={content}/>}
  </div>;
}
