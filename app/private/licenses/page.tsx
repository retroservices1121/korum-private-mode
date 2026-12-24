import type { Metadata } from "next";

import {
  BUILTIN_MODEL_TERMS,
  catalogModelsFor,
  mlcBuildLinks,
  MODEL_LICENSES,
  RUNTIME_LICENSES,
  WEIGHTS_NOT_KORUM_LICENSED,
  type LicenseLink,
  type ModelLicense,
} from "@korum/private-core/model-licenses";

export const metadata: Metadata = {
  title: "Third-party licenses · KORUM Private Mode",
  description: "Licenses and notices for the on-device models and runtime used by KORUM Private Mode.",
};

/**
 * `/private/licenses`: third-party licenses and notices for Private Mode.
 * Static and under /private, so it gets the private CSP and headers, and the
 * root layout mounts no analytics, error reporting or auth. Links only: no
 * external fetches, images, fonts or scripts.
 */
export default function LicensesPage() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-10 px-5 py-10 text-sm leading-6">
      <header className="space-y-3">
        <a href="/private" className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4">
          ← Back to Private Mode
        </a>
        <h1 className="text-xl font-semibold tracking-tight">Third-party licenses</h1>
        <p className="text-muted-foreground">
          Private Mode runs open-weights models on your device. KORUM downloads them from its own
          mirror; they are not part of KORUM&apos;s own software.
        </p>
        <p className="font-medium">{WEIGHTS_NOT_KORUM_LICENSED}</p>
      </header>

      {Object.values(MODEL_LICENSES).map((license) => (
        <ModelSection key={license.family} license={license} />
      ))}

      {RUNTIME_LICENSES.map((runtime) => (
        <section key={runtime.id} id={runtime.id} className="space-y-2">
          <h2 className="text-base font-semibold">{runtime.name}</h2>
          {runtime.licenseName && (
            <p>
              License: <strong>{runtime.licenseName}</strong>
            </p>
          )}
          <p>{runtime.description}</p>
          <LinkList links={runtime.links} />
        </section>
      ))}

      <section id="builtin" className="space-y-2">
        <h2 className="text-base font-semibold">Built-in browser models</h2>
        <ul className="list-disc pl-5">
          {BUILTIN_MODEL_TERMS.models.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <p>{BUILTIN_MODEL_TERMS.description}</p>
        <LinkList links={BUILTIN_MODEL_TERMS.links} />
      </section>
    </main>
  );
}

function ModelSection({ license }: { license: ModelLicense }) {
  const models = catalogModelsFor(license.family);
  return (
    <section id={license.family} className="space-y-2" data-license-family={license.family}>
      <h2 className="text-base font-semibold">{license.name}</h2>
      {license.displayNotice && (
        <p className="text-base font-semibold" data-display-notice>
          {license.displayNotice}
        </p>
      )}
      <p>Models: {models.map((model) => model.displayName).join(", ")}</p>
      <p>
        License: <strong>{license.licenseName}</strong>
      </p>
      <p data-license-notice-text>{license.notice}</p>
      <p>{license.distribution}</p>
      {license.terms.map((term) => (
        <p key={term}>{term}</p>
      ))}
      <LinkList links={[...license.links, license.repoCopy]} />
      <h3 className="pt-1 text-sm font-medium">Original models</h3>
      <LinkList links={license.upstream} />
      <h3 className="pt-1 text-sm font-medium">Builds served by KORUM</h3>
      <LinkList links={mlcBuildLinks(license.family)} />
    </section>
  );
}

function LinkList({ links }: { links: readonly LicenseLink[] }) {
  return (
    <ul className="list-disc space-y-0.5 pl-5">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} className="underline underline-offset-2 break-words" rel="noreferrer">
            {link.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
