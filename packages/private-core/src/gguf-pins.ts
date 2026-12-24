/**
 * Typed access to the generated GGUF pins. Portable core.
 *
 * These pins are for native runtimes that run GGUF builds through llama.cpp,
 * under the same logical ids as the web catalog. `gguf-pins.generated.json`
 * is produced when the GGUF files are mirrored to the models host, and is
 * committed verbatim: every artifact is one `.gguf` file pinned to an exact
 * upstream Hugging Face commit, its byte size and its SHA-256. Consumers
 * download only from the models host (`MODELS_BASE_URL`,
 * https://models.korum.to by default), never from Hugging Face, and must
 * verify bytes and SHA-256 before loading.
 *
 * Key layout (does not overlap the web's `v1/models/` and `v1/libs/`):
 *   v1/gguf/<artifact_id>/resolve/<revision>/<file>.gguf
 *
 * The web app (WebLLM/MLC) does not use any of this.
 */

import pins from "./gguf-pins.generated.json";
import type { ModelTier } from "./model-catalog";
import { MODELS_BASE_URL } from "./models-host";

export type GgufQuantization = "Q4_K_M" | "Q8_0";
export type GgufLicenseFamily = "qwen3" | "llama-3.2";

export interface GgufArtifact {
  /** Unique artifact id, `<base>-<quantization>-<publisher>`; the key's directory. */
  artifactId: string;
  /** Logical catalog id shared with the web (e.g. "local/qwen3-4b"). */
  logicalId: string;
  tier: ModelTier;
  /** Upstream Hugging Face repo the file was mirrored from. */
  hfRepo: string;
  /** "official" when the model's own lab published the GGUF. */
  publisher: "official" | "third-party";
  /** Exact upstream commit (40 hex). */
  revision: string;
  /** File name in the upstream repo and in the key. */
  file: string;
  /** Object key, relative to the models host. */
  key: string;
  bytes: number;
  /** Lowercase hex SHA-256 of the whole file. */
  sha256: string;
  quantization: GgufQuantization;
  /** Upstream base model the GGUF was converted from. */
  baseModel: string;
  licenseFamily: GgufLicenseFamily;
  license: string;
  /** Exactly one artifact per logical id is the default. */
  default: boolean;
}

export interface GgufPins {
  schema: "korum.gguf-pins";
  schemaVersion: 1;
  generatedAt: string;
  keyLayout: { artifact: string };
  artifacts: GgufArtifact[];
}

export const GGUF_KEY_PREFIX = "v1/gguf";

export function ggufKey(artifactId: string, revision: string, file: string): string {
  return `${GGUF_KEY_PREFIX}/${artifactId}/resolve/${revision}/${file}`;
}

const SHA256 = /^[a-f0-9]{64}$/;
const REVISION = /^[a-f0-9]{40}$/;
const ARTIFACT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/;
const HF_REPO = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const TIERS: readonly string[] = ["XXS", "XS", "S", "M", "L"];
const QUANTS: readonly string[] = ["Q4_K_M", "Q8_0"];
const FAMILIES: Record<GgufLicenseFamily, string> = {
  qwen3: "Apache-2.0",
  "llama-3.2": "Llama 3.2 Community License",
};

function fail(reason: string): never {
  throw new Error(`Invalid GGUF pins: ${reason}`);
}

/**
 * Checks a pins document's shape and internal consistency and returns it
 * typed. Throws on any problem: lowercase 64-hex sha256, 40-hex revision,
 * positive safe-integer bytes, key in the v1/gguf layout, unique ids and
 * keys, and exactly one default per logical id.
 */
export function validateGgufPins(doc: unknown): GgufPins {
  const d = doc as Partial<GgufPins> | null;
  if (!d || d.schema !== "korum.gguf-pins" || d.schemaVersion !== 1) fail("schema");
  if (typeof d.generatedAt !== "string") fail("generatedAt");
  if (d.keyLayout?.artifact !== `${GGUF_KEY_PREFIX}/<artifact_id>/resolve/<revision>/<file>`) fail("keyLayout");
  if (!Array.isArray(d.artifacts) || d.artifacts.length === 0) fail("artifacts");
  const ids = new Set<string>();
  const keys = new Set<string>();
  const defaults = new Map<string, number>();
  for (const a of d.artifacts) {
    if (!a || typeof a !== "object") fail("artifact");
    if (typeof a.artifactId !== "string" || !ARTIFACT_ID.test(a.artifactId)) fail("artifactId");
    if (typeof a.logicalId !== "string" || !a.logicalId.startsWith("local/")) fail("logicalId");
    if (!TIERS.includes(a.tier)) fail("tier");
    if (typeof a.hfRepo !== "string" || !HF_REPO.test(a.hfRepo)) fail("hfRepo");
    if (a.publisher !== "official" && a.publisher !== "third-party") fail("publisher");
    if (typeof a.revision !== "string" || !REVISION.test(a.revision)) fail("revision");
    if (typeof a.file !== "string" || !FILE.test(a.file)) fail("file");
    if (a.key !== ggufKey(a.artifactId, a.revision, a.file)) fail("key");
    if (!Number.isSafeInteger(a.bytes) || a.bytes <= 0) fail("bytes");
    if (typeof a.sha256 !== "string" || !SHA256.test(a.sha256)) fail("sha256");
    if (!QUANTS.includes(a.quantization)) fail("quantization");
    if (typeof a.baseModel !== "string" || !HF_REPO.test(a.baseModel)) fail("baseModel");
    // Own string keys only: `in` would coerce ["qwen3"] to "qwen3" and accept
    // inherited names such as "toString".
    if (typeof a.licenseFamily !== "string" || !Object.prototype.hasOwnProperty.call(FAMILIES, a.licenseFamily)) fail("licenseFamily");
    if (typeof a.license !== "string" || a.license !== FAMILIES[a.licenseFamily]) fail("license");
    if (typeof a.default !== "boolean") fail("default");
    if (ids.has(a.artifactId)) fail("duplicate artifactId");
    if (keys.has(a.key)) fail("duplicate key");
    ids.add(a.artifactId);
    keys.add(a.key);
    defaults.set(a.logicalId, (defaults.get(a.logicalId) ?? 0) + (a.default ? 1 : 0));
  }
  for (const count of defaults.values()) if (count !== 1) fail("default count");
  return d as GgufPins;
}

/** Validated at load: a malformed committed pins file fails closed. */
export const GGUF_PINS: GgufPins = validateGgufPins(pins);

/** Every pinned GGUF artifact for a logical model id, default first. */
export function ggufArtifactsFor(logicalId: string): GgufArtifact[] {
  return GGUF_PINS.artifacts
    .filter((a) => a.logicalId === logicalId)
    .sort((a, b) => Number(b.default) - Number(a.default));
}

/** The default GGUF artifact for a logical model id, or undefined if none is pinned. */
export function defaultGgufArtifact(logicalId: string): GgufArtifact | undefined {
  return GGUF_PINS.artifacts.find((a) => a.logicalId === logicalId && a.default);
}

export function ggufArtifact(artifactId: string): GgufArtifact {
  const artifact = GGUF_PINS.artifacts.find((a) => a.artifactId === artifactId);
  if (!artifact) throw new Error(`No GGUF pin for ${artifactId}`);
  return artifact;
}

/** Download URL on the models host. Never an upstream host. */
export function ggufDownloadUrl(artifact: Pick<GgufArtifact, "key">, baseUrl: string = MODELS_BASE_URL): string {
  return `${baseUrl.replace(/\/+$/, "")}/${artifact.key}`;
}
