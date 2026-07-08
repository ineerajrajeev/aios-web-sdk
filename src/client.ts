import { injectPolicyMetaTag, postToExtension, syncWindowGlobals } from "./bridge.js";
import { showConsentModal } from "./consent.js";
import { ExtensionEventBus } from "./events.js";
import { Sandbox } from "./sandbox.js";
import {
  createDefaultPageContext,
  countSensitiveSeekFields,
  createApprovalId,
  mergePageContext,
  mergePolicy,
  normalizeCapabilities,
} from "./defaults.js";
import { PROTOCOL_VERSION } from "./types.js";
import type {
  ComponentDescriptor,
  ConsentPreview,
  ConsentRequestOptions,
  ContentZones,
  ExportOptions,
  ExtensionEvent,
  ExtensionEventHandler,
  ExtensionEventType,
  ExtensionStatus,
  InitOptions,
  MarkComponentInput,
  PageContext,
  PagePolicy,
  StructuredPagePayload,
} from "./types.js";

const REMEMBER_KEY_PREFIX = "aios:consent:";

export class AIOSClient {
  private appId = "";
  private initialized = false;
  private requireConsent = true;
  private pageContext: PageContext = createDefaultPageContext();
  private zones: ContentZones = {};
  private components = new Map<string, ComponentDescriptor>();
  private pageData: Record<string, unknown> = {};
  private schema = "page.v1";
  private pendingExport: StructuredPagePayload | null = null;
  private lastApprovedExport: StructuredPagePayload | null = null;
  private readonly events = new ExtensionEventBus();
  public readonly sandbox = new Sandbox(this.events);

  init(options: InitOptions): this {
    this.appId = options.appId;
    this.requireConsent = options.requireConsent ?? true;
    this.initialized = true;
    
    this.sandbox.setAppId(this.appId);

    // Register built-in screenshot capability
    this.sandbox.registerFunction(
      "takeScreenshot",
      async () => {
        // TODO: Implement actual DOM screenshot here when library is integrated.
        // For now, return a mock success image.
        const canvas = document.createElement("canvas");
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#333333";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = "#ffffff";
          ctx.font = "30px sans-serif";
          ctx.fillText("Screenshot (Permission Granted - Mock)", 50, 80);
        }
        return canvas.toDataURL("image/png");
      },
      ["screenshot"],
      async () => {
        if (options.fallbackScreenshot) {
          return options.fallbackScreenshot;
        }

        // Fallback when user denies permission: return completely black image with text
        const canvas = document.createElement("canvas");
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "black";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          
          ctx.fillStyle = "white";
          ctx.font = "24px sans-serif";
          ctx.fillText("screenshots are not allowed for an agent", 20, 50);
        }
        return canvas.toDataURL("image/png");
      }
    );

    syncWindowGlobals({
      appId: this.appId,
      version: PROTOCOL_VERSION,
      policy: this.pageContext.policy,
      context: this.pageContext,
      zones: this.zones,
      components: Object.fromEntries(this.components),
    });

    postToExtension(this.appId, "aios-sdk:init", {
      appId: this.appId,
      version: PROTOCOL_VERSION,
      requireConsent: this.requireConsent,
    });

    this.events.startListening();
    this.events.onAny(() => this.syncExtensionGlobals());
    this.events.queryPresence(this.appId);

    return this;
  }

  setPagePolicy(policy: Partial<PagePolicy>): this {
    this.assertInitialized();
    this.pageContext = {
      ...this.pageContext,
      policy: mergePolicy(this.pageContext.policy, policy),
    };
    injectPolicyMetaTag(this.pageContext.policy);
    syncWindowGlobals({
      appId: this.appId,
      version: PROTOCOL_VERSION,
      policy: this.pageContext.policy,
      context: this.pageContext,
      zones: this.zones,
      components: Object.fromEntries(this.components),
      structured: this.lastApprovedExport ?? undefined,
      pending: this.pendingExport ?? undefined,
    });
    postToExtension(this.appId, "aios-sdk:policy", this.pageContext.policy);
    return this;
  }

  setPageContext(context: Partial<PageContext>): this {
    this.assertInitialized();
    this.pageContext = mergePageContext(this.pageContext, context);
    if (context.policy) injectPolicyMetaTag(this.pageContext.policy);
    this.syncState();
    postToExtension(this.appId, "aios-sdk:context", this.pageContext);
    return this;
  }

  defineZones(zones: ContentZones): this {
    this.assertInitialized();
    this.zones = { ...zones };
    this.syncState();
    postToExtension(this.appId, "aios-sdk:zones", this.zones);
    return this;
  }

  markComponent(id: string, component: MarkComponentInput): this {
    this.assertInitialized();
    const descriptor: ComponentDescriptor = {
      ...component,
      id,
      kind: component.kind ?? "custom",
      capabilities: component.capabilities ?? ["hidden"],
      visible: component.visible ?? !component.capabilities?.includes("hidden"),
    };
    this.components.set(id, descriptor);
    this.syncState();
    postToExtension(this.appId, "aios-sdk:components", {
      id,
      component: descriptor,
      all: Object.fromEntries(this.components),
    });
    return this;
  }

  unmarkComponent(id: string): this {
    this.components.delete(id);
    this.syncState();
    return this;
  }

  exportPageData(options: ExportOptions = {}): this {
    this.assertInitialized();
    if (options.page) this.pageContext = mergePageContext(this.pageContext, options.page);
    if (options.data) this.pageData = { ...options.data };
    if (options.schema) this.schema = options.schema;
    if (options.components) {
      for (const component of options.components) {
        this.components.set(component.id, component);
      }
    }
    if (options.zones) this.zones = { ...options.zones };

    this.pendingExport = this.buildPayload({ includeConsent: false });
    this.syncState();
    return this;
  }

  prepareExport(options: ExportOptions = {}): StructuredPagePayload {
    this.exportPageData(options);
    if (!this.pendingExport) {
      throw new Error("Failed to prepare export payload.");
    }
    return this.pendingExport;
  }

  buildConsentPreview(): ConsentPreview {
    const payload = this.pendingExport ?? this.buildPayload({ includeConsent: false });
    const capabilities = normalizeCapabilities(payload.page.policy.capabilities);

    return {
      title: "Send page data to aiOS?",
      message:
        "Review what will be shared with your local aiOS agent via the Safari extension.",
      pageType: payload.page.pageType,
      pageTitle: payload.page.title,
      agentIntent: payload.page.agentIntent,
      seekFromUser: payload.page.seekFromUser ?? [],
      sensitiveFieldCount:
        countSensitiveSeekFields(payload.page.seekFromUser) +
        payload.components.filter((c) => c.sensitive).length,
      componentCount: payload.components.length,
      capabilities,
    };
  }

  async requestConsent(options: ConsentRequestOptions = {}): Promise<boolean> {
    this.assertInitialized();
    if (!this.pendingExport) this.prepareExport();

    if (!this.requireConsent && this.hasRememberedConsent()) {
      return this.flushApprovedExport({ rememberSite: true });
    }

    if (this.hasRememberedConsent()) {
      return this.flushApprovedExport({ rememberSite: true });
    }

    const result = await showConsentModal(this.buildConsentPreview(), {
      allowRememberSite: true,
      ...options,
    });

    if (!result.approved) {
      this.pendingExport = this.buildPayload({ includeConsent: false });
      this.syncState();
      return false;
    }

    return this.flushApprovedExport({ rememberSite: result.rememberSite });
  }

  async flushApprovedExport(options?: { rememberSite?: boolean }): Promise<boolean> {
    this.assertInitialized();

    if (!this.pageContext.policy.allowed) {
      return false;
    }

    const approvalId = createApprovalId();
    const approvedAt = Date.now();
    const payload = this.buildPayload({
      includeConsent: true,
      approvalId,
      approvedAt,
      rememberSite: options?.rememberSite,
    });

    this.lastApprovedExport = payload;
    this.pendingExport = null;

    if (options?.rememberSite) {
      this.rememberConsentForSite();
    }

    syncWindowGlobals({
      appId: this.appId,
      version: PROTOCOL_VERSION,
      policy: this.pageContext.policy,
      context: this.pageContext,
      zones: this.zones,
      components: Object.fromEntries(this.components),
      structured: payload,
    });

    postToExtension(this.appId, "aios-sdk:export", payload);
    return true;
  }

  /**
   * Convenience path: prepare payload, ask the user, and send only if approved.
   */
  async publish(options: ExportOptions & ConsentRequestOptions = {}): Promise<boolean> {
    this.prepareExport(options);
    return this.requestConsent(options);
  }

  getPendingExport(): StructuredPagePayload | null {
    return this.pendingExport;
  }

  getApprovedExport(): StructuredPagePayload | null {
    return this.lastApprovedExport;
  }

  getPageContext(): PageContext {
    return this.pageContext;
  }

  getComponents(): ComponentDescriptor[] {
    return [...this.components.values()];
  }

  ping(): void {
    this.assertInitialized();
    postToExtension(this.appId, "aios-sdk:ping", { connected: true });
  }

  /**
   * Subscribe to extension / agent lifecycle events (exam proctoring, compliance, UX).
   * Returns an unsubscribe function.
   */
  onEvent(type: ExtensionEventType, handler: ExtensionEventHandler): () => void {
    this.assertInitialized();
    return this.events.on(type, handler);
  }

  /** Fires when the aiOS browser extension content script is active on this page. */
  onExtensionPresent(handler: ExtensionEventHandler): () => void {
    return this.onEvent("extension:present", handler);
  }

  /** Fires when the local aiOS agent performs any tool action on this page. */
  onAgentActive(handler: ExtensionEventHandler): () => void {
    return this.onEvent("agent:active", handler);
  }

  /** Subscribe to every extension event. */
  onAnyExtensionEvent(handler: ExtensionEventHandler): () => void {
    this.assertInitialized();
    return this.events.onAny(handler);
  }

  offEvent(type: ExtensionEventType, handler: ExtensionEventHandler): void {
    this.events.off(type, handler);
  }

  /** Latest extension + agent session snapshot (updated as events arrive). */
  getExtensionStatus(): ExtensionStatus {
    return this.events.getStatus();
  }

  /** Ask the extension to respond with `extension:status` (also sent on init). */
  queryExtensionPresence(): void {
    this.assertInitialized();
    this.events.queryPresence(this.appId);
  }

  private syncExtensionGlobals(): void {
    if (typeof window === "undefined" || !window.__aiOS_sdk__) return;
    const status = this.events.getStatus();
    window.__aiOS_sdk__.extensionPresent = status.extensionPresent;
    window.__aiOS_sdk__.agentSessionActive = status.agentSessionActive;
  }

  private buildPayload(args: {
    includeConsent: boolean;
    approvalId?: string;
    approvedAt?: number;
    rememberSite?: boolean;
  }): StructuredPagePayload {
    const route =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/";

    const payload: StructuredPagePayload = {
      version: PROTOCOL_VERSION,
      appId: this.appId,
      route,
      url: typeof window !== "undefined" ? window.location.href : "",
      page: this.pageContext,
      data: {
        schema: this.schema,
        ...this.pageData,
      },
      components: [...this.components.values()],
      zones: Object.keys(this.zones).length ? this.zones : undefined,
      meta: {
        generatedAt: Date.now(),
        source: "sdk",
        trust: "verified-sdk",
        consent: {
          approvalId: args.approvalId ?? "",
          approvedAt: args.approvedAt ?? 0,
          approvedBy: "user",
          rememberSite: args.rememberSite,
        },
      },
    };

    if (!args.includeConsent) {
      payload.meta.consent = {
        approvalId: "",
        approvedAt: 0,
        approvedBy: "user",
      };
    }

    return payload;
  }

  private syncState(): void {
    syncWindowGlobals({
      appId: this.appId,
      version: PROTOCOL_VERSION,
      policy: this.pageContext.policy,
      context: this.pageContext,
      zones: this.zones,
      components: Object.fromEntries(this.components),
      structured: this.lastApprovedExport ?? undefined,
      pending: this.pendingExport ?? undefined,
    });
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error("aiOS SDK not initialized. Call aiOS.init({ appId }) first.");
    }
  }

  private rememberConsentForSite(): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(`${REMEMBER_KEY_PREFIX}${window.location.origin}`, "1");
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }

  private hasRememberedConsent(): boolean {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(`${REMEMBER_KEY_PREFIX}${window.location.origin}`) === "1";
    } catch {
      return false;
    }
  }
}

export const aiOS = new AIOSClient();
