import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Sandbox } from "../sandbox.js";
import { ExtensionEventBus } from "../events.js";
import type { AgentPermissionRequestPayload } from "../types.js";

describe("Sandbox middleware", () => {
  let events: ExtensionEventBus;
  let sandbox: Sandbox;
  let mockPostToExtension: any;

  beforeEach(async () => {
    // Reset DOM environment
    document.body.innerHTML = "";
    
    // Create new event bus and sandbox
    events = new ExtensionEventBus();
    events.startListening();
    sandbox = new Sandbox(events);
    sandbox.setAppId("test.app");

    // Mock bridge postToExtension to capture responses
    mockPostToExtension = vi.fn();
    
    // We have to mock the actual postToExtension used inside sandbox.ts.
    // Instead of mocking the module (which can be tricky with ES modules in vitest if not configured),
    // we can observe the window.postMessage since bridge.ts uses it.
    vi.spyOn(window, "postMessage").mockImplementation((message: any) => {
      mockPostToExtension(message);
    });
  });

  afterEach(() => {
    events.stopListening();
    vi.restoreAllMocks();
  });

  function simulateAgentFunctionCall(requestId: string, functionName: string, args: any[]) {
    // Manually trigger the event on the document (simulating events.ts ingestion)
    const event = new CustomEvent("aios:extension", {
      detail: {
        source: "aios-extension",
        type: "aios-extension:function-call-request",
        version: "1",
        timestamp: Date.now(),
        payload: {
          requestId,
          functionName,
          args,
        },
      },
    });
    document.dispatchEvent(event);
  }

  function getBridgeResponse() {
    // Get the last call to postMessage
    const calls = (window.postMessage as any).mock.calls;
    if (calls.length === 0) return null;
    return calls[calls.length - 1][0]; // The message object
  }

  it("should return an error when calling an unregistered function", async () => {
    simulateAgentFunctionCall("req-1", "unknownFunc", []);

    // Wait for event loop to process async handler
    await new Promise((resolve) => setTimeout(resolve, 10));

    const response = getBridgeResponse();
    expect(response).not.toBeNull();
    expect(response.type).toBe("aios-sdk:function-call-response");
    expect(response.payload.success).toBe(false);
    expect(response.payload.error).toContain("is not registered");
  });

  it("should prompt for permissions if they are not granted", async () => {
    const myFunc = vi.fn().mockResolvedValue("Success");
    sandbox.registerFunction("secureAction", myFunc, ["dom_read"]);

    let permissionRequested = false;
    events.on("agent:permission-request", (evt) => {
      const payload = evt.payload as AgentPermissionRequestPayload;
      permissionRequested = true;
      expect(payload.permissions).toContain("dom_read");
    });

    simulateAgentFunctionCall("req-2", "secureAction", []);
    await new Promise((resolve) => setTimeout(resolve, 10));
    
    expect(permissionRequested).toBe(true);
    expect(myFunc).not.toHaveBeenCalled();
  });

  it("should execute function and return result if permission is granted", async () => {
    const myFunc = vi.fn().mockResolvedValue("Success");
    sandbox.registerFunction("secureAction", myFunc, ["dom_read"]);

    // Simulate the web app listening and granting permission
    events.on("agent:permission-request", (evt) => {
      const payload = evt.payload as AgentPermissionRequestPayload;
      sandbox.resolvePermission(payload.requestId, true);
    });

    simulateAgentFunctionCall("req-4", "secureAction", []);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(myFunc).toHaveBeenCalled();
    const response = getBridgeResponse();
    expect(response.type).toBe("aios-sdk:function-call-response");
    expect(response.payload.success).toBe(true);
    expect(response.payload.result).toBe("Success");
  });

  it("should abort execution if permission is denied", async () => {
    const myFunc = vi.fn().mockResolvedValue("Success");
    sandbox.registerFunction("secureAction", myFunc, ["dom_read"]);

    // Simulate the web app denying permission
    events.on("agent:permission-request", (evt) => {
      const payload = evt.payload as AgentPermissionRequestPayload;
      sandbox.resolvePermission(payload.requestId, false);
    });

    simulateAgentFunctionCall("req-5", "secureAction", []);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(myFunc).not.toHaveBeenCalled();
    
    // When denied, sandbox replies with a failure response (twice actually, one on resolve, one in handle)
    // The handleFunctionRequest returns execution denied.
    const response = getBridgeResponse();
    expect(response.type).toBe("aios-sdk:function-call-response");
    expect(response.payload.success).toBe(false);
    expect(response.payload.error).toContain("denied");
  });
});
