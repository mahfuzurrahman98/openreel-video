import React, { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Input,
  Label as ShadcnLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openreel/ui";
import {
  AlertTriangle,
  Loader2,
  Plus,
  RefreshCw,
  Subtitles,
  Upload,
} from "@/icons/lucide-compat";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabTaskSrt,
  pollSapieLabTask,
  submitSapieLabStt,
} from "./api";
import {
  extractTimelineClipAsWav,
  listTimelineAudioClips,
  type TimelineAudioClipOption,
} from "./clip-audio";
import {
  SapieLabNotConnectedCard,
  SapieLabPanelHeader,
  SapieLabPlanWarning,
} from "./SapieLabConnectCard";

const STT_LANGUAGES = [
  { code: "auto", label: "Auto-detect (90+ languages)" },
  { code: "bn", label: "Bangla" },
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ur", label: "Urdu" },
  { code: "ar", label: "Arabic" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "pt", label: "Portuguese" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
] as const;

export const SapieLabSttPanel: React.FC = () => {
  const { accessToken, canUseAiGeneration, refreshBilling } = useSapieLabAuthStore();
  const isConnected = Boolean(accessToken);

  const [clips, setClips] = useState<TimelineAudioClipOption[]>([]);
  const [selectedClipId, setSelectedClipId] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [languageCode, setLanguageCode] = useState("auto");
  const [tagAudioEvents, setTagAudioEvents] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultSrt, setResultSrt] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState("Captions");
  const abortRef = useRef<AbortController | null>(null);

  const refreshClips = () => {
    const list = listTimelineAudioClips();
    setClips(list);
    if (list.length > 0 && !list.some((c) => c.clipId === selectedClipId)) {
      setSelectedClipId(list[0].clipId);
    }
  };

  useEffect(() => {
    refreshClips();
    if (isConnected) {
      void refreshBilling();
    }
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected]);

  const handleTranscribe = async () => {
    if (!isConnected || isProcessing) return;
    if (!uploadedFile && !selectedClipId) {
      setError("Select a timeline clip or upload an audio/video file.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsProcessing(true);
    setError(null);
    setResultSrt(null);

    try {
      let fileToUpload: File;
      let resolvedTitle = title.trim();

      if (uploadedFile) {
        fileToUpload = uploadedFile;
        if (!resolvedTitle) {
          resolvedTitle = uploadedFile.name.replace(/\.[^.]+$/, "") || "Cloud Captions";
        }
      } else {
        setStatusText("Extracting clip audio...");
        const extracted = await extractTimelineClipAsWav(selectedClipId);
        fileToUpload = extracted.file;
        if (!resolvedTitle) {
          resolvedTitle = extracted.title;
        }
      }

      setStatusText("Uploading to SapieLab STT...");
      const created = await submitSapieLabStt({
        file: fileToUpload,
        title: resolvedTitle,
        languageCode,
        tagAudioEvents,
      });

      setStatusText("Transcribing speech...");
      await pollSapieLabTask(
        created.id,
        (status) => setStatusText(`Status: ${status}...`),
        controller.signal,
      );

      setStatusText("Fetching SRT captions...");
      const srt = (await fetchSapieLabTaskSrt(created.id)).trim();
      if (!srt) {
        throw new Error("Transcription completed, but no SRT subtitles were returned.");
      }

      setResultSrt(srt);
      setResultTitle(resolvedTitle);
      void refreshBilling();
      toast.success("Captions ready", "Click Add Captions to drop them onto your timeline.");
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Cloud transcription failed";
      setError(msg);
      toast.error("STT failed", msg);
    } finally {
      setIsProcessing(false);
      setStatusText(null);
    }
  };

  const handleAddCaptions = async () => {
    if (!resultSrt) return;
    const safeName =
      resultTitle
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "sapielab-captions";
    const file = new File([resultSrt], `${safeName}.srt`, {
      type: "text/plain;charset=utf-8",
    });
    const added = await importCaptionFiles([file]);
    if (added > 0) {
      toast.success("Captions imported", `Added ${added} caption item${added === 1 ? "" : "s"}.`);
    } else {
      toast.error("Import failed", "Could not parse the returned SRT subtitles.");
    }
  };

  return (
    <div className="flex flex-col gap-3 w-full min-w-0 max-w-full">
      <SapieLabPanelHeader icon={Subtitles} title="Cloud Captions (STT)" />

      {!isConnected ? (
        <SapieLabNotConnectedCard description="Open SapieCut from SapieLab to transcribe timeline clips in 90+ languages (including Bangla) without downloading the 760 MB local Whisper model." />
      ) : (
        <>
          <SapieLabPlanWarning />

          <p className="text-[11px] text-fg-3 leading-relaxed">
            Instant cloud transcription with zero browser model download. Uses SapieLab credits.
          </p>

          {/* Source Clip */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <ShadcnLabel className="text-xs font-medium text-text-secondary">
                Source Clip
              </ShadcnLabel>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] gap-1"
                onClick={refreshClips}
              >
                <RefreshCw size={11} />
                Refresh
              </Button>
            </div>
            <Select
              value={uploadedFile ? undefined : selectedClipId || undefined}
              onValueChange={(val) => {
                setUploadedFile(null);
                setSelectedClipId(val);
              }}
              disabled={clips.length === 0}
            >
              <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-3 text-xs text-fg">
                <SelectValue
                  placeholder={
                    clips.length === 0 ? "No audio/video clips on timeline" : "Select clip"
                  }
                />
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-60">
                {clips.map((c) => (
                  <SelectItem key={c.clipId} value={c.clipId} className="text-xs">
                    {c.label} ({c.duration.toFixed(1)}s)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center justify-center gap-1.5 h-8 rounded-lg border border-dashed border-border bg-bg-1 px-3 text-[11px] text-fg-2 hover:bg-bg-2 cursor-pointer transition-colors">
              <Upload size={12} />
              <span className="truncate">
                {uploadedFile ? uploadedFile.name : "Or upload audio/video file"}
              </span>
              <input
                type="file"
                accept=".mp3,.m4a,.wav,.ogg,.opus,.webm,.flac,.aac,.aiff,.aif,audio/*"
                className="hidden"
                onChange={(e) => setUploadedFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Title (optional)
            </ShadcnLabel>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Podcast Ep 1 Captions"
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Language
            </ShadcnLabel>
            <Select value={languageCode} onValueChange={setLanguageCode}>
              <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-3 text-xs text-fg">
                <SelectValue placeholder="Select language" />
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-60">
                {STT_LANGUAGES.map((l) => (
                  <SelectItem key={l.code} value={l.code} className="text-xs">
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-1 px-3 py-2.5 cursor-pointer">
            <span className="text-xs font-medium text-fg-2">Tag audio events (laughter, applause)</span>
            <input
              type="checkbox"
              checked={tagAudioEvents}
              onChange={(e) => setTagAudioEvents(e.target.checked)}
              className="size-4 accent-primary shrink-0"
            />
          </label>

          {error && (
            <Card className="rounded-lg shadow-none bg-red-500/10 px-3 py-2.5 border border-red-500/30 flex items-start gap-2">
              <AlertTriangle size={14} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span className="text-[11px] text-red-600 dark:text-red-400 break-words">{error}</span>
            </Card>
          )}

          <Button
            type="button"
            disabled={isProcessing || !canUseAiGeneration || (!uploadedFile && !selectedClipId)}
            onClick={() => void handleTranscribe()}
            className="w-full h-10 rounded-lg text-xs font-semibold gap-2"
          >
            {isProcessing ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {statusText || "Transcribing..."}
              </>
            ) : (
              <>
                <Subtitles size={14} />
                Generate Cloud Captions
              </>
            )}
          </Button>

          {resultSrt && (
            <Card className="rounded-xl shadow-none bg-bg-1 border border-primary/30 p-3.5 space-y-3">
              <div className="text-xs font-semibold text-fg truncate">{resultTitle}.srt</div>
              <pre className="rounded-lg border border-border bg-bg-2 p-2.5 text-[11px] font-mono leading-relaxed whitespace-pre-wrap break-words max-h-40 overflow-y-auto text-fg-2">
                {resultSrt}
              </pre>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleAddCaptions()}
                className="w-full h-9 rounded-lg text-xs font-semibold gap-1.5"
              >
                <Plus size={13} />
                Add Captions to Timeline
              </Button>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
