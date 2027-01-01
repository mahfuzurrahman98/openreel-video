import { useSapieLabAuthStore } from "./auth-store";

export interface SapieLabVoice {
  id: string;
  providerVoiceId: string;
  name: string;
  gender?: string;
  accent?: string;
  description?: string;
  isCloned?: boolean;
  isLimited?: boolean;
  userId?: string | null;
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

export interface SapieLabTaskItem {
  id: string;
  type: string;
  server?: string;
  status: string;
  expired?: boolean;
  errorMessage?: string | null;
  createdAt: string;
  payload?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
}

async function ensureAccessToken(): Promise<string | null> {
  const existing = useSapieLabAuthStore.getState().accessToken;
  if (existing) {
    return existing;
  }
  return await useSapieLabAuthStore.getState().refreshSession();
}

async function sapieLabFetch<T>(
  path: string,
  init?: Parameters<typeof fetch>[1],
): Promise<T> {
  let accessToken = await ensureAccessToken();
  if (!accessToken) {
    throw new Error("Sign in to SapieLab to connect your account and credits automatically.");
  }

  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const performRequest = async (token: string) => {
    const { apiBaseUrl } = useSapieLabAuthStore.getState();
    return await fetch(`${apiBaseUrl}/${path.replace(/^\/+/, "")}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init?.body && !isFormData ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  };

  let res = await performRequest(accessToken);

  if (res.status === 401) {
    const renewed = await useSapieLabAuthStore.getState().refreshSession({ clearOnFail: true });
    if (renewed) {
      accessToken = renewed;
      res = await performRequest(accessToken);
    }
  }

  if (res.status === 401) {
    useSapieLabAuthStore.getState().clearAuth();
    throw new Error("Your SapieLab session expired. Sign in to SapieLab to reconnect.");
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

function extractTaskId(data: unknown): { id: string; status: string } {
  const record = (data ?? {}) as { id?: string; status?: string; task?: { id?: string; status?: string } };
  const task = record.task ?? record;
  if (!task?.id) {
    throw new Error("SapieLab did not return a task ID.");
  }
  return { id: task.id, status: task.status ?? "processing" };
}

export async function fetchSapieLabVoices(
  search = "",
  options?: { scope?: "all" | "cloned"; limit?: number },
): Promise<SapieLabVoice[]> {
  const params = new URLSearchParams({ limit: String(options?.limit ?? 50) });
  if (search.trim()) {
    params.set("search", search.trim());
  }
  if (options?.scope === "cloned") {
    params.set("type", "cloned");
  }
  const data = await sapieLabFetch<{ voices?: SapieLabVoice[] }>(`voices?${params.toString()}`);
  const list = data?.voices ?? [];
  return options?.scope === "cloned" ? list.filter((v) => v.isCloned) : list;
}

export async function generateSapieLabTts(
  payload: SapieLabTtsGenerateInput,
): Promise<{ id: string; status: string }> {
  const data = await sapieLabFetch<unknown>("tts/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return extractTaskId(data);
}

export async function autoTagSapieLabScript(payload: {
  text: string;
  model?: string;
  stability?: number;
  similarity?: number;
  tagMode?: "elevenlabs" | "elevenlabs-cloned";
  voice?: {
    name?: string;
    description?: string;
    gender?: string;
  };
}): Promise<{ taggedText: string; tagsApplied?: number }> {
  return await sapieLabFetch<{ taggedText: string; tagsApplied?: number }>("tts/auto-tag", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function submitSapieLabStt(input: {
  file: File;
  title: string;
  languageCode?: string;
  tagAudioEvents?: boolean;
}): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("title", input.title.slice(0, 255));
  form.append("tagAudioEvents", String(input.tagAudioEvents ?? true));
  if (input.languageCode && input.languageCode !== "auto") {
    form.append("languageCode", input.languageCode);
  }
  const data = await sapieLabFetch<unknown>("stt", { method: "POST", body: form });
  return extractTaskId(data);
}

export async function generateSapieLabSfx(input: {
  title: string;
  text: string;
  durationSeconds: number;
  promptInfluence?: number;
  loop?: boolean;
}): Promise<{ id: string; status: string }> {
  const data = await sapieLabFetch<unknown>("sfx/generate", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return extractTaskId(data);
}

export async function generateSapieLabMusic(input: {
  title: string;
  tags?: string;
  lyrics?: string;
  vocalGender?: "f" | "m";
}): Promise<{ id: string; status: string }> {
  const data = await sapieLabFetch<unknown>("music/generate", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return extractTaskId(data);
}

export async function submitSapieLabIsolation(input: {
  file: File;
  title: string;
}): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("title", input.title.slice(0, 100));
  const data = await sapieLabFetch<unknown>("isolation/generate", {
    method: "POST",
    body: form,
  });
  return extractTaskId(data);
}

export async function submitSapieLabSts(input: {
  file: File;
  title: string;
  voiceId: string;
  model?: string;
  removeBackgroundNoise?: boolean;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  useSpeakerBoost?: boolean;
}): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("title", input.title.slice(0, 255));
  form.append("voiceId", input.voiceId);
  form.append("model", input.model ?? "eleven_multilingual_sts_v2");
  form.append("removeBackgroundNoise", String(input.removeBackgroundNoise ?? true));
  form.append("stability", String(input.stability ?? 0.5));
  form.append("similarityBoost", String(input.similarityBoost ?? 0.75));
  form.append("style", String(input.style ?? 0.2));
  form.append("useSpeakerBoost", String(input.useSpeakerBoost ?? true));
  const data = await sapieLabFetch<unknown>("sts", { method: "POST", body: form });
  return extractTaskId(data);
}

export async function generateSapieLabDialogue(input: {
  title: string;
  blocks: Array<{ voiceId: string; text: string; language?: string }>;
  model: "eleven_v3" | "eleven_v4" | "eleven_v4_turbo";
  pauseBetweenTurns?: number;
  stability?: number;
  similarity?: number;
  withTranscript?: boolean;
}): Promise<{ id: string; status: string }> {
  const data = await sapieLabFetch<unknown>("dialogue/generate", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return extractTaskId(data);
}

export async function submitSapieLabDubbing(input: {
  file: File;
  title: string;
  sourceLang: string;
  targetLang: string;
  voiceId: string;
}): Promise<{ id: string; status: string }> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("title", input.title.slice(0, 255));
  form.append("sourceLang", input.sourceLang);
  form.append("targetLang", input.targetLang);
  form.append("voiceId", input.voiceId);
  const data = await sapieLabFetch<unknown>("dubbing", { method: "POST", body: form });
  return extractTaskId(data);
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Cancelled"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new Error("Cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function pollSapieLabTask(
  taskId: string,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
  maxAttempts = 120,
): Promise<SapieLabTaskItem> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new Error("Cancelled");
    }

    const statusData = await sapieLabFetch<{
      status?: string | { status?: string; errorMessage?: string | null };
      errorMessage?: string | null;
    }>(`tasks/${encodeURIComponent(taskId)}/status`, { signal });

    const nested =
      typeof statusData?.status === "object" && statusData.status !== null
        ? statusData.status
        : statusData;
    const rawStatus =
      typeof nested?.status === "string"
        ? nested.status
        : typeof statusData?.status === "string"
          ? statusData.status
          : "processing";
    const status = rawStatus.toLowerCase();
    const errorMessage =
      typeof nested?.errorMessage === "string"
        ? nested.errorMessage
        : typeof statusData?.errorMessage === "string"
          ? statusData.errorMessage
          : undefined;

    onStatus?.(status);

    if (status === "failed") {
      throw new Error(errorMessage || "Task failed");
    }

    if (status === "completed") {
      const detail = await fetchSapieLabTaskDetails(taskId);
      if (!detail) {
        throw new Error("Completed task could not be loaded.");
      }
      return detail;
    }

    await abortableSleep(2500, signal);
  }

  throw new Error("Timed out waiting for SapieLab task. You can import it later from SapieLab Library.");
}

export async function pollSapieLabTtsTask(
  taskId: string,
  onStatus?: (status: string) => void,
  signal?: AbortSignal,
): Promise<SapieLabTtsResult> {
  const task = await pollSapieLabTask(taskId, onStatus, signal, 90);
  const result = (task.result ?? {}) as Record<string, unknown>;
  const audioUrl = typeof result.audioUrl === "string" ? result.audioUrl : null;
  if (!audioUrl) {
    throw new Error("Completed task did not return an audio URL");
  }
  return {
    taskId,
    audioUrl,
    transcriptSrt: typeof result.transcriptSrt === "string" ? result.transcriptSrt : null,
  };
}

const PROTECTED_MUSIC_PATH_REGEX = /^\/(?:api\/v1\/)?music\/audio\/[^/]+\/\d+$/;

export function resolveProtectedMusicUrl(rawAudioUrl: string, apiBaseUrl: string): string | null {
  const trimmed = rawAudioUrl.trim();
  if (PROTECTED_MUSIC_PATH_REGEX.test(trimmed)) {
    const cleanPath = trimmed.replace(/^\/+/, "").replace(/^api\/v1\//, "");
    return `${apiBaseUrl}/${cleanPath}`;
  }
  try {
    const parsed = new URL(trimmed);
    const apiOrigin = new URL(apiBaseUrl).origin;
    if (parsed.origin === apiOrigin && PROTECTED_MUSIC_PATH_REGEX.test(parsed.pathname)) {
      return parsed.toString();
    }
  } catch {
    // invalid absolute URL
  }
  return null;
}

export async function fetchSapieLabAudioBlob(
  rawAudioUrl: string,
  options?: { authRequired?: boolean },
): Promise<Blob> {
  const { appOrigin, apiBaseUrl, clearAuth } = useSapieLabAuthStore.getState();

  const protectedMusicUrl = resolveProtectedMusicUrl(rawAudioUrl, apiBaseUrl);
  if (protectedMusicUrl) {
    let token = await ensureAccessToken();
    if (!token) {
      throw new Error("Sign in to SapieLab to connect your account and credits automatically.");
    }
    let res = await fetch(protectedMusicUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      const renewed = await useSapieLabAuthStore.getState().refreshSession({ clearOnFail: true });
      if (renewed) {
        token = renewed;
        res = await fetch(protectedMusicUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
    if (res.status === 401) {
      clearAuth();
      throw new Error("Your SapieLab session expired. Sign in to SapieLab to reconnect.");
    }
    if (!res.ok) {
      throw new Error(`Failed to download protected audio (${res.status})`);
    }
    return await res.blob();
  }

  if (options?.authRequired) {
    throw new Error("Refusing to send credentials to an unrecognized audio URL.");
  }

  const alreadyProxied = rawAudioUrl.includes("/api/audio-proxy?");
  const trimmed = rawAudioUrl.trim();
  const isHttp = trimmed.startsWith("http://") || trimmed.startsWith("https://");
  const isRelative = trimmed.startsWith("/");
  if (!isHttp && !isRelative) {
    throw new Error("Unsupported audio URL scheme.");
  }
  const absoluteUrl = isHttp
    ? trimmed
    : `${apiBaseUrl.replace(/\/api\/v1\/?$/, "")}${trimmed}`;
  const proxiedUrl =
    !alreadyProxied && appOrigin
      ? `${appOrigin}/api/audio-proxy?url=${encodeURIComponent(absoluteUrl)}`
      : absoluteUrl;

  try {
    const res = await fetch(proxiedUrl);
    if (res.ok) {
      return await res.blob();
    }
    if (proxiedUrl === absoluteUrl) {
      throw new Error(`Failed to download generated audio (${res.status})`);
    }
  } catch (err) {
    if (proxiedUrl === absoluteUrl) {
      throw err;
    }
  }

  const directRes = await fetch(absoluteUrl);
  if (directRes.ok) {
    return await directRes.blob();
  }
  throw new Error(`Failed to download generated audio (${directRes.status})`);
}

export async function fetchSapieLabTaskSrt(taskId: string): Promise<string> {
  let token = await ensureAccessToken();
  if (!token) {
    throw new Error("Sign in to SapieLab to connect your account and credits automatically.");
  }
  const doFetch = async (authToken: string) => {
    const { apiBaseUrl } = useSapieLabAuthStore.getState();
    return await fetch(
      `${apiBaseUrl}/tasks/${encodeURIComponent(taskId)}/export?format=srt`,
      {
        headers: { Authorization: `Bearer ${authToken}` },
      },
    );
  };
  let res = await doFetch(token);
  if (res.status === 401) {
    const renewed = await useSapieLabAuthStore.getState().refreshSession({ clearOnFail: true });
    if (renewed) {
      token = renewed;
      res = await doFetch(token);
    }
  }
  if (res.status === 401) {
    useSapieLabAuthStore.getState().clearAuth();
    throw new Error("Your SapieLab session expired. Sign in to SapieLab to reconnect.");
  }
  if (!res.ok) {
    throw new Error(`Failed to export SRT subtitles (${res.status})`);
  }
  return await res.text();
}

export async function fetchSapieLabTasks(params?: {
  page?: number;
  limit?: number;
  type?: string;
  search?: string;
}): Promise<{ items: SapieLabTaskItem[]; total: number; totalPages: number }> {
  const qs = new URLSearchParams({
    status: "completed",
    limit: String(params?.limit ?? 20),
    page: String(params?.page ?? 1),
  });
  if (params?.type && params.type !== "all") {
    qs.set("type", params.type);
  }
  if (params?.search?.trim()) {
    qs.set("search", params.search.trim());
  }
  const data = await sapieLabFetch<{
    items?: SapieLabTaskItem[];
    meta?: { totalItems?: number; total?: number; totalPages?: number };
  }>(`tasks?${qs.toString()}`);
  return {
    items: data?.items ?? [],
    total: data?.meta?.totalItems ?? data?.meta?.total ?? 0,
    totalPages: data?.meta?.totalPages ?? 1,
  };
}

export async function fetchSapieLabTaskDetails(
  taskId: string,
): Promise<SapieLabTaskItem | null> {
  const data = await sapieLabFetch<{ task?: SapieLabTaskItem }>(
    `tasks/${encodeURIComponent(taskId)}`,
  );
  return data?.task ?? null;
}

export interface SapieLabSystemSettings {
  tts_apex_11l_enabled?: boolean;
  tts_pulse_11l_enabled?: boolean;
  tts_neuron_11l_enabled?: boolean;
  tts_auralis_11l_enabled?: boolean;
  tts_kotha_11l_enabled?: boolean;
  tts_ragini_11l_enabled?: boolean;
  tts_shobdo_11l_enabled?: boolean;
  voice_cloning_enabled?: boolean;
  [key: string]: unknown;
}

export async function fetchSapieLabSystemSettings(): Promise<SapieLabSystemSettings> {
  const data = await sapieLabFetch<{ settings?: SapieLabSystemSettings }>(
    "system-settings",
  );
  return data?.settings ?? {};
}
