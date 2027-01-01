import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Input, cn } from "@openreel/ui";
import {
  AlertTriangle,
  AudioLines,
  AudioWaveform,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Languages,
  Loader2,
  MessageSquareText,
  MessagesSquare,
  Mic,
  Music4,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SquareActivity,
  Volume2,
} from "@/icons/lucide-compat";
import { toast } from "../stores/notification-store";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  fetchSapieLabTaskDetails,
  fetchSapieLabTasks,
  fetchSapieLabTaskSrt,
  type SapieLabTaskItem,
} from "./api";
import { importSapieLabAssets } from "./bridge";
import type { SapieLabMediaAsset } from "./types";

const TASK_TYPE_FILTERS = [
  { id: "all", label: "All" },
  { id: "tts", label: "TTS" },
  { id: "dialogue", label: "Dialogue" },
  { id: "music", label: "Music" },
  { id: "sfx", label: "SFX" },
  { id: "sts", label: "STS" },
  { id: "isolation", label: "Isolate" },
  { id: "dubbing", label: "Dubbing" },
  { id: "stt", label: "STT" },
] as const;

const TYPE_LABELS: Record<string, string> = {
  tts: "TTS",
  dialogue: "Dialogue",
  music: "Music",
  sfx: "SFX",
  sts: "Voice Changer",
  isolation: "Voice Isolate",
  dubbing: "Dubbing",
  stt: "Transcript",
};

function renderTaskIcon(type: string) {
  const normalized = (type || "").toLowerCase();
  if (normalized === "tts" || normalized === "tts-bangla" || normalized === "bangla-tts") {
    return <AudioLines className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "dialogue") {
    return <MessagesSquare className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "music") {
    return <Music4 className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "sfx") {
    return <Volume2 className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "sts" || normalized === "voice-changer") {
    return <AudioWaveform className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "isolation") {
    return <SquareActivity className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "dubbing") {
    return <Languages className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "stt") {
    return <MessageSquareText className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden />;
  }
  if (normalized === "image") {
    return <ImageIcon className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  if (normalized === "voice-clone" || normalized === "voice_clone") {
    return <Mic className="size-3.5 text-primary shrink-0" aria-hidden />;
  }
  return <AudioLines className="size-3.5 text-primary shrink-0" aria-hidden />;
}

function getTaskTitle(task: SapieLabTaskItem): string {
  const resultTitle = task.result?.generatedTitle;
  if (typeof resultTitle === "string" && resultTitle.trim()) {
    return resultTitle.trim();
  }
  const payloadTitle = task.payload?.title;
  if (typeof payloadTitle === "string" && payloadTitle.trim()) {
    return payloadTitle.trim();
  }
  const fileName = task.payload?.audioFileName;
  if (typeof fileName === "string" && fileName.trim()) {
    return fileName.trim();
  }
  const prompt = task.payload?.prompt ?? task.payload?.text;
  if (typeof prompt === "string" && prompt.trim()) {
    return prompt.trim().slice(0, 48);
  }
  return TYPE_LABELS[task.type] ?? "SapieLab Asset";
}

function formatDuration(seconds: unknown): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const rounded = Math.round(seconds);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PROTECTED_MUSIC_PATH_REGEX = /^\/(?:api\/v1\/)?music\/audio\/[^/]+\/\d+$/;

function isProtectedMusicPath(url: string): boolean {
  if (PROTECTED_MUSIC_PATH_REGEX.test(url.trim())) {
    return true;
  }
  try {
    const parsed = new URL(url.trim());
    const apiBase = useSapieLabAuthStore.getState().apiBaseUrl;
    return parsed.origin === new URL(apiBase).origin && PROTECTED_MUSIC_PATH_REGEX.test(parsed.pathname);
  } catch {
    return false;
  }
}

function buildAssetsFromTask(task: SapieLabTaskItem, fetchedSrt?: string): SapieLabMediaAsset[] {
  const assets: SapieLabMediaAsset[] = [];
  const title = getTaskTitle(task);
  const result = (task.result ?? {}) as Record<string, unknown>;

  if (task.type === "music") {
    const rawClips = Array.isArray(result.clips) ? result.clips : [];
    const fallbackUrls = Array.isArray(result.allAudioUrls)
      ? result.allAudioUrls.filter((u): u is string => typeof u === "string" && Boolean(u.trim()))
      : [];
    if (rawClips.length > 0) {
      rawClips.forEach((rawClip, idx) => {
        if (!rawClip || typeof rawClip !== "object") return;
        const clip = rawClip as Record<string, unknown>;
        const clipUrl = typeof clip.audioUrl === "string" ? clip.audioUrl.trim() : "";
        if (!clipUrl) return;
        const clipTitle =
          typeof clip.title === "string" && clip.title.trim()
            ? rawClips.length > 1
              ? `${clip.title.trim()} (${idx + 1})`
              : clip.title.trim()
            : rawClips.length > 1
              ? `${title} (${idx + 1})`
              : title;
        assets.push({
          id: `${task.id}-clip-${idx}`,
          kind: "audio",
          title: clipTitle,
          url: clipUrl,
          authRequired: isProtectedMusicPath(clipUrl),
          mimeType: "audio/mpeg",
          autoAddToTimeline: idx === 0,
        });
      });
    } else if (fallbackUrls.length > 0) {
      fallbackUrls.forEach((clipUrl, idx) => {
        assets.push({
          id: `${task.id}-clip-${idx}`,
          kind: "audio",
          title: fallbackUrls.length > 1 ? `${title} (${idx + 1})` : title,
          url: clipUrl.trim(),
          authRequired: isProtectedMusicPath(clipUrl),
          mimeType: "audio/mpeg",
          autoAddToTimeline: idx === 0,
        });
      });
    }
    if (assets.length > 0) {
      return assets;
    }
  }

  const audioUrl = typeof result.audioUrl === "string" ? result.audioUrl.trim() : "";
  if (audioUrl && task.type !== "stt") {
    assets.push({
      id: task.id,
      kind: "audio",
      title,
      url: audioUrl,
      authRequired: isProtectedMusicPath(audioUrl),
      mimeType: "audio/mpeg",
      autoAddToTimeline: true,
    });
  }

  const inlineSrt =
    typeof result.srtContent === "string" && result.srtContent.trim()
      ? result.srtContent.trim()
      : typeof result.transcriptSrt === "string" && result.transcriptSrt.trim()
        ? result.transcriptSrt.trim()
        : "";
  const transcriptSrt = inlineSrt || fetchedSrt?.trim() || "";
  if (transcriptSrt) {
    assets.push({
      id: `${task.id}-srt`,
      kind: "subtitle",
      title,
      srtText: transcriptSrt,
      autoAddToTimeline: true,
    });
  }

  return assets;
}

export const SapieLabLibraryPanel: React.FC = () => {
  const {
    accessToken,
    appOrigin,
    creditBalance,
    planLabel,
    isLoadingBilling,
    refreshBilling,
  } = useSapieLabAuthStore();

  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [tasks, setTasks] = useState<SapieLabTaskItem[]>([]);
  const [taskIdInput, setTaskIdInput] = useState("");
  const [isImportingById, setIsImportingById] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [loadingTextId, setLoadingTextId] = useState<string | null>(null);
  const [previewTexts, setPreviewTexts] = useState<Record<string, string>>({});

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const isConnected = Boolean(accessToken);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const stopPreviewAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlayingId(null);
  }, []);

  const handleTogglePlay = async (task: SapieLabTaskItem) => {
    if (task.expired) return;

    if (playingId === task.id) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    const cachedUrl = audioCacheRef.current.get(task.id);
    if (cachedUrl) {
      try {
        const audio = audioRef.current ?? new Audio();
        audioRef.current = audio;
        audio.onended = () => setPlayingId(null);
        audio.src = cachedUrl;
        await audio.play();
        setPlayingId(task.id);
      } catch {
        toast.error("Playback failed", "Could not play audio preview.");
      }
      return;
    }

    setLoadingAudioId(task.id);
    try {
      const fullTask = await fetchSapieLabTaskDetails(task.id);
      const source = fullTask ?? task;
      const assets = buildAssetsFromTask(source);
      const firstAudio = assets.find((a) => a.kind === "audio" && a.url);
      if (!firstAudio?.url) {
        toast.error("Audio unavailable", "No playable audio found for this task.");
        return;
      }
      const blob = await fetchSapieLabAudioBlob(firstAudio.url, {
        authRequired: firstAudio.authRequired,
      });
      const objectUrl = URL.createObjectURL(blob);
      audioCacheRef.current.set(task.id, objectUrl);

      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.src = objectUrl;
      await audio.play();
      setPlayingId(task.id);
    } catch (err: unknown) {
      toast.error(
        "Playback failed",
        err instanceof Error ? err.message : "Could not load audio preview.",
      );
    } finally {
      setLoadingAudioId(null);
    }
  };

  const handleToggleView = async (task: SapieLabTaskItem) => {
    if (task.expired) return;
    if (viewingId === task.id) {
      setViewingId(null);
      return;
    }
    setViewingId(task.id);
    if (previewTexts[task.id]) return;

    setLoadingTextId(task.id);
    try {
      let text = "";
      if (task.type === "stt") {
        text = (await fetchSapieLabTaskSrt(task.id)).trim();
      } else {
        const fullTask = await fetchSapieLabTaskDetails(task.id);
        const result = (fullTask?.result ?? task.result ?? {}) as Record<string, unknown>;
        const payload = (fullTask?.payload ?? task.payload ?? {}) as Record<string, unknown>;
        const raw =
          (typeof result.srtContent === "string" && result.srtContent) ||
          (typeof result.transcriptSrt === "string" && result.transcriptSrt) ||
          (typeof result.generatedLyrics === "string" && result.generatedLyrics) ||
          (typeof payload.text === "string" && payload.text) ||
          (typeof payload.prompt === "string" && payload.prompt) ||
          "";
        text = raw.trim();
      }
      setPreviewTexts((prev) => ({
        ...prev,
        [task.id]: text || "No preview text available.",
      }));
    } catch (err: unknown) {
      setPreviewTexts((prev) => ({
        ...prev,
        [task.id]: err instanceof Error ? err.message : "Failed to load preview.",
      }));
    } finally {
      setLoadingTextId(null);
    }
  };

  const loadTasks = useCallback(async () => {
    if (!isConnected) return;
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchSapieLabTasks({
        type: typeFilter,
        search,
        limit: 25,
      });
      if (seq !== requestSeqRef.current) return;
      setTasks(res.items.filter((item) => item.type !== "voice-clone"));
    } catch (err: unknown) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to load SapieLab library");
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [isConnected, typeFilter, search]);

  useEffect(() => {
    if (!isConnected) return;
    void refreshBilling();
  }, [isConnected, refreshBilling]);

  useEffect(() => {
    if (!isConnected) return;
    const timer = window.setTimeout(() => {
      void loadTasks();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isConnected, loadTasks]);

  const handleImportTask = async (task: SapieLabTaskItem) => {
    if (task.expired) {
      toast.warning("Asset expired", "Completed audio/subtitles expire after 48 hours.");
      return;
    }
    setImportingId(task.id);
    try {
      const fullTask = await fetchSapieLabTaskDetails(task.id);
      const source = fullTask ?? task;
      let fetchedSrt: string | undefined;
      if (source.type === "stt") {
        fetchedSrt = await fetchSapieLabTaskSrt(source.id);
      }
      const assets = buildAssetsFromTask(source, fetchedSrt);
      if (assets.length === 0) {
        toast.error("Nothing to import", "No playable audio or SRT subtitles found for this task.");
        return;
      }
      await importSapieLabAssets(assets);
    } catch (err: unknown) {
      toast.error(
        "Import failed",
        err instanceof Error ? err.message : "Could not load task details from SapieLab",
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleImportByTaskId = async () => {
    const trimmedId = taskIdInput.trim();
    if (!trimmedId) {
      toast.warning("Enter a Task ID", "Paste a SapieLab task ID to fetch its audio or SRT.");
      return;
    }
    setIsImportingById(true);
    try {
      const fullTask = await fetchSapieLabTaskDetails(trimmedId);
      if (!fullTask) {
        toast.error("Task not found", "Check the Task ID and make sure it belongs to your account.");
        return;
      }
      if (fullTask.status.toLowerCase() !== "completed") {
        toast.warning("Task not ready", `This task is currently "${fullTask.status}".`);
        return;
      }
      if (fullTask.expired) {
        toast.warning("Asset expired", "Completed audio and subtitles expire after 48 hours.");
        return;
      }
      let fetchedSrt: string | undefined;
      if (fullTask.type === "stt") {
        fetchedSrt = await fetchSapieLabTaskSrt(fullTask.id);
      }
      const assets = buildAssetsFromTask(fullTask, fetchedSrt);
      if (assets.length === 0) {
        toast.error("Nothing to import", "No playable audio or SRT subtitles found for this task.");
        return;
      }
      await importSapieLabAssets(assets);
      setTaskIdInput("");
    } catch (err: unknown) {
      toast.error(
        "Could not fetch task",
        err instanceof Error ? err.message : "Invalid Task ID or API error",
      );
    } finally {
      setIsImportingById(false);
    }
  };

  if (!isConnected) {
    return (
      <div className="p-3 space-y-3">
        <Card className="p-4 space-y-2.5 border-border/70">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
            Connect SapieLab
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Open SapieCut from SapieLab to browse recent tasks, paste a Task ID, and import your
            generated audio, music, sound effects, and SRT subtitles directly onto the timeline.
          </p>
          {appOrigin && (
            <Button
              type="button"
              size="sm"
              className="w-full gap-1.5 text-xs"
              onClick={() => window.open(`${appOrigin}/app`, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink className="size-3.5" />
              Open SapieLab
            </Button>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 p-3 gap-3">
      {/* Header / Balance */}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background-secondary px-2.5 py-2 shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">SapieLab Library</div>
          <div className="text-[11px] text-muted-foreground truncate">
            {isLoadingBilling
              ? "Refreshing balance..."
              : creditBalance !== null
                ? `${creditBalance.toLocaleString()} credits${planLabel ? ` · ${planLabel}` : ""}`
                : "Connected"}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          title="Refresh library"
          aria-label="Refresh library"
          onClick={() => {
            void refreshBilling();
            void loadTasks();
          }}
        >
          <RefreshCw className={cn("size-3.5", (isLoading || isLoadingBilling) && "animate-spin")} />
        </Button>
      </div>

      {/* Add by Task ID */}
      <form
        className="flex items-center gap-1.5 shrink-0"
        onSubmit={(e) => {
          e.preventDefault();
          void handleImportByTaskId();
        }}
      >
        <Input
          value={taskIdInput}
          onChange={(e) => setTaskIdInput(e.target.value)}
          placeholder="Paste SapieLab Task ID..."
          className="h-8 text-xs font-mono"
          aria-label="SapieLab Task ID"
        />
        <Button
          type="submit"
          size="sm"
          variant="default"
          className="h-8 px-2.5 text-xs shrink-0 gap-1"
          disabled={isImportingById || !taskIdInput.trim()}
        >
          {isImportingById ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Plus className="size-3.5" />
          )}
          Add
        </Button>
      </form>

      {/* Search recent tasks */}
      <div className="relative shrink-0">
        <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search recent tasks..."
          className="h-8 pl-8 text-xs"
        />
      </div>

      {/* Type filter pills */}
      <div className="flex flex-wrap gap-1 shrink-0">
        {TASK_TYPE_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setTypeFilter(f.id)}
            className={cn(
              "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
              typeFilter === f.id
                ? "border-primary bg-primary/15 text-primary"
                : "border-border/70 bg-background-secondary text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-[11px] text-destructive">
            {error}
          </div>
        )}

        {isLoading && tasks.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
            <Loader2 className="size-4 animate-spin" />
            Loading your library...
          </div>
        ) : tasks.length === 0 ? (
          <div className="text-center py-8 px-2 text-xs text-muted-foreground">
            No completed tasks found.
          </div>
        ) : (
          tasks.map((task) => {
            const title = getTaskTitle(task);
            const duration = formatDuration(task.result?.durationSeconds);
            const isImporting = importingId === task.id;
            const isPlaying = playingId === task.id;
            const isLoadingAudio = loadingAudioId === task.id;
            const isViewing = viewingId === task.id;
            const isLoadingText = loadingTextId === task.id;
            const isStt = task.type === "stt";
            const canViewText =
              isStt ||
              task.type === "tts" ||
              task.type === "dialogue" ||
              task.type === "dubbing" ||
              task.type === "music" ||
              task.type === "sfx";
            const disabled = Boolean(task.expired) || isImporting;

            return (
              <div
                key={task.id}
                className={cn(
                  "rounded-lg border border-border/70 bg-background-secondary/60 p-2.5 space-y-2",
                  task.expired && "opacity-55",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {renderTaskIcon(task.type)}
                      <span className="text-xs font-medium truncate" title={title}>
                        {title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                        {TYPE_LABELS[task.type] ?? task.type}
                      </span>
                      {duration && <span>{duration}</span>}
                      <span>{formatShortDate(task.createdAt)}</span>
                      {task.expired && (
                        <span className="text-destructive font-medium">Expired</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!task.expired && !isStt && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 shrink-0"
                        title={isPlaying ? "Pause preview" : "Play preview"}
                        aria-label={isPlaying ? "Pause preview" : "Play preview"}
                        disabled={isLoadingAudio}
                        onClick={() => void handleTogglePlay(task)}
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : isPlaying ? (
                          <Pause className="size-3.5 text-primary" />
                        ) : (
                          <Play className="size-3.5" />
                        )}
                      </Button>
                    )}

                    {!task.expired && canViewText && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 shrink-0"
                        title={isViewing ? "Hide preview" : "View text / SRT"}
                        aria-label={isViewing ? "Hide preview" : "View text / SRT"}
                        onClick={() => void handleToggleView(task)}
                      >
                        {isViewing ? (
                          <EyeOff className="size-3.5 text-primary" />
                        ) : (
                          <Eye className="size-3.5" />
                        )}
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant={task.expired ? "ghost" : "secondary"}
                      className="h-7 px-2 text-[11px] gap-1 shrink-0"
                      disabled={disabled}
                      onClick={() => void handleImportTask(task)}
                    >
                      {isImporting ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Plus className="size-3" />
                      )}
                      {task.expired ? "Expired" : "Import"}
                    </Button>
                  </div>
                </div>

                {isViewing && !task.expired && (
                  <div className="rounded-md border border-border/60 bg-background/70 p-2 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words max-h-36 overflow-y-auto text-muted-foreground">
                    {isLoadingText ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="size-3 animate-spin" />
                        Loading preview...
                      </span>
                    ) : (
                      previewTexts[task.id] || ""
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
