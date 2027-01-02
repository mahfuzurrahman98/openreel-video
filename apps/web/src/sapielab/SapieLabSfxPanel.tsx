import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Card,
  Input,
  Label as ShadcnLabel,
  Textarea as ShadcnTextarea,
} from "@openreel/ui";
import {
  AlertTriangle,
  Loader2,
  Pause,
  Play,
  Plus,
  Volume2,
} from "@/icons/lucide-compat";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  generateSapieLabSfx,
  pollSapieLabTask,
} from "./api";
import {
  SapieLabNotConnectedCard,
  SapieLabPanelHeader,
  SapieLabPlanWarning,
} from "./SapieLabConnectCard";
import { loadSapieLabPrefs, saveSapieLabPrefs } from "./prefs";

const SFX_PREFS_KEY = "sapielab-sfx-prefs";

interface SapieLabSfxPrefs {
  durationSeconds: number;
  promptInfluence: number;
  loop: boolean;
  [key: string]: unknown;
}

export const SapieLabSfxPanel: React.FC = () => {
  const { accessToken, canUseAiGeneration, refreshBilling } = useSapieLabAuthStore();
  const isConnected = Boolean(accessToken);

  const initialPrefs = useMemo(
    () => loadSapieLabPrefs<SapieLabSfxPrefs>(SFX_PREFS_KEY),
    [],
  );

  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [durationSeconds, setDurationSeconds] = useState(
    typeof initialPrefs.durationSeconds === "number"
      ? initialPrefs.durationSeconds
      : 4,
  );
  const [promptInfluence, setPromptInfluence] = useState(
    typeof initialPrefs.promptInfluence === "number"
      ? initialPrefs.promptInfluence
      : 0.3,
  );
  const [loop, setLoop] = useState(
    typeof initialPrefs.loop === "boolean" ? initialPrefs.loop : false,
  );

  useEffect(() => {
    saveSapieLabPrefs<SapieLabSfxPrefs>(SFX_PREFS_KEY, {
      durationSeconds,
      promptInfluence,
      loop,
    });
  }, [durationSeconds, promptInfluence, loop]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState("Sound Effect");
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (isConnected) {
      void refreshBilling();
    }
  }, [isConnected, refreshBilling]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  const handleGenerate = async () => {
    if (!isConnected || !prompt.trim() || isGenerating) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setError(null);
    setStatusText("Submitting SFX request...");

    try {
      const resolvedTitle = title.trim() || prompt.trim().slice(0, 48);
      const created = await generateSapieLabSfx({
        title: resolvedTitle,
        text: prompt.trim(),
        durationSeconds,
        promptInfluence,
        loop,
      });

      const task = await pollSapieLabTask(
        created.id,
        (status) => setStatusText(`Status: ${status}...`),
        controller.signal,
      );
      const audioUrl =
        typeof task.result?.audioUrl === "string" ? task.result.audioUrl : null;
      if (!audioUrl) {
        throw new Error("Completed SFX task did not return an audio URL.");
      }

      const blob = await fetchSapieLabAudioBlob(audioUrl);
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(blob);
      activeUrlRef.current = nextUrl;
      setResultBlob(blob);
      setResultUrl(nextUrl);
      setResultTitle(resolvedTitle);
      setIsPlaying(false);
      void refreshBilling();
      toast.success("Sound effect ready", "Preview or drop it at the playhead.");
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "SFX generation failed";
      setError(msg);
      toast.error("SFX failed", msg);
    } finally {
      setIsGenerating(false);
      setStatusText(null);
    }
  };

  const handleAddToTimeline = async () => {
    if (!resultBlob) return;
    const safeName =
      resultTitle
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "sapielab-sfx";
    const file = new File([resultBlob], `${safeName}.mp3`, {
      type: resultBlob.type || "audio/mpeg",
    });
    const store = useProjectStore.getState();
    const beforeIds = new Set(store.project.mediaLibrary.items.map((item) => item.id));
    const importResult = await store.importMedia(file);
    if (!importResult.success) {
      toast.error("Import failed", importResult.error?.message || "Could not import SFX");
      return;
    }
    const imported = useProjectStore
      .getState()
      .project.mediaLibrary.items.find((item) => !beforeIds.has(item.id));
    if (imported) {
      const playhead = Math.max(0, useTimelineStore.getState().playheadPosition || 0);
      await useProjectStore.getState().placeMediaClip(imported.id, undefined, playhead);
    }
    toast.success("Added SFX at playhead");
  };

  return (
    <div className="flex flex-col gap-3 w-full min-w-0 max-w-full">
      <audio
        ref={audioRef}
        src={resultUrl ?? undefined}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />
      <SapieLabPanelHeader icon={Volume2} title="AI Sound Effects" />

      {!isConnected ? (
        <SapieLabNotConnectedCard description="Open SapieCut from SapieLab to generate custom sound effects and drop them straight at the playhead." />
      ) : (
        <>
          <SapieLabPlanWarning />

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Title (optional)
            </ShadcnLabel>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Cinematic Whoosh"
              maxLength={100}
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Sound Description
            </ShadcnLabel>
            <ShadcnTextarea
              value={prompt}
              onChange={(e) => setPrompt(e.currentTarget.value)}
              placeholder="Deep cinematic bass whoosh fading into subtle reverb..."
              rows={4}
              maxLength={450}
              className="w-full min-h-[5.5rem] resize-y rounded-lg border border-border bg-bg-1 px-3 py-2.5 text-xs text-fg leading-relaxed outline-none focus:border-primary"
            />
            <div className="text-[11px] text-fg-3 text-right">{prompt.length}/450</div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-fg-2">
              <span>Duration</span>
              <span className="font-mono text-[11px]">{durationSeconds.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={30}
              step={0.5}
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-fg-2">
              <span>Prompt Influence</span>
              <span className="font-mono text-[11px]">{Math.round(promptInfluence * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={promptInfluence}
              onChange={(e) => setPromptInfluence(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-1 px-3 py-2.5 cursor-pointer">
            <span className="text-xs font-medium text-fg-2">Seamless Loop</span>
            <input
              type="checkbox"
              checked={loop}
              onChange={(e) => setLoop(e.target.checked)}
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
            disabled={isGenerating || !prompt.trim() || !canUseAiGeneration}
            onClick={() => void handleGenerate()}
            className="w-full h-10 rounded-lg text-xs font-semibold gap-2"
          >
            {isGenerating ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {statusText || "Generating..."}
              </>
            ) : (
              <>
                <Volume2 size={14} />
                Generate Sound Effect
              </>
            )}
          </Button>

          {resultUrl && (
            <Card className="rounded-xl shadow-none bg-bg-1 border border-primary/30 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{resultTitle}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  className="h-8 w-8 shrink-0"
                  onClick={() => {
                    const audio = audioRef.current;
                    if (!audio) return;
                    if (isPlaying) {
                      audio.pause();
                      setIsPlaying(false);
                    } else {
                      void audio
                        .play()
                        .then(() => setIsPlaying(true))
                        .catch(() => {
                          setIsPlaying(false);
                          toast.error("Playback failed", "Could not play sound effect.");
                        });
                    }
                  }}
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                </Button>
              </div>
              <Button
                type="button"
                size="sm"
                className="w-full h-9 rounded-lg text-xs font-semibold gap-1.5"
                onClick={() => void handleAddToTimeline()}
              >
                <Plus size={13} />
                Add to Timeline at Playhead
              </Button>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
