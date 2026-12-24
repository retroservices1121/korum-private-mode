import { describe, it, expect, vi } from "vitest";
import { artifactAccess, verifyArtifact } from "@/lib/private/web/artifact-integrity";
import { MODEL_PINS, engineArtifacts } from "@korum/private-core/model-pins";
import { MODEL_CATALOG } from "@korum/private-core/model-catalog";
import { LEGACY_MODELS_BASE_URL, MODELS_BASE_URL, legacyModelsUrl, modelsOrigin } from "@korum/private-core/models-host";
import { PRIVATE_HEADERS } from "../next.config";

const good = new TextEncoder().encode("pinned bytes");
async function pin(label: string) {
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", good)).toString("hex");
  return { cache: "webllm/model" as const, url: `https://models.test/${label}`, label, bytes: good.length, sha256: hash };
}
describe("G2 integrity", () => {
  it("pins every catalog artifact with immutable revisions and exact sizes/hashes", () => {
    expect(MODEL_PINS.schemaVersion).toBe(1);
    expect(MODEL_PINS.webllmVersion).toBe("0.2.88");
    for (const model of MODEL_CATALOG) for (const artifact of Object.values(model.webllm)) {
      expect(artifact.revision).toMatch(/^[a-f0-9]{40}$/);
      expect(JSON.stringify(artifact)).not.toMatch(/huggingface\.co|githubusercontent/);
      for (const p of engineArtifacts(artifact.modelId, MODELS_BASE_URL)) {
        expect(p.url.startsWith(`${MODELS_BASE_URL}/v1/`)).toBe(true);
        expect(p.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(p.bytes).toBeGreaterThan(0);
      }
    }
  });
  it("connect-src is exactly self plus configured models origin", () => {
    const csp = PRIVATE_HEADERS.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp.split("; ").find((s) => s.startsWith("connect-src"))).toBe(`connect-src 'self' ${modelsOrigin()}`);
    for (const kind of ["img", "media", "frame"]) expect(csp).toContain(`${kind}-src 'none'`);
  });
  it.each(["params_shard_0.bin", "kernel.wasm", "mlc-chat-config.json"])("verifies and removes tampered %s", async (name) => {
    const p = await pin(name);
    const cache = { delete: vi.fn(async () => true) };
    expect(await (await verifyArtifact(cache, p, new Response(good))).text()).toBe("pinned bytes");
    await expect(verifyArtifact(cache, p, new Response("tampered"))).rejects.toMatchObject({ name: "IntegrityError" });
    expect(cache.delete).toHaveBeenCalledWith(p.url);
  });
  it("verifies downloads before storing, and refuses an evicted engine entry", async () => {
    const p = await pin("kernel.wasm");
    const entries = new Map<string, Response>();
    const cache = {
      match: async (url: string | Request) => entries.get(typeof url === "string" ? url : url.url)?.clone(),
      put: vi.fn(async (url: string, response: Response) => { entries.set(url, response); }),
      delete: vi.fn(async (url: string) => entries.delete(url)),
    };
    const storage = { open: async () => cache } as unknown as CacheStorage;
    const network = vi.fn(async () => new Response("bad download"));
    const access = artifactAccess(storage, network);
    await expect(access.prepare([p], () => {}, new AbortController().signal)).rejects.toMatchObject({ name: "IntegrityError" });
    expect(cache.put).not.toHaveBeenCalled();
    network.mockImplementation(async () => new Response(good));
    await access.prepare([p], () => {}, new AbortController().signal);
    expect(cache.put).toHaveBeenCalledOnce();
    expect(entries.has(p.url)).toBe(true);
    access.guard([p]);
    entries.clear();
    await expect(access.prepare([p], () => {}, new AbortController().signal, false))
      .rejects.toMatchObject({ name: "ArtifactCacheMissError" });
    await expect((await storage.open(p.cache)).match(p.url)).rejects.toThrow("missing");
    expect(network).toHaveBeenCalledTimes(2);
  });
  it("verifies the actual engine cache read after an entry is replaced; refuses misses and writes", async () => {
    const p = await pin("params_shard_0.bin");
    let bytes = good;
    const cache = { match: vi.fn(async () => new Response(bytes)), delete: vi.fn(async () => true) };
    const storage = { open: async () => cache } as unknown as CacheStorage;
    const network = vi.fn();
    const access = artifactAccess(storage, network);
    await access.prepare([p], () => {}, new AbortController().signal);
    access.guard([p]);
    await access.remove([]);
    const guarded = await storage.open(p.cache);
    expect(await (await guarded.match(p.url))!.text()).toBe("pinned bytes");
    bytes = new TextEncoder().encode("replacement!");
    await expect(guarded.match(p.url)).rejects.toMatchObject({ name: "IntegrityError" });
    expect(cache.delete).toHaveBeenCalledWith(p.url);
    await expect(guarded.match("https://unapproved.test/file")).rejects.toThrow("Unpinned");
    await expect(guarded.add(p.url)).rejects.toThrow("refused");
    await expect((await storage.open(p.cache)).match(p.url)).rejects.toMatchObject({ name: "IntegrityError" });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("previous-host cache migration (models.korum.to switch)", () => {
  const LEGACY_HOST = new URL(LEGACY_MODELS_BASE_URL).host;
  async function currentPin(path: string) {
    return { ...(await pin(path)), url: `${MODELS_BASE_URL}/v1/models/M/resolve/abc/${path}` };
  }
  function memoryStorage() {
    const caches = new Map<string, Map<string, Response>>();
    const cacheFor = (name: string) => {
      if (!caches.has(name)) caches.set(name, new Map());
      const entries = caches.get(name)!;
      return {
        entries,
        match: vi.fn(async (url: string | Request) => entries.get(typeof url === "string" ? url : url.url)?.clone()),
        put: vi.fn(async (url: string, response: Response) => { entries.set(url, response); }),
        delete: vi.fn(async (url: string) => entries.delete(url)),
      };
    };
    const opened = new Map<string, ReturnType<typeof cacheFor>>();
    const open = async (name: string) => {
      if (!opened.has(name)) opened.set(name, cacheFor(name));
      return opened.get(name)!;
    };
    return { storage: { open } as unknown as CacheStorage, open };
  }
  const networkThatMustNotRun = () => vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    throw new Error(`unexpected fetch ${String(input)}`);
  });
  const fetchedHosts = (network: ReturnType<typeof networkThatMustNotRun>) =>
    network.mock.calls.map(([input]) => new URL(String(input)).host);

  it("maps current-base URLs to the same path on the legacy host only", () => {
    expect(legacyModelsUrl(`${MODELS_BASE_URL}/v1/x/y.bin`)).toBe(`${LEGACY_MODELS_BASE_URL}/v1/x/y.bin`);
    expect(legacyModelsUrl("https://models.korum.to/a", "https://models.korum.to/")).toBe(`${LEGACY_MODELS_BASE_URL}/a`);
    expect(legacyModelsUrl("https://elsewhere.test/v1/x", "https://models.korum.to")).toBeNull();
    expect(legacyModelsUrl("https://models.korum.to.evil.test/a", "https://models.korum.to")).toBeNull();
    expect(legacyModelsUrl(`${LEGACY_MODELS_BASE_URL}/v1/x`, LEGACY_MODELS_BASE_URL)).toBeNull();
  });

  it("upgrade: valid legacy-only entries migrate offline without any network", async () => {
    const pins = await Promise.all(["params_shard_0.bin", "mlc-chat-config.json"].map(currentPin));
    const { storage, open } = memoryStorage();
    for (const p of pins) await (await open(p.cache)).entries.set(legacyModelsUrl(p.url)!, new Response(good));
    const network = networkThatMustNotRun();
    const access = artifactAccess(storage, network);
    await access.prepare(pins, () => {}, new AbortController().signal, false);
    for (const p of pins) {
      const { entries } = await open(p.cache);
      expect(await entries.get(p.url)!.clone().text()).toBe("pinned bytes");
      expect(entries.has(legacyModelsUrl(p.url)!)).toBe(false);
    }
    expect(network).not.toHaveBeenCalled();
    // The engine's guarded read of the new key passes verification.
    access.guard(pins);
    expect(await (await (await storage.open(pins[0].cache)).match(pins[0].url))!.text()).toBe("pinned bytes");
    expect(network).not.toHaveBeenCalled();
  });

  it("a tampered legacy entry is removed, never migrated, and r2.dev is never fetched", async () => {
    const p = await currentPin("params_shard_0.bin");
    const legacy = legacyModelsUrl(p.url)!;
    const { storage, open } = memoryStorage();
    const cache = await open(p.cache);
    cache.entries.set(legacy, new Response("tampered!!!!"));
    const network = networkThatMustNotRun();
    const access = artifactAccess(storage, network);
    await expect(access.prepare([p], () => {}, new AbortController().signal, true))
      .rejects.toMatchObject({ name: "IntegrityError" });
    expect(cache.entries.has(p.url)).toBe(false);
    expect(cache.entries.has(legacy)).toBe(false);
    expect(cache.put).not.toHaveBeenCalled();
    expect(fetchedHosts(network)).not.toContain(LEGACY_HOST);
    expect(network).not.toHaveBeenCalled();
    // Same size, wrong hash is refused too.
    cache.entries.set(legacy, new Response("pinned bytez"));
    await expect(access.prepare([p], () => {}, new AbortController().signal, false))
      .rejects.toMatchObject({ name: "IntegrityError" });
    expect(cache.entries.size).toBe(0);
    // With nothing cached, a permitted download goes to the current host only.
    network.mockImplementation(async () => new Response(good));
    await access.prepare([p], () => {}, new AbortController().signal, true);
    expect(fetchedHosts(network)).toEqual([new URL(MODELS_BASE_URL).host]);
  });

  it("race: a concurrent tab migrates between our current and legacy lookups", async () => {
    const p = await currentPin("params_shard_0.bin");
    const legacy = legacyModelsUrl(p.url)!;
    const { storage, open } = memoryStorage();
    const cache = await open(p.cache);
    cache.entries.set(legacy, new Response(good));
    const network = networkThatMustNotRun();
    // Separate CacheStorage objects (one per tab) over the same shared caches.
    const tabA = artifactAccess(storage, network);
    const tabB = artifactAccess({ open } as unknown as CacheStorage, network);

    // Tab A misses pin.url, then (before its legacy lookup) tab B migrates.
    const native = cache.match.getMockImplementation()!;
    let raced = false;
    let tabBDone: Promise<void> | undefined;
    cache.match.mockImplementation(async (url) => {
      const result = await native(url);
      if (!raced && url === p.url) {
        raced = true;
        tabBDone = tabB.prepare([p], () => {}, new AbortController().signal, false);
        await tabBDone;
      }
      return result;
    });

    await tabA.prepare([p], () => {}, new AbortController().signal, false);
    await tabBDone;
    expect(raced).toBe(true);
    expect(network).not.toHaveBeenCalled();
    expect(await cache.entries.get(p.url)!.clone().text()).toBe("pinned bytes");
    expect(cache.entries.has(legacy)).toBe(false);
    // Tab A: current miss, legacy miss, current recheck hit.
    const urls = cache.match.mock.calls.map(([u]) => u);
    expect(urls[0]).toBe(p.url);
    expect(urls.slice(-2)).toEqual([legacy, p.url]);
  });

  it("race: a concurrent remove() during legacy verification is not undone", async () => {
    const p = await currentPin("params_shard_0.bin");
    const legacy = legacyModelsUrl(p.url)!;
    const { storage, open } = memoryStorage();
    const cache = await open(p.cache);
    cache.entries.set(legacy, new Response(good));
    const network = networkThatMustNotRun();
    const tabA = artifactAccess(storage, network);
    const tabB = artifactAccess({ open } as unknown as CacheStorage, network);

    // Tab A reads the legacy entry; while it is reading/verifying the bytes,
    // tab B completes remove() (deleting both keys).
    const native = cache.match.getMockImplementation()!;
    let removed = false;
    cache.match.mockImplementation(async (url) => {
      const result = await native(url);
      if (!removed && url === legacy && result) {
        const bytes = await result.arrayBuffer();
        const slow = new Response(bytes);
        slow.arrayBuffer = async () => {
          await tabB.remove([p]);
          removed = true;
          return bytes;
        };
        return slow;
      }
      return result;
    });

    await expect(tabA.prepare([p], () => {}, new AbortController().signal, false))
      .rejects.toMatchObject({ name: "ArtifactCacheMissError" });
    expect(removed).toBe(true);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(p.url)).toBe(false);
    expect(cache.entries.has(legacy)).toBe(false);
    expect(network).not.toHaveBeenCalled();
  });

  it("an existing current-key entry wins and the legacy key is not read", async () => {
    const p = await currentPin("kernel.wasm");
    const { storage, open } = memoryStorage();
    const cache = await open(p.cache);
    cache.entries.set(p.url, new Response(good));
    const access = artifactAccess(storage, networkThatMustNotRun());
    await access.prepare([p], () => {}, new AbortController().signal, false);
    expect(cache.match.mock.calls.map(([u]) => u)).toEqual([p.url]);
  });

  it("remove() deletes both the current and the legacy key", async () => {
    const p = await currentPin("params_shard_0.bin");
    const { storage, open } = memoryStorage();
    const cache = await open(p.cache);
    cache.entries.set(p.url, new Response(good));
    cache.entries.set(legacyModelsUrl(p.url)!, new Response(good));
    await artifactAccess(storage, networkThatMustNotRun()).remove([p]);
    expect(cache.entries.size).toBe(0);
    expect(cache.delete).toHaveBeenCalledWith(legacyModelsUrl(p.url));
  });
});
