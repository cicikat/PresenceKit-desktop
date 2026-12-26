import { decode, unpackPng } from "./resourcePng";

type Obj = Record<string, unknown>;
type Kind = "card" | "book" | "preset" | "regex" | "script" | "unknown";
type Group = "ready" | "convert" | "host" | "unknown";
export type ResourceEntry = {
  path: string; id: string; kind: string; label: string; text: string; enabled: boolean;
  order: number; keys: string[]; constant: boolean; depth: number | null;
  transform?: { pattern: string; replacement: string };
  macros: string[]; assets: string[]; tags: string[]; features: string[]; unsupported: string[];
};
export type ResourceReport = {
  name: string; fingerprint: string; kind: Kind; version: string; group: Group; notes: string[];
  entries: ResourceEntry[]; character: string; aliases: string[];
};
const asObj = (x: unknown): Obj => x && typeof x === "object" && !Array.isArray(x) ? x as Obj : {};
const strings = (xs: unknown) => Array.isArray(xs) ? xs.filter((x): x is string => typeof x === "string") : [];
const str = (x: unknown) => typeof x === "string" ? x : "";
const finite = (x: unknown, fallback: number) => typeof x === "number" && Number.isFinite(x) ? x : fallback;
const presets = ["temperature", "top_p", "top_k", "frequency_penalty", "presence_penalty", "max_tokens"];
const featureTests: Record<string, RegExp> = {
  html: /<(?:div|span|body|html|style|input|button|img|iframe|details)\b/i,
  script: /<script\b|javascript:|\bon\w+\s*=|\bfunction\s*[(\w]|=>/i,
  host: /SillyTavern|TavernHelper|triggerSlash|sendMessageAsUser|getChatMessages|window\.parent|__TAURI__/i,
  dom: /document\.|querySelector|innerHTML|appendChild|addEventListener|\$\(/i,
  remote: /(?:https?:)?\/\/[a-z0-9]/i,
  request: /fetch\s*\(|XMLHttpRequest|WebSocket|axios\.|sendBeacon|postMessage/i,
  button: /<button\b|onclick|\bbuttons?\b/i,
};
function collect(text: string, re: RegExp) {
  const found = new Set<string>();
  for (const match of text.matchAll(re)) {
    found.add(match[1]);
    if (found.size >= 64) break;
  }
  return [...found];
}

function classify(parsed: unknown, report: ResourceReport) {
  const obj = asObj(parsed);
  const data = obj.data && typeof obj.data === "object" ? asObj(obj.data) : obj;
  const kinds: Kind[] = [];
  if (obj.type === "script") kinds.push("script");
  if (typeof data.name === "string" && ("first_mes" in data || "description" in data || /^chara_card_v[23]$/.test(str(obj.spec)))) kinds.push("card");
  if (obj.entries && typeof obj.entries === "object") kinds.push("book");
  if (Array.isArray(parsed) && parsed.length && parsed.every(x => "findRegex" in asObj(x)) ||
      "findRegex" in obj || Array.isArray(obj.regex_scripts)) kinds.push("regex");
  if (obj.type !== "script" && (presets.some(k => typeof obj[k] === "number") || Array.isArray(obj.prompts))) kinds.push("preset");
  if (kinds.length !== 1) { report.notes.push(kinds.length ? "conflict" : "invalid"); return; }
  report.kind = kinds[0];
  report.version = str(obj.spec_version) || str(obj.spec) || (report.kind === "card" ? "flat" : "");
  report.character = report.kind === "card" ? str(data.name) : "";
  const ext = asObj(data.extensions);
  report.aliases = [...strings(data.aliases), ...strings(ext.aliases), str(data.nickname)].filter(Boolean);
  const prefix = data === obj ? "" : "data.";
  function add(kind: string, path: string, text: string, source: Obj = {}, inherited = true) {
    if (report.entries.length >= 1000 || text.length > 512 * 1024) throw Error("limit");
    const extra = asObj(source.extensions);
    const keys = strings(source.keys ?? source.key);
    const constant = source.constant === true || kind !== "lore";
    const depth = finite(source.depth ?? extra.depth, -1);
    const unsupported = [];
    if (depth >= 0 || source.position != null || extra.position != null) unsupported.push("depth");
    if (finite(source.probability ?? extra.probability, 100) !== 100) unsupported.push("probability");
    if (source.selective || source.selectiveLogic || source.use_regex ||
        strings(source.secondary_keys ?? source.keysecondary).length || source.case_sensitive ||
        extra.match_whole_words || extra.use_regex || (!keys.length && !constant)) unsupported.push("conditions");
    const macros = collect(text, /\{\{([^{}\n]{1,128})\}\}/g);
    if (macros.some(m => !["char", "user"].includes(m.trim().toLowerCase()))) unsupported.push("macros");
    const features = Object.entries(featureTests).filter(([, re]) => re.test(text)).map(([feature]) => feature);
    if (kind === "script" && !features.includes("script")) features.push("script");
    if (kind === "regex" || features.length) unsupported.push("display");
    report.entries.push({
      ...(kind === "regex" && typeof source.findRegex === "string" && typeof source.replaceString === "string"
        ? { transform: { pattern: source.findRegex, replacement: source.replaceString } } : {}),
      kind, path, id: report.fingerprint + ":" + path, text, keys, constant,
      label: str(source.comment || source.scriptName || source.name).slice(0, 120),
      enabled: inherited && source.enabled !== false && source.disabled !== true && source.disable !== true,
      order: finite(source.insertion_order ?? source.order, report.entries.length),
      depth: depth < 0 ? null : depth, macros, features, unsupported,
      assets: collect(text, /((?:https?:\/\/|asset:\/\/|data:image\/)[^\s"'<>]{1,256})/gi),
      tags: collect(text, /<\\?\/?([a-zA-Z_\u4e00-\u9fff][\w:\u4e00-\u9fff-]{0,79})/g),
    });
  }
  if (report.kind === "script") add("script", "$", JSON.stringify(obj), obj);
  if (report.kind === "preset") {
    for (const k of presets) if (typeof obj[k] === "number") add("preset", k, String(obj[k]));
    report.notes.push("presetOnly");
  }
  if (report.kind === "card") {
    for (const key of ["description", "personality", "scenario", "first_mes", "mes_example", "system_prompt", "post_history_instructions"]) {
      if (str(data[key])) add(key, prefix + key, str(data[key]));
    }
    if (Array.isArray(data.alternate_greetings)) data.alternate_greetings.forEach((x, i) => {
      if (str(x)) add("opening", prefix + "alternate_greetings." + i, str(x));
    });
    for (const [key, value] of Object.entries(ext)) {
      if (key === "regex_scripts") continue;
      const root = prefix + "extensions." + key;
      const scripts = asObj(value).scripts;
      if (Array.isArray(scripts)) scripts.forEach((x, i) => add("script", root + ".scripts." + i, JSON.stringify(x), asObj(x), asObj(value).enabled !== false));
      else add(/script|tavern/i.test(key) ? "script" : "extension", root, JSON.stringify(value), asObj(value));
    }
    if (Array.isArray(data.assets)) data.assets.forEach((asset, i) => add("asset", prefix + "assets." + i, JSON.stringify(asset)));
  }
  const book = report.kind === "book" ? obj : asObj(data.character_book);
  if (book.entries && typeof book.entries === "object") for (const [key, value] of Object.entries(book.entries)) {
    const row = asObj(value);
    add("lore", (book === obj ? "" : prefix + "character_book.") + "entries." + key, str(row.content), row, book.enabled !== false);
  }
  const regex = report.kind === "card" ? ext.regex_scripts : Array.isArray(parsed) ? parsed : obj.regex_scripts ?? ("findRegex" in obj ? [obj] : []);
  if (Array.isArray(regex)) regex.forEach((x, i) => {
    const row = asObj(x);
    add("regex", (report.kind === "card" ? prefix + "extensions.regex_scripts." : Array.isArray(parsed) ? "" : "regex_scripts.") + i,
        str(row.findRegex) + "\n" + str(row.replaceString), row);
  });
  const active = report.entries.filter(e => e.enabled);
  const tags = (kind: string) => active.filter(e => e.kind === kind).flatMap(e => e.tags);
  const generated = [...tags("lore"), ...tags("first_mes"), ...tags("opening")];
  const displayed = active.filter(e => e.kind === "regex").flatMap(e => collect(e.text.split("\n")[0], /<\\?\/?([\w:\u4e00-\u9fff-]{1,80})/g));
  if (generated.some(tag => !displayed.includes(tag))) report.notes.push("bareTag");
  if (displayed.some(tag => !generated.includes(tag))) report.notes.push("missingProducer");
  if (active.some(e => e.features.includes("button"))) report.notes.push("noClicks");
  if (active.some(e => e.features.includes("remote"))) report.notes.push("offline");
  report.group = active.some(e => e.features.some(k => ["script", "host", "dom", "request"].includes(k))) ? "host"
    : report.kind === "book" && active.every(e => !e.unsupported.length) ? "ready" : "convert";
}

type LocalFile = Pick<File, "name" | "size" | "arrayBuffer">;
export async function inspectResources(files: ArrayLike<LocalFile>, signal?: AbortSignal) {
  const reports: ResourceReport[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (let i = 0; i < Math.min(files.length, 65); i++) {
    if (signal?.aborted) return [];
    const file = files[i];
    const report: ResourceReport = { name: file.name, fingerprint: "", kind: "unknown", version: "",
      group: "unknown", notes: [], entries: [], character: "", aliases: [] };
    reports.push(report);
    try {
      if (i >= 64 || file.size > 16 * 1024 * 1024 || file.size + total > 48 * 1024 * 1024) throw Error("limit");
      total += file.size;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length !== file.size) throw Error("invalid");
      report.fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        b => b.toString(16).padStart(2, "0")).join("");
      if (seen.has(report.fingerprint)) { report.notes.push("duplicate"); continue; }
      seen.add(report.fingerprint);
      const png = bytes[0] === 137;
      if (!png && /\.png$/i.test(file.name)) report.notes.push("wrongExtension");
      classify(png ? await unpackPng(bytes, report.notes) : decode(bytes), report);
    } catch (error) {
      report.kind = "unknown"; report.group = "unknown"; report.entries = [];
      report.notes.push(error instanceof Error && error.message === "limit" ? "limit" : "invalid");
    }
  }
  return signal?.aborted ? [] : reports;
}
