import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  defaultGgufArtifact,
  GGUF_PINS,
  ggufArtifact,
  ggufArtifactsFor,
  ggufDownloadUrl,
  ggufKey,
  validateGgufPins,
} from "@korum/private-core/gguf-pins";
import { findCatalogModel, MODEL_CATALOG } from "@korum/private-core/model-catalog";
import { MODEL_PINS } from "@korum/private-core/model-pins";
import { DEFAULT_MODELS_BASE_URL } from "@korum/private-core/models-host";

/**
 * GGUF pins for native (llama.cpp) runtimes: shape, validation and
 * consistency with the model catalog. The web app does not use them.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Key layout for MLC model files, written out so the test does not trust the pins file's own templates. */
const modelKey = (modelId: string, revision: string, file: string) => `v1/models/${modelId}/resolve/${revision}/${file}`;

/**
 * The exact files pinned, each checked against Hugging Face's LFS sha256 at
 * that revision when generated. A change here is a re-pin and must be reviewed.
 */
const EXPECTED = [
  ["Qwen3-4B-Q4_K_M-qwen", "local/qwen3-4b", "M", "Qwen/Qwen3-4B-GGUF", "bc640142c66e1fdd12af0bd68f40445458f3869b", "Qwen3-4B-Q4_K_M.gguf", 2497280256, "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5", "Q4_K_M", true],
  ["Llama-3.2-3B-Instruct-Q4_K_M-unsloth", "local/llama-3.2-3b", "S", "unsloth/Llama-3.2-3B-Instruct-GGUF", "e7d0997e49c9cb00d88b4c1a6a16aa894b0bbc31", "Llama-3.2-3B-Instruct-Q4_K_M.gguf", 2019377600, "6c99cc00ae910f6a532a80022cb4bc1939094527a089c29294b841c0bd87f74d", "Q4_K_M", true],
  ["Qwen3-1.7B-Q4_K_M-unsloth", "local/qwen3-1.7b", "XS", "unsloth/Qwen3-1.7B-GGUF", "d7f544eead698dbd1f15126ef60b45a1e1933222", "Qwen3-1.7B-Q4_K_M.gguf", 1107409472, "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897", "Q4_K_M", true],
  ["Qwen3-1.7B-Q8_0-qwen", "local/qwen3-1.7b", "XS", "Qwen/Qwen3-1.7B-GGUF", "90862c4b9d2787eaed51d12237eafdfe7c5f6077", "Qwen3-1.7B-Q8_0.gguf", 1834426016, "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a", "Q8_0", false],
  ["Qwen3-0.6B-Q4_K_M-unsloth", "local/qwen3-0.6b", "XXS", "unsloth/Qwen3-0.6B-GGUF", "50968a4468ef4233ed78cd7c3de230dd1d61a56b", "Qwen3-0.6B-Q4_K_M.gguf", 396705472, "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a", "Q4_K_M", true],
  ["Qwen3-0.6B-Q8_0-qwen", "local/qwen3-0.6b", "XXS", "Qwen/Qwen3-0.6B-GGUF", "23749fefcc72300e3a2ad315e1317431b06b590a", "Qwen3-0.6B-Q8_0.gguf", 639446688, "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031", "Q8_0", false],
] as const;

describe("GGUF pins", () => {
  it("pins exactly the reviewed files, in order", () => {
    expect(
      GGUF_PINS.artifacts.map((a) => [a.artifactId, a.logicalId, a.tier, a.hfRepo, a.revision, a.file, a.bytes, a.sha256, a.quantization, a.default]),
    ).toEqual(EXPECTED.map((row) => [...row]));
    expect(GGUF_PINS.schema).toBe("korum.gguf-pins");
    expect(GGUF_PINS.schemaVersion).toBe(1);
    expect(GGUF_PINS.keyLayout.artifact).toBe("v1/gguf/<artifact_id>/resolve/<revision>/<file>");
  });

  it("every pin is well-formed: 40-hex revision, lowercase 64-hex sha256, positive bytes, v1/gguf key", () => {
    expect(validateGgufPins(GGUF_PINS)).toBe(GGUF_PINS);
    for (const a of GGUF_PINS.artifacts) {
      expect(a.revision).toMatch(/^[a-f0-9]{40}$/);
      expect(a.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(Number.isSafeInteger(a.bytes) && a.bytes > 0).toBe(true);
      expect(a.key).toBe(`v1/gguf/${a.artifactId}/resolve/${a.revision}/${a.file}`);
      expect(a.key).toBe(ggufKey(a.artifactId, a.revision, a.file));
      expect(a.file).toMatch(/\.gguf$/);
    }
  });

  it("official publishers are used wherever they publish the quantization", () => {
    for (const a of GGUF_PINS.artifacts) {
      expect(a.publisher).toBe(a.hfRepo.startsWith("Qwen/") ? "official" : "third-party");
    }
    expect(ggufArtifact("Qwen3-4B-Q4_K_M-qwen").publisher).toBe("official");
  });

  it.each(validMutations())("rejects a malformed pins document: %s", (_, mutate) => {
    const doc = structuredClone(GGUF_PINS) as unknown as { artifacts: Record<string, unknown>[] } & Record<string, unknown>;
    mutate(doc);
    expect(() => validateGgufPins(doc)).toThrow(/Invalid GGUF pins/);
  });
});

function validMutations(): [string, (d: { artifacts: Record<string, unknown>[] } & Record<string, unknown>) => void][] {
  return [
    ["uppercase sha256", (d) => { d.artifacts[0].sha256 = String(d.artifacts[0].sha256).toUpperCase(); }],
    ["short sha256", (d) => { d.artifacts[0].sha256 = "ab"; }],
    ["branch name revision", (d) => { d.artifacts[0].revision = "main"; }],
    ["zero bytes", (d) => { d.artifacts[0].bytes = 0; }],
    ["fractional bytes", (d) => { d.artifacts[0].bytes = 1.5; }],
    ["key outside v1/gguf", (d) => { d.artifacts[0].key = String(d.artifacts[0].key).replace("v1/gguf/", "v1/models/"); }],
    ["traversal in file", (d) => { d.artifacts[0].file = "../x.gguf"; }],
    ["two defaults for one logical id", (d) => { d.artifacts[3].default = true; }],
    ["no default for a logical id", (d) => { d.artifacts[2].default = false; }],
    ["duplicate artifact", (d) => { d.artifacts.push(structuredClone(d.artifacts[0])); }],
    ["wrong license for family", (d) => { d.artifacts[1].license = "Apache-2.0"; }],
    ["array license family", (d) => { d.artifacts[0].licenseFamily = ["qwen3"]; }],
    ["inherited license family", (d) => { d.artifacts[0].licenseFamily = "toString"; d.artifacts[0].license = Object.prototype.toString; }],
    ["__proto__ license family", (d) => { d.artifacts[0].licenseFamily = "__proto__"; }],
    ["numeric license family", (d) => { d.artifacts[0].licenseFamily = 3; }],
    ["missing license family", (d) => { delete d.artifacts[0].licenseFamily; }],
    ["wrong schema", (d) => { d.schema = "korum.model-pins"; }],
  ];
}

describe("GGUF artifacts in the catalog", () => {
  it("every pin's logical id and tier match a catalog model, and licenses agree", () => {
    for (const a of GGUF_PINS.artifacts) {
      const model = findCatalogModel(a.logicalId)!;
      expect(model, a.logicalId).toBeDefined();
      expect(a.tier).toBe(model.tier);
      expect(a.license).toBe(model.license);
    }
  });

  it("exposes one default plus alternatives per logical id; Qwen3 8B has none", () => {
    const defaults = Object.fromEntries(MODEL_CATALOG.map((m) => [m.id, m.gguf?.default.artifactId ?? null]));
    expect(defaults).toEqual({
      "local/qwen3-0.6b": "Qwen3-0.6B-Q4_K_M-unsloth",
      "local/qwen3-1.7b": "Qwen3-1.7B-Q4_K_M-unsloth",
      "local/llama-3.2-3b": "Llama-3.2-3B-Instruct-Q4_K_M-unsloth",
      "local/qwen3-4b": "Qwen3-4B-Q4_K_M-qwen",
      "local/qwen3-8b": null,
    });
    expect(findCatalogModel("local/qwen3-1.7b")!.gguf!.artifacts.map((a) => a.artifactId)).toEqual([
      "Qwen3-1.7B-Q4_K_M-unsloth",
      "Qwen3-1.7B-Q8_0-qwen",
    ]);
    expect(ggufArtifactsFor("local/qwen3-0.6b")[0]).toBe(defaultGgufArtifact("local/qwen3-0.6b"));
    expect(defaultGgufArtifact("local/qwen3-8b")).toBeUndefined();
    for (const m of MODEL_CATALOG) if (m.gguf) expect(m.gguf.default.quantization).toBe("Q4_K_M");
  });

  it("leaves every web artifact on the MLC pins and the MLC pins file unchanged", () => {
    const mlcPins = readFileSync(path.join(ROOT, "packages/private-core/src/model-pins.generated.json"), "utf8");
    expect(mlcPins).not.toMatch(/gguf/i);
    for (const m of MODEL_CATALOG) {
      for (const artifact of Object.values(m.webllm)) {
        expect(JSON.stringify(artifact)).not.toMatch(/gguf/i);
        expect(artifact.modelUrl).toContain("/v1/models/");
      }
    }
  });
});

describe("GGUF download URLs and key layout", () => {
  const qwen4b = ggufArtifact("Qwen3-4B-Q4_K_M-qwen");

  it("builds the URL on the models host only", () => {
    expect(ggufDownloadUrl(qwen4b)).toBe(
      "https://models.korum.to/v1/gguf/Qwen3-4B-Q4_K_M-qwen/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf",
    );
    expect(DEFAULT_MODELS_BASE_URL).toBe("https://models.korum.to");
    expect(ggufDownloadUrl(qwen4b, "http://localhost:9000/")).toBe(`http://localhost:9000/${qwen4b.key}`);
    for (const a of GGUF_PINS.artifacts) {
      expect(ggufDownloadUrl(a)).toMatch(/^https:\/\/models\.korum\.to\/v1\/gguf\//);
      expect(new URL(ggufDownloadUrl(a)).origin).toBe(DEFAULT_MODELS_BASE_URL);
    }
  });

  it("GGUF keys never collide with MLC model or kernel keys", () => {
    const gguf = GGUF_PINS.artifacts.map((a) => a.key);
    const mlc = [
      ...MODEL_PINS.models.flatMap((m) => m.files.map((f) => modelKey(m.modelId, m.revision, f.path))),
      ...MODEL_PINS.libs.map((l) => l.key),
    ];
    expect(mlc.every((k) => k.startsWith("v1/models/") || k.startsWith("v1/libs/"))).toBe(true);
    expect(gguf.every((k) => k.startsWith("v1/gguf/"))).toBe(true);
    expect(mlc.filter((k) => k.startsWith("v1/gguf/"))).toEqual([]);
    expect(new Set([...gguf, ...mlc]).size).toBe(gguf.length + mlc.length);
  });
});
