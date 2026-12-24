import { Lock, MonitorSmartphone } from "lucide-react";

import type { CatalogModel } from "@korum/private-core/model-catalog";
import type { EngineState } from "@/lib/private/web/engine-manager";
import { displayNoticeFor, LICENSES_PATH, licenseFor } from "@korum/private-core/model-licenses";
import { cn } from "@/lib/utils";

/** Per-message origin badge: every answer in Private Mode is produced on this device. */
export function OnDeviceBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "text-muted-foreground inline-flex items-center gap-1 text-[0.6875rem] font-medium",
        className,
      )}
    >
      <MonitorSmartphone className="size-3" aria-hidden />
      On this device
    </span>
  );
}

/** Safari support is labelled as beta: it works, but is less tested and evicts site data more aggressively. */
export const SAFARI_BETA_TEXT = "Private Mode on Safari is in beta";

export function BetaBadge({ title = SAFARI_BETA_TEXT }: { title?: string }) {
  return (
    <span
      title={title}
      aria-label={title}
      className="rounded-full border border-amber-500/50 bg-amber-500/10 px-1.5 py-px text-[0.625rem] font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-300"
    >
      Beta
    </span>
  );
}

/** Composer chip: "Private · On this device · {model}", plus "Beta" on Safari. */
export function PrivateChip({ model, beta = false }: { model: string | null; beta?: boolean }) {
  return (
    <span className="bg-muted text-foreground inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium">
      <Lock className="size-3" aria-hidden />
      Private · On this device{model ? ` · ${model}` : ""}
      {beta && <BetaBadge />}
    </span>
  );
}

/**
 * The attribution a model's license requires in the product (Llama 3.2:
 * "Built with Llama"), linking to the licenses page. Renders nothing for
 * models whose license asks for none. A plain link: the licenses page is a
 * separate static page under /private.
 */
export function ModelLicenseNotice({
  model,
  className,
  id,
}: {
  model: Pick<CatalogModel, "id">;
  className?: string;
  id?: string;
}) {
  const notice = displayNoticeFor(model);
  if (!notice) return null;
  const family = licenseFor(model).family;
  return (
    <a
      id={id}
      href={`${LICENSES_PATH}#${family}`}
      data-license-notice={family}
      className={cn(
        "text-foreground/80 hover:text-foreground inline-flex items-center text-[0.6875rem] font-medium underline underline-offset-2",
        className,
      )}
    >
      {notice}
    </a>
  );
}

export const PRIVATE_FOOTNOTE = "Runs on this device. Nothing you type here is sent to KORUM.";

/**
 * The composer footnote on /private, plus the active WebLLM model's license
 * notice ("Built with Llama" while Llama 3.2 answers). `running`: the shell
 * has started and `engine` is live.
 */
export function PrivateFootnote({ engine, running }: { engine: EngineState; running: boolean }) {
  const active = running && engine.active === "webllm" && engine.webllm?.kind === "ready" ? engine.webllm.decision.model : null;
  return (
    <>
      {PRIVATE_FOOTNOTE}
      {active && <ModelLicenseNotice model={active} className="ml-1.5" />}
    </>
  );
}
