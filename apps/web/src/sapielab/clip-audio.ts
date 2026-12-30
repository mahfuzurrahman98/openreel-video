import { useProjectStore } from "../stores/project-store";
import { decodeClipAudioBuffer } from "../utils/decode-clip-audio";

export interface TimelineAudioClipOption {
  clipId: string;
  mediaId: string;
  label: string;
  kind: "audio" | "video";
  startTime: number;
  duration: number;
  inPoint: number;
  outPoint: number;
}

export function listTimelineAudioClips(): TimelineAudioClipOption[] {
  const project = useProjectStore.getState().project;
  const mediaById = new Map(project.mediaLibrary.items.map((item) => [item.id, item]));
  const options: TimelineAudioClipOption[] = [];

  for (const track of project.timeline.tracks) {
    if (track.type !== "audio" && track.type !== "video") {
      continue;
    }
    for (const clip of track.clips) {
      const media = mediaById.get(clip.mediaId);
      if (!media || media.type === "image" || !media.blob) {
        continue;
      }
      options.push({
        clipId: clip.id,
        mediaId: clip.mediaId,
        label: media.name || (media.type === "video" ? "Video Clip" : "Audio Clip"),
        kind: media.type === "video" ? "video" : "audio",
        startTime: clip.startTime,
        duration: clip.duration,
        inPoint: clip.inPoint ?? 0,
        outPoint: clip.outPoint ?? clip.duration,
      });
    }
  }

  return options.sort((a, b) => a.startTime - b.startTime);
}

function encodeAudioBufferSliceToWav(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
): Blob {
  const sampleRate = buffer.sampleRate;
  const safeStart = Math.max(0, Math.min(buffer.duration, startSec));
  const safeEnd = Math.max(safeStart, Math.min(buffer.duration, endSec));
  const startFrame = Math.floor(safeStart * sampleRate);
  const endFrame = Math.max(startFrame + 1, Math.floor(safeEnd * sampleRate));
  const frameCount = endFrame - startFrame;
  const channelCount = Math.min(2, buffer.numberOfChannels);
  const bytesPerSample = 2;
  const dataByteLength = frameCount * channelCount * bytesPerSample;

  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < channelCount; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const idx = startFrame + frame;
    for (let ch = 0; ch < channelCount; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][idx] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

export async function extractTimelineClipAsWav(
  clipId: string,
): Promise<{ file: File; title: string; duration: number; startTime: number }> {
  const project = useProjectStore.getState().project;
  let foundClip:
    | {
        id: string;
        mediaId: string;
        startTime: number;
        duration: number;
        inPoint?: number;
        outPoint?: number;
      }
    | undefined;

  for (const track of project.timeline.tracks) {
    const candidate = track.clips.find((c) => c.id === clipId);
    if (candidate) {
      foundClip = candidate;
      break;
    }
  }

  if (!foundClip) {
    throw new Error("Selected clip was not found on the timeline.");
  }

  const media = project.mediaLibrary.items.find((item) => item.id === foundClip!.mediaId);
  if (!media?.blob) {
    throw new Error("Selected clip does not have readable local media data.");
  }

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await decodeClipAudioBuffer(ctx, media.blob, 0);
    if (decoded.failed || !decoded.buffer) {
      throw new Error("Could not extract audio stream from this clip.");
    }
    const startSec = foundClip.inPoint ?? 0;
    const endSec = foundClip.outPoint ?? Math.min(decoded.buffer.duration, startSec + foundClip.duration);
    const wavBlob = encodeAudioBufferSliceToWav(decoded.buffer, startSec, endSec);
    const baseName = (media.name || "clip")
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    const file = new File([wavBlob], `${baseName || "clip"}.wav`, { type: "audio/wav" });
    return {
      file,
      title: media.name.replace(/\.[^.]+$/, "") || "Clip Audio",
      duration: Math.max(0.1, endSec - startSec),
      startTime: foundClip.startTime,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}
