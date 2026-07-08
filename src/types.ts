/** Protocol version shared with the Safari extension content script. */
export const PROTOCOL_VERSION = "1" as const;

export type PageCapability = "read" | "write" | "execute" | "summarize";

export type ComponentCapability =
  | "readable"
  | "summarizable"
  | "clickable"
  | "writable"
  | "selectable"
  | "scrollable"
  | "draggable"
  | "focusable"
  | "hidden";

export type PageType =
  | "job_application"
  | "checkout"
  | "account_settings"
  | "inbox"
  | "document"
  | "form"
  | "dashboard"
  | "search_results"
  | "generic";

export type ExportMode = "structured-only" | "dom-allowed";

export type TrustTier = "verified-sdk" | "partial" | "unverified";

export type SeekInputType = "text" | "boolean" | "date" | "file" | "choice" | "number";

export interface PageCapabilities {
  read?: boolean;
  write?: boolean;
  execute?: boolean;
  summarize?: boolean;
}

export interface PagePolicy {
  /** When false the extension must block all agent access on this page. */
  allowed: boolean;
  reason?: string;
  userMessage?: string;
  capabilities?: PageCapabilities;
  exportMode?: ExportMode;
}

export interface SeekField {
  /** Stable identifier, e.g. "work_authorization". */
  id: string;
  /** Short label shown in consent UI and agent prompts. */
  label: string;
  /** Why the agent needs this from the user. */
  description: string;
  inputType: SeekInputType;
  required?: boolean;
  choices?: string[];
  sensitive?: boolean;
  /** Optional link to a writable component id on the page. */
  mapsToComponentId?: string;
}

export interface PageContext {
  pageType: PageType;
  title: string;
  description: string;
  /** High-level instruction for the agent, e.g. how to help on a job application. */
  agentIntent: string;
  /** Fields the agent should seek from the user via askUser, not scrape. */
  seekFromUser?: SeekField[];
  policy: PagePolicy;
}

export type ComponentKind =
  | "button"
  | "textfield"
  | "textarea"
  | "text"
  | "link"
  | "select"
  | "checkbox"
  | "radio"
  | "scrollable"
  | "draggable"
  | "file"
  | "custom";

export interface ComponentDescriptor {
  id: string;
  kind: ComponentKind;
  label?: string;
  /** What this control does — reduces agent mistakes. */
  description?: string;
  capabilities: ComponentCapability[];
  value?: string | number | boolean | Record<string, unknown> | null;
  placeholder?: string;
  required?: boolean;
  sensitive?: boolean;
  selector?: string;
  visible?: boolean;
  inputType?: string;
  href?: string;
  trusted?: boolean;
  actionIntent?: "submit" | "cancel" | "navigate" | "download" | string;
  options?: Array<{ id: string; label: string; description?: string }>;
  childComponentIds?: string[];
  mapsToSeekField?: string;
  schema?: string;
}

export interface ContentZones {
  /** CSS selector for primary app content. */
  primary?: string;
  /** Selectors excluded from agent read/summarize/execute. */
  excluded?: string[];
}

export interface ConsentRecord {
  approvalId: string;
  approvedAt: number;
  approvedBy: "user";
  rememberSite?: boolean;
}

export interface ConsentPreview {
  title: string;
  message: string;
  pageType: PageType;
  pageTitle: string;
  agentIntent: string;
  seekFromUser: SeekField[];
  sensitiveFieldCount: number;
  componentCount: number;
  capabilities: PageCapabilities;
}

export interface ConsentRequestOptions {
  title?: string;
  message?: string;
  /** If true, user can opt to remember approval for this origin. */
  allowRememberSite?: boolean;
}

export interface StructuredPagePayload {
  version: typeof PROTOCOL_VERSION;
  appId: string;
  route: string;
  url: string;
  page: PageContext;
  data: Record<string, unknown>;
  components: ComponentDescriptor[];
  zones?: ContentZones;
  meta: {
    generatedAt: number;
    source: "sdk";
    trust: TrustTier;
    consent: ConsentRecord;
  };
}

export interface InitOptions {
  appId: string;
  /** Require user consent before any payload reaches the extension. Default: true. */
  requireConsent?: boolean;
  /** SDK protocol version sent during handshake. */
  version?: string;
  /** Optional base64 data URL to return when screenshot permission is denied. */
  fallbackScreenshot?: string;
}

export interface ExportOptions {
  schema?: string;
  data?: Record<string, unknown>;
  components?: ComponentDescriptor[];
  page?: Partial<PageContext>;
  zones?: ContentZones;
}

export interface MarkComponentInput extends Omit<ComponentDescriptor, "id"> {
  id?: string;
}

export type BridgeMessageType =
  | "aios-sdk:init"
  | "aios-sdk:policy"
  | "aios-sdk:context"
  | "aios-sdk:zones"
  | "aios-sdk:components"
  | "aios-sdk:export"
  | "aios-sdk:ping"
  | "aios-sdk:presence-query"
  | "aios-sdk:function-call-request"
  | "aios-sdk:function-call-response";

export type ExtensionEventType =
  | "extension:present"
  | "extension:status"
  | "agent:session-start"
  | "agent:active"
  | "agent:session-end"
  | "agent:data-access"
  | "agent:function-request"
  | "agent:permission-request"
  | "agent:permission-result";

export interface ExtensionPresentPayload {
  extensionVersion: string;
  contentScriptVersion: string;
}

export interface ExtensionStatusPayload {
  present: boolean;
  agentSessionActive: boolean;
  lastAgentActivityAt: number | null;
  sessionId: string | null;
  sdkConnected: boolean;
  appId: string | null;
}

export interface AgentSessionPayload {
  sessionId: string;
  route: string;
}

export interface AgentActivePayload {
  sessionId: string;
  action: string;
  capability: PageCapability | "navigate" | "unknown";
  route: string;
  appId: string | null;
  sdkIntegrated: boolean;
  success: boolean;
  blocked?: boolean;
  error?: string | null;
  timestamp: number;
}

export interface AgentDataAccessPayload {
  sessionId: string | null;
  route: string;
  appId: string | null;
  approvalId?: string;
  source: "user-consent" | "agent-read";
  action?: string;
}

export type SandboxPermission = "dom_read" | "clipboard_access" | "network_request" | "execute_custom_function" | string;
export type PermissionState = "granted" | "denied" | "prompt";

export interface SandboxFunction {
  name: string;
  fn: (...args: any[]) => Promise<any> | any;
  requiredPermissions: SandboxPermission[];
  onDenied?: (...args: any[]) => Promise<any> | any;
}

export interface AgentFunctionRequestPayload {
  requestId: string;
  functionName: string;
  args: any[];
}

export interface AgentFunctionResponsePayload {
  requestId: string;
  success: boolean;
  result?: any;
  error?: string;
}

export interface AgentPermissionRequestPayload {
  requestId: string;
  permissions: SandboxPermission[];
}

export interface AgentPermissionResultPayload {
  requestId: string;
  permissions: SandboxPermission[];
  granted: boolean;
}

export type ExtensionEventPayload =
  | ExtensionPresentPayload
  | ExtensionStatusPayload
  | AgentSessionPayload
  | AgentActivePayload
  | AgentDataAccessPayload
  | AgentFunctionRequestPayload
  | AgentPermissionRequestPayload
  | AgentPermissionResultPayload;

export interface ExtensionEvent<T extends ExtensionEventPayload = ExtensionEventPayload> {
  type: ExtensionEventType;
  timestamp: number;
  version: string;
  payload: T;
}

export type ExtensionEventHandler = (event: ExtensionEvent) => void;

export interface ExtensionStatus {
  extensionPresent: boolean;
  extensionVersion?: string;
  contentScriptVersion?: string;
  agentSessionActive: boolean;
  lastAgentActivityAt: number | null;
  sessionId: string | null;
  sdkConnected: boolean;
  appId: string | null;
}

export interface BridgeMessage<T = unknown> {
  source: "aios-sdk";
  type: BridgeMessageType;
  appId: string;
  version: string;
  timestamp: number;
  payload: T;
}

declare global {
  interface Window {
    __aiOS_sdk__?: {
      version: string;
      appId: string;
      connected: boolean;
      extensionPresent?: boolean;
      agentSessionActive?: boolean;
    };
    __aiOS_policy__?: PagePolicy;
    __aiOS_context__?: PageContext;
    __aiOS_zones__?: ContentZones;
    __aiOS_components__?: Record<string, ComponentDescriptor>;
    __aiOS_structured_data__?: StructuredPagePayload;
    __aiOS_pending_export__?: StructuredPagePayload;
  }
}
