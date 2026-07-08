import type { ConsentPreview, ConsentRequestOptions } from "./types.js";

const STYLE_ID = "aios-sdk-consent-styles";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .aios-consent-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      background: rgba(0, 0, 0, 0.55);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    }
    .aios-consent-card {
      width: min(520px, calc(100vw - 32px));
      background: #111118;
      color: #f5f5f7;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 16px;
      box-shadow: 0 24px 80px rgba(0,0,0,0.45);
      padding: 24px;
    }
    .aios-consent-title { font-size: 20px; font-weight: 700; margin: 0 0 8px; }
    .aios-consent-message { color: #a1a1aa; font-size: 14px; line-height: 1.5; margin: 0 0 16px; }
    .aios-consent-section { margin: 16px 0; }
    .aios-consent-section h4 {
      margin: 0 0 8px;
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #22d3ee;
    }
    .aios-consent-list { margin: 0; padding-left: 18px; color: #d4d4d8; font-size: 13px; }
    .aios-consent-meta { font-size: 12px; color: #71717a; margin-top: 12px; }
    .aios-consent-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px; }
    .aios-consent-btn {
      border: 0;
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 14px;
      cursor: pointer;
    }
    .aios-consent-btn-primary { background: #22d3ee; color: #041014; font-weight: 600; }
    .aios-consent-btn-secondary { background: rgba(255,255,255,0.08); color: #f5f5f7; }
    .aios-consent-remember { display: flex; gap: 8px; align-items: center; font-size: 12px; color: #a1a1aa; margin-top: 12px; }
  `;
  document.head.appendChild(style);
}

function renderSeekList(items: ConsentPreview["seekFromUser"]): string {
  if (!items.length) return "<p class=\"aios-consent-meta\">No additional user questions declared.</p>";
  return `<ul class="aios-consent-list">${items
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.label)}</strong>${item.sensitive ? " (sensitive)" : ""} — ${escapeHtml(item.description)}</li>`,
    )
    .join("")}</ul>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function showConsentModal(
  preview: ConsentPreview,
  options: ConsentRequestOptions = {},
): Promise<{ approved: boolean; rememberSite: boolean }> {
  if (typeof document === "undefined") {
    return Promise.resolve({ approved: false, rememberSite: false });
  }

  ensureStyles();

  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "aios-consent-overlay";
    overlay.innerHTML = `
      <div class="aios-consent-card" role="dialog" aria-modal="true" aria-labelledby="aios-consent-title">
        <h3 class="aios-consent-title" id="aios-consent-title">${escapeHtml(options.title ?? preview.title)}</h3>
        <p class="aios-consent-message">${escapeHtml(options.message ?? preview.message)}</p>
        <div class="aios-consent-section">
          <h4>Page</h4>
          <p class="aios-consent-meta">${escapeHtml(preview.pageTitle)} · ${escapeHtml(preview.pageType)}</p>
        </div>
        <div class="aios-consent-section">
          <h4>Agent intent</h4>
          <p class="aios-consent-meta">${escapeHtml(preview.agentIntent)}</p>
        </div>
        <div class="aios-consent-section">
          <h4>Information requested from you</h4>
          ${renderSeekList(preview.seekFromUser)}
        </div>
        <div class="aios-consent-section">
          <h4>Data to send</h4>
          <p class="aios-consent-meta">${preview.componentCount} component(s)${preview.sensitiveFieldCount ? ` · ${preview.sensitiveFieldCount} sensitive field(s)` : ""}</p>
        </div>
        ${
          options.allowRememberSite
            ? `<label class="aios-consent-remember"><input type="checkbox" id="aios-consent-remember" /> Always allow this site</label>`
            : ""
        }
        <div class="aios-consent-actions">
          <button type="button" class="aios-consent-btn aios-consent-btn-secondary" data-action="deny">Don't send</button>
          <button type="button" class="aios-consent-btn aios-consent-btn-primary" data-action="approve">Send to aiOS</button>
        </div>
      </div>
    `;

    const cleanup = (result: { approved: boolean; rememberSite: boolean }) => {
      overlay.remove();
      resolve(result);
    };

    overlay.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      const action = target.closest("[data-action]")?.getAttribute("data-action");
      if (!action) return;

      const remember = !!overlay.querySelector<HTMLInputElement>("#aios-consent-remember")?.checked;
      cleanup({ approved: action === "approve", rememberSite: remember });
    });

    document.body.appendChild(overlay);
  });
}
