import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { dependencies, stationExample } from '../sceneHost';
import { hostMessages } from '../../../shared/i18n/hostMessages';
import { compatibility } from '../lorePreview';
import { loreMessages } from '../../../shared/i18n/loreMessages';
import { DreamCasting } from './DreamCasting';
import { worldMessages } from "../../../shared/i18n/worldMessages";
import { inspectResources, type ResourceReport } from "../resourceInspector";

export function DreamResourceInspector() {
  const { language } = useI18n();
  const msg = worldMessages[language];
  const host = hostMessages[language];
  const [reports, setReports] = useState<ResourceReport[]>([]);
  const [busy, setBusy] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  function clear() {
    job.current?.abort();
    setReports([]);
    setBusy(false);
  }
  async function read(files: File[]) {
    if (!files.length) return;
    clear();
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    const result = await inspectResources(files, controller.signal);
    if (!controller.signal.aborted) { setReports(result); setBusy(false); }
  }
  return <section className="dream-prefs__group" style={{ minWidth: 0, overflowWrap: "anywhere" }}
    onDragOver={event => event.preventDefault()}
    onDrop={event => { event.preventDefault(); void read(Array.from(event.dataTransfer.files)); }}>
    <div className="dream-prefs__group-head">
      <div className="dream-prefs__group-title">{msg.title}</div>
      <div className="dream-prefs__group-hint">{busy ? msg.reading : msg.scope}</div>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {["files", "folder"].map(type => <label className="dream-prefs__toggle" key={type}>
        {msg[type]}
        <input hidden type="file" multiple {...(type === "folder" ? { webkitdirectory: "" } : {})}
          onChange={e => { void read(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </label>)}
      <button className="dream-prefs__toggle" disabled={busy} onClick={() =>
        void read([new File([JSON.stringify(stationExample)], 'station-example.json')])}>{host.example}</button>
      {(busy || reports.length > 0) && <button className="dream-prefs__toggle" onClick={clear}>{busy ? msg.cancel : msg.clear}</button>}
    </div>
    {!!reports.length && <DreamCasting reports={reports} />}
    {["ready", "convert", "host", "unknown"].map(group => {
      const items = reports.filter(r => r.group === group);
      return items.length ? <div key={group} style={{ fontSize: 12, lineHeight: 1.7, minWidth: 0 }}>
        <strong>{msg[group]} · {items.length}</strong>
        {items.map((report, i) => <details key={i}>
          <summary style={{ cursor: "pointer" }}>{report.name} · {msg[report.kind]} {report.version}</summary>
          {report.notes.map(key => <div key={key}>{msg[key]}</div>)}
          {report.fingerprint && <code>{report.fingerprint}</code>}
          {dependencies(report).length > 0 && <div style={{padding:8,background:'var(--dt-surface-2)'}}>
            <strong>{host.intro}</strong>
            {dependencies(report).map(key=><div key={key}>{host[key]}</div>)}
          </div>}
          {report.entries.map(row => <details key={row.id} style={{ paddingInlineStart: 12 }}>
            <summary style={{ cursor: "pointer" }}>{msg[row.kind]} · {row.label || row.path} · {row.enabled ? msg.enabled : msg.disabled}</summary>
            <strong>{loreMessages[language][compatibility(row)]}</strong>
            <div>{msg.source} · {row.path} · {msg.order} {row.order} · {row.constant ? msg.constant : msg.keys + " " + row.keys.join(", ")}</div>
            {row.depth !== null && <div>{msg.depth} {row.depth}</div>}
            {row.unsupported.length > 0 && <div>{msg.unsupported} · {row.unsupported.map(k => msg[k]).join(" / ")}</div>}
            <div>{[...row.features.map(k => msg[k]), ...row.tags, ...row.macros, ...row.assets].join(" · ")}</div>
            <div style={{ whiteSpace: "pre-wrap", maxHeight: 160, overflowY: "auto" }}>{row.text.slice(0, 1500)}</div>
            {row.text.length > 1500 && <small>{msg.clipped}</small>}
          </details>)}
        </details>)}
      </div> : null;
    })}
  </section>;
}
