/**
 * Where Private Mode model artifacts are served from: https://models.korum.to,
 * a custom domain on a Cloudflare R2 bucket. Overridable at build time with
 * NEXT_PUBLIC_KORUM_MODELS_BASE_URL. Never an upstream host: nothing at
 * runtime talks to Hugging Face or GitHub.
 */

export const DEFAULT_MODELS_BASE_URL = "https://models.korum.to";

/**
 * The bucket's previous public r2.dev URL. It is NEVER fetched at runtime and
 * is not in CSP connect-src. It is only a previous Cache Storage key prefix:
 * Cache API keys are full URLs, so artifacts downloaded before the switch to
 * models.korum.to live under this host. They are migrated locally to the
 * current key after passing the same SHA-256 pin check.
 */
export const LEGACY_MODELS_BASE_URL = "https://pub-26cf84f7e330452fb4b2b8bc10a3c55b.r2.dev";

function configured(): string | undefined {
  try {
    // Written as a literal so Next inlines it into client and worker bundles.
    return process.env.NEXT_PUBLIC_KORUM_MODELS_BASE_URL;
  } catch {
    return undefined;
  }
}

export function normaliseBaseUrl(value: string | undefined): string {
  const base = (value?.trim() || DEFAULT_MODELS_BASE_URL).replace(/\/+$/, "");
  const url = new URL(base);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("Model base URL must be https");
  }
  return base;
}

export const MODELS_BASE_URL = normaliseBaseUrl(configured());

/** Origin for CSP connect-src. */
export function modelsOrigin(base: string = MODELS_BASE_URL): string {
  return new URL(base).origin;
}

/**
 * The previous Cache Storage key for a current artifact URL: the same path on
 * LEGACY_MODELS_BASE_URL. Null when the current base already is the legacy host
 * or the URL is not under the current base. Never use the result for fetch().
 */
export function legacyModelsUrl(url: string, currentBase: string = MODELS_BASE_URL): string | null {
  const base = currentBase.replace(/\/+$/, "");
  if (base === LEGACY_MODELS_BASE_URL) return null;
  if (!url.startsWith(`${base}/`)) return null;
  return `${LEGACY_MODELS_BASE_URL}${url.slice(base.length)}`;
}
