import { useProjectStore } from "../stores/project-store";
import { useThemeStore } from "../stores/theme-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import type {
  SapieLabInboundMessage,
  SapieLabMediaAsset,
  SapieLabOutboundMessage,
} from "./types";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://sapielab.com",
  "https://www.sapielab.com",
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];

function getAllowedOrigins(): string[] {
  const extra = (import.meta.env.VITE_SAPIELAB_ORIGIN as string | undefined)
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return extra && extra.length > 0
    ? [...DEFAULT_ALLOWED_ORIGINS, ...extra]
    : DEFAULT_ALLOWED_ORIGINS;
}

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  return getAllowedOrigins().includes(origin);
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

async function importSingleAsset(asset: SapieLabMediaAsset): Promise<boolean> {
  if (asset.kind === "subtitle") {
    let srtText = asset.srtText;
    if (!srtText && asset.url) {
      const res = await fetch(asset.url);
      if (!res.ok) {
        throw new Error(`Failed to fetch subtitle (${res.status})`);
      }
      srtText = await res.text();
    }
    if (!srtText) return false;
    const file = new File([srtText], sanitizeFilename(asset.title, "srt"), {
      type: "text/plain;charset=utf-8",
    });
    const added = await importCaptionFiles([file]);
    return added > 0;
  }

  if (!asset.url) return false;

  const res = await fetch(asset.url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${asset.kind} (${res.status})`);
  }
  const blob = await res.blob();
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

  if (asset.autoAddToTimeline !== false) {
    const afterItems = useProjectStore.getState().project.mediaLibrary.items;
    const importedItem =
      afterItems.find((item) => !beforeIds.has(item.id)) ??
      afterItems[afterItems.length - 1];
    if (importedItem) {
      await useProjectStore.getState().placeMediaClip(importedItem.id, undefined, 0);
    }
  }

  return true;
}

export async function importSapieLabAssets(
  assets: readonly SapieLabMediaAsset[],
): Promise<{ importedCount: number; failedCount: number }> {
  let importedCount = 0;
  let failedCount = 0;

  for (const asset of assets) {
    try {
      const ok = await importSingleAsset(asset);
      if (ok) importedCount += 1;
      else failedCount += 1;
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

export function initSapieLabBridge(): void {
  if (typeof window === "undefined" || bridgeInitialized) return;
  bridgeInitialized = true;

  // Apply theme from query string if provided (?theme=dark|light)
  const params = new URLSearchParams(window.location.search);
  const queryTheme = params.get("theme");
  if (queryTheme === "dark" || queryTheme === "light") {
    useThemeStore.getState().setMode(queryTheme);
  }

  window.addEventListener("message", (event: MessageEvent<SapieLabInboundMessage>) => {
    if (!isAllowedOrigin(event.origin)) return;
    const data = event.data;
    if (!data || typeof data !== "object" || typeof data.type !== "string") return;

    if (data.type === "sapielab:ping") {
      postToHost({ type: "sapielab:editor-ready" });
      return;
    }

    if (data.type === "sapielab:auth" && data.accessToken && data.apiBaseUrl) {
      useSapieLabAuthStore.getState().setAuth({
        accessToken: data.accessToken,
        apiBaseUrl: data.apiBaseUrl,
        appOrigin: data.appOrigin || event.origin,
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
      void importSapieLabAssets(data.assets).then((summary) => {
        postToHost({
          type: "sapielab:import-complete",
          importedCount: summary.importedCount,
          failedCount: summary.failedCount,
        });
      });
    }
  });

  // Notify opener/parent once the app has booted.
  window.setTimeout(() => {
    postToHost({ type: "sapielab:editor-ready" });
  }, 500);
}
