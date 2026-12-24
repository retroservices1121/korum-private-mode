/**
 * Third-party license metadata for Private Mode (portable core, pure).
 *
 * The single source of truth for the /private/licenses page, the "Built with
 * Llama" notice in the model picker and provider UI, and the repo's NOTICE
 * file. Every catalog model maps to a license family here; a test fails when
 * a new catalog model has no entry.
 *
 * Model weights are not licensed under Korum's license: they remain under
 * their own licenses, listed below.
 */
import { MODEL_CATALOG, type CatalogModel } from "./model-catalog";

export type ModelLicenseFamily = "llama-3.2" | "qwen3";

export interface LicenseLink {
  label: string;
  href: string;
}

export interface ModelLicense {
  family: ModelLicenseFamily;
  /** Family name, e.g. "Llama 3.2". */
  name: string;
  /** License name; must match `CatalogModel.license` for every member. */
  licenseName: string;
  /** Attribution the license requires to be shown in the product, e.g. "Built with Llama". */
  displayNotice: string | null;
  /** Exact notice text the license requires. */
  notice: string;
  /** What Korum serves and how it differs from the original weights. */
  distribution: string;
  /** Extra obligations to state, e.g. the Acceptable Use Policy. */
  terms: string[];
  links: LicenseLink[];
  /** Korum's copy of the license files, in the public Private Mode repo. */
  repoCopy: LicenseLink;
  /** Original upstream model repos. */
  upstream: LicenseLink[];
}

export const BUILT_WITH_LLAMA = "Built with Llama";

export const LLAMA_NOTICE =
  "Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved.";

export const LLAMA_AUP_URL = "https://www.llama.com/llama3_2/use-policy/";
export const APACHE_2_URL = "https://www.apache.org/licenses/LICENSE-2.0";
/** The upstream Qwen3 LICENSE (identical across Qwen3-8B, -4B, -1.7B, -0.6B). */
export const QWEN3_LICENSE_URL = "https://huggingface.co/Qwen/Qwen3-8B/blob/main/LICENSE";

/** In-app route of the third-party licenses page. Inside /private so it gets the private CSP and no telemetry. */
export const LICENSES_PATH = "/private/licenses";

const MLC_HF = "https://huggingface.co/mlc-ai";
const REPO_THIRD_PARTY = "https://github.com/retroservices1121/korum-private-mode/tree/main/third_party";

export const MODEL_LICENSES: Record<ModelLicenseFamily, ModelLicense> = {
  "llama-3.2": {
    family: "llama-3.2",
    name: "Llama 3.2",
    licenseName: "Llama 3.2 Community License",
    displayNotice: BUILT_WITH_LLAMA,
    notice: LLAMA_NOTICE,
    distribution:
      "Korum serves Llama-3.2-3B-Instruct as an MLC 4-bit quantized build (q4f16_1 and q4f32_1) made by the MLC project (mlc-ai), mirrored by Korum.",
    terms: [
      "Use of Llama 3.2 must comply with Meta's Llama 3.2 Acceptable Use Policy.",
      `The Llama 3.2 Community License incorporates the Llama 3.2 Acceptable Use Policy by reference: ${LLAMA_AUP_URL}`,
    ],
    links: [
      { label: "Llama 3.2 Community License (Hugging Face)", href: "https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct/blob/main/LICENSE.txt" },
      { label: "Llama 3.2 Community License (llama.com)", href: "https://www.llama.com/llama3_2/license/" },
      { label: "Llama 3.2 Acceptable Use Policy", href: LLAMA_AUP_URL },
    ],
    repoCopy: { label: "Korum's copy of the license and Acceptable Use Policy", href: `${REPO_THIRD_PARTY}/llama-3.2` },
    upstream: [
      { label: "meta-llama/Llama-3.2-3B-Instruct", href: "https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct" },
    ],
  },
  qwen3: {
    family: "qwen3",
    name: "Qwen3",
    licenseName: "Apache-2.0",
    displayNotice: null,
    notice: "Copyright 2024 Alibaba Cloud. Developed by the Qwen team. Licensed under the Apache License, Version 2.0.",
    distribution:
      "Korum serves MLC 4-bit quantized conversions (q4f16_1 and q4f32_1) made by the MLC project (mlc-ai), mirrored by Korum. These files are modified from the original Qwen3 weights: they are quantized and converted to the MLC format.",
    terms: [],
    links: [
      { label: "Apache License, Version 2.0", href: APACHE_2_URL },
      { label: "Qwen3 LICENSE (Hugging Face)", href: QWEN3_LICENSE_URL },
    ],
    repoCopy: { label: "Korum's copy of the license and notice", href: `${REPO_THIRD_PARTY}/qwen3` },
    upstream: [
      { label: "Qwen/Qwen3-8B", href: "https://huggingface.co/Qwen/Qwen3-8B" },
      { label: "Qwen/Qwen3-4B", href: "https://huggingface.co/Qwen/Qwen3-4B" },
      { label: "Qwen/Qwen3-1.7B", href: "https://huggingface.co/Qwen/Qwen3-1.7B" },
      { label: "Qwen/Qwen3-0.6B", href: "https://huggingface.co/Qwen/Qwen3-0.6B" },
    ],
  },
};

/** Catalog model id → license family. Every `MODEL_CATALOG` entry must be here. */
export const CATALOG_LICENSE_FAMILY: Readonly<Record<string, ModelLicenseFamily>> = {
  "local/qwen3-0.6b": "qwen3",
  "local/qwen3-1.7b": "qwen3",
  "local/llama-3.2-3b": "llama-3.2",
  "local/qwen3-4b": "qwen3",
  "local/qwen3-8b": "qwen3",
};

export function licenseFor(model: Pick<CatalogModel, "id">): ModelLicense {
  const family = CATALOG_LICENSE_FAMILY[model.id];
  if (!family) throw new Error(`No license entry for catalog model ${model.id}`);
  return MODEL_LICENSES[family];
}

/** The in-product attribution a model's license requires ("Built with Llama"), if any. */
export function displayNoticeFor(model: Pick<CatalogModel, "id">): string | null {
  return licenseFor(model).displayNotice;
}

/** Catalog models in a family, in catalog order. */
export function catalogModelsFor(family: ModelLicenseFamily): CatalogModel[] {
  return MODEL_CATALOG.filter((model) => CATALOG_LICENSE_FAMILY[model.id] === family);
}

/** The MLC build repos Korum mirrors for a family (both quantizations). */
export function mlcBuildLinks(family: ModelLicenseFamily): LicenseLink[] {
  return catalogModelsFor(family).flatMap((model) =>
    [model.webllm.f16, model.webllm.f32].map((artifact) => ({
      label: `mlc-ai/${artifact.modelId}`,
      href: `${MLC_HF}/${artifact.modelId}`,
    })),
  );
}

export interface SoftwareLicense {
  /** Anchor on the licenses page. */
  id: string;
  name: string;
  /** `null`: no license is claimed (the upstream repo publishes none). */
  licenseName: string | null;
  description: string;
  links: LicenseLink[];
}

/** The on-device runtime Korum ships or downloads alongside the weights. */
export const RUNTIME_LICENSES: readonly SoftwareLicense[] = [
  {
    id: "webllm",
    name: "WebLLM and MLC LLM",
    licenseName: "Apache-2.0",
    description:
      "Private Mode runs downloaded models with @mlc-ai/web-llm, part of the MLC LLM project. @mlc-ai/web-llm and MLC LLM are licensed under the Apache License, Version 2.0. Copyright the WebLLM / MLC LLM contributors.",
    links: [
      { label: "@mlc-ai/web-llm", href: "https://github.com/mlc-ai/web-llm" },
      { label: "MLC LLM", href: "https://github.com/mlc-ai/mlc-llm" },
      { label: "Apache License, Version 2.0", href: APACHE_2_URL },
    ],
  },
  {
    id: "model-libraries",
    name: "WebGPU model libraries",
    licenseName: null,
    description:
      "Prebuilt WebGPU model libraries from github.com/mlc-ai/binary-mlc-llm-libs, compiled with MLC LLM, mirrored by Korum.",
    links: [
      { label: "mlc-ai/binary-mlc-llm-libs", href: "https://github.com/mlc-ai/binary-mlc-llm-libs" },
      { label: "MLC models on Hugging Face", href: MLC_HF },
    ],
  },
];

export const GOOGLE_GENAI_PROHIBITED_USE_URL = "https://policies.google.com/terms/generative-ai/use-policy";

/** Models built into the browser. Korum does not distribute them. */
export const BUILTIN_MODEL_TERMS = {
  models: ["Gemini Nano (built into Google Chrome)", "Microsoft Edge's built-in model"],
  description:
    "These models are provided by the browser vendor under the browser's own terms. Korum does not distribute them. Use of Gemini Nano is subject to Google's Generative AI Prohibited Use Policy.",
  links: [{ label: "Google Generative AI Prohibited Use Policy", href: GOOGLE_GENAI_PROHIBITED_USE_URL }],
} as const;

export const WEIGHTS_NOT_KORUM_LICENSED =
  "Model weights are not licensed under Korum's license. They remain under their own licenses, listed on this page.";
