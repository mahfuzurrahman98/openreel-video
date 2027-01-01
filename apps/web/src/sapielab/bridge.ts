import { useProjectStore } from "../stores/project-store";
import { useThemeStore } from "../stores/theme-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import { fetchSapieLabAudioBlob, fetchSapieLabTaskSrt } from "./api";
import type {
  SapieLabInboundMessage,
  SapieLabMediaAsset,
  SapieLabOutboundMessage,
} from "./types";

const PROD_ALLOWED_ORIGINS = [
  "https://sapielab.com",
  "https://www.sapielab.com",
];
const DEV_ALLOWED_ORIGINS = [
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}

function getAllowedOrigins(): string[] {
  const defaults = import.meta.env.DEV
    ? [...PROD_ALLOWED_ORIGINS, ...DEV_ALLOWED_ORIGINS]
    : [...PROD_ALLOWED_ORIGINS];
  const extra = (import.meta.env.VITE_SAPIELAB_ORIGIN as string | undefined)
    ?.split(",")
    .map(normalizeOrigin)
    .filter((s): s is string => Boolean(s));
  return extra && extra.length > 0 ? Array.from(new Set([...defaults, ...extra])) : defaults;
}

function isAllowedOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return getAllowedOrigins().includes(normalized);
}

function isAllowedApiBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:") {
      const host = parsed.hostname.toLowerCase();
      if (host === "sapielab.com" || host.endsWith(".sapielab.com")) {
        return true;
      }
      const configured = (import.meta.env.VITE_SAPIELAB_API_URL as string | undefined)?.trim();
      if (configured) {
        try {
          return parsed.origin === new URL(configured).origin;
        } catch {
          return false;
        }
      }
      return false;
    }
    if (
      import.meta.env.DEV &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function sanitizeFilename(title: string, fallbackExt: string): string {
  const cleaned = title
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const base = cleaned || "sapielab-asset";
  return base.includes(".") ? base : `${base}.${fallbackExt}`;
}

function defaultExtensionForKind(kind: SapieLabMediaAsset["kind"], mimeType?: string): string {
  if (mimeType?.includes("wav")) return "wav";
  if (mimeType?.includes("ogg")) return "ogg";
  if (mimeType?.includes("webm")) return "webm";
  if (mimeType?.includes("png")) return "png";
  if (mimeType?.includes("jpeg") || mimeType?.includes("jpg")) return "jpg";
  if (mimeType?.includes("webp")) return "webp";
  switch (kind) {
    case "audio":
      return "mp3";
    case "subtitle":
      return "srt";
    case "image":
      return "png";
    case "video":
      return "mp4";
  }
}

async function importSingleAsset(
  asset: SapieLabMediaAsset,
  startTime: number,
): Promise<{ ok: boolean; duration?: number }> {
  if (asset.kind === "subtitle") {
    let srtText = asset.srtText?.trim();
    if (!srtText && asset.exportSrtTaskId) {
      srtText = (await fetchSapieLabTaskSrt(asset.exportSrtTaskId)).trim();
    }
    if (!srtText && asset.url) {
      const res = await fetch(asset.url);
      if (!res.ok) {
        throw new Error(`Failed to fetch subtitle (${res.status})`);
      }
      srtText = (await res.text()).trim();
    }
    if (!srtText) {
      throw new Error(`Subtitle "${asset.title}" is empty`);
    }
    const file = new File([srtText], sanitizeFilename(asset.title, "srt"), {
      type: "text/plain;charset=utf-8",
    });
    const added = await importCaptionFiles([file]);
    return { ok: added > 0 };
  }

  if (!asset.url) return { ok: false };

  const blob = await fetchSapieLabAudioBlob(asset.url, {
    authRequired: asset.authRequired,
  });
  const mimeType = asset.mimeType || blob.type || undefined;
  const ext = defaultExtensionForKind(asset.kind, mimeType);
  const file = new File([blob], sanitizeFilename(asset.title, ext), {
    type: mimeType || blob.type,
  });

  const store = useProjectStore.getState();
  const beforeIds = new Set(store.project.mediaLibrary.items.map((item) => item.id));
  const result = await store.importMedia(file);
  if (!result.success) {
    throw new Error(result.error?.message || `Failed to import ${asset.title}`);
  }

  let duration: number | undefined;
  const afterItems = useProjectStore.getState().project.mediaLibrary.items;
  const importedItem = afterItems.find((item) => !beforeIds.has(item.id));
  if (importedItem) {
    if (typeof importedItem.metadata?.duration === "number" && importedItem.metadata.duration > 0) {
      duration = importedItem.metadata.duration;
    }
    if (asset.autoAddToTimeline !== false) {
      const placement = await useProjectStore
        .getState()
        .placeMediaClip(importedItem.id, undefined, Math.max(0, startTime));
      if (placement && "success" in placement && !placement.success) {
        throw new Error(`Imported "${asset.title}" to library, but could not place it on the timeline`);
      }
    }
  }

  return { ok: true, duration };
}

export async function importSapieLabAssets(
  assets: readonly SapieLabMediaAsset[],
): Promise<{ importedCount: number; failedCount: number }> {
  let importedCount = 0;
  let failedCount = 0;
  const hasSubtitle = assets.some((a) => a.kind === "subtitle");
  // When subtitles accompany audio, align both at 0s so SRT cue timestamps stay in sync.
  const baseStart = hasSubtitle
    ? 0
    : Math.max(0, useTimelineStore.getState().playheadPosition || 0);
  let nextMediaStart = baseStart;

  for (const asset of assets) {
    try {
      const targetStart = asset.kind === "subtitle" ? baseStart : nextMediaStart;
      const outcome = await importSingleAsset(asset, targetStart);
      if (outcome.ok) {
        importedCount += 1;
        if (asset.kind !== "subtitle" && asset.autoAddToTimeline !== false && outcome.duration) {
          nextMediaStart += outcome.duration;
        }
      } else {
        failedCount += 1;
      }
    } catch (error) {
      failedCount += 1;
      console.error("[sapielab-bridge] failed to import asset:", asset.title, error);
      toast.error(
        `Could not import "${asset.title}"`,
        error instanceof Error ? error.message : "Network or CORS error",
      );
    }
  }

  if (importedCount > 0) {
    toast.success(
      `Imported ${importedCount} SapieLab ${importedCount === 1 ? "asset" : "assets"}`,
      "Ready on your timeline.",
    );
  }

  return { importedCount, failedCount };
}

function postToHost(message: SapieLabOutboundMessage): void {
  if (typeof window === "undefined") return;
  const origins = getAllowedOrigins();
  const targets = [window.opener, window.parent !== window ? window.parent : null].filter(
    (t): t is Window => Boolean(t),
  );
  for (const target of targets) {
    for (const origin of origins) {
      try {
        target.postMessage(message, origin);
      } catch {
        // Ignore cross-origin target mismatch.
      }
    }
  }
}

let bridgeInitialized = false;
let pendingHandoffAssets: SapieLabMediaAsset[] = [];
let isFlushingHandoffQueue = false;
let queueUnsubscribe: (() => void) | null = null;
let queuePollTimer: number | null = null;

function isEditorReadyForImport(): boolean {
  const hash = window.location.hash;
  if (hash === "#/welcome" || hash.startsWith("#/welcome?")) {
    return false;
  }
  const project = useProjectStore.getState().project;
  return Boolean(project?.id && project?.timeline && project?.mediaLibrary);
}

function stopQueueWatchers(): void {
  if (queueUnsubscribe) {
    queueUnsubscribe();
    queueUnsubscribe = null;
  }
  if (queuePollTimer !== null) {
    window.clearInterval(queuePollTimer);
    queuePollTimer = null;
  }
}

async function flushPendingHandoffQueue(): Promise<void> {
  if (isFlushingHandoffQueue || pendingHandoffAssets.length === 0) {
    return;
  }
  if (!isEditorReadyForImport()) {
    return;
  }

  isFlushingHandoffQueue = true;
  stopQueueWatchers();

  // Brief settle tick once the editor project is confirmed mounted so timeline/audio listeners attach.
  await new Promise<void>((resolve) => window.setTimeout(resolve, 250));

  try {
    while (pendingHandoffAssets.length > 0) {
      const batch = pendingHandoffAssets;
      pendingHandoffAssets = [];
      const summary = await importSapieLabAssets(batch);
      postToHost({
        type: "sapielab:import-complete",
        importedCount: summary.importedCount,
        failedCount: summary.failedCount,
      });
    }
  } finally {
    isFlushingHandoffQueue = false;
  }
}

export function enqueueSapieLabAssets(assets: readonly SapieLabMediaAsset[]): void {
  if (assets.length === 0) return;
  pendingHandoffAssets = [...pendingHandoffAssets, ...assets];

  if (isEditorReadyForImport()) {
    void flushPendingHandoffQueue();
    return;
  }

  if (!queueUnsubscribe) {
    queueUnsubscribe = useProjectStore.subscribe(() => {
      if (isEditorReadyForImport()) {
        void flushPendingHandoffQueue();
      }
    });
  }

  if (queuePollTimer === null) {
    const startedAt = Date.now();
    queuePollTimer = window.setInterval(() => {
      if (isEditorReadyForImport()) {
        void flushPendingHandoffQueue();
        return;
      }
      if (Date.now() - startedAt > 15_000) {
        stopQueueWatchers();
        if (pendingHandoffAssets.length > 0) {
          toast.warning(
            "Waiting for a project to open",
            "Open or create a project to import your SapieLab assets.",
          );
        }
      }
    }, 200);
  }
}

interface SapieLabHashHandoff {
  appOrigin?: string;
  apiBaseUrl?: string;
  accessToken?: string;
  user?: {
    id?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
  } | null;
  theme?: "light" | "dark";
  route?: string;
  assets?: SapieLabMediaAsset[];
}

function decodeBase64Url(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const base64 = mod === 0 ? padded : `${padded}${"=".repeat(4 - mod)}`;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function consumeHashHandoff(): SapieLabHashHandoff | null {
  const hash = window.location.hash;
  if (!hash || !hash.startsWith("#sl=")) {
    return null;
  }
  const encoded = hash.slice(4);
  let payload: SapieLabHashHandoff | null = null;
  try {
    const parsed = JSON.parse(decodeBase64Url(encoded)) as SapieLabHashHandoff;
    if (parsed && typeof parsed === "object") {
      payload = parsed;
    }
  } catch (err) {
    console.error("[sapielab-bridge] failed to decode handoff hash:", err);
  }

  // Immediately scrub token/payload from the address bar before React mounts.
  const hasAssets = Array.isArray(payload?.assets) && payload.assets.length > 0;
  const targetRoute =
    typeof payload?.route === "string" && payload.route.startsWith("#/")
      ? payload.route
      : hasAssets
        ? "#/editor"
        : "";
  const cleanUrl = `${window.location.pathname}${window.location.search}${targetRoute}`;
  try {
    window.history.replaceState(null, "", cleanUrl);
  } catch {
    // ignore history errors
  }

  return payload;
}

export function initSapieLabBridge(): void {
  if (typeof window === "undefined" || bridgeInitialized) return;
  bridgeInitialized = true;

  // Apply theme from query string if provided (?theme=dark|light)
  const params = new URLSearchParams(window.location.search);
  const queryTheme = params.get("theme");
  if (queryTheme === "dark" || queryTheme === "light") {
    useThemeStore.getState().setMode(queryTheme);
  }

  // Read COOP-safe URL fragment handoff (`#sl=...`) immediately on boot.
  const handoff = consumeHashHandoff();
  let receivedHandoffAuth = false;
  if (handoff) {
    if (handoff.theme === "dark" || handoff.theme === "light") {
      useThemeStore.getState().setMode(handoff.theme);
    }
    if (handoff.apiBaseUrl && isAllowedApiBaseUrl(handoff.apiBaseUrl)) {
      const safeAppOrigin =
        handoff.appOrigin && isAllowedOrigin(handoff.appOrigin)
          ? normalizeOrigin(handoff.appOrigin) || ""
          : "";
      if (handoff.accessToken) {
        useSapieLabAuthStore.getState().setAuth({
          accessToken: handoff.accessToken,
          apiBaseUrl: handoff.apiBaseUrl,
          appOrigin: safeAppOrigin,
          ...(handoff.user ? { user: handoff.user } : {}),
        });
        receivedHandoffAuth = true;
      } else {
        useSapieLabAuthStore.getState().setEndpoints({
          apiBaseUrl: handoff.apiBaseUrl,
          appOrigin: safeAppOrigin || undefined,
        });
      }
    }
    if (Array.isArray(handoff.assets) && handoff.assets.length > 0) {
      enqueueSapieLabAssets(handoff.assets);
    }
  }

  // Silent SSO: if SapieCut was opened directly (or reloaded without a valid token),
  // automatically restore the user's SapieLab session from the shared HttpOnly refresh cookie.
  if (!receivedHandoffAuth) {
    const authState = useSapieLabAuthStore.getState();
    if (authState.accessToken) {
      void authState.refreshBilling({ allowRefresh: true });
    } else {
      void authState.refreshSession();
    }
  }

  // Keep session & credits in lockstep when switching back from SapieLab:
  // auto-connects when signed out, and refreshes credits (renewing only on 401) when signed in.
  let lastFocusSyncAt = 0;
  const maybeSyncSessionOnFocus = () => {
    if (document.visibilityState === "hidden") return;
    const now = Date.now();
    const state = useSapieLabAuthStore.getState();
    const minIntervalMs = state.accessToken ? 15_000 : 10_000;
    if (now - lastFocusSyncAt < minIntervalMs) return;
    if (state.isRestoringSession) return;
    lastFocusSyncAt = now;
    if (state.accessToken) {
      void state.refreshBilling({ allowRefresh: true });
    } else {
      void state.refreshSession();
    }
  };
  window.addEventListener("focus", maybeSyncSessionOnFocus);
  document.addEventListener("visibilitychange", maybeSyncSessionOnFocus);

  const applyPopupHandoff = (rawPayload: unknown) => {
    if (!rawPayload || typeof rawPayload !== "object") return;
    const payload = rawPayload as SapieLabHashHandoff;
    if (!payload.accessToken || !payload.apiBaseUrl) return;
    if (!isAllowedApiBaseUrl(payload.apiBaseUrl)) return;
    const safeAppOrigin =
      payload.appOrigin && isAllowedOrigin(payload.appOrigin)
        ? normalizeOrigin(payload.appOrigin) || ""
        : "";
    useSapieLabAuthStore.getState().setAuth({
      accessToken: payload.accessToken,
      apiBaseUrl: payload.apiBaseUrl,
      appOrigin: safeAppOrigin,
      ...(payload.user ? { user: payload.user } : {}),
    });
  };

  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("sapielab-auth-channel");
    channel.addEventListener("message", (ev: MessageEvent) => {
      const msg = ev.data as { type?: string; payload?: unknown } | null;
      if (msg?.type === "sapielab:popup-auth") {
        applyPopupHandoff(msg.payload);
      }
    });
  }

  window.addEventListener("storage", (ev: StorageEvent) => {
    if (ev.key !== "sapielab-popup-auth-handoff" || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as { payload?: unknown };
      applyPopupHandoff(parsed?.payload);
    } catch {
      // ignore malformed storage payload
    }
  });

  window.addEventListener("message", (event: MessageEvent<SapieLabInboundMessage>) => {
    if (!isAllowedOrigin(event.origin)) return;
    if (event.source && event.source !== window.opener && event.source !== window.parent) {
      return;
    }
    const data = event.data;
    if (!data || typeof data !== "object" || typeof data.type !== "string") return;

    if (data.type === "sapielab:ping") {
      postToHost({ type: "sapielab:editor-ready" });
      return;
    }

    if (data.type === "sapielab:auth" && data.accessToken && data.apiBaseUrl) {
      if (!isAllowedApiBaseUrl(data.apiBaseUrl)) {
        console.warn("[sapielab-bridge] rejected untrusted apiBaseUrl");
        return;
      }
      const safeAppOrigin =
        data.appOrigin && isAllowedOrigin(data.appOrigin)
          ? normalizeOrigin(data.appOrigin) || event.origin
          : event.origin;
      useSapieLabAuthStore.getState().setAuth({
        accessToken: data.accessToken,
        apiBaseUrl: data.apiBaseUrl,
        appOrigin: safeAppOrigin,
        ...(data.user ? { user: data.user } : {}),
      });
      return;
    }

    if (data.type === "sapielab:set-theme") {
      if (data.theme === "dark" || data.theme === "light") {
        useThemeStore.getState().setMode(data.theme);
      }
      return;
    }

    if (data.type === "sapielab:import-assets" && Array.isArray(data.assets)) {
      enqueueSapieLabAssets(data.assets);
    }
  });

  // Notify opener/parent once the app has booted.
  window.setTimeout(() => {
    postToHost({ type: "sapielab:editor-ready" });
  }, 500);
}
