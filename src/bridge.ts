import { PROTOCOL_VERSION } from "./types.js";
import type { BridgeMessage, BridgeMessageType } from "./types.js";

export function postToExtension<T>(
  appId: string,
  type: BridgeMessageType,
  payload: T,
): void {
  if (typeof window === "undefined") return;

  const message: BridgeMessage<T> = {
    source: "aios-sdk",
    type,
    appId,
    version: PROTOCOL_VERSION,
    timestamp: Date.now(),
    payload,
  };

  window.postMessage(message, window.location.origin);
}

export function syncWindowGlobals(state: {
  appId: string;
  version: string;
  policy?: import("./types.js").PagePolicy;
  context?: import("./types.js").PageContext;
  zones?: import("./types.js").ContentZones;
  components?: Record<string, import("./types.js").ComponentDescriptor>;
  structured?: import("./types.js").StructuredPagePayload;
  pending?: import("./types.js").StructuredPagePayload;
}): void {
  if (typeof window === "undefined") return;

  window.__aiOS_sdk__ = {
    version: state.version,
    appId: state.appId,
    connected: true,
  };

  if (state.policy !== undefined) window.__aiOS_policy__ = state.policy;
  if (state.context !== undefined) window.__aiOS_context__ = state.context;
  if (state.zones !== undefined) window.__aiOS_zones__ = state.zones;
  if (state.components !== undefined) window.__aiOS_components__ = state.components;
  if (state.structured !== undefined) window.__aiOS_structured_data__ = state.structured;
  if (state.pending !== undefined) window.__aiOS_pending_export__ = state.pending;
}

export function injectPolicyMetaTag(policy: import("./types.js").PagePolicy): void {
  if (typeof document === "undefined") return;

  const existing = document.querySelector('meta[name="aios:policy"]');
  if (existing) existing.remove();

  const meta = document.createElement("meta");
  meta.name = "aios:policy";
  meta.content = JSON.stringify(policy);
  document.head.appendChild(meta);
}
