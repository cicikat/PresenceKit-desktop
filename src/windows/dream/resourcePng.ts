/** Read metadata only. No pixels, script, resource URL, or template is evaluated. */
export const maxDecoded = 4 * 1024 * 1024;
export function decode(bytes: Uint8Array) {
  if (bytes.length > maxDecoded) throw Error("limit");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let b = 0; b < 8; b++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});

function crc(bytes: Uint8Array) {
  let sum = -1;
  for (const b of bytes) sum = crcTable[(sum ^ b) & 255] ^ (sum >>> 8);
  return (~sum) >>> 0;
}

async function inflate(input: Uint8Array, remaining: number) {
  const stream = new Blob([input.slice()]).stream().pipeThrough(new DecompressionStream("deflate"));
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > remaining) { await reader.cancel(); throw Error("limit"); }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function unpackPng(bytes: Uint8Array, notes: string[]) {
  if (bytes.slice(0, 8).join() !== "137,80,78,71,13,10,26,10") throw Error("invalid");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let end = false, pixels = false, remaining = maxDecoded * 3, count = 0;
  const cards = new Map<string, Record<string, unknown>>();
  for (let p = 8; p + 12 <= bytes.length;) {
    const len = view.getUint32(p);
    const kind = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    const stop = p + 8 + len;
    if (stop + 4 > bytes.length || ++count > 4096) throw Error("invalid");
    if (p === 8 && (kind !== "IHDR" || len !== 13 || !view.getUint32(p + 8) || !view.getUint32(p + 12))) throw Error("invalid");
    const data = bytes.subarray(p + 8, stop);
    const valid = crc(bytes.subarray(p + 4, stop)) === view.getUint32(stop);
    p = stop + 4;
    if (!["tEXt", "zTXt", "iTXt"].includes(kind)) {
      if (!valid) throw Error("invalid");
      if (kind === "IDAT" && len) pixels = true;
      if (kind === "IEND") { end = !len && p === bytes.length; break; }
      continue;
    }
    const k = data.indexOf(0);
    if (k !== 4 && k !== 5) continue;
    const key = String.fromCharCode(...data.subarray(0, k)).toLowerCase();
    if (!["ccv3", "chara"].includes(key) || cards.has(key)) continue;
    try {
      if (!valid) throw Error("invalid");
      let offset = k + 1;
      let compressed = kind === "zTXt";
      if (kind === "iTXt") {
        if (data[offset] > 1) throw Error("invalid");
        compressed = !!data[offset++];
      }
      if (kind !== "tEXt" && data[offset++] !== 0) throw Error("invalid");
      if (kind === "iTXt") for (let i = 0; i < 2; i++) {
        offset = data.indexOf(0, offset) + 1;
        if (!offset) throw Error("invalid");
      }
      let payload = data.subarray(offset);
      if (compressed) payload = await inflate(payload, remaining);
      remaining -= payload.length;
      if (remaining < 0) throw Error("limit");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(payload);
      const card = decode(Uint8Array.from(atob(text), c => c.charCodeAt(0)));
      if (typeof (card?.data ?? card)?.name !== "string" ||
          (key === "ccv3" && (card?.spec !== "chara_card_v3" || !card.data))) throw Error("invalid");
      cards.set(key, card);
    } catch (error) {
      if (error instanceof Error && error.message === "limit") throw error;
      notes.push(key === "ccv3" ? "badV3" : "badV2");
    }
  }
  if (!end || !pixels) throw Error("invalid");
  const high = cards.get("ccv3"), low = cards.get("chara");
  if (high && low && JSON.stringify(high.data) !== JSON.stringify(low.data ?? low)) notes.push("different");
  if (low && !high && notes.includes("badV3")) notes.push("fallback");
  return high ?? low;
}
