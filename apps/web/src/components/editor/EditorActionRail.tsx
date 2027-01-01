import {
  MessageSquare,
  Film,
  Music2,
  Type,
  Pencil,
  PanelsTopLeft,
  Shapes,
  BookText,
  SlidersHorizontal,
  Bookmark,
  History,
  FolderSearch,
  Tags,
} from "lucide-react";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openreel/ui";
import { useUIStore } from "../../stores/ui-store";
import {
  useEditorWorkspaceStore,
  type AssetSection,
} from "../../stores/editor-workspace-store";
import { useT } from "@openreel/i18n/react";

function SapieLabRailIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="lucide"
    >
      <path d="M2.5 13.2c1.2 0 1.8-.9 1.8-2.2V9.2a1.9 1.9 0 0 1 3.8 0v7.8a2.0 2.0 0 0 0 4 0V6.6a1.95 1.95 0 0 1 3.9 0v8.6a1.9 1.9 0 0 0 3.8 0v-1.5c0-1.1.6-1.9 1.7-1.9" />
    </svg>
  );
}

const tools = [
  ["media", "Media", Film],
  ["ai", "SapieLab", SapieLabRailIcon],
  ["audio", "Audio", Music2],
  ["text", "Text & captions", Type],
  ["effects", "Effects", Pencil],
  ["transitions", "Transitions", PanelsTopLeft],
  ["graphics", "Graphics", Shapes],
  ["recipes", "Recipes", BookText],
  ["markers", "Markers", Bookmark],
  ["browser", "Media Browser", FolderSearch],
  ["metadata", "Metadata", Tags],
  ["versions", "Versions", History],
] as const;

export function EditorActionRail() {
  const t = useT();
  const section = useEditorWorkspaceStore((s) => s.section);
  const setSection = useEditorWorkspaceStore((s) => s.setSection);
  const chatVisible = useUIStore((s) => s.panels.agentChat?.visible ?? false);
  const choose = (value: AssetSection) => {
    setSection(value);
    useUIStore.getState().setPanelVisible("agentChat", false);
  };
  const railButton = (
    label: string,
    active: boolean,
    onClick: () => void,
    icon: React.ReactNode,
    disabled = false,
  ) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(label)}
          aria-pressed={active}
          disabled={disabled}
          className={`workspace-rail-button ${active ? "is-active" : ""} ${disabled ? "opacity-40 cursor-not-allowed pointer-events-auto" : ""}`}
          onClick={disabled ? undefined : onClick}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {disabled ? `${t(label)} (${t("Coming soon")})` : t(label)}
      </TooltipContent>
    </Tooltip>
  );
  return (
    <TooltipProvider delayDuration={350}>
      <nav
        data-tour="toolbar"
        aria-label={t("Editor tools")}
        className="workspace-rail"
      >
        <div className="workspace-rail-scroll" data-testid="workspace-rail-scroll">
        {railButton(
          "AI Editor chat",
          false,
          () => {},
          <MessageSquare />,
          true,
        )}
        {tools.map(([value, label, Icon]) =>
          railButton(
            label,
            !chatVisible && section === value,
            () => choose(value),
            <Icon />,
          ),
        )}
        </div>
        {railButton(
          "Project settings",
          !chatVisible && section === "settings",
          () => choose("settings"),
          <SlidersHorizontal />,
        )}
      </nav>
    </TooltipProvider>
  );
}
