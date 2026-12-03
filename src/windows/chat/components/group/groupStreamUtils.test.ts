import { describe, expect, it } from "vitest";
import { setBoundedMapEntry, splitReply } from "./groupStreamUtils";

describe("group stream utilities", () => {
  it("preserves the existing newline splitting and trimming behavior", () => {
    expect(splitReply(" one\n\n two \n ")).toEqual(["one", "two"]);
    expect(splitReply("  ")).toEqual([]);
  });

  it("refreshes duplicate recency and evicts oldest message ids at the bound", () => {
    const entries = new Map<string, number>();
    setBoundedMapEntry(entries, "a", 1, 2);
    setBoundedMapEntry(entries, "b", 2, 2);
    setBoundedMapEntry(entries, "a", 3, 2);
    setBoundedMapEntry(entries, "c", 4, 2);
    expect([...entries]).toEqual([
      ["a", 3],
      ["c", 4],
    ]);
  });
});
