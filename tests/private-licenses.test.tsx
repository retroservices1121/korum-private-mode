// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import LicensesPage from "@/app/private/licenses/page";
import { Composer } from "@/components/chat/composer";
import { ModelLicenseNotice, PRIVATE_FOOTNOTE, PrivateFootnote } from "@/components/private/private-badges";
import { ModelSetup, type SetupProps } from "@/components/private/model-setup";
import { ProviderBar } from "@/components/private/provider-bar";
import { MODEL_CATALOG, modelForTier, TIER_ORDER } from "@korum/private-core/model-catalog";
import {
  APACHE_2_URL,
  BUILT_WITH_LLAMA,
  CATALOG_LICENSE_FAMILY,
  GOOGLE_GENAI_PROHIBITED_USE_URL,
  LICENSES_PATH,
  licenseFor,
  LLAMA_AUP_URL,
  LLAMA_NOTICE,
  MODEL_LICENSES,
  RUNTIME_LICENSES,
} from "@korum/private-core/model-licenses";
import type { EngineState } from "@/lib/private/web/engine-manager";
import nextConfig, { PRIVATE_HEADERS } from "../next.config";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: Record<string, unknown>) => {
    delete rest.prefetch;
    return (
      <a href={String(href)} {...rest}>
        {children as React.ReactNode}
      </a>
    );
  },
}));

const ROOT = path.resolve(__dirname, "..");
const LLAMA_ID = "local/llama-3.2-3b";

function dom(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("model license source of truth", () => {
  it("maps every catalog model to a license entry, and nothing else", () => {
    for (const model of MODEL_CATALOG) {
      expect(CATALOG_LICENSE_FAMILY[model.id], `${model.id} has no license entry`).toBeDefined();
      expect(licenseFor(model).licenseName).toBe(model.license);
    }
    expect(Object.keys(CATALOG_LICENSE_FAMILY).sort()).toEqual(MODEL_CATALOG.map((m) => m.id).sort());
  });

  it("refuses a model with no entry", () => {
    expect(() => licenseFor({ id: "local/new-model" })).toThrow(/No license entry/);
  });

  it("Llama entries carry 'Built with Llama', the exact notice and the AUP", () => {
    expect(LLAMA_NOTICE).toBe(
      "Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved.",
    );
    const llamaModels = MODEL_CATALOG.filter((m) => m.lab === "meta" || /llama/i.test(m.id));
    expect(llamaModels.length).toBeGreaterThan(0);
    for (const model of llamaModels) {
      const license = licenseFor(model);
      expect(license.displayNotice).toBe(BUILT_WITH_LLAMA);
      expect(license.notice).toBe(LLAMA_NOTICE);
      expect(license.links.map((l) => l.href)).toEqual(
        expect.arrayContaining([
          LLAMA_AUP_URL,
          "https://www.llama.com/llama3_2/license/",
          "https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct/blob/main/LICENSE.txt",
        ]),
      );
      expect(license.terms.join(" ")).toMatch(/must comply with Meta's Llama 3.2 Acceptable Use Policy/);
    }
  });

  it("Qwen3 is Apache-2.0 with the Alibaba Cloud attribution and a modified-files notice", () => {
    const qwen = MODEL_LICENSES.qwen3;
    expect(qwen.displayNotice).toBeNull();
    expect(qwen.notice).toMatch(/^Copyright 2024 Alibaba Cloud\. Developed by the Qwen team\. Licensed under the Apache License, Version 2\.0/);
    expect(qwen.distribution).toMatch(/modified from the original/);
    expect(qwen.links.map((l) => l.href)).toEqual(
      expect.arrayContaining([APACHE_2_URL, "https://huggingface.co/Qwen/Qwen3-8B/blob/main/LICENSE"]),
    );
  });
});

function setupProps(overrides: Partial<SetupProps> = {}): SetupProps {
  return {
    tier: "S",
    recommended: "S",
    selectable: [...TIER_ORDER],
    shaderF16: true,
    cached: false,
    phase: "idle",
    progress: null,
    error: null,
    steppedDown: false,
    clearedNotice: null,
    showSafariNotice: false,
    onDismissSafari: () => {},
    onDownload: () => {},
    onCancel: () => {},
    onChooseTier: () => {},
    ...overrides,
  };
}

describe("'Built with Llama' in the Private Mode UI", () => {
  it.each(["setup", "upgrade"] as const)("model picker (%s) shows it under the Llama option only", (variant) => {
    const root = dom(renderToStaticMarkup(<ModelSetup {...setupProps({ variant })} />));
    const options = [...root.querySelectorAll("[data-tier-option]")];
    expect(options).toHaveLength(MODEL_CATALOG.length);
    for (const option of options) {
      const label = option.querySelector("label")!;
      const radio = label.querySelector<HTMLInputElement>('input[type="radio"]')!;
      const isLlama = modelForTier(option.getAttribute("data-tier-option") as never).id === LLAMA_ID;
      expect(label.textContent).toContain(modelForTier(option.getAttribute("data-tier-option") as never).displayName);
      // The link is never inside the label: not in the radio's name, not a competing click target.
      expect(label.querySelector("a")).toBeNull();
      expect(label.textContent).not.toContain(BUILT_WITH_LLAMA);
      const link = option.querySelector("a[data-license-notice]");
      expect(Boolean(link), option.getAttribute("data-tier-option")!).toBe(isLlama);
      if (isLlama) {
        expect(link!.textContent).toBe(BUILT_WITH_LLAMA);
        expect(link!.getAttribute("href")).toBe(`${LICENSES_PATH}#llama-3.2`);
        expect(radio.getAttribute("aria-describedby")).toBe(link!.id);
        expect(link!.id).toBeTruthy();
      } else {
        expect(radio.hasAttribute("aria-describedby")).toBe(false);
      }
    }
  });

  it("renders nothing for a Qwen-only model", () => {
    for (const model of MODEL_CATALOG.filter((m) => m.id !== LLAMA_ID)) {
      expect(renderToStaticMarkup(<ModelLicenseNotice model={model} />)).toBe("");
    }
  });

  function barState(tier: "S" | "M", webllm: "ready" | "setup", active: "builtin" | "webllm"): EngineState {
    const model = modelForTier(tier);
    const decision = { status: "ok", tier, model, artifact: model.webllm.f16, recommended: tier, selectable: [tier] };
    return {
      phase: "decided",
      builtin: { status: { kind: "available", vendor: "chrome" }, phase: "ready", progress: null, error: null },
      webllm:
        webllm === "ready"
          ? { kind: "ready", decision }
          : { kind: "setup", decision, cached: true, phase: "idle", progress: null, error: null },
      active,
      autoSwitch: false,
      upgradeOpen: false,
      isSafari: false,
    } as unknown as EngineState;
  }

  const bar = (state: EngineState) =>
    renderToStaticMarkup(
      <ProviderBar state={state} turnInProgress={false} onOpenUpgrade={() => {}} onUseBuiltin={() => {}} onUseWebLLM={() => {}} />,
    );

  it.each(["ready", "setup"] as const)(
    "provider bar (%s offer) puts it beside the Llama offer, never beside the built-in model",
    (kind) => {
      const root = dom(bar(barState("S", kind, "builtin")));
      const [current, offer] = [...root.querySelector("[data-provider-bar]")!.children];
      expect(current.textContent).toContain("Gemini Nano");
      expect(current.textContent).not.toContain(BUILT_WITH_LLAMA);
      expect(offer.textContent).toMatch(kind === "ready" ? /Llama 3\.2 3B/ : /Switch to Light/);
      expect(offer.querySelector("a[data-license-notice]")?.textContent).toBe(BUILT_WITH_LLAMA);
      expect(bar(barState("M", kind, "builtin"))).not.toContain(BUILT_WITH_LLAMA);
    },
  );

  function footnote(state: EngineState, running = true): HTMLElement {
    return dom(
      renderToStaticMarkup(
        <Composer onSubmit={() => {}} onStop={() => {}} streaming={false} footnote={<PrivateFootnote engine={state} running={running} />} />,
      ),
    );
  }

  it("composer footnote shows it while Llama is the active model, not for Qwen or the built-in model", () => {
    const llama = footnote(barState("S", "ready", "webllm"));
    expect(llama.textContent).toContain(PRIVATE_FOOTNOTE);
    expect(llama.querySelector("a[data-license-notice]")?.textContent).toBe(BUILT_WITH_LLAMA);

    for (const state of [barState("M", "ready", "webllm"), barState("S", "ready", "builtin"), barState("S", "setup", "webllm")]) {
      const root = footnote(state);
      expect(root.textContent).toContain(PRIVATE_FOOTNOTE);
      expect(root.textContent).not.toContain(BUILT_WITH_LLAMA);
    }
    expect(footnote(barState("S", "ready", "webllm"), false).textContent).not.toContain(BUILT_WITH_LLAMA);
  });
});

describe("/private/licenses page", () => {
  const html = renderToStaticMarkup(<LicensesPage />);
  const root = dom(html);
  const hrefs = [...root.querySelectorAll("a")].map((a) => a.getAttribute("href"));

  it("shows the Llama notice, 'Built with Llama', the license and the AUP", () => {
    const llama = root.querySelector('[data-license-family="llama-3.2"]')!;
    expect(llama.querySelector("[data-display-notice]")?.textContent).toBe(BUILT_WITH_LLAMA);
    expect(llama.querySelector("[data-license-notice-text]")?.textContent).toBe(LLAMA_NOTICE);
    expect(llama.textContent).toMatch(/must comply with Meta's Llama 3.2 Acceptable Use Policy/);
    const links = [...llama.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(
      expect.arrayContaining([
        LLAMA_AUP_URL,
        "https://www.llama.com/llama3_2/license/",
        "https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct/blob/main/LICENSE.txt",
        "https://github.com/retroservices1121/korum-private-mode/tree/main/third_party/llama-3.2",
      ]),
    );
  });

  it("lists every Qwen3 model under Apache-2.0, with upstream repos and the MLC builds served", () => {
    const qwen = root.querySelector('[data-license-family="qwen3"]')!;
    expect(qwen.textContent).toContain("Apache-2.0");
    expect(qwen.textContent).toContain("Copyright 2024 Alibaba Cloud");
    expect(qwen.textContent).toMatch(/modified from the original/);
    const links = [...qwen.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain(APACHE_2_URL);
    for (const size of ["8B", "4B", "1.7B", "0.6B"]) {
      expect(links).toContain(`https://huggingface.co/Qwen/Qwen3-${size}`);
      expect(links).toContain(`https://huggingface.co/mlc-ai/Qwen3-${size}-q4f16_1-MLC`);
    }
  });

  it("covers MLC / WebLLM, the built-in browser models, and the weights-license line", () => {
    expect(root.querySelector("#webllm")?.textContent).toMatch(/@mlc-ai\/web-llm and MLC LLM are licensed under the Apache License, Version 2\.0/);
    // binary-mlc-llm-libs publishes no license file: name it, claim no license.
    const libs = root.querySelector("#model-libraries")!;
    expect(libs.textContent).toContain("Prebuilt WebGPU model libraries from github.com/mlc-ai/binary-mlc-llm-libs, compiled with MLC LLM");
    expect(libs.textContent).not.toMatch(/Apache|License:|licensed/i);
    expect(hrefs).toContain("https://github.com/mlc-ai/binary-mlc-llm-libs");
    expect(root.querySelector("#builtin")?.textContent).toMatch(/Korum does not distribute them/);
    expect(hrefs).toContain(GOOGLE_GENAI_PROHIBITED_USE_URL);
    expect(root.textContent).toMatch(/Model weights are not licensed under Korum's license/);
  });

  it("loads nothing: no scripts, images, frames or styles of its own", () => {
    expect(root.querySelectorAll("script, img, iframe, link, style, video, audio")).toHaveLength(0);
    for (const href of hrefs) expect(href).toMatch(/^(https:\/\/|\/private)/);
  });
});

describe("/private/licenses keeps the private guarantees", () => {
  it("is a static server page under the root layout, which mounts no analytics, error reporting or auth", () => {
    const page = readFileSync(path.join(ROOT, "app/private/licenses/page.tsx"), "utf8");
    // The boundary test (private-boundary.test.ts) walks this page's whole import
    // graph against the package allowlist; this is the direct check.
    expect(page).not.toMatch(/^"use client"/);
    const imports = [...page.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every((specifier) => specifier === "next" || specifier.startsWith("@korum/private-core/"))).toBe(true);
    const layout = readFileSync(path.join(ROOT, "app/layout.tsx"), "utf8");
    expect(layout).not.toMatch(/<script|<Script\b|next\/script|dangerouslySetInnerHTML/);
  });

  it("gets the private CSP and headers from next.config", async () => {
    const rules = await nextConfig.headers!();
    const matching = rules.filter((rule) => {
      const pattern = new RegExp(`^${rule.source.replace(/:path\*/, ".*")}$`);
      return pattern.test(LICENSES_PATH);
    });
    expect(matching.length).toBeGreaterThan(0);
    for (const rule of matching) expect(rule.headers).toEqual(PRIVATE_HEADERS);
    const csp = PRIVATE_HEADERS.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("img-src 'none'");
    expect(csp).toContain("frame-src 'none'");
  });
});

describe("license files in the repo", () => {
  const file = (name: string) => readFileSync(path.join(ROOT, name), "utf8");

  it("Qwen3 copyright is 2024 everywhere, never 2025", () => {
    for (const name of ["NOTICE", "third_party/qwen3/NOTICE", "third_party/qwen3/LICENSE"]) {
      expect(file(name), name).toContain("Copyright 2024 Alibaba Cloud");
      expect(file(name), name).not.toContain("2025 Alibaba");
    }
  });

  it("never claims a license for binary-mlc-llm-libs or invents WebLLM copyright years", () => {
    const notice = file("NOTICE");
    const libs = notice.slice(notice.indexOf("WebGPU model libraries\n"));
    expect(libs).not.toMatch(/Apache|licensed/i);
    expect(notice).not.toMatch(/Copyright 20\d\d(-20\d\d)? WebLLM/);
    expect(JSON.stringify(RUNTIME_LICENSES)).not.toMatch(/Copyright 20\d\d/);
    expect(RUNTIME_LICENSES.find((r) => r.id === "model-libraries")?.licenseName).toBeNull();
  });

  it("the page and NOTICE tie the Llama license to its AUP", () => {
    expect(MODEL_LICENSES["llama-3.2"].terms.join(" ")).toContain(`incorporates the Llama 3.2 Acceptable Use Policy by reference: ${LLAMA_AUP_URL}`);
    expect(file("NOTICE")).toContain("https://www.llama.com/llama3_2/use-policy/");
  });
});
