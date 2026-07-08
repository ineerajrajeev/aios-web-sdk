# Source Code Directory (`src`)

This directory contains the core implementation of the aiOS Web SDK. Below is an in-depth breakdown of each file and folder and their specific responsibilities.

## Folders

### `__tests__/`
Contains the unit testing suite for the SDK modules. Test files typically mirror the names of the source files they test. These tests ensure the reliability of individual components like the event bus, consent UI logic, and default merging rules.

## Core Files

### `bridge.ts`
Handles the low-level communication bridge between the web page context and the native aiOS system (usually a browser extension).
* **Responsibilities:**
  * Uses `window.postMessage` to transmit typed payloads (`BridgeMessage`) safely to the extension.
  * Provides `syncWindowGlobals` to reflect the current SDK state (like components, policies, and configuration) directly onto the global `window` object for the extension to scrape or observe (`window.__aiOS_sdk__`, `window.__aiOS_policy__`, etc.).
  * Contains `injectPolicyMetaTag` which dynamically creates and updates a `<meta name="aios:policy">` tag in the document's head to communicate top-level agent restrictions.

### `client.ts`
The heart of the SDK. This file implements the `AIOSClient` class, which is exported as the main singleton API that developers interact with (`aiOS.init()`).
* **Responsibilities:**
  * Coordinates all configurations via methods like `setPagePolicy()`, `setPageContext()`, `defineZones()`, and `markComponent()`.
  * Instantiates the event bus and the sandbox system.
  * Manages the complex data export and consent flow:
    * Assembles `StructuredPagePayload` objects using registered zones, page data, and schemas.
    * Calls the consent UI (`requestConsent()`) to explicitly request user approval before sharing any sensitive page data.
    * Handles the "flush" of approved exports back to the aiOS extension and tracks state like `pendingExport` and `lastApprovedExport`.

### `consent.ts`
Responsible for the standalone, dependency-free UI that prompts users for data-sharing consent.
* **Responsibilities:**
  * Injects scoped, raw CSS into the document to ensure the consent modal (`showConsentModal`) works reliably in any environment without external stylesheets.
  * Dynamically constructs the HTML modal to clearly list out the data the aiOS agent wants to scrape (Page Title, Agent Intent, specific User Questions, and exact counts of sensitive fields/components).
  * Manages the user's interaction (Approve or Deny), including a "Remember this site" checkbox to avoid repeated prompts, returning the result as a Promise.

### `defaults.ts`
Holds all default constants and common utility functions used to process SDK state.
* **Responsibilities:**
  * Provides core policy fallbacks like `DEFAULT_PAGE_POLICY` (which allows reading/summarizing, but restricts writing and execution) and `DEFAULT_UNINTEGRATED_POLICY`.
  * Exposes utility helpers to merge user-provided partial policies/contexts with defaults (`mergePolicy`, `mergePageContext`).
  * Contains secure ID generation for consent tracking (`createApprovalId`).

### `events.ts`
Implements the `ExtensionEventBus`, handling the robust, real-time message stream incoming from the aiOS browser extension.
* **Responsibilities:**
  * Listens to both `window.addEventListener("message")` and `document.addEventListener("aios:extension")` to catch wire payloads.
  * Verifies, formats, and transforms internal wire messages (e.g., `aios-extension:agent-active`) into public, typed SDK events (`agent:active`, `agent:session-start`, etc.).
  * Maintains an internal `ExtensionStatus` state machine representing whether the aiOS extension is installed, if an agent session is active, and when it was last active.

### `index.ts`
The main entry point (barrel file) of the package.
* **Responsibilities:**
  * Bundles up and exports the `aiOS` singleton and its class.
  * Exports standard classes (`Sandbox`, `ExtensionEventBus`).
  * Forwards and exposes all necessary TypeScript types, interfaces, and enums so developers have strict typings when integrating the SDK.

### `sandbox.ts`
Implements a secure environment (`Sandbox`) where developers can expose internal functions for the aiOS agent to call natively.
* **Responsibilities:**
  * Allows registering custom callback functions (`registerFunction`) tagged with specific string-based permissions (e.g., `"network_request"`, `"dom_read"`).
  * Automatically intercepts `agent:function-request` events from the extension.
  * Evaluates if the agent has the necessary permissions. If it doesn't, the sandbox dispatches an event to trigger a UI prompt for user approval before invoking the protected function.
  * Finally resolves and returns the execution result or catches and forwards any errors back to the agent payload.

### `types.ts`
The central registry for all TypeScript types, interfaces, enums, and utility types used across the SDK.
* **Responsibilities:**
  * Enforces the shape of large nested objects like `ComponentDescriptor`, `PagePolicy`, and `StructuredPagePayload`.
  * Strongly types all valid event payloads and extension requests.
  * Declares global ambient types to augment the browser's `Window` object, ensuring TypeScript compiler support for the `__aiOS_*` globals injected by the bridge.
