import { postToExtension } from "./bridge.js";
import type { ExtensionEventBus } from "./events.js";
import type {
  SandboxFunction,
  SandboxPermission,
  PermissionState,
  AgentFunctionRequestPayload,
  AgentFunctionResponsePayload,
} from "./types.js";

export class Sandbox {
  private appId: string = "";
  private functions = new Map<string, SandboxFunction>();
  private permissions = new Map<SandboxPermission, PermissionState>();
  private pendingPermissionRequests = new Map<
    string,
    { resolve: (granted: boolean) => void; permissions: SandboxPermission[] }
  >();
  private events: ExtensionEventBus;

  constructor(events: ExtensionEventBus) {
    this.events = events;

    // Listen for function call requests from the agent
    this.events.on("agent:function-request", async (event) => {
      const payload = event.payload as AgentFunctionRequestPayload;
      await this.handleFunctionRequest(payload);
    });
  }

  /**
   * Sets the appId after initialization.
   */
  setAppId(appId: string): void {
    this.appId = appId;
  }

  /**
   * Registers a function that the AIOS agent can execute.
   * @param name The name of the function
   * @param fn The function implementation
   * @param requiredPermissions List of permissions required to execute this function
   */
  registerFunction(
    name: string,
    fn: (...args: any[]) => Promise<any> | any,
    requiredPermissions: SandboxPermission[] = [],
    onDenied?: (...args: any[]) => Promise<any> | any
  ): void {
    this.functions.set(name, { name, fn, requiredPermissions, onDenied });
  }

  /**
   * Removes a registered function.
   */
  unregisterFunction(name: string): void {
    this.functions.delete(name);
  }

  /**
   * Checks the current state of a permission.
   */
  getPermissionState(permission: SandboxPermission): PermissionState {
    return this.permissions.get(permission) ?? "prompt";
  }

  /**
   * Sets the state of a permission.
   */
  setPermissionState(permission: SandboxPermission, state: PermissionState): void {
    this.permissions.set(permission, state);
  }

  /**
   * Resolves a pending permission request.
   */
  resolvePermission(requestId: string, granted: boolean): void {
    const pending = this.pendingPermissionRequests.get(requestId);
    if (pending) {
      pending.resolve(granted);
      this.pendingPermissionRequests.delete(requestId);
      
      // Update local permission registry if granted
      if (granted) {
          pending.permissions.forEach(p => this.setPermissionState(p, "granted"));
      } else {
          pending.permissions.forEach(p => this.setPermissionState(p, "denied"));
      }

      // We emit this via standard bridge so extension knows, but wait, 
      // handleFunctionRequest is awaiting the prompt, so it will continue and re-check permissions.
    }
  }

  private async handleFunctionRequest(payload: AgentFunctionRequestPayload): Promise<void> {
    const { requestId, functionName, args } = payload;
    
    const func = this.functions.get(functionName);
    if (!func) {
      this.sendFunctionResponse({
        requestId,
        success: false,
        error: `Function '${functionName}' is not registered.`,
      });
      return;
    }

    // Check permissions
    const missingPermissions = func.requiredPermissions.filter(
      (p) => this.getPermissionState(p) !== "granted"
    );

    if (missingPermissions.length > 0) {
      // Check if any are explicitly denied
      const hasDenied = missingPermissions.some(
        (p) => this.getPermissionState(p) === "denied"
      );

      if (hasDenied) {
        if (func.onDenied) {
          try {
            const fallbackResult = await func.onDenied(...args);
            this.sendFunctionResponse({
              requestId,
              success: true,
              result: fallbackResult,
            });
          } catch (error: any) {
            this.sendFunctionResponse({
              requestId,
              success: false,
              error: `Fallback failed: ${error?.message ?? String(error)}`,
            });
          }
          return;
        }

        this.sendFunctionResponse({
          requestId,
          success: false,
          error: `Execution denied due to insufficient permissions: ${missingPermissions.join(", ")}`,
        });
        return;
      }

      // Need to prompt the user
      await this.promptForPermissions(requestId, missingPermissions);
      
      // Re-evaluate permissions after prompt
      const stillMissing = func.requiredPermissions.filter(
        (p) => this.getPermissionState(p) !== "granted"
      );
      if (stillMissing.length > 0) {
          if (func.onDenied) {
            try {
              const fallbackResult = await func.onDenied(...args);
              this.sendFunctionResponse({
                requestId,
                success: true,
                result: fallbackResult,
              });
            } catch (error: any) {
              this.sendFunctionResponse({
                requestId,
                success: false,
                error: `Fallback failed: ${error?.message ?? String(error)}`,
              });
            }
            return;
          }

          this.sendFunctionResponse({
            requestId,
            success: false,
            error: `Execution denied by user. Missing permissions: ${stillMissing.join(", ")}`,
          });
          return;
      }
    }

    // Execute the function
    try {
      const result = await func.fn(...args);
      this.sendFunctionResponse({
        requestId,
        success: true,
        result,
      });
    } catch (error: any) {
      this.sendFunctionResponse({
        requestId,
        success: false,
        error: error?.message ?? String(error),
      });
    }
  }

  private promptForPermissions(requestId: string, permissions: SandboxPermission[]): Promise<void> {
    return new Promise((resolve) => {
      this.pendingPermissionRequests.set(requestId, {
        resolve: () => resolve(),
        permissions,
      });

      // Emit custom event so the web app can show UI to approve/deny
      // We simulate this by creating an event that events.ts can emit
      const eventPayload = { requestId, permissions };
      
      if (typeof document !== "undefined") {
          const customEvent = new CustomEvent("aios:extension", {
            detail: {
                source: "aios-extension",
                type: "aios-extension:permission-request",
                version: "1",
                timestamp: Date.now(),
                payload: eventPayload
            }
          });
          document.dispatchEvent(customEvent);
      }
    });
  }

  private sendFunctionResponse(response: AgentFunctionResponsePayload): void {
    postToExtension(this.appId, "aios-sdk:function-call-response", response);
  }
}
