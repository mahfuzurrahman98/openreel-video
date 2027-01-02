import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Textarea as ShadcnTextarea,
} from "@openreel/ui";
import {
  AlertTriangle,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
} from "@/icons/lucide-compat";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  generateSapieLabMusic,
  pollSapieLabTask,
  resolveProtectedMusicUrl,
} from "./api";
import {
  SapieLabNotConnectedCard,
  SapieLabPanelHeader,
  SapieLabPlanWarning,
} from "./SapieLabConnectCard";
import { loadSapieLabPrefs, saveSapieLabPrefs } from "./prefs";

const MUSIC_PREFS_KEY = "sapielab-music-prefs";

interface SapieLabMusicPrefs {
  vocalGender: "" | "f" | "m";
  [key: string]: unknown;
}

interface GeneratedTrack {
  id: string;
  title: string;
  audioUrl: string;
  blobUrl?: string;
  blob?: Blob;
}

export const SapieLabMusicPanel: React.FC = () => {
  const { accessToken, apiBaseUrl, canUseAiGeneration, refreshBilling } =
    useSapieLabAuthStore();
  const isConnected = Boolean(accessToken);

  const initialPrefs = useMemo(
    () => loadSapieLabPrefs<SapieLabMusicPrefs>(MUSIC_PREFS_KEY),
    [],
  );

  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [vocalGender, setVocalGender] = useState<"" | "f" | "m">(
    initialPrefs.vocalGender === "f" ||
      initialPrefs.vocalGender === "m" ||
      initialPrefs.vocalGender === ""
      ? initialPrefs.vocalGender
      : "",
  );

  useEffect(() => {
    saveSapieLabPrefs<SapieLabMusicPrefs>(MUSIC_PREFS_KEY, { vocalGender });
  }, [vocalGender]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<GeneratedTrack[]>([]);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const blobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    if (isConnected) {
      void refreshBilling();
    }
  }, [isConnected, refreshBilling]);

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      abortRef.current?.abort();
      audioRef.current?.pause();
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    };
  }, []);

  const ensureTrackBlob = async (track: GeneratedTrack): Promise<{ blob: Blob; blobUrl: string }> => {
    if (track.blob && track.blobUrl) {
      return { blob: track.blob, blobUrl: track.blobUrl };
    }
    const isProtected = Boolean(resolveProtectedMusicUrl(track.audioUrl, apiBaseUrl));
    const blob = await fetchSapieLabAudioBlob(track.audioUrl, { authRequired: isProtected });
    const blobUrl = URL.createObjectURL(blob);
    blobUrlsRef.current.push(blobUrl);
    setTracks((prev) =>
      prev.map((item) => (item.id === track.id ? { ...item, blob, blobUrl } : item)),
    );
    return { blob, blobUrl };
  };

  const handleGenerate = async () => {
    if (!isConnected || isGenerating) return;
    if (!title.trim()) {
      setError("Enter a title for your track.");
      return;
    }
    if (!tags.trim() && !lyrics.trim()) {
      setError("Provide either style tags or lyrics.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setError(null);
    setStatusText("Submitting music job...");

    try {
      const created = await generateSapieLabMusic({
        title: title.trim(),
        tags: tags.trim() || undefined,
        lyrics: lyrics.trim() || undefined,
        vocalGender: vocalGender || undefined,
      });

      const task = await pollSapieLabTask(
        created.id,
        (status) => setStatusText(`Composing (${status})...`),
        controller.signal,
        160,
      );

      const result = (task.result ?? {}) as Record<string, unknown>;
      const rawClips = Array.isArray(result.clips) ? result.clips : [];
      const parsed: GeneratedTrack[] = [];

      rawClips.forEach((rawClip, idx) => {
        if (!rawClip || typeof rawClip !== "object") return;
        const c = rawClip as Record<string, unknown>;
        const url = typeof c.audioUrl === "string" ? c.audioUrl.trim() : "";
        if (!url) return;
        parsed.push({
          id: `${task.id}-${idx}`,
          title:
            typeof c.title === "string" && c.title.trim()
              ? c.title.trim()
              : `${title.trim()} (${idx + 1})`,
          audioUrl: url,
        });
      });

      if (parsed.length === 0 && typeof result.audioUrl === "string" && result.audioUrl.trim()) {
        parsed.push({
          id: `${task.id}-0`,
          title: title.trim(),
          audioUrl: result.audioUrl.trim(),
        });
      }

      if (parsed.length === 0) {
        throw new Error("Music generation finished without returning audio tracks.");
      }

      audioRef.current?.pause();
      setPlayingTrackId(null);
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
      setTracks(parsed);
      void refreshBilling();
      toast.success("Music ready", `Generated ${parsed.length} track variation${parsed.length === 1 ? "" : "s"}.`);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Music generation failed";
      setError(msg);
      toast.error("Music failed", msg);
    } finally {
      setIsGenerating(false);
      setStatusText(null);
    }
  };

  const handleTogglePlay = async (track: GeneratedTrack) => {
    if (playingTrackId === track.id) {
      audioRef.current?.pause();
      setPlayingTrackId(null);
      return;
    }
    setLoadingTrackId(track.id);
    try {
      const { blobUrl } = await ensureTrackBlob(track);
      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.onended = () => setPlayingTrackId(null);
      audio.src = blobUrl;
      await audio.play();
      setPlayingTrackId(track.id);
    } catch (err: unknown) {
      toast.error("Playback failed", err instanceof Error ? err.message : "Could not play track");
    } finally {
      setLoadingTrackId(null);
    }
  };

  const handleAddTrack = async (track: GeneratedTrack) => {
    setLoadingTrackId(track.id);
    try {
      const { blob } = await ensureTrackBlob(track);
      const safeName =
        track.title
          .replace(/[^a-zA-Z0-9._-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 48) || "sapielab-music";
      const file = new File([blob], `${safeName}.mp3`, {
        type: blob.type || "audio/mpeg",
      });
      const store = useProjectStore.getState();
      const beforeIds = new Set(store.project.mediaLibrary.items.map((item) => item.id));
      const importResult = await store.importMedia(file);
      if (!importResult.success) {
        throw new Error(importResult.error?.message || "Could not import track");
      }
      const imported = useProjectStore
        .getState()
        .project.mediaLibrary.items.find((item) => !beforeIds.has(item.id));
      if (imported) {
        const playhead = Math.max(0, useTimelineStore.getState().playheadPosition || 0);
        await useProjectStore.getState().placeMediaClip(imported.id, undefined, playhead);
      }
      toast.success("Added track to timeline");
    } catch (err: unknown) {
      toast.error("Import failed", err instanceof Error ? err.message : "Could not add track");
    } finally {
      setLoadingTrackId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 w-full min-w-0 max-w-full">
      <SapieLabPanelHeader icon={Music} title="AI Music Studio" />

      {!isConnected ? (
        <SapieLabNotConnectedCard description="Open SapieCut from SapieLab to compose custom background music and drop tracks onto your timeline." />
      ) : (
        <>
          <SapieLabPlanWarning />

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Track Title
            </ShadcnLabel>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Lo-fi Midnight Vlog"
              maxLength={75}
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Style Tags
            </ShadcnLabel>
            <Input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="lo-fi hip hop, warm rhodes, chill beat, instrumental"
              maxLength={1000}
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Lyrics (optional)
            </ShadcnLabel>
            <ShadcnTextarea
              value={lyrics}
              onChange={(e) => setLyrics(e.currentTarget.value)}
              placeholder="Leave empty for instrumental, or enter custom lyrics..."
              rows={4}
              maxLength={5000}
              className="w-full min-h-[5.5rem] resize-y rounded-lg border border-border bg-bg-1 px-3 py-2.5 text-xs text-fg leading-relaxed outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Vocal Gender
            </ShadcnLabel>
            <Select
              value={vocalGender || "auto"}
              onValueChange={(val) => setVocalGender(val === "auto" ? "" : (val as "f" | "m"))}
            >
              <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-3 text-xs text-fg">
                <SelectValue placeholder="Auto" />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="auto" className="text-xs">Auto</SelectItem>
                <SelectItem value="f" className="text-xs">Female</SelectItem>
                <SelectItem value="m" className="text-xs">Male</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {error && (
            <Card className="rounded-lg shadow-none bg-red-500/10 px-3 py-2.5 border border-red-500/30 flex items-start gap-2">
              <AlertTriangle size={14} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span className="text-[11px] text-red-600 dark:text-red-400 break-words">{error}</span>
            </Card>
          )}

          <Button
            type="button"
            disabled={isGenerating || !canUseAiGeneration || !title.trim() || (!tags.trim() && !lyrics.trim())}
            onClick={() => void handleGenerate()}
            className="w-full h-10 rounded-lg text-xs font-semibold gap-2"
          >
            {isGenerating ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {statusText || "Composing..."}
              </>
            ) : (
              <>
                <Music size={14} />
                Generate Music
              </>
            )}
          </Button>

          {tracks.length > 0 && (
            <div className="space-y-2">
              {tracks.map((track) => {
                const isPlaying = playingTrackId === track.id;
                const isBusy = loadingTrackId === track.id;
                return (
                  <Card
                    key={track.id}
                    className="rounded-xl shadow-none bg-bg-1 border border-primary/30 p-3 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium truncate flex-1">{track.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        className="h-8 w-8"
                        disabled={isBusy}
                        onClick={() => void handleTogglePlay(track)}
                      >
                        {isBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : isPlaying ? (
                          <Pause size={13} className="text-primary" />
                        ) : (
                          <Play size={13} />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 px-2.5 text-xs gap-1"
                        disabled={isBusy}
                        onClick={() => void handleAddTrack(track)}
                      >
                        <Plus size={12} />
                        Add
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
