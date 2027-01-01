export type SapieLabAssetKind = "audio" | "subtitle" | "image" | "video";

export interface SapieLabMediaAsset {
  id: string;
  kind: SapieLabAssetKind;
  title: string;
  /** Direct or CORS-enabled URL for audio, image, video, or .srt download */
  url?: string;
  /** True when the asset URL is a protected SapieLab backend route requiring Bearer auth */
  authRequired?: boolean;
  mimeType?: string;
  /** Inline SRT content for subtitle assets */
  srtText?: string;
  /** Optional SapieLab task ID to fetch SRT from /tasks/:id/export?format=srt */
  exportSrtTaskId?: string;
  /** Defaults to true: automatically place imported media onto the timeline */
  autoAddToTimeline?: boolean;
}

export type SapieLabInboundMessage =
  | {
      type: "sapielab:auth";
      accessToken: string;
      apiBaseUrl: string;
      appOrigin: string;
      user?: {
        id?: string;
        email?: string;
        firstName?: string;
        lastName?: string;
      } | null;
    }
  | {
      type: "sapielab:import-assets";
      assets: SapieLabMediaAsset[];
    }
  | {
      type: "sapielab:set-theme";
      theme: "light" | "dark";
    }
  | {
      type: "sapielab:ping";
    };

export type SapieLabOutboundMessage =
  | {
      type: "sapielab:editor-ready";
    }
  | {
      type: "sapielab:import-complete";
      importedCount: number;
      failedCount: number;
    };
