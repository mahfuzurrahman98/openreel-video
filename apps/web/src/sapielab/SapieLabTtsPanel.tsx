import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Card,
  Input,
  Label as ShadcnLabel,
  Textarea as ShadcnTextarea,
  cn,
} from "@openreel/ui";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sliders,
  Subtitles,
} from "@/icons/lucide-compat";
import { useProjectStore } from "../stores/project-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import {
  fetchSapieLabAudioBlob,
  fetchSapieLabVoices,
  generateSapieLabTts,
  pollSapieLabTtsTask,
  type SapieLabVoice,
} from "./api";

type TtsMode = "global" | "bangla";

const GLOBAL_MODELS = [
  { id: "eleven_multilingual_v2", label: "Multilingual V2" },
  { id: "eleven_v4", label: "V4" },
  { id: "eleven_flash_v2_5", label: "Flash v2.5" },
  { id: "eleven_turbo_v2_5", label: "Turbo v2.5" },
] as const;

const BANGLA_MODELS = [
  { id: "eleven_v3", label: "Bangla V3" },
  { id: "eleven_v4", label: "Bangla V4" },
] as const;

export const SapieLabTtsPanel: React.FC = () => {
  const {
    accessToken,
    appOrigin,
    creditBalance,
    planLabel,
    canUseAiGeneration,
    isLoadingBilling,
    refreshBilling,
  } = useSapieLabAuthStore();

  const [mode, setMode] = useState<TtsMode>("global");
  const [model, setModel] = useState<string>("eleven_multilingual_v2");
  const [voices, setVoices] = useState<SapieLabVoice[]>([]);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [isLoadingVoices, setIsLoadingVoices] = useState(false);

  const [text, setText] = useState("");
  const [withTranscript, setWithTranscript] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [stability, setStability] = useState(0.5);
  const [similarity, setSimilarity] = useState(0.75);
  const [speed, setSpeed] = useState(1.0);
  const [styleExaggeration, setStyleExaggeration] = useState(0.0);
  const [speakerBoost, setSpeakerBoost] = useState(true);

  const [isGenerating, setIsGenerating] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultAudioUrl, setResultAudioUrl] = useState<string | null>(null);
  const [resultSrt, setResultSrt] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState("SapieLab Voiceover");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAddingToTimeline, setIsAddingToTimeline] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isConnected = Boolean(accessToken);
  const modelOptions = mode === "bangla" ? BANGLA_MODELS : GLOBAL_MODELS;

  useEffect(() => {
    if (!isConnected) return;
    void refreshBilling();
  }, [isConnected, refreshBilling]);

  useEffect(() => {
    if (!isConnected) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setIsLoadingVoices(true);
      void fetchSapieLabVoices(voiceSearch)
        .then((list) => {
          if (cancelled) return;
          setVoices(list);
          if (!selectedVoiceId && list.length > 0) {
            setSelectedVoiceId(list[0].providerVoiceId || list[0].id);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Failed to load voices");
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoadingVoices(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isConnected, voiceSearch, selectedVoiceId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (resultAudioUrl) {
        URL.revokeObjectURL(resultAudioUrl);
      }
    };
  }, [resultAudioUrl]);

  const handleModeChange = (nextMode: TtsMode) => {
    setMode(nextMode);
    setModel(nextMode === "bangla" ? "eleven_v3" : "eleven_multilingual_v2");
  };

  const charCount = text.trim().length;
  const estimatedCredits = useMemo(() => {
    if (charCount === 0) return 0;
    return Math.ceil(charCount * (withTranscript ? 1.25 : 1.0));
  }, [charCount, withTranscript]);

  const insufficientCredits =
    creditBalance !== null && estimatedCredits > 0 && estimatedCredits > creditBalance;

  const isMultilingualV2 = model === "eleven_multilingual_v2";
  const isTurboOrFlash = model === "eleven_flash_v2_5" || model === "eleven_turbo_v2_5";
  const showSpeed = mode === "global" && (isMultilingualV2 || isTurboOrFlash);
  const showStyleAndBoost = mode === "global" && isMultilingualV2;

  const handleGenerate = async () => {
    if (!isConnected || !text.trim() || !selectedVoiceId || isGenerating) return;
    if (insufficientCredits) {
      setError(`Requires ${estimatedCredits.toLocaleString()} credits, but you only have ${creditBalance?.toLocaleString()} left.`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setError(null);
    setStatusText("Submitting to SapieLab...");

    try {
      const title = text.trim().slice(0, 48) || "SapieLab Voiceover";
      const created = await generateSapieLabTts({
        title,
        text: text.trim(),
        voiceId: selectedVoiceId,
        model,
        server: mode === "bangla" ? "tts-kotha-11l" : undefined,
        language: mode === "bangla" ? "bn" : "auto",
        stability,
        similarity,
        ...(showSpeed ? { speed } : {}),
        ...(showStyleAndBoost ? { styleExaggeration, speakerBoost } : {}),
        withTranscript,
      });

      setStatusText("Synthesizing audio...");
      const completed = await pollSapieLabTtsTask(
        created.id,
        (status) => setStatusText(`Status: ${status}...`),
        controller.signal,
      );

      setStatusText("Downloading audio...");
      const blob = await fetchSapieLabAudioBlob(completed.audioUrl);

      if (resultAudioUrl) {
        URL.revokeObjectURL(resultAudioUrl);
      }
      const nextUrl = URL.createObjectURL(blob);
      setResultBlob(blob);
      setResultAudioUrl(nextUrl);
      setResultSrt(completed.transcriptSrt ?? null);
      setResultTitle(title);
      setIsPlaying(false);

      void refreshBilling();
      toast.success("SapieLab speech ready", "Preview or add it directly to your timeline.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to generate speech";
      setError(msg);
      toast.error("TTS generation failed", msg);
    } finally {
      setIsGenerating(false);
      setStatusText(null);
    }
  };

  const handleTogglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !resultAudioUrl) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      void audio.play();
      setIsPlaying(true);
    }
  };

  const handleAddToTimeline = async () => {
    if (!resultBlob || isAddingToTimeline) return;
    setIsAddingToTimeline(true);
    try {
      const safeName =
        resultTitle
          .replace(/[^a-zA-Z0-9._-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 48) || "sapielab-voiceover";
      const audioFile = new File([resultBlob], `${safeName}.mp3`, {
        type: resultBlob.type || "audio/mpeg",
      });

      const store = useProjectStore.getState();
      const beforeIds = new Set(store.project.mediaLibrary.items.map((item) => item.id));
      const importResult = await store.importMedia(audioFile);
      if (!importResult.success) {
        throw new Error(importResult.error?.message || "Failed to import audio");
      }

      const afterItems = useProjectStore.getState().project.mediaLibrary.items;
      const importedItem =
        afterItems.find((item) => !beforeIds.has(item.id)) ??
        afterItems[afterItems.length - 1];
      if (importedItem) {
        await useProjectStore.getState().placeMediaClip(importedItem.id, undefined, 0);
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
    } catch (err: unknown) {
      toast.error(
        "Could not add to timeline",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setIsAddingToTimeline(false);
    }
  };

  const handleDownload = () => {
    if (!resultAudioUrl) return;
    const link = document.createElement("a");
    link.href = resultAudioUrl;
    link.download = `${resultTitle.slice(0, 32).replace(/\s+/g, "-") || "sapielab-tts"}.mp3`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-3 w-full min-w-0 max-w-full">
      <audio
        ref={audioRef}
        src={resultAudioUrl ?? undefined}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />

      {/* SapieLab TTS Header + Credits Pill */}
      <Card className="min-w-0 rounded-[7px] shadow-none bg-primary/10 text-fg p-2.5 flex items-center justify-between gap-2 border border-primary/30">
        <div className="flex items-center gap-2 min-w-0">
          <Mic size={16} className="text-primary shrink-0" aria-hidden />
          <div className="min-w-0">
            <span className="text-fg font-bold block text-[11px] truncate">
              SapieLab TTS
            </span>
            <span className="text-fg-2 font-normal block text-[10px] truncate">
              {isConnected
                ? creditBalance !== null
                  ? `${creditBalance.toLocaleString()} credits${planLabel ? ` · ${planLabel}` : ""}`
                  : "Connected to SapieLab"
                : "Not connected to SapieLab"}
            </span>
          </div>
        </div>
        {isConnected && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void refreshBilling()}
            disabled={isLoadingBilling}
            title="Refresh credit balance"
            className="h-7 w-7 shrink-0 text-fg-3 hover:text-fg"
          >
            <RefreshCw size={13} className={isLoadingBilling ? "animate-spin" : ""} />
          </Button>
        )}
      </Card>

      {!isConnected ? (
        <Card className="min-w-0 rounded-[7px] shadow-none bg-bg-1 text-fg p-3 space-y-2.5 border border-border">
          <p className="text-[11px] text-fg-2 leading-relaxed">
            Open Video Studio from your SapieLab dashboard (or click <strong>Edit in Video</strong>{" "}
            on any TTS task) to connect your SapieLab credits automatically.
          </p>
          <Button
            type="button"
            size="sm"
            className="w-full h-8 text-xs gap-1.5"
            onClick={() => window.open(`${appOrigin}/app/tts`, "_blank", "noopener")}
          >
            <ExternalLink size={13} />
            Open SapieLab
          </Button>
        </Card>
      ) : (
        <>
          {!canUseAiGeneration && (
            <Card className="min-w-0 rounded-[7px] shadow-none bg-status-warning/10 text-fg p-2 border border-amber-500/30 flex items-center justify-between gap-2">
              <span className="text-[10px] text-amber-400">
                No active plan or credits left.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => window.open(`${appOrigin}/app/plans`, "_blank", "noopener")}
              >
                View Plans
              </Button>
            </Card>
          )}

          {/* Mode Toggle: Global vs Bangla TTS */}
          <div className="grid grid-cols-2 gap-1 rounded-[7px] bg-bg-2 p-1 border border-border">
            <button
              type="button"
              onClick={() => handleModeChange("global")}
              className={cn(
                "rounded-[5px] py-1 text-[11px] font-medium transition-colors",
                mode === "global"
                  ? "bg-bg-1 text-fg shadow-sm"
                  : "text-fg-3 hover:text-fg",
              )}
            >
              Global TTS
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("bangla")}
              className={cn(
                "rounded-[5px] py-1 text-[11px] font-medium transition-colors",
                mode === "bangla"
                  ? "bg-bg-1 text-fg shadow-sm"
                  : "text-fg-3 hover:text-fg",
              )}
            >
              Bangla TTS
            </button>
          </div>

          {/* Model Selector */}
          <div className="space-y-1">
            <ShadcnLabel className="block text-[11px] font-medium text-text-secondary">
              Model
            </ShadcnLabel>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full h-8 rounded-[7px] border border-border bg-bg-1 px-2.5 text-xs text-fg outline-none focus:border-accent"
            >
              {modelOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Voice Search + Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <ShadcnLabel className="block text-[11px] font-medium text-text-secondary">
                Voice
              </ShadcnLabel>
              {isLoadingVoices && (
                <Loader2 size={11} className="animate-spin text-fg-3" />
              )}
            </div>
            <Input
              value={voiceSearch}
              onChange={(e) => setVoiceSearch(e.target.value)}
              placeholder="Search SapieLab voices..."
              className="h-7 text-xs bg-bg-1"
            />
            <select
              value={selectedVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              className="w-full h-8 rounded-[7px] border border-border bg-bg-1 px-2.5 text-xs text-fg outline-none focus:border-accent"
            >
              {voices.length === 0 ? (
                <option value="">
                  {isLoadingVoices ? "Loading voices..." : "No voices found"}
                </option>
              ) : (
                voices.map((v) => (
                  <option key={v.id} value={v.providerVoiceId || v.id}>
                    {v.name}
                    {v.gender ? ` · ${v.gender}` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Script Input */}
          <div className="space-y-1.5">
            <ShadcnLabel className="block text-[11px] font-medium text-text-secondary">
              Script
            </ShadcnLabel>
            <ShadcnTextarea
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              placeholder={
                mode === "bangla"
                  ? "আপনার বাংলা স্ক্রিপ্ট লিখুন..."
                  : "Enter the script to synthesize with SapieLab..."
              }
              rows={4}
              maxLength={45000}
              className="w-full min-h-[5.5rem] resize-y rounded-[7px] border border-border bg-bg-1 px-2.5 py-1.5 text-xs text-fg leading-5 outline-none focus:border-accent"
            />
            <div className="flex items-center justify-between text-[10px] text-fg-3">
              <span>{charCount.toLocaleString()} chars</span>
              <span className={insufficientCredits ? "text-red-400 font-semibold" : "text-primary font-medium"}>
                ~{estimatedCredits.toLocaleString()} credits
              </span>
            </div>
          </div>

          {/* SRT Captions Toggle */}
          <label className="flex items-center justify-between gap-2 rounded-[7px] border border-border bg-bg-1 px-2.5 py-2 cursor-pointer">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-fg-2">
              <Subtitles size={13} className="text-primary" />
              Include Captions (.SRT, +25%)
            </span>
            <input
              type="checkbox"
              checked={withTranscript}
              onChange={(e) => setWithTranscript(e.target.checked)}
              className="accent-primary"
            />
          </label>

          {/* Collapsible Voice Settings */}
          <div className="rounded-[7px] border border-border bg-bg-1 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full flex items-center justify-between px-2.5 py-2 text-[11px] font-medium text-fg-2 hover:bg-bg-2 transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Sliders size={12} />
                Voice Settings
              </span>
              {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {showAdvanced && (
              <div className="border-t border-border p-2.5 space-y-2.5 text-[11px]">
                <div className="space-y-1">
                  <div className="flex justify-between text-fg-2">
                    <span>Stability</span>
                    <span className="font-mono">{Math.round(stability * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={stability}
                    onChange={(e) => setStability(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-fg-2">
                    <span>Similarity</span>
                    <span className="font-mono">{Math.round(similarity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={similarity}
                    onChange={(e) => setSimilarity(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
                {showSpeed && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-fg-2">
                      <span>Speed</span>
                      <span className="font-mono">{speed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.2}
                      step={0.05}
                      value={speed}
                      onChange={(e) => setSpeed(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>
                )}
                {showStyleAndBoost && (
                  <>
                    <div className="space-y-1">
                      <div className="flex justify-between text-fg-2">
                        <span>Style Exaggeration</span>
                        <span className="font-mono">
                          {Math.round(styleExaggeration * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={styleExaggeration}
                        onChange={(e) => setStyleExaggeration(Number(e.target.value))}
                        className="w-full accent-primary"
                      />
                    </div>
                    <label className="flex items-center justify-between text-fg-2 cursor-pointer">
                      <span>Speaker Boost</span>
                      <input
                        type="checkbox"
                        checked={speakerBoost}
                        onChange={(e) => setSpeakerBoost(e.target.checked)}
                        className="accent-primary"
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </div>

          {error && (
            <Card className="min-w-0 rounded-[7px] shadow-none bg-status-error/10 text-fg p-2 flex items-start gap-1.5 border border-red-500/30">
              <AlertTriangle size={13} className="text-red-400 shrink-0 mt-0.5" />
              <span className="text-[10px] text-red-400 break-words">{error}</span>
            </Card>
          )}

          {/* Generate Button */}
          <Button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={
              isGenerating ||
              !text.trim() ||
              !selectedVoiceId ||
              !canUseAiGeneration ||
              insufficientCredits
            }
            className="w-full h-8 text-xs font-semibold gap-1.5"
          >
            {isGenerating ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                {statusText || "Generating..."}
              </>
            ) : (
              <>
                <Mic size={13} />
                Generate Speech ({estimatedCredits.toLocaleString()} cr)
              </>
            )}
          </Button>

          {/* Generated Result Actions */}
          {resultAudioUrl && (
            <Card className="min-w-0 rounded-[7px] shadow-none bg-bg-1 border border-primary/30 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-fg truncate">
                  {resultTitle}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={handleTogglePlayback}
                    className="h-7 w-7"
                    title={isPlaying ? "Pause preview" : "Play preview"}
                  >
                    {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={handleDownload}
                    className="h-7 w-7"
                    title="Download MP3"
                  >
                    <Download size={12} />
                  </Button>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleAddToTimeline()}
                disabled={isAddingToTimeline}
                className="w-full h-7 text-[11px] font-semibold gap-1.5"
              >
                {isAddingToTimeline ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Plus size={12} />
                )}
                {resultSrt ? "Add Audio & Captions to Timeline" : "Add to Timeline"}
              </Button>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
