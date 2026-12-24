import type { EngineArtifact } from "@korum/private-core/model-pins";
import { legacyModelsUrl } from "@korum/private-core/models-host";

export class ArtifactIntegrityError extends Error {
  name = "IntegrityError";
  constructor() { super("A model file failed its integrity check and was removed. Download again?"); }
}

class ArtifactCacheMissError extends Error {
  name = "ArtifactCacheMissError";
  constructor() { super("Model cache entry missing"); }
}

async function matchesPin(pin: EngineArtifact, bytes: ArrayBuffer): Promise<boolean> {
  if (bytes.byteLength !== pin.bytes) return false;
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  return hash === pin.sha256;
}

/**
 * Return a response backed by the very bytes hashed, eliminating a second cache read.
 * On mismatch, delete `key` (the cache entry the response came from; defaults to pin.url).
 */
export async function verifyArtifact(
  cache: Pick<Cache, "delete">,
  pin: EngineArtifact,
  response: Response,
  key: string = pin.url,
): Promise<Response> {
  const bytes = await response.arrayBuffer();
  if (!(await matchesPin(pin, bytes))) {
    await cache.delete(key);
    throw new ArtifactIntegrityError();
  }
  return new Response(bytes, { headers: response.headers, status: response.status });
}

/** Bound before installing the worker's engine-only cache/network guard. */
export function artifactAccess(storage: CacheStorage, network: typeof fetch) {
  const open = storage.open.bind(storage);
  let activePins: EngineArtifact[] = [];
  const access = {
    async prepare(pins: EngineArtifact[], progress: (fraction: number) => void, signal: AbortSignal, allowDownload = true) {
      for (const [i, pin] of pins.entries()) {
        signal.throwIfAborted();
        progress(i / pins.length);
        const cache = await open(pin.cache);
        let response = await cache.match(pin.url);
        if (!response) {
          // Local-only migration from the previous host's Cache Storage key. The
          // legacy URL is only a cache key: it is never fetched.
          const legacy = legacyModelsUrl(pin.url);
          const previous = legacy ? await cache.match(legacy) : undefined;
          if (legacy && previous) {
            const verified = await verifyArtifact(cache, pin, previous, legacy);
            // Another tab may have finished remove() (both keys gone) during the
            // async verify. Do not undo that deletion: fall through to the miss path.
            if ((await cache.match(legacy)) || (await cache.match(pin.url))) {
              await cache.put(pin.url, verified);
              await cache.delete(legacy);
              continue;
            }
          } else if (legacy) {
            // Another tab may have migrated (written pin.url, deleted legacy)
            // between our two lookups. Recheck before reporting a miss or downloading.
            response = await cache.match(pin.url);
          }
        }
        if (!response) {
          if (!allowDownload) throw new ArtifactCacheMissError();
          response = await network(pin.url, { signal, credentials: "omit", redirect: "error", cache: "no-store" });
          if (!response.ok) throw new Error("Model download failed");
          await cache.put(pin.url, await verifyArtifact(cache, pin, response));
        } else {
          await verifyArtifact(cache, pin, response);
        }
      }
    },
    async remove(pins: EngineArtifact[]) {
      for (const pin of pins) {
        const cache = await open(pin.cache);
        await cache.delete(pin.url);
        const legacy = legacyModelsUrl(pin.url);
        if (legacy) await cache.delete(legacy);
      }
    },
    /** WebLLM 0.2.88 uses caches.open(scope).match(Request) then consumes its response.
     * Verify every engine read, including repeated loads and entries replaced by another tab.
     * Never let Cache.add silently download an evicted artifact. Other methods retain native this.
     */
    guard(pins: EngineArtifact[]) {
      activePins = pins;
    },
  };
  storage.open = async (name: string) => {
    const cache = await open(name);
    if (!name.startsWith("webllm/")) return cache;
    return new Proxy(cache, { get(target, prop) {
      if (prop === "match") return async (request: RequestInfo | URL) => {
        const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
        const pin = activePins.find((p) => p.cache === name && p.url === url);
        if (!pin) throw new Error("Unpinned model artifact refused");
        const response = await target.match(request);
        if (!response) throw new ArtifactCacheMissError();
        return verifyArtifact(target, pin, response);
      };
      if (prop === "add" || prop === "addAll" || prop === "put") return async () => { throw new Error("Engine network/cache writes refused"); };
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  };
  return access;
}
