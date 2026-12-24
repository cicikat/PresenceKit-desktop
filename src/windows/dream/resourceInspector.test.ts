import { expect, it, vi } from "vitest";
import { inspectResources } from "./resourceInspector";

const encode = (s: string) => new TextEncoder().encode(s);
const file = (value: unknown) => new File([JSON.stringify(value)], "sample.json");
const card = {
  spec: "chara_card_v3", spec_version: "3.0",
  data: { name: "Actor", description: "", first_mes: "<menu>", alternate_greetings: ["One", "Two"],
    character_book: { entries: [{ content: "<status>{{char}}</status>", keys: ["station"], insertion_order: 8 },
      { content: "Secret", enabled: false }] },
    extensions: { regex_scripts: [{ findRegex: "<menu>", replaceString: "<button onclick='fetch(\"https://invalid.test\")'>Go</button>" },
      { findRegex: "<missing>", replaceString: "<span></span>" }] } },
};

function chunk(k: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(encode(k), 4);
  bytes.set(data, 8);
  let crc = -1;
  for (const b of bytes.subarray(4, -4)) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}

async function compressed(bytes: Uint8Array) {
  return new Uint8Array(await new Response(new Blob([bytes.slice()]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

async function png(high = btoa(JSON.stringify(card))) {
  const header = new Uint8Array([0,0,0,1,0,0,0,1,8,0,0,0,0]);
  const low = btoa(JSON.stringify({ spec: "chara_card_v2", data: { name: "Prior", first_mes: "old" } }));
  return new File([new Uint8Array([137,80,78,71,13,10,26,10]), chunk("IHDR", header),
    chunk("tEXt", encode("chara\0" + low)), chunk("zTXt", new Uint8Array([...encode("ccv3\0\0"), ...await compressed(encode(high))])),
    chunk("IDAT", await compressed(new Uint8Array([0, 0]))), chunk("IEND", new Uint8Array())], "fixture.png");
}

it("selects one newer card, reports unmatched tags, and never runs display code", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
  try {
    const sample = await png();
    const [r, duplicate] = await inspectResources([sample, sample]);
    expect(r).toMatchObject({ character: "Actor", kind: "card", group: "host" });
    expect(r.notes).toEqual(expect.arrayContaining(["different", "noClicks", "missingProducer", "bareTag", "offline"]));
    expect(r.entries.filter(x => x.kind === "opening")).toHaveLength(2);
    expect(r.entries.find(x => x.order === 8)).toMatchObject({ keys: ["station"], macros: ["char"] });
    expect(r.entries.find(x => x.text === "Secret")?.enabled).toBe(false);
    expect(duplicate.notes).toContain("duplicate");
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

it("isolates malformed, oversized, conflicting and unsupported inputs and distinguishes scripts from presets", async () => {
  const valid = await png("bad");
  const items = await inspectResources([valid, new File([valid.slice(0, -3)], "torn.png"),
    new File([new Uint8Array([255])], "invalid.json"), new File(["hello"], "fake.png"),
    file({ type: "script", content: "window.parent.document", temperature: 1 }),
    file({ temperature: .5, token: "excluded" }), file({ entries: [], temperature: .5 }),
    file({ entries: [{ keys: ["term"], content: "word" }] }), file([{ findRegex: "(a+)+" }]),
    file({ name: "flat", description: "story" }), await png("a".repeat(13 * 1024 * 1024))]);
  expect(items[0].character).toBe("Prior");
  expect(items[0].notes).toContain("fallback");
  expect(items.map(x => x.kind)).toEqual(["card","unknown","unknown","unknown","script","preset","unknown","book","regex","card","unknown"]);
  expect(items[6].notes).toContain("conflict");
  expect(JSON.stringify(items[5])).not.toContain("excluded");
  expect(items[10].notes).toContain("limit");
});

it("does not read cancelled or over-budget sources", async () => {
  const read = vi.fn();
  const oversized = { name: "large", size: 17 * 1024 * 1024, arrayBuffer: read };
  expect((await inspectResources([oversized]))[0].notes).toContain("limit");
  const controller = new AbortController();
  controller.abort();
  expect(await inspectResources([{ ...oversized, size: 1 }], controller.signal)).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});
