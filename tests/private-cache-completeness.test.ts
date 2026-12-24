import { describe, expect, it } from "vitest";

import { artifactFor, modelForTier } from "@korum/private-core/model-catalog";
import {
  missingArtifacts,
  resolvedModelBase,
  WEBLLM_CACHES,
  type CacheStorageLike,
} from "@/lib/private/web/cache-completeness";
import { legacyModelsUrl } from "@korum/private-core/models-host";

/** A partly evicted model is NOT cached, so the user must approve a download. */

const artifact = artifactFor(modelForTier("M"), true);
const base = `${artifact.pinnedBaseUrl}/resolve/${artifact.revision}/`;

function storage(entries: Record<string, string[]>): CacheStorageLike {
  return {
    has: async (name) => name in entries,
    open: async (name) => ({
      match: async (url) => ((entries[name] ?? []).includes(url) ? new Response("x") : undefined),
    }),
  };
}

const FULL = {
  [WEBLLM_CACHES.weights]: [`${base}tokenizer.json`],
  [WEBLLM_CACHES.config]: [`${base}mlc-chat-config.json`],
  [WEBLLM_CACHES.wasm]: [artifact.modelLibUrl],
};

describe("model cache completeness", () => {
  it("resolves the same base URL WebLLM caches under", () => {
    expect(resolvedModelBase(artifact)).toBe(base);
  });

  it("complete only when weights, config, tokenizer and wasm are all present", async () => {
    expect(await missingArtifacts(artifact, true, storage(FULL))).toEqual([]);
  });

  it("accepts tokenizer.model as the tokenizer", async () => {
    const entries = { ...FULL, [WEBLLM_CACHES.weights]: [`${base}tokenizer.model`] };
    expect(await missingArtifacts(artifact, true, storage(entries))).toEqual([]);
  });

  it.each([
    ["weight shards", true, "weights"],
    ["mlc-chat-config.json", false, "config"],
    ["tokenizer", false, "tokenizer"],
    ["kernel wasm", false, "wasm"],
  ] as const)("evicting only the %s makes the model not cached", async (_what, dropWeights, key) => {
    const entries: Record<string, string[]> = { ...FULL };
    if (key === "config") entries[WEBLLM_CACHES.config] = [];
    if (key === "tokenizer") entries[WEBLLM_CACHES.weights] = [];
    if (key === "wasm") delete entries[WEBLLM_CACHES.wasm];
    expect(await missingArtifacts(artifact, !dropWeights, storage(entries))).toEqual([key]);
  });

  it("an empty or throwing cache storage means nothing is cached", async () => {
    expect(await missingArtifacts(artifact, false, storage({}))).toEqual([
      "weights",
      "config",
      "tokenizer",
      "wasm",
    ]);
    const broken: CacheStorageLike = {
      has: async () => {
        throw new Error("SecurityError");
      },
      open: async () => {
        throw new Error("SecurityError");
      },
    };
    expect(await missingArtifacts(artifact, true, broken)).toEqual(["config", "tokenizer", "wasm"]);
  });

  it("counts entries stored under the previous host's cache key as present", async () => {
    const legacyOnly = Object.fromEntries(
      Object.entries(FULL).map(([name, urls]) => [name, urls.map((u) => legacyModelsUrl(u)!)]),
    );
    expect(await missingArtifacts(artifact, true, storage(legacyOnly))).toEqual([]);
    const partly = { ...legacyOnly, [WEBLLM_CACHES.wasm]: [] };
    expect(await missingArtifacts(artifact, true, storage(partly))).toEqual(["wasm"]);
  });

  it("rechecks the current key when a concurrent tab migrates between lookups", async () => {
    // Every entry starts under the legacy key; the first current-key lookup per URL
    // misses, then another tab migrates (current written, legacy deleted).
    const seen = new Set<string>();
    const racing: CacheStorageLike = {
      has: async () => true,
      open: async () => ({
        match: async (url) => {
          if (legacyModelsUrl(url) !== null) {
            if (!seen.has(url)) { seen.add(url); return undefined; }
            return new Response("x");
          }
          return undefined; // legacy key already deleted by the migrating tab
        },
      }),
    };
    expect(await missingArtifacts(artifact, true, racing)).toEqual([]);
  });
});
