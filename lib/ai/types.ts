/**
 * Message types shared by the on-device model contract, the context budget
 * and the worker protocol. Types only: no runtime code, no network.
 */

// Defined in the portable Private Mode core (@korum/private-core) so the core
// stays self-contained; re-exported here unchanged for existing imports.
import type { AIFinishReason, AIMessage, ChatRole } from "@korum/private-core/ai-types";

export type { AIFinishReason, AIMessage, ChatRole };
