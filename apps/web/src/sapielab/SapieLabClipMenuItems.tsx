import React from "react";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@openreel/ui";
import { ExternalLink, Sparkles, Subtitles, Volume2 } from "@/icons/lucide-compat";
import {
  openSapieLabLibrary,
  runClipAutoCaption,
  runClipVoiceIsolation,
} from "./clip-actions";

interface SapieLabClipMenuItemsProps {
  clipId: string;
  disabled?: boolean;
  onClose?: () => void;
}

export const SapieLabClipMenuItems: React.FC<SapieLabClipMenuItemsProps> = ({
  clipId,
  disabled,
  onClose,
}) => {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger disabled={disabled} data-testid="clip-sapielab-ai-menu">
        <Sparkles size={14} className="text-[#F24800]" aria-hidden />
        <span>SapieLab AI</span>
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-[210px] [&_[role=menuitem]]:gap-2 [&_[role=menuitem]]:text-xs">
        <ContextMenuItem
          disabled={disabled}
          onSelect={() => {
            onClose?.();
            void runClipVoiceIsolation(clipId);
          }}
        >
          <Volume2 size={14} aria-hidden />
          <span>Isolate Voice (Remove Noise)</span>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={disabled}
          onSelect={() => {
            onClose?.();
            void runClipAutoCaption(clipId, "auto");
          }}
        >
          <Subtitles size={14} aria-hidden />
          <span>Auto-Caption (Auto-detect)</span>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={disabled}
          onSelect={() => {
            onClose?.();
            void runClipAutoCaption(clipId, "bn");
          }}
        >
          <Subtitles size={14} aria-hidden />
          <span>Auto-Caption (Bangla)</span>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => {
            openSapieLabLibrary();
            onClose?.();
          }}
        >
          <ExternalLink size={14} aria-hidden />
          <span>Open SapieLab Library…</span>
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
};
