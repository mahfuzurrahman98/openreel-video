import { useSapieLabAuthStore } from "./auth-store";

export interface SapieLabVoice {
  id: string;
  providerVoiceId: string;
  name: string;
  gender?: string;
  accent?: string;
  isCloned?: boolean;
}

export interface SapieLabTtsGenerateInput {
  title: string;
  text: string;
  voiceId: string;
  model: string;
  server?: string;
  language?: string;
  stability?: number;
  similarity?: number;
  speed?: number;
  styleExaggeration?: number;
  speakerBoost?: boolean;
  withTranscript?: boolean;
}

export interface SapieLabTtsResult {
  taskId: string;
  audioUrl: string;
  transcriptSrt?: string | null;
}

async function sapieLabFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const { accessToken, apiBaseUrl, clearAuth } = useSapieLabAuthStore.getState();
  if (!accessToken) {
    throw new Error("Connect your SapieLab account first by opening Video Studio from SapieLab.");
  }

  const res = await fetch(`${apiBaseUrl}/${path.replace(/^\/+/, "")}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    clearAuth();
    throw new Error("Your SapieLab session expired. Re-open Video Studio from SapieLab.");
  }

  const json = (await res.json().catch(() => ({}))) as {
    message?: string;
    data?: T;
  };

  if (!res.ok) {
    throw new Error(json.message || `SapieLab API error (${res.status})`);
  }

  return json.data as T;
}

export async function fetchSapieLabVoices(search = ""): Promise<SapieLabVoice[]> {
  const params = new URLSearchParams({ limit: "40" });
  if (search.trim()) {
    params.set("search", search.trim());
  }
  const data = await sapieLabFetch<{ voices?: SapieLabVoice[] }>(`voices?${params.toString()}`);
  return data?.voices ?? [];
}

export async function generateSapieLabTts(
  payload: SapieLabTtsGenerateInput,
): Promise<{ id: string; status: string }> {
  return await sapieLabFetch<{ id: string; status: string }>("tts/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function pollSapieLabTtsTask(
  taskId: string,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
): Promise<SapieLabTtsResult> {
  const maxAttempts = 90; // ~3 minutes
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new Error("Generation cancelled");
    }

    const statusData = await sapieLabFetch<{
      status?: string;
      audioUrl?: string | null;
      transcriptSrt?: string | null;
      errorMessage?: string | null;
    }>(`tasks/${encodeURIComponent(taskId)}/status`);

    const status = (statusData?.status || "processing").toLowerCase();
    onStatus?.(status);

    if (status === "failed") {
      throw new Error(statusData?.errorMessage || "TTS generation failed");
    }

    if (status === "completed") {
      let audioUrl = statusData?.audioUrl || null;
      let transcriptSrt = statusData?.transcriptSrt || null;

      if (!audioUrl) {
        const detail = await sapieLabFetch<{
          task?: {
            result?: {
              audioUrl?: string | null;
              transcriptSrt?: string | null;
            };
          };
        }>(`tasks/${encodeURIComponent(taskId)}`);
        audioUrl = detail?.task?.result?.audioUrl ?? null;
        transcriptSrt = transcriptSrt ?? detail?.task?.result?.transcriptSrt ?? null;
      }

      if (!audioUrl) {
        throw new Error("Completed task did not return an audio URL");
      }

      return { taskId, audioUrl, transcriptSrt };
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 2000));
  }

  throw new Error("Timed out waiting for SapieLab TTS generation");
}

export async function fetchSapieLabAudioBlob(rawAudioUrl: string): Promise<Blob> {
  const { appOrigin } = useSapieLabAuthStore.getState();
  const proxiedUrl = appOrigin
    ? `${appOrigin}/api/audio-proxy?url=${encodeURIComponent(rawAudioUrl)}`
    : rawAudioUrl;

  const res = await fetch(proxiedUrl);
  if (!res.ok) {
    throw new Error(`Failed to download generated audio (${res.status})`);
  }
  return await res.blob();
}
