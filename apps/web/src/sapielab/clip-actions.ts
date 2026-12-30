import { useProjectStore } from "../stores/project-store";
import { useEditorWorkspaceStore } from "../stores/editor-workspace-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  fetchSapieLabTaskSrt,
  pollSapieLabTask,
  submitSapieLabIsolation,
  submitSapieLabStt,
} from "./api";
import { extractTimelineClipAsWav } from "./clip-audio";

function requireConnected(): boolean {
  const { accessToken, canUseAiGeneration } = useSapieLabAuthStore.getState();
  if (!accessToken) {
    toast.warning(
      "Connect SapieLab first",
      "Sign in to SapieLab to use AI audio actions on timeline clips.",
    );
    openSapieLabLibrary();
    return false;
  }
  if (!canUseAiGeneration) {
    toast.warning(
      "Plan or credits required",
      "Check your SapieLab credits or plan to run this AI action.",
    );
    return false;
  }
  return true;
}

export function openSapieLabLibrary(): void {
  const workspace = useEditorWorkspaceStore.getState();
  workspace.setSection("audio");
  workspace.setAudioSource("sapielab");
}

export async function runClipVoiceIsolation(clipId: string): Promise<void> {
  if (!requireConnected()) return;

  toast.info("SapieLab Voice Isolation", "Extracting clip audio and uploading…");
  try {
    const extracted = await extractTimelineClipAsWav(clipId);
    const title = `${extracted.title} (Isolated)`;
    const created = await submitSapieLabIsolation({ file: extracted.file, title });
    const task = await pollSapieLabTask(created.id, undefined, undefined, 160);
    const result = (task.result ?? {}) as Record<string, unknown>;
    const audioUrl = typeof result.audioUrl === "string" ? result.audioUrl : null;
    if (!audioUrl) {
      throw new Error("Isolation completed without returning an audio URL.");
    }

    const blob = await fetchSapieLabAudioBlob(audioUrl);
    const safeName = title
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    const file = new File([blob], `${safeName || "isolated"}.mp3`, {
      type: blob.type || "audio/mpeg",
    });

    const beforeIds = new Set(
      useProjectStore.getState().project.mediaLibrary.items.map((item) => item.id),
    );
    const importResult = await useProjectStore.getState().importMedia(file);
    if (!importResult.success) {
      throw new Error(importResult.error?.message || "Failed to import isolated audio.");
    }

    const importedItem = useProjectStore
      .getState()
      .project.mediaLibrary.items.find((item) => !beforeIds.has(item.id));
    if (importedItem) {
      await useProjectStore
        .getState()
        .placeMediaClip(importedItem.id, undefined, Math.max(0, extracted.startTime));
    }

    void useSapieLabAuthStore.getState().refreshBilling({ allowRefresh: true });
    toast.success("Voice isolated", `Added "${title}" aligned on the timeline.`);
  } catch (error) {
    toast.error(
      "Voice isolation failed",
      error instanceof Error ? error.message : "Could not isolate voice from this clip.",
    );
  }
}

export async function runClipAutoCaption(
  clipId: string,
  languageCode: "auto" | "bn" | "en" = "auto",
): Promise<void> {
  if (!requireConnected()) return;

  const langLabel =
    languageCode === "bn" ? "Bangla" : languageCode === "en" ? "English" : "auto-detect";
  toast.info("SapieLab Auto-Caption", `Transcribing clip (${langLabel})…`);
  try {
    const extracted = await extractTimelineClipAsWav(clipId);
    const title = `${extracted.title} (Captions)`;
    const created = await submitSapieLabStt({
      file: extracted.file,
      title,
      languageCode,
      tagAudioEvents: true,
    });
    const task = await pollSapieLabTask(created.id, undefined, undefined, 160);
    const srtText = (await fetchSapieLabTaskSrt(task.id)).trim();
    if (!srtText) {
      throw new Error("Transcription returned empty captions.");
    }

    const safeName = title
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    const file = new File([srtText], `${safeName || "captions"}.srt`, {
      type: "text/plain;charset=utf-8",
    });
    const added = await importCaptionFiles([file]);
    if (added <= 0) {
      throw new Error("Captions could not be added to the timeline.");
    }

    void useSapieLabAuthStore.getState().refreshBilling({ allowRefresh: true });
    toast.success("Captions added", `Imported ${added} caption cues from SapieLab.`);
  } catch (error) {
    toast.error(
      "Auto-caption failed",
      error instanceof Error ? error.message : "Could not transcribe this clip.",
    );
  }
}
