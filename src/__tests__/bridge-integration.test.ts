import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { aiOS } from "../client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load the raw javascript code from the Safari Extension's content script
const bridgeScriptPath = path.resolve(
  __dirname,
  "../../../aiOS Safari Extension/aiOS Extension Web/Resources/sdk-bridge.js"
);
const bridgeScriptCode = fs.readFileSync(bridgeScriptPath, "utf-8");

describe("Safari Extension & SDK Integration", () => {
  beforeEach(() => {
    // Clean window globals that are set by the SDK and the extension bridge
    delete (window as any).__aiOS_sdk__;
    delete (window as any).__aiOS_policy__;
    delete (window as any).__aiOS_context__;
    delete (window as any).__aiOS_zones__;
    delete (window as any).__aiOS_components__;
    delete (window as any).__aiOS_structured_data__;
    delete (window as any).__aiOS_pending_export__;
    delete (window as any).aiOSSdkBridge;
    delete (window as any).aiOSToon;

    const existingMeta = document.querySelector('meta[name="aios:policy"]');
    if (existingMeta) {
      existingMeta.remove();
    }
    localStorage.clear();

    // Reset SDK client internal states
    (aiOS as any).initialized = false;
    (aiOS as any).pendingExport = null;
    (aiOS as any).lastApprovedExport = null;
    (aiOS as any).components.clear();
    (aiOS as any).zones = {};
    (aiOS as any).pageData = {};

    // Reset event bus handlers to prevent leaks
    if ((aiOS as any).events) {
      (aiOS as any).events.handlers.clear();
      (aiOS as any).events.wildcardHandlers.clear();
      (aiOS as any).events.status = {
        extensionPresent: false,
        agentSessionActive: false,
        lastAgentActivityAt: null,
        sessionId: null,
        sdkConnected: false,
        appId: null,
      };
    }

    // Mock postMessage to be synchronous and supply source/origin required by sdk-bridge.js
    (window as any).postMessage = (message: any, targetOrigin: string) => {
      const event = new MessageEvent("message", {
        data: message,
        origin: window.location.origin || "http://localhost:3000",
        source: window,
      });
      window.dispatchEvent(event);
    };

    // Evaluate the sdk-bridge.js code in the current happy-dom global context
    const runBridge = new Function(bridgeScriptCode);
    runBridge();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should initialize communication and register window.aiOSSdkBridge", () => {
    expect(window).toHaveProperty("aiOSSdkBridge");
    const bridge = (window as any).aiOSSdkBridge;
    expect(bridge.isSdkConnected()).toBe(false);

    // Initialize SDK
    aiOS.init({ appId: "com.test.app", requireConsent: true });

    expect(bridge.isSdkConnected()).toBe(true);
    expect(bridge.getState().appId).toBe("com.test.app");
  });

  it("should successfully propagate page policy changes and enforce them", () => {
    const bridge = (window as any).aiOSSdkBridge;

    // Before SDK init, default fallback policy allows read/write/execute
    expect(bridge.getPolicy().allowed).toBe(true);
    expect(bridge.checkPageAccess("click")).toEqual({ ok: true });

    // Initialize SDK
    aiOS.init({ appId: "com.test.app", requireConsent: true });

    // Default SDK policy blocks execute and write capabilities
    expect(bridge.checkPageAccess("click")).toEqual({
      ok: false,
      error: "PAGE_CAPABILITY_DENIED",
      capability: "execute",
      userMessage: "This page does not allow AI agents to execute on this page.",
    });

    // Update page policy to block the page entirely
    aiOS.setPagePolicy({ allowed: false, userMessage: "Do not touch!" });

    expect(bridge.getPolicy().allowed).toBe(false);
    expect(bridge.checkPageAccess("click")).toEqual({
      ok: false,
      error: "PAGE_BLOCKED",
      userMessage: "Do not touch!",
    });

    // Update policy to allow page and execute/read, but restrict write
    aiOS.setPagePolicy({
      allowed: true,
      capabilities: {
        read: true,
        execute: true,
        write: false,
        summarize: true,
      },
    });

    expect(bridge.checkPageAccess("click")).toEqual({ ok: true }); // click requires 'execute'
    expect(bridge.checkPageAccess("type")).toEqual({
      ok: false,
      error: "PAGE_CAPABILITY_DENIED",
      capability: "write",
      userMessage: "This page does not allow AI agents to write on this page.",
    });
  });

  it("should synchronize marked components and filter hidden ones", () => {
    aiOS.init({ appId: "com.test.app", requireConsent: true });
    const bridge = (window as any).aiOSSdkBridge;

    // Mark a visible interactive component
    aiOS.markComponent("submit-btn", {
      kind: "button",
      label: "Submit Form",
      selector: "#btn-submit",
      capabilities: ["clickable"],
      visible: true,
    });

    // Mark a hidden component (metadata/invisible context)
    aiOS.markComponent("secret-token", {
      kind: "custom",
      capabilities: ["hidden"],
    });

    const bridgeComponents = bridge.getState().components;
    expect(bridgeComponents["submit-btn"]).toBeDefined();
    expect(bridgeComponents["secret-token"]).toBeDefined();

    // Map components to elements list for the agent
    const elements = bridge.componentsToElements(bridgeComponents);

    // Hidden component should be filtered out
    expect(elements).toHaveLength(1);
    expect(elements[0]).toEqual({
      tag: "button",
      selector: "#btn-submit",
      text: "Submit Form",
      role: "button",
      type: null,
      href: null,
      isVisible: true,
      rect: null,
      aiosId: "submit-btn",
      capabilities: "clickable",
    });
  });

  it("should process and export structured page data upon approval", async () => {
    aiOS.init({ appId: "com.test.app", requireConsent: false });
    const bridge = (window as any).aiOSSdkBridge;

    // Export custom data options
    aiOS.exportPageData({
      schema: "test.invoice.v1",
      data: { invoiceId: "INV-1002", total: 450.0 },
    });

    // Bypass/mock consent modal using remembered consent
    localStorage.setItem(`aios:consent:${window.location.origin}`, "1");

    const approved = await aiOS.publish();
    expect(approved).toBe(true);

    // The bridge script should capture the approved export
    const exported = bridge.getStructuredExport();
    expect(exported).not.toBeNull();
    expect(exported.appId).toBe("com.test.app");
    expect(exported.data.schema).toBe("test.invoice.v1");
    expect(exported.data.invoiceId).toBe("INV-1002");

    // Build structured response (without custom toon encoder)
    const response = bridge.buildStructuredResponse(exported);
    expect(response.success).toBe(true);
    expect(response.data.dataSource).toBe("sdk");
    expect(response.data.structuredPageJson).toBe(JSON.stringify(exported));
    expect(response.data.text).toBe(JSON.stringify(exported));

    // Test with a mock custom toon encoder
    (window as any).aiOSToon = {
      encodeStructuredPage: (data: any) => `encoded-toon-for-${data.data.invoiceId}`,
    };

    const responseWithToon = bridge.buildStructuredResponse(exported);
    expect(responseWithToon.data.text).toBe("encoded-toon-for-INV-1002");
    expect(responseWithToon.data.structuredPageToon).toBe("encoded-toon-for-INV-1002");
  });

  it("should handle extension activity signaling and sessions", () => {
    aiOS.init({ appId: "com.test.app", requireConsent: true });
    const bridge = (window as any).aiOSSdkBridge;

    // Send status update from bridge
    bridge.emitExtensionStatus();

    // Verify SDK captures extension presence
    const status = aiOS.getExtensionStatus();
    expect(status.extensionPresent).toBe(true);
    expect(status.sdkConnected).toBe(true);

    // Notify agent activity through the bridge
    bridge.notifyAgentActivity("click", { success: true });

    // The session should be active and SDK status should be updated
    const statusAfterActivity = aiOS.getExtensionStatus();
    expect(statusAfterActivity.agentSessionActive).toBe(true);
    expect(statusAfterActivity.sessionId).toMatch(/^sess_/);
    expect(statusAfterActivity.lastAgentActivityAt).toBeGreaterThan(0);
  });
});
