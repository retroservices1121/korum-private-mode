import { describe, expect, it, vi } from "vitest";

import { engineArtifacts } from "@korum/private-core/model-pins";
import { LEGACY_MODELS_BASE_URL, MODELS_BASE_URL, legacyModelsUrl } from "@korum/private-core/models-host";
import { LocalRuntimeError } from "@korum/private-core/local-provider";
import { WebLLMLocalProvider, type WorkerLike } from "@/lib/private/web/webllm-provider";
import type { WorkerRequest, WorkerResponse } from "@/lib/private/web/worker-protocol";

import { descriptor } from "./helpers/mock-local-provider";

/** A worker crash or startup failure settles every pending op. */

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: { preventDefault?: () => void }) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  autoLoad = true;

  postMessage(message: WorkerRequest) {
    this.sent.push(message);
    if (message.type === "load" && this.autoLoad) {
      queueMicrotask(() => this.reply({ id: message.id, type: "result", value: true }));
    }
  }
  reply(message: WorkerResponse) {
    this.onmessage?.({ data: message } as MessageEvent<WorkerResponse>);
  }
  terminate() {
    this.terminated = true;
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const provider = new WebLLMLocalProvider(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  return { provider, workers };
}

const settle = <T,>(p: Promise<T>) =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

describe("WebLLMLocalProvider worker failures", () => {
  it.each(["error", "messageerror"] as const)(
    "worker %s rejects/settles load, token count and stream; resets; retries",
    async (event) => {
      const { provider, workers } = setup();
      let failures = 0;
      provider.onWorkerFailure = () => failures++;

      // A loaded model with a stream and a token count in flight.
      await provider.load(descriptor("M"), () => {});
      const stream = provider.stream({ messages: [{ role: "user", content: "hi" }], maxTokens: 8 });
      const streamed = settle(
        (async () => {
          for await (const chunk of stream) void chunk;
        })(),
      );
      await new Promise((r) => setTimeout(r, 0));
      const counted = provider.countTokens(["a"]);
      workers[0].autoLoad = false;
      const loading = settle(provider.load(descriptor("S"), () => {}));
      await new Promise((r) => setTimeout(r, 0));

      const crash = workers[0];
      if (event === "error") crash.onerror?.({ preventDefault() {} });
      else crash.onmessageerror?.({});

      const s = await streamed;
      expect(s.ok).toBe(false);
      expect((s as { error: LocalRuntimeError }).error.kind).toBe("worker_failed");
      expect(await counted).toBeNull();
      const l = await loading;
      expect(l.ok).toBe(false);
      expect((l as { error: LocalRuntimeError }).error.kind).toBe("worker_failed");
      // Content-free: the error carries only its kind.
      expect((l as { error: LocalRuntimeError }).error.message).toBe("worker_failed");

      expect(crash.terminated).toBe(true);
      expect(failures).toBe(1);

      // Loaded state was reset.
      await expect(
        (async () => {
          for await (const c of provider.stream({ messages: [], maxTokens: 1 })) void c;
        })(),
      ).rejects.toMatchObject({ kind: "not_loaded" });

      // Retry: the next operation spawns a fresh worker and works.
      await provider.load(descriptor("M"), () => {});
      expect(workers).toHaveLength(2);
      expect(workers[1].sent.at(-1)?.type).toBe("load");
    },
  );

  it("an error from an old, already-replaced worker is ignored", async () => {
    const { provider, workers } = setup();
    await provider.load(descriptor("M"), () => {});
    const old = workers[0];
    old.onerror?.({});
    await provider.load(descriptor("M"), () => {});
    old.onerror?.({}); // stale handler must not kill worker #2
    expect(workers[1].terminated).toBe(false);
  });
});


it("checks every pinned cache entry without spawning a WebLLM worker", async () => {
  const { provider, workers } = setup();
  const model = descriptor("M");
  const pins = engineArtifacts(model.artifact.modelId, MODELS_BASE_URL);
  const match = vi.fn<CacheStorage["match"]>(async () => new Response());
  vi.stubGlobal("caches", { match });
  try {
    expect(await provider.isCached(model)).toBe(true);
    expect(match.mock.calls).toEqual(pins.map((pin) => [pin.url, { cacheName: pin.cache }]));
    match.mockImplementationOnce(async () => undefined);
    // First pin missing under both the current and the previous-host key, and
    // still missing on the recheck of the current key.
    match.mockImplementationOnce(async () => undefined);
    match.mockImplementationOnce(async () => undefined);
    expect(await provider.isCached(model)).toBe(false);
    expect(workers).toEqual([]);

    // Race: another tab migrates between our lookups. current miss, legacy miss
    // (already deleted), current recheck hit -> cached.
    match.mockClear();
    match.mockImplementationOnce(async () => undefined);
    match.mockImplementationOnce(async () => undefined);
    expect(await provider.isCached(model)).toBe(true);
    expect(match.mock.calls.slice(0, 3)).toEqual([
      [pins[0].url, { cacheName: pins[0].cache }],
      [legacyModelsUrl(pins[0].url), { cacheName: pins[0].cache }],
      [pins[0].url, { cacheName: pins[0].cache }],
    ]);
    expect(workers).toEqual([]);

    // Upgrade from the r2.dev host: only previous-host keys are present.
    const legacyKeys = new Set(pins.map((pin) => legacyModelsUrl(pin.url)!));
    match.mockReset();
    match.mockImplementation(async (url) => (legacyKeys.has(String(url)) ? new Response() : undefined));
    expect(await provider.isCached(model)).toBe(true);
    expect(match.mock.calls).toEqual(pins.flatMap((pin) => [
      [pin.url, { cacheName: pin.cache }],
      [`${LEGACY_MODELS_BASE_URL}${pin.url.slice(MODELS_BASE_URL.length)}`, { cacheName: pin.cache }],
    ]));
    // One artifact missing under both keys: not cached.
    legacyKeys.delete(legacyModelsUrl(pins[pins.length - 1].url)!);
    expect(await provider.isCached(model)).toBe(false);
    expect(workers).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});
