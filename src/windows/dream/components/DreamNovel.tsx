import { useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useI18n } from '../../../shared/i18n';
import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import type { DreamMessage } from '../../../shared/api/dream-types';
import { locate, passages, sendKey, type Bookmark } from '../dreamReader';
import { DreamOriginal } from './DreamOriginal';
import './dreamNovel.css';

export function DreamNovel({suggestion,session, messages, bookmark, input, setInput, disabled, send, streaming, name, roster}: {
  suggestion?:string; session:string; messages:DreamMessage[]; bookmark:MutableRefObject<Bookmark|null>;
  input:string; setInput:(v:string)=>void; disabled:boolean; send:(text:string)=>void; streaming:boolean;
  name:string; roster:Record<string,{label:string}>;
}) {
  const { t, language } = useI18n();
  const m = dreamHomeMessages[language];
  const pages = useMemo(()=>passages(session,messages),[session,messages]);
  const [cursor,setCursor] = useState(bookmark.current);
  const active = locate(pages,cursor);
  const body = useRef<HTMLDivElement>(null);
  const following = useRef(!cursor);
  useLayoutEffect(()=>{
    const el = body.current;
    if (!el) return;
    if (following.current) el.scrollTop = el.scrollHeight;
    else el.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
  },[active, streaming, pages.length]);
  function mark(index:number) {
    following.current = false;
    const {session,message,part} = pages[index];
    bookmark.current = {session,message,part};
    setCursor(bookmark.current);
  }
  function submit() {
    if (disabled || !input.trim()) return;
    following.current = true;
    bookmark.current = null;
    setCursor(null);
    send(input.trim());
    setInput('');
  }
  let chapter = 0;
  return <section className="dream-novel">
    <div className="dream-novel__body" ref={body} aria-busy={streaming} onScroll={e=>{
      const el=e.currentTarget;
      if (!cursor) following.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
    }}>
      {pages.map((page,i)=>{
        const first = pages[i-1]?.message !== page.message;
        const heading = first && page.role === 'user' ? m.chapter + ' ' + (++chapter) : i===0 ? m.intro : '';
        return <div key={JSON.stringify([page.message,page.part])}>
          {heading && <h2>{heading}</h2>}
          {first && page.role === 'her' && <small>{roster[page.speaker || '']?.label || name}</small>}
          <p role="button" tabIndex={0} title={m.mark} aria-current={active===i} data-role={page.role}
            onClick={()=>mark(i)} onKeyDown={e=>{
              if (e.key==='Enter' || e.key===' ') {e.preventDefault(); mark(i);}
            }}>{page.text}</p>
          {pages[i+1]?.message !== page.message &&
            <DreamOriginal message={messages.find(row=>(row.wsMsgId||row.id)===page.message)}/>}
        </div>;
      })}
    </div>
    <div className="dream-novel__draft">
      <button type="button" onClick={()=>{
        following.current=true;
        bookmark.current=null;
        setCursor(null);
        if(body.current) body.current.scrollTop=body.current.scrollHeight;
      }}>{t('v5.dream.stage.latest')}</button>
      <textarea rows={2} value={input} disabled={disabled} placeholder={suggestion || t('v5.dream.stage.inputPlaceholder')}
        onChange={e=>setInput(e.target.value)} onKeyDown={e=>{
          if(sendKey(e.nativeEvent)){e.preventDefault(); if(!input && suggestion) setInput(suggestion); else submit();}
        }}/>
      <button type="button" disabled={disabled || !input.trim()} onClick={submit}>{t('v5.dream.stage.send')}</button>
    </div>
  </section>;
}
