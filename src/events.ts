import { postToExtension } from "./bridge.js";
import { PROTOCOL_VERSION } from "./types.js";
import type {
  AgentActivePayload,
  AgentDataAccessPayload,
  AgentSessionPayload,
  ExtensionEvent,
  ExtensionEventHandler,
  ExtensionEventType,
  ExtensionPresentPayload,
  ExtensionStatus,
  ExtensionStatusPayload,
} from "./types.js";

export const EXTENSION_MESSAGE_SOURCE = "aios-extension" as const;

export type ExtensionWireEventType =
  | "aios-extension:present"
  | "aios-extension:status"
  | "aios-extension:agent-session-start"
  | "aios-extension:agent-active"
  | "aios-extension:agent-session-end"
  | "aios-extension:agent-data-access"
  | "aios-extension:function-call-request"
  | "aios-extension:permission-request"
  | "aios-extension:permission-result";

const WIRE_TO_PUBLIC: Record<ExtensionWireEventType, ExtensionEventType> = {
  "aios-extension:present": "extension:present",
  "aios-extension:status": "extension:status",
  "aios-extension:agent-session-start": "agent:session-start",
  "aios-extension:agent-active": "agent:active",
  "aios-extension:agent-session-end": "agent:session-end",
  "aios-extension:agent-data-access": "agent:data-access",
  "aios-extension:function-call-request": "agent:function-request",
  "aios-extension:permission-request": "agent:permission-request",
  "aios-extension:permission-result": "agent:permission-result",
};

type ExtensionWireMessage = {
  source: typeof EXTENSION_MESSAGE_SOURCE;
  type: ExtensionWireEventType;
  version: string;
  timestamp: number;
  payload: unknown;
};

function isWireMessage(data: unknown): data is ExtensionWireMessage {
  if (!data || typeof data !== "object") return false;
  const msg = data as ExtensionWireMessage;
  return (
    msg.source === EXTENSION_MESSAGE_SOURCE &&
    typeof msg.type === "string" &&
    msg.type in WIRE_TO_PUBLIC
  );
}

function defaultStatus(): ExtensionStatus {
  return {
    extensionPresent: false,
    agentSessionActive: false,
    lastAgentActivityAt: null,
    sessionId: null,
    sdkConnected: false,
    appId: null,
  };
}

export class ExtensionEventBus {
  private listening = false;
  private status: ExtensionStatus = defaultStatus();
  private handlers = new Map<ExtensionEventType, Set<ExtensionEventHandler>>();
  private wildcardHandlers = new Set<ExtensionEventHandler>();

  startListening(): void {
    if (this.listening || typeof window === "undefined") return;
    this.listening = true;
    window.addEventListener("message", this.onWindowMessage);
    document.addEventListener("aios:extension", this.onCustomEvent as EventListener);
  }

  stopListening(): void {
    if (!this.listening || typeof window === "undefined") return;
    this.listening = false;
    window.removeEventListener("message", this.onWindowMessage);
    document.removeEventListener("aios:extension", this.onCustomEvent as EventListener);
  }

  on(type: ExtensionEventType, handler: ExtensionEventHandler): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
    return () => this.off(type, handler);
  }

  onAny(handler: ExtensionEventHandler): () => void {
    this.wildcardHandlers.add(handler);
    return () => this.wildcardHandlers.delete(handler);
  }

  off(type: ExtensionEventType, handler: ExtensionEventHandler): void {
    this.handlers.get(type)?.delete(handler);
  }

  getStatus(): ExtensionStatus {
    return { ...this.status };
  }

  queryPresence(appId: string): void {
    if (typeof window === "undefined") return;
    postToExtension(appId, "aios-sdk:presence-query", {
      route:
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/",
      url: typeof window !== "undefined" ? window.location.href : "",
    });
  }

  private onWindowMessage = (event: MessageEvent): void => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    this.ingestWireMessage(event.data);
  };

  private onCustomEvent = (event: Event): void => {
    const detail = (event as CustomEvent).detail;
    this.ingestWireMessage(detail);
  };

  private ingestWireMessage(data: unknown): void {
    if (!isWireMessage(data)) return;
    const publicType = WIRE_TO_PUBLIC[data.type];
    const payload = data.payload;
    this.applyStatus(publicType, payload);
    const evt: ExtensionEvent = {
      type: publicType,
      timestamp: data.timestamp,
      version: data.version || PROTOCOL_VERSION,
      payload: payload as ExtensionEvent["payload"],
    };
    this.emit(evt);
  }

  private applyStatus(type: ExtensionEventType, payload: unknown): void {
    switch (type) {
      case "extension:present": {
        const p = payload as ExtensionPresentPayload;
        this.status.extensionPresent = true;
        if (p.contentScriptVersion) {
          this.status.contentScriptVersion = p.contentScriptVersion;
        }
        if (p.extensionVersion) {
          this.status.extensionVersion = p.extensionVersion;
        }
        break;
      }
      case "extension:status": {
        const p = payload as ExtensionStatusPayload;
        this.status.extensionPresent = p.present;
        this.status.agentSessionActive = p.agentSessionActive;
        this.status.lastAgentActivityAt = p.lastAgentActivityAt;
        this.status.sessionId = p.sessionId;
        this.status.sdkConnected = p.sdkConnected;
        this.status.appId = p.appId;
        break;
      }
      case "agent:session-start": {
        const p = payload as AgentSessionPayload;
        this.status.agentSessionActive = true;
        this.status.sessionId = p.sessionId;
        this.status.lastAgentActivityAt = Date.now();
        break;
      }
      case "agent:active": {
        const p = payload as AgentActivePayload;
        this.status.agentSessionActive = true;
        this.status.sessionId = p.sessionId ?? this.status.sessionId;
        this.status.lastAgentActivityAt = p.timestamp ?? Date.now();
        if (p.appId) this.status.appId = p.appId;
        if (p.sdkIntegrated) this.status.sdkConnected = true;
        break;
      }
      case "agent:session-end": {
        this.status.agentSessionActive = false;
        this.status.sessionId = null;
        break;
      }
      case "agent:data-access":
        this.status.lastAgentActivityAt = Date.now();
        break;
      default:
        break;
    }
  }

  private emit(event: ExtensionEvent): void {
    for (const handler of this.wildcardHandlers) {
      try {
        handler(event);
      } catch {
        // App handlers must not break the SDK.
      }
    }
    const typed = this.handlers.get(event.type);
    if (!typed) return;
    for (const handler of typed) {
      try {
        handler(event);
      } catch {
        // App handlers must not break the SDK.
      }
    }
  }
}
