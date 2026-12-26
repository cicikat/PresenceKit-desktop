import { useLayoutEffect, useRef, useState } from 'react';
import type { DreamState } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';
import { sceneAssetsMessages } from '../../../shared/i18n/sceneAssetsMessages';
import { assetTypes, sceneScope, validAsset, type Assets, type Slot } from '../sceneAssets';

const slots: Slot[] = ['background','outfit','audio'];
const moods = ['happy','sad','surprised','angry','neutral'] as const;

function useLocalUrl(file?: File) {
  const [asset,setAsset] = useState<{file:File;url:string}>();
  useLayoutEffect(() => {
    if (!file) { setAsset(undefined); return; }
    const url = URL.createObjectURL(file);
    setAsset({file,url});
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return asset?.file === file ? asset?.url : undefined;
}

function SceneControls({assets,audio,update}: {
  assets:Assets; audio?:string; update:(patch:Assets | null)=>void;
}) {
  const m = sceneAssetsMessages[useI18n().language];
  const player = useRef<HTMLAudioElement>(null);
  useLayoutEffect(()=>{
    const element = player.current;
    return () => { element?.pause(); };
  },[audio]);
  const pending = useRef<Partial<Record<Slot,File>>>({});
  const [failed,setFailed] = useState(false);
  useLayoutEffect(() => () => { pending.current = {}; }, []);
  async function select(slot:Slot,file:File) {
    pending.current[slot] = file;
    setFailed(false);
    const valid = await validAsset(slot,file).catch(() => false);
    if (pending.current[slot] !== file) return;
    delete pending.current[slot];
    if (!valid) return setFailed(true);
    update({[slot]:file});
  }
  return <details className="dream-scene-assets" style={{flexShrink:0,maxHeight:'28vh',overflow:'auto',
    padding:'6px 16px',fontSize:13,color:'var(--dt-ink)',background:'var(--dt-surface-1)',zIndex:2}}>
    <summary style={{cursor:'pointer'}}>{m.title}</summary>
    <div style={{display:'grid',gap:8,paddingBlock:8}}>
      <small>{m.note}</small>
      {slots.map(slot => <div key={slot} style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
        <label>{m[slot]} <input type="file" aria-label={m[slot]} accept={assetTypes[slot].join(',')}
          style={{maxWidth:'100%'}} onChange={e=>{
            const file=e.target.files?.[0];
            e.target.value='';
            if (file) void select(slot,file);
          }}/></label>
        {assets[slot] && <>
          <span style={{overflowWrap:'anywhere'}}>{assets[slot]?.name}</span>
          <button type="button" className="dream-prefs__toggle" onClick={()=>{
            delete pending.current[slot];
            update({[slot]:undefined});
            setFailed(false);
          }}>{m.remove} · {m[slot]}</button>
        </>}
      </div>)}
      {audio && <audio ref={player} key={audio} controls preload="metadata" src={audio} style={{maxWidth:'100%'}}
        onError={()=>setFailed(true)}/>}
      <label>{m.mood} <select value={assets.mood || ''} onChange={e=>update({mood:e.target.value})}>
        <option value="">{m.auto}</option>
        {moods.map(mood=><option key={mood} value={mood}>{m[mood]}</option>)}
      </select></label>
      {failed && <small role="alert">{m.failed}</small>}
      <button type="button" className="dream-prefs__toggle" onClick={()=>{
        pending.current={};
        setFailed(false);
        update(null);
      }}>{m.reset}</button>
    </div>
  </details>;
}

export function useSceneAssets(character:string,state:DreamState|null) {
  const {session,scene} = sceneScope(character,state);
  const [scenes,setScenes] = useState(()=>new Map<string,Assets>());
  const scope = useRef(session);
  useLayoutEffect(()=>{
    if (session !== scope.current) {
      scope.current=session;
      setScenes(new Map());
    }
  },[session]);
  const assets:Assets = (session === scope.current && scenes.get(scene)) || {};
  const background = useLocalUrl(assets.background);
  const outfit = useLocalUrl(assets.outfit);
  const audio = useLocalUrl(assets.audio);
  function update(patch:Assets|null) {
    setScenes(previous=>{
      const next=new Map(previous);
      next.delete(scene);
      if (patch) next.set(scene,{...previous.get(scene),...patch});
      // Bound retained files even in a long, branching session.
      while (next.size > 8) next.delete(next.keys().next().value!);
      return next;
    });
  }
  const panel = session ? <SceneControls key={JSON.stringify([session,scene])}
    assets={assets} audio={audio} update={update}/> : null;
  return {panel,background,outfit,mood:assets.mood};
}
