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
  Textarea as ShadcnTextarea,
  cn,
} from "@openreel/ui";
import {
  AlertTriangle,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Wand2,
} from "@/icons/lucide-compat";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  fetchSapieLabVoices,
  generateSapieLabDialogue,
  pollSapieLabTask,
  submitSapieLabDubbing,
  submitSapieLabIsolation,
  submitSapieLabSts,
  type SapieLabVoice,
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

export type AudioToolTab = "dialogue" | "isolate" | "sts" | "dubbing";

const DIALOGUE_MODELS = [
  { id: "eleven_v4", label: "V4" },
  { id: "eleven_v4_turbo", label: "V4 Turbo" },
  { id: "eleven_v3", label: "V3" },
] as const;

const DUBBING_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "bn", label: "Bangla" },
  { code: "hi", label: "Hindi" },
  { code: "ur", label: "Urdu" },
  { code: "ar", label: "Arabic" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "pt", label: "Portuguese" },
  { code: "it", label: "Italian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
  { code: "tr", label: "Turkish" },
  { code: "ru", label: "Russian" },
] as const;

interface DialogueTurn {
  id: string;
  voiceId: string;
  text: string;
}

export const SapieLabAudioToolsPanel: React.FC<{ initialTab?: AudioToolTab }> = ({
  initialTab = "dialogue",
}) => {
  const { accessToken, canUseAiGeneration, refreshBilling } = useSapieLabAuthStore();
  const isConnected = Boolean(accessToken);

  const [tab, setTab] = useState<AudioToolTab>(initialTab);
  const [voices, setVoices] = useState<SapieLabVoice[]>([]);
  const [clips, setClips] = useState<TimelineAudioClipOption[]>([]);
  const [selectedClipId, setSelectedClipId] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");

  // Dialogue state
  const [dialogueModel, setDialogueModel] = useState<"eleven_v3" | "eleven_v4" | "eleven_v4_turbo">("eleven_v4");
  const [pauseBetweenTurns, setPauseBetweenTurns] = useState(0.5);
  const [withTranscript, setWithTranscript] = useState(true);
  const [turns, setTurns] = useState<DialogueTurn[]>([
    { id: "turn-1", voiceId: "", text: "" },
    { id: "turn-2", voiceId: "", text: "" },
  ]);

  // STS / Dubbing state
  const [targetVoiceId, setTargetVoiceId] = useState("");
  const [removeBackgroundNoise, setRemoveBackgroundNoise] = useState(true);
  const [sourceLang, setSourceLang] = useState("en");
  const [targetLang, setTargetLang] = useState("bn");

  // Run & result state
  const [isRunning, setIsRunning] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultSrt, setResultSrt] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState("Result");
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const refreshClips = () => {
    const list = listTimelineAudioClips();
    setClips(list);
    if (list.length > 0 && !list.some((c) => c.clipId === selectedClipId)) {
      setSelectedClipId(list[0].clipId);
    }
  };

  useEffect(() => {
    refreshClips();
    if (!isConnected) return;
    let cancelled = false;
    void refreshBilling();
    void fetchSapieLabVoices("", { limit: 60 })
      .then((list) => {
        if (cancelled) return;
        setVoices(list);
        if (list.length > 0) {
          const first = list[0].providerVoiceId || list[0].id;
          const second = list[1] ? list[1].providerVoiceId || list[1].id : first;
          setTargetVoiceId((prev) => prev || first);
          setTurns((prev) =>
            prev.map((t, idx) =>
              t.voiceId ? t : { ...t, voiceId: idx % 2 === 0 ? first : second },
            ),
          );
        }
      })
      .catch(() => {
        // Non-fatal: users see empty voice list until refresh.
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  const resolveInputFile = async (): Promise<{ file: File; title: string }> => {
    if (uploadedFile) {
      return {
        file: uploadedFile,
        title: title.trim() || uploadedFile.name.replace(/\.[^.]+$/, "") || "Clip Audio",
      };
    }
    if (!selectedClipId) {
      throw new Error("Select a timeline clip or upload an audio file.");
    }
    setStatusText("Extracting clip audio...");
    const extracted = await extractTimelineClipAsWav(selectedClipId);
    return { file: extracted.file, title: title.trim() || extracted.title };
  };

  const handleRun = async () => {
    if (!isConnected || isRunning) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setError(null);
    setStatusText("Submitting to SapieLab...");

    try {
      let created: { id: string; status: string };
      let resolvedTitle = title.trim() || "SapieLab Audio";

      if (tab === "dialogue") {
        const cleanBlocks = turns
          .map((t) => ({ voiceId: t.voiceId.trim(), text: t.text.trim(), language: "auto" }))
          .filter((b) => b.voiceId && b.text);
        if (cleanBlocks.length < 2) {
          throw new Error("Enter at least 2 speaker turns with text.");
        }
        const uniqueVoices = new Set(cleanBlocks.map((b) => b.voiceId));
        if (uniqueVoices.size < 2) {
          throw new Error("Pick at least 2 different voices for a dialogue.");
        }
        resolvedTitle = title.trim() || "AI Dialogue";
        created = await generateSapieLabDialogue({
          title: resolvedTitle,
          blocks: cleanBlocks,
          model: dialogueModel,
          pauseBetweenTurns,
          withTranscript,
        });
      } else if (tab === "isolate") {
        const input = await resolveInputFile();
        resolvedTitle = `${input.title} (Isolated)`;
        setStatusText("Uploading for cloud isolation...");
        created = await submitSapieLabIsolation({ file: input.file, title: resolvedTitle });
      } else if (tab === "sts") {
        if (!targetVoiceId) {
          throw new Error("Select a target voice.");
        }
        const input = await resolveInputFile();
        resolvedTitle = `${input.title} (Re-voiced)`;
        setStatusText("Uploading for voice conversion...");
        created = await submitSapieLabSts({
          file: input.file,
          title: resolvedTitle,
          voiceId: targetVoiceId,
          removeBackgroundNoise,
        });
      } else {
        if (!targetVoiceId) {
          throw new Error("Select a target voice for dubbing.");
        }
        const input = await resolveInputFile();
        resolvedTitle = `${input.title} (${targetLang.toUpperCase()})`;
        setStatusText("Uploading for AI dubbing...");
        created = await submitSapieLabDubbing({
          file: input.file,
          title: resolvedTitle,
          sourceLang,
          targetLang,
          voiceId: targetVoiceId,
        });
      }

      const task = await pollSapieLabTask(
        created.id,
        (status) => setStatusText(`Status: ${status}...`),
        controller.signal,
        160,
      );
      const result = (task.result ?? {}) as Record<string, unknown>;
      const audioUrl = typeof result.audioUrl === "string" ? result.audioUrl : null;
      if (!audioUrl) {
        throw new Error("Task completed without returning an audio URL.");
      }

      const blob = await fetchSapieLabAudioBlob(audioUrl);
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(blob);
      activeUrlRef.current = nextUrl;
      setResultBlob(blob);
      setResultUrl(nextUrl);
      setResultSrt(
        typeof result.srtContent === "string"
          ? result.srtContent
          : typeof result.transcriptSrt === "string"
            ? result.transcriptSrt
            : null,
      );
      setResultTitle(resolvedTitle);
      setIsPlaying(false);
      void refreshBilling();
      toast.success("Processing complete", "Preview or add it directly to your timeline.");
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Processing failed";
      setError(msg);
      toast.error("Task failed", msg);
    } finally {
      setIsRunning(false);
      setStatusText(null);
    }
  };

  const handleAddToTimeline = async () => {
    if (!resultBlob) return;
    const safeName =
      resultTitle
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "sapielab-audio";
    const file = new File([resultBlob], `${safeName}.mp3`, {
      type: resultBlob.type || "audio/mpeg",
    });
    const store = useProjectStore.getState();
    const beforeIds = new Set(store.project.mediaLibrary.items.map((item) => item.id));
    const importResult = await store.importMedia(file);
    if (!importResult.success) {
      toast.error("Import failed", importResult.error?.message || "Could not import audio");
      return;
    }
    const imported = useProjectStore
      .getState()
      .project.mediaLibrary.items.find((item) => !beforeIds.has(item.id));
    if (imported) {
      const startAt = resultSrt
        ? 0
        : Math.max(0, useTimelineStore.getState().playheadPosition || 0);
      await useProjectStore.getState().placeMediaClip(imported.id, undefined, startAt);
    }
    if (resultSrt) {
      const srtFile = new File([resultSrt], `${safeName}.srt`, {
        type: "text/plain;charset=utf-8",
      });
      await importCaptionFiles([srtFile]);
    }
    toast.success(
      resultSrt ? "Added audio & captions to timeline" : "Added audio to timeline",
    );
  };

  const renderClipSource = () => (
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
        <span className="truncate">{uploadedFile ? uploadedFile.name : "Or upload audio file"}</span>
        <input
          type="file"
          accept=".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav"
          className="hidden"
          onChange={(e) => setUploadedFile(e.target.files?.[0] ?? null)}
        />
      </label>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 w-full min-w-0 max-w-full">
      <audio
        ref={audioRef}
        src={resultUrl ?? undefined}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />
      <SapieLabPanelHeader icon={Wand2} title="Cloud Audio Tools" />

      {!isConnected ? (
        <SapieLabNotConnectedCard description="Open SapieCut from SapieLab to use Dialogue, Cloud Voice Isolation, Voice Changer (STS), and AI Dubbing." />
      ) : (
        <>
          <SapieLabPlanWarning />

          {/* Tool switcher */}
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-bg-2 p-1 border border-border">
            {(
              [
                { id: "dialogue", label: "Dialogue" },
                { id: "isolate", label: "Isolate" },
                { id: "sts", label: "STS" },
                { id: "dubbing", label: "Dub" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={cn(
                  "rounded-md py-1.5 text-[11px] font-medium transition-colors",
                  tab === item.id ? "bg-bg-1 text-fg shadow-sm" : "text-fg-3 hover:text-fg",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <ShadcnLabel className="block text-xs font-medium text-text-secondary">
              Title (optional)
            </ShadcnLabel>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder={`e.g. My ${tab === "isolate" ? "Clean Vocal" : tab === "sts" ? "Re-voiced Clip" : tab === "dubbing" ? "Dubbed Clip" : "Dialogue"}`}
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
          </div>

          {tab === "dialogue" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                    Model
                  </ShadcnLabel>
                  <Select
                    value={dialogueModel}
                    onValueChange={(val) =>
                      setDialogueModel(
                        val as "eleven_v3" | "eleven_v4" | "eleven_v4_turbo",
                      )
                    }
                  >
                    <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-2.5 text-xs text-fg">
                      <SelectValue placeholder="Select model" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {DIALOGUE_MODELS.map((m) => (
                        <SelectItem key={m.id} value={m.id} className="text-xs">
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                    Pause ({pauseBetweenTurns.toFixed(1)}s)
                  </ShadcnLabel>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.1}
                    value={pauseBetweenTurns}
                    onChange={(e) => setPauseBetweenTurns(Number(e.target.value))}
                    className="w-full mt-2 accent-primary"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {turns.map((turn, idx) => (
                  <Card key={turn.id} className="rounded-lg shadow-none bg-bg-1 border border-border p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Select
                        value={turn.voiceId || undefined}
                        onValueChange={(val) =>
                          setTurns((prev) =>
                            prev.map((t) =>
                              t.id === turn.id ? { ...t, voiceId: val } : t,
                            ),
                          )
                        }
                        disabled={voices.length === 0}
                      >
                        <SelectTrigger className="flex-1 h-8 rounded-md border-border bg-bg-2 px-2 text-xs text-fg">
                          <SelectValue placeholder={`Speaker ${idx + 1}: Select voice`} />
                        </SelectTrigger>
                        <SelectContent position="popper" className="max-h-60">
                          {voices.map((v) => (
                            <SelectItem
                              key={v.id}
                              value={v.providerVoiceId || v.id}
                              className="text-xs"
                            >
                              Speaker {idx + 1}: {v.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {turns.length > 2 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="h-8 w-8 shrink-0 text-fg-3 hover:text-destructive"
                          onClick={() => setTurns((prev) => prev.filter((t) => t.id !== turn.id))}
                        >
                          <Trash2 size={13} />
                        </Button>
                      )}
                    </div>
                    <ShadcnTextarea
                      value={turn.text}
                      onChange={(e) =>
                        setTurns((prev) =>
                          prev.map((t) =>
                            t.id === turn.id ? { ...t, text: e.currentTarget.value } : t,
                          ),
                        )
                      }
                      placeholder={`Speaker ${idx + 1} line...`}
                      rows={2}
                      maxLength={5000}
                      className="w-full min-h-[3.5rem] resize-y rounded-md border border-border bg-bg-2 px-2.5 py-2 text-xs text-fg outline-none"
                    />
                  </Card>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-8 text-xs gap-1"
                  onClick={() =>
                    setTurns((prev) => [
                      ...prev,
                      {
                        id: `turn-${Date.now()}`,
                        voiceId:
                          voices[prev.length % Math.max(1, voices.length)]?.providerVoiceId ||
                          voices[prev.length % Math.max(1, voices.length)]?.id ||
                          "",
                        text: "",
                      },
                    ])
                  }
                >
                  <Plus size={12} />
                  Add Speaker Turn
                </Button>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg-1 px-3 py-2 cursor-pointer">
                <span className="text-xs font-medium text-fg-2">Include Captions (.SRT, +25%)</span>
                <input
                  type="checkbox"
                  checked={withTranscript}
                  onChange={(e) => setWithTranscript(e.target.checked)}
                  className="size-4 accent-primary"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              {renderClipSource()}

              {tab === "isolate" && (
                <p className="text-[11px] text-fg-3 leading-relaxed">
                  Cloud neural vocal separation (Purity). Ideal for removing heavy background music,
                  crowds, or outdoor wind.
                </p>
              )}

              {(tab === "sts" || tab === "dubbing") && (
                <div className="space-y-1.5">
                  <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                    Target Voice
                  </ShadcnLabel>
                  <Select
                    value={targetVoiceId || undefined}
                    onValueChange={setTargetVoiceId}
                    disabled={voices.length === 0}
                  >
                    <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-3 text-xs text-fg">
                      <SelectValue placeholder="Select voice" />
                    </SelectTrigger>
                    <SelectContent position="popper" className="max-h-60">
                      {voices.map((v) => (
                        <SelectItem
                          key={v.id}
                          value={v.providerVoiceId || v.id}
                          className="text-xs"
                        >
                          {v.name}
                          {v.gender ? ` · ${v.gender}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {tab === "sts" && (
                <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg-1 px-3 py-2.5 cursor-pointer">
                  <span className="text-xs font-medium text-fg-2">Remove Background Noise</span>
                  <input
                    type="checkbox"
                    checked={removeBackgroundNoise}
                    onChange={(e) => setRemoveBackgroundNoise(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                </label>
              )}

              {tab === "dubbing" && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                      From
                    </ShadcnLabel>
                    <Select value={sourceLang} onValueChange={setSourceLang}>
                      <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-2.5 text-xs text-fg">
                        <SelectValue placeholder="Source" />
                      </SelectTrigger>
                      <SelectContent position="popper" className="max-h-60">
                        {DUBBING_LANGUAGES.map((l) => (
                          <SelectItem key={l.code} value={l.code} className="text-xs">
                            {l.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                      To
                    </ShadcnLabel>
                    <Select value={targetLang} onValueChange={setTargetLang}>
                      <SelectTrigger className="w-full h-9 rounded-lg border-border bg-bg-1 px-2.5 text-xs text-fg">
                        <SelectValue placeholder="Target" />
                      </SelectTrigger>
                      <SelectContent position="popper" className="max-h-60">
                        {DUBBING_LANGUAGES.map((l) => (
                          <SelectItem key={l.code} value={l.code} className="text-xs">
                            {l.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <Card className="rounded-lg shadow-none bg-red-500/10 px-3 py-2.5 border border-red-500/30 flex items-start gap-2">
              <AlertTriangle size={14} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span className="text-[11px] text-red-600 dark:text-red-400 break-words">{error}</span>
            </Card>
          )}

          <Button
            type="button"
            disabled={isRunning || !canUseAiGeneration}
            onClick={() => void handleRun()}
            className="w-full h-10 rounded-lg text-xs font-semibold gap-2"
          >
            {isRunning ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {statusText || "Processing..."}
              </>
            ) : (
              <>
                <Wand2 size={14} />
                {tab === "dialogue"
                  ? "Generate Dialogue"
                  : tab === "isolate"
                    ? "Deep Isolate Vocals"
                    : tab === "sts"
                      ? "Convert Voice"
                      : "Dub Audio"}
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
                          toast.error("Playback failed", "Could not play audio preview.");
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
                {resultSrt ? "Add Audio & Captions to Timeline" : "Add to Timeline"}
              </Button>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
