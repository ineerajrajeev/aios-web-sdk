import type {
  PageCapabilities,
  PageContext,
  PagePolicy,
  SeekField,
} from "./types.js";

export const DEFAULT_PAGE_POLICY: PagePolicy = {
  allowed: true,
  capabilities: {
    read: true,
    write: false,
    execute: false,
    summarize: true,
  },
  exportMode: "structured-only",
};

export const DEFAULT_UNINTEGRATED_POLICY: PagePolicy = {
  allowed: true,
  capabilities: {
    read: true,
    write: true,
    execute: true,
    summarize: true,
  },
  exportMode: "dom-allowed",
};

export function createDefaultPageContext(title = "Page"): PageContext {
  return {
    pageType: "generic",
    title,
    description: "Web page integrated with aiOS.",
    agentIntent: "Assist the user using only exported structured data.",
    policy: DEFAULT_PAGE_POLICY,
  };
}

export function mergePolicy(base: PagePolicy, patch: Partial<PagePolicy>): PagePolicy {
  return {
    ...base,
    ...patch,
    capabilities: {
      ...base.capabilities,
      ...patch.capabilities,
    },
  };
}

export function mergePageContext(
  base: PageContext,
  patch: Partial<PageContext>,
): PageContext {
  return {
    ...base,
    ...patch,
    policy: patch.policy ? mergePolicy(base.policy, patch.policy) : base.policy,
    seekFromUser: patch.seekFromUser ?? base.seekFromUser,
  };
}

export function normalizeCapabilities(
  capabilities?: PageCapabilities,
): Required<PageCapabilities> {
  return {
    read: capabilities?.read ?? true,
    write: capabilities?.write ?? false,
    execute: capabilities?.execute ?? false,
    summarize: capabilities?.summarize ?? true,
  };
}

export function countSensitiveSeekFields(fields: SeekField[] = []): number {
  return fields.filter((f) => f.sensitive).length;
}

export function createApprovalId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `aios_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
