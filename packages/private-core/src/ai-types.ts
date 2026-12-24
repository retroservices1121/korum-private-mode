/**
 * Chat message and finish-reason types shared by the portable Private Mode
 * core and the web app (`lib/ai/types.ts` re-exports these). They live here so
 * the core stays self-contained: it can be consumed without reaching back into
 * the web app's `@/` alias. Types only.
 */

export type ChatRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: ChatRole;
  content: string;
}

export type AIFinishReason = "stop" | "length" | "content_filter" | "error" | "unknown";
