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
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  Sliders,
  Sparkles,
  Subtitles,
} from "@/icons/lucide-compat";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { importCaptionFiles } from "../services/caption-file-import";
import { useSapieLabAuthStore } from "./auth-store";
import {
  autoTagSapieLabScript,
  fetchSapieLabAudioBlob,
  fetchSapieLabVoices,
  generateSapieLabTts,
  pollSapieLabTtsTask,
  type SapieLabVoice,
} from "./api";
import {
  SapieLabNotConnectedCard,
  SapieLabPanelHeader,
  SapieLabPlanWarning,
} from "./SapieLabConnectCard";

type TtsMode = "global" | "bangla" | "cloned";

const GLOBAL_SERVERS = [
  { id: "tts-apex-11l", label: "Apex (Default)" },
  { id: "tts-pulse-11l", label: "Pulse" },
  { id: "tts-neuron-11l", label: "Neuron" },
  { id: "tts-auralis-11l", label: "Auralis" },
] as const;

const BANGLA_SERVERS = [
  { id: "tts-kotha-11l", label: "Kotha (Default)" },
  { id: "tts-ragini-11l", label: "Ragini" },
  { id: "tts-shobdo-11l", label: "Shobdo" },
] as const;

const GLOBAL_MODELS = [
  { id: "eleven_multilingual_v2", label: "Multilingual V2" },
  { id: "eleven_v4", label: "V4" },
  { id: "eleven_v4_turbo", label: "V4 Turbo" },
  { id: "eleven_v3", label: "V3" },
  { id: "eleven_flash_v2_5", label: "Flash v2.5" },
  { id: "eleven_turbo_v2_5", label: "Turbo v2.5" },
] as const;

const BANGLA_MODELS = [
  { id: "eleven_v3", label: "V3" },
  { id: "eleven_v4", label: "V4" },
  { id: "eleven_v4_turbo", label: "V4 Turbo" },
] as const;

const CLONED_MODELS = [{ id: "eleven_v4", label: "V4" }] as const;

const LANGUAGE_OPTIONS = [
  { code: "auto", label: "Auto-detect" },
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

export const SapieLabTtsPanel: React.FC = () => {
  const {
    accessToken,
    creditBalance,
    canUseAiGeneration,
    refreshBilling,
  } = useSapieLabAuthStore();

  const [mode, setMode] = useState<TtsMode>("global");
  const [server, setServer] = useState<string>("tts-apex-11l");
  const [model, setModel] = useState<string>("eleven_multilingual_v2");
  const [language, setLanguage] = useState<string>("auto");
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

  const [isAutoTagging, setIsAutoTagging] = useState(false);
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
  const activeUrlRef = useRef<string | null>(null);

  const isConnected = Boolean(accessToken);
  const modelOptions =
    mode === "bangla"
      ? BANGLA_MODELS
      : mode === "cloned"
        ? CLONED_MODELS
        : GLOBAL_MODELS;
  const serverOptions = mode === "bangla" ? BANGLA_SERVERS : GLOBAL_SERVERS;

  const selectedVoice = useMemo(
    () => voices.find((v) => (v.providerVoiceId || v.id) === selectedVoiceId),
    [voices, selectedVoiceId],
  );

  useEffect(() => {
    if (!isConnected) return;
    void refreshBilling();
  }, [isConnected, refreshBilling]);

  useEffect(() => {
    if (!isConnected) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setIsLoadingVoices(true);
      void fetchSapieLabVoices(voiceSearch, {
        scope: mode === "cloned" ? "cloned" : "all",
      })
        .then((list) => {
          if (cancelled) return;
          setVoices(list);
          setSelectedVoiceId((prev) =>
            list.length > 0 && list.some((v) => (v.providerVoiceId || v.id) === prev)
              ? prev
              : list[0]
                ? list[0].providerVoiceId || list[0].id
                : "",
          );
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
  }, [isConnected, voiceSearch, mode]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  const handleModeChange = (nextMode: TtsMode) => {
    setMode(nextMode);
    setSelectedVoiceId("");
    setError(null);
    if (nextMode === "bangla") {
      setServer("tts-kotha-11l");
      setModel("eleven_v3");
      setLanguage("bn");
    } else if (nextMode === "cloned") {
      setServer("tts-imprint-11l");
      setModel("eleven_v4");
      setLanguage("auto");
    } else {
      setServer("tts-apex-11l");
      setModel("eleven_multilingual_v2");
      setLanguage("auto");
    }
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

  const handleAutoTag = async () => {
    if (!text.trim() || isAutoTagging) return;
    setIsAutoTagging(true);
    setError(null);
    try {
      const res = await autoTagSapieLabScript({
        text: text.trim(),
        model,
        stability,
        similarity,
        tagMode: mode === "cloned" ? "elevenlabs-cloned" : "elevenlabs",
        voice: selectedVoice
          ? {
              name: selectedVoice.name,
              description: selectedVoice.description,
              gender: selectedVoice.gender,
            }
          : undefined,
      });
      if (res.taggedText) {
        setText(res.taggedText);
        toast.success(
          "Script enhanced",
          res.tagsApplied
            ? `Added ${res.tagsApplied} expression tag${res.tagsApplied === 1 ? "" : "s"}.`
            : "Applied vocal direction tags.",
        );
      }
    } catch (err: unknown) {
      toast.error(
        "Auto-tag failed",
        err instanceof Error ? err.message : "Could not enhance script.",
      );
    } finally {
      setIsAutoTagging(false);
    }
  };

  const handleGenerate = async () => {
    if (!isConnected || !text.trim() || !selectedVoiceId || isGenerating) return;
    if (insufficientCredits) {
      setError(
        `Requires ${estimatedCredits.toLocaleString()} credits, but you only have ${creditBalance?.toLocaleString()} left.`,
      );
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
        server,
        language: mode === "bangla" ? "bn" : language,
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

      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(blob);
      activeUrlRef.current = nextUrl;
      setResultBlob(blob);
      setResultAudioUrl(nextUrl);
      setResultSrt(completed.transcriptSrt ?? null);
      setResultTitle(title);
      setIsPlaying(false);

      void refreshBilling();
      toast.success("SapieLab speech ready", "Preview or add it directly to your timeline.");
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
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
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          setIsPlaying(false);
          toast.error("Playback failed", "Could not play generated audio.");
        });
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
      const importedItem = afterItems.find((item) => !beforeIds.has(item.id));
      if (importedItem) {
        const startAt = resultSrt
          ? 0
          : Math.max(0, useTimelineStore.getState().playheadPosition || 0);
        await useProjectStore.getState().placeMediaClip(importedItem.id, undefined, startAt);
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
    <div className="p-3.5 space-y-4 w-full min-w-0 max-w-full">
      <audio
        ref={audioRef}
        src={resultAudioUrl ?? undefined}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />

      <SapieLabPanelHeader icon={Mic} title="Text to Speech" />

      {!isConnected ? (
        <SapieLabNotConnectedCard description="Open SapieCut from your SapieLab dashboard (or click Open in SapieCut on any TTS task) to connect your SapieLab credits automatically." />
      ) : (
        <>
          <SapieLabPlanWarning />

          {/* Mode Toggle */}
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-bg-2 p-1 border border-border">
            {(
              [
                { id: "global", label: "Global" },
                { id: "bangla", label: "Bangla" },
                { id: "cloned", label: "Cloned" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleModeChange(opt.id)}
                className={cn(
                  "rounded-md py-1.5 text-xs font-medium transition-colors",
                  mode === opt.id
                    ? "bg-bg-1 text-fg shadow-sm"
                    : "text-fg-3 hover:text-fg",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Server & Model */}
          <div className="grid grid-cols-2 gap-2.5">
            {mode !== "cloned" && (
              <div className="space-y-1.5">
                <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                  Server
                </ShadcnLabel>
                <select
                  value={server}
                  onChange={(e) => setServer(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-bg-1 px-2.5 text-xs text-fg outline-none focus:border-primary"
                >
                  {serverOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={cn("space-y-1.5", mode === "cloned" && "col-span-2")}>
              <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                Model
              </ShadcnLabel>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-bg-1 px-2.5 text-xs text-fg outline-none focus:border-primary"
              >
                {modelOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Language Override */}
          {mode !== "bangla" && (
            <div className="space-y-1.5">
              <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                Language
              </ShadcnLabel>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-bg-1 px-3 text-xs text-fg outline-none focus:border-primary"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Voice Search + Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                {mode === "cloned" ? "Cloned Voice" : "Voice"}
              </ShadcnLabel>
              {isLoadingVoices && <Loader2 size={12} className="animate-spin text-fg-3" />}
            </div>
            <Input
              value={voiceSearch}
              onChange={(e) => setVoiceSearch(e.target.value)}
              placeholder={mode === "cloned" ? "Search cloned voices..." : "Search voices..."}
              className="h-9 px-3 text-xs bg-bg-1 rounded-lg"
            />
            <select
              value={selectedVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              className="w-full h-9 rounded-lg border border-border bg-bg-1 px-3 text-xs text-fg outline-none focus:border-primary"
            >
              {voices.length === 0 ? (
                <option value="">
                  {isLoadingVoices
                    ? "Loading voices..."
                    : mode === "cloned"
                      ? "No cloned voices yet"
                      : "No voices found"}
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

          {/* Script Input + AI Auto-Tag */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <ShadcnLabel className="block text-xs font-medium text-text-secondary">
                Script
              </ShadcnLabel>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleAutoTag()}
                disabled={!text.trim() || isAutoTagging || isGenerating}
                className="h-6 px-2 text-[11px] gap-1 text-primary hover:bg-primary/10"
                title="Add expressive vocal tags using SapieLab AI"
              >
                {isAutoTagging ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Sparkles size={11} />
                )}
                Enhance Script
              </Button>
            </div>
            <ShadcnTextarea
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              placeholder={
                mode === "bangla"
                  ? "আপনার বাংলা স্ক্রিপ্ট লিখুন..."
                  : "Enter the script to synthesize with SapieLab..."
              }
              rows={5}
              maxLength={45000}
              className="w-full min-h-[7rem] resize-y rounded-lg border border-border bg-bg-1 px-3 py-2.5 text-xs text-fg leading-relaxed outline-none focus:border-primary"
            />
            <div className="flex items-center justify-between pt-0.5 text-[11px] text-fg-3">
              <span>{charCount.toLocaleString()} chars</span>
              <span
                className={
                  insufficientCredits
                    ? "text-red-600 dark:text-red-400 font-semibold"
                    : "text-primary font-medium"
                }
              >
                ~{estimatedCredits.toLocaleString()} credits
              </span>
            </div>
          </div>

          {/* SRT Captions Toggle */}
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-1 px-3 py-2.5 cursor-pointer hover:bg-bg-2/50 transition-colors">
            <span className="flex items-center gap-2 text-xs font-medium text-fg-2">
              <Subtitles size={14} className="text-primary shrink-0" />
              Include Captions (.SRT, +25%)
            </span>
            <input
              type="checkbox"
              checked={withTranscript}
              onChange={(e) => setWithTranscript(e.target.checked)}
              className="size-4 accent-primary shrink-0"
            />
          </label>

          {/* Collapsible Voice Settings */}
          <div className="rounded-lg border border-border bg-bg-1 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium text-fg-2 hover:bg-bg-2 transition-colors"
            >
              <span className="flex items-center gap-2">
                <Sliders size={13} />
                Voice Settings
              </span>
              {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {showAdvanced && (
              <div className="border-t border-border p-3.5 space-y-3.5 text-xs">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-fg-2">
                    <span>Stability</span>
                    <span className="font-mono text-[11px]">{Math.round(stability * 100)}%</span>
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
                <div className="space-y-1.5">
                  <div className="flex justify-between text-fg-2">
                    <span>Similarity</span>
                    <span className="font-mono text-[11px]">{Math.round(similarity * 100)}%</span>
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
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-fg-2">
                      <span>Speed</span>
                      <span className="font-mono text-[11px]">{speed.toFixed(2)}x</span>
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
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-fg-2">
                        <span>Style Exaggeration</span>
                        <span className="font-mono text-[11px]">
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
                    <label className="flex items-center justify-between pt-0.5 text-fg-2 cursor-pointer">
                      <span>Speaker Boost</span>
                      <input
                        type="checkbox"
                        checked={speakerBoost}
                        onChange={(e) => setSpeakerBoost(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </div>

          {error && (
            <Card className="min-w-0 rounded-lg shadow-none bg-red-500/10 text-fg px-3 py-2.5 flex items-start gap-2 border border-red-500/30">
              <AlertTriangle size={14} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span className="text-[11px] text-red-600 dark:text-red-400 break-words leading-relaxed">
                {error}
              </span>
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
            className="w-full h-10 rounded-lg text-xs font-semibold gap-2"
          >
            {isGenerating ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {statusText || "Generating..."}
              </>
            ) : (
              <>
                <Mic size={14} />
                Generate Speech ({estimatedCredits.toLocaleString()} cr)
              </>
            )}
          </Button>

          {/* Generated Result Actions */}
          {resultAudioUrl && (
            <Card className="min-w-0 rounded-xl shadow-none bg-bg-1 border border-primary/30 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg truncate">{resultTitle}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={handleTogglePlayback}
                    className="h-8 w-8"
                    title={isPlaying ? "Pause preview" : "Play preview"}
                  >
                    {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={handleDownload}
                    className="h-8 w-8"
                    title="Download MP3"
                  >
                    <Download size={13} />
                  </Button>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleAddToTimeline()}
                disabled={isAddingToTimeline}
                className="w-full h-9 rounded-lg text-xs font-semibold gap-1.5"
              >
                {isAddingToTimeline ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Plus size={13} />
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
