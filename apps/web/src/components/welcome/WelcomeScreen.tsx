import {
    useState,
    useCallback,
    useEffect,
    useId,
    useRef,
    lazy,
    Suspense,
} from "react";
import {
    Clock,
    Layers,
    ArrowRight,
    FolderOpen,
    RotateCcw,
    FileVideo,
    ChevronDown,
    Trash2,
    Loader2,
    Sun,
    Moon,
} from "@/icons/lucide-compat";
import { Button, ScrollArea, cn } from "@openreel/ui";
import { translateNow } from "@openreel/i18n/translate";
import { useT } from "@openreel/i18n/react";
import { SOCIAL_MEDIA_PRESETS, type SocialMediaCategory } from "@openreel/core";

import { SapieCutLogo } from "../../sapielab/SapieCutLogo";
import { SapieLabAccountPill } from "../../sapielab/SapieLabAccountPill";
import { useSapieLabAuthStore } from "../../sapielab/auth-store";
import { useThemeStore } from "../../stores/theme-store";
import type {
    AutoSaveMetadata,
    RecoverySummary,
} from "../../services/auto-save";
import { useProjectStore } from "../../stores/project-store";
import { createEditorProject } from "../../services/project-creation";
import { useUIStore } from "../../stores/ui-store";
import { useRouter } from "../../hooks/use-router";
import { useEditorPreload } from "../../hooks/useEditorPreload";
import { useAnalytics, AnalyticsEvents } from "../../hooks/useAnalytics";
import { usePhoneEditor } from "../../hooks/usePhoneEditor";
import { useOnboardingStore } from "../../stores/onboarding-store";
import { PathBand } from "../onboarding/shell/PathBand";
import {
    isDesktopRuntime,
    useOnboardingGate,
} from "../onboarding/shell/useOnboardingGate";
import { withUserProjectCreation } from "../onboarding/shell/project-intent";

const isDesktop =
    typeof window !== "undefined" && window.openreel?.platform === "desktop";

const MobileProjectHome = lazy(() =>
    import("./MobileProjectHome").then((module) => ({
        default: module.MobileProjectHome,
    })),
);

const TemplateGallery = lazy(() =>
    import("./TemplateGallery").then((module) => ({
        default: module.TemplateGallery,
    })),
);

const RecentProjects = lazy(() =>
    import("./RecentProjects").then((module) => ({
        default: module.RecentProjects,
    })),
);

const LoadingView = () => {
    const t = useT();
    return (
        <div role="status" className="p-6 text-center text-text-secondary">
            {t("Loading…")}
        </div>
    );
};

interface FormatOption {
    id: "horizontal" | "vertical" | "square";
    preset: SocialMediaCategory;
    label: string;
    ratio: string;
    description: string;
    dimensions: string;
    frameClass: string;
    accentClass: string;
}

const FORMAT_OPTIONS: FormatOption[] = [
    {
        id: "horizontal",
        preset: "youtube-video",
        label: "Horizontal",
        ratio: "16:9",
        description: "YouTube, Web, Desktop",
        dimensions: "1920 × 1080",
        frameClass: "aspect-[16/9] w-[108px]",
        accentClass: "from-sky-500/20 via-blue-500/10 to-transparent",
    },
    {
        id: "vertical",
        preset: "tiktok",
        label: "Vertical",
        ratio: "9:16",
        description: "Reels, Shorts, TikTok",
        dimensions: "1080 × 1920",
        frameClass: "aspect-[9/16] h-[64px]",
        accentClass: "from-orange-500/20 via-amber-500/10 to-transparent",
    },
    {
        id: "square",
        preset: "instagram-post",
        label: "Square",
        ratio: "1:1",
        description: "Instagram, Social Feeds",
        dimensions: "1080 × 1080",
        frameClass: "aspect-square h-[60px]",
        accentClass: "from-rose-500/20 via-orange-500/10 to-transparent",
    },
];

let dateFormatter: Intl.DateTimeFormat | undefined;

function formatDate(timestamp: number): string {
    try {
        dateFormatter ??= new Intl.DateTimeFormat(undefined, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
        return dateFormatter.format(timestamp);
    } catch {
        return translateNow("Unknown date");
    }
}

function formatTimeAgo(timestamp: number, now: number): string {
    const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
    if (!Number.isFinite(seconds)) {
        return translateNow("at an unknown time");
    }
    if (seconds < 60) {
        return translateNow("just now");
    }
    const amount =
        seconds < 3600
            ? Math.floor(seconds / 60)
            : seconds < 86400
              ? Math.floor(seconds / 3600)
              : Math.floor(seconds / 86400);
    if (seconds < 3600) {
        return translateNow(
            amount === 1 ? "{amount} minute ago" : "{amount} minutes ago",
            { amount },
        );
    }
    if (seconds < 86400) {
        return translateNow(
            amount === 1 ? "{amount} hour ago" : "{amount} hours ago",
            { amount },
        );
    }
    return translateNow(
        amount === 1 ? "{amount} day ago" : "{amount} days ago",
        { amount },
    );
}

interface InlineRecoveryCardProps {
    summary: RecoverySummary;
    onRecover: (saveId: string) => boolean | void | Promise<boolean | void>;
    onDismiss?: () => void;
    onClearAll?: () => void | Promise<void>;
    disabled?: boolean;
}

const OLDER_PAGE_SIZE = 50;

function InlineOlderSaves({
    summary,
    page,
    now,
    busy,
    onRecover,
}: {
    summary: RecoverySummary;
    page: number;
    now: number;
    busy: boolean;
    onRecover: (id: string) => Promise<void>;
}) {
    const t = useT();
    const [rows, setRows] = useState<AutoSaveMetadata[]>();
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        summary.loadOlder(page * OLDER_PAGE_SIZE, OLDER_PAGE_SIZE).then(
            (saves) => {
                if (active) {
                    setRows(saves);
                }
            },
            () => {
                if (active) {
                    setRows([]);
                }
            },
        );
        return () => {
            active = false;
        };
    }, [summary, page, attempt]);

    if (!rows) {
        return (
            <p role="status" className="py-2 text-xs text-fg-3">
                {t("Loading drafts…")}
            </p>
        );
    }

    if (!rows.length) {
        return (
            <div
                role="alert"
                className="flex items-center gap-2 py-2 text-xs text-fg-3"
            >
                <span>{t("Drafts could not be loaded.")}</span>
                <Button
                    variant="ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                        setRows(undefined);
                        setAttempt((value) => value + 1);
                    }}
                    className="h-6 px-2 text-xs"
                >
                    {t("Retry")}
                </Button>
            </div>
        );
    }

    return (
        <ScrollArea className={rows.length > 3 ? "max-h-52" : undefined}>
            <div className="grid gap-1.5 pr-2 sm:grid-cols-2">
                {rows.map((save) => (
                    <button
                        key={save.id}
                        type="button"
                        aria-label={t("Recover {name}", {
                            name: save.projectName,
                        })}
                        disabled={busy}
                        onClick={() => void onRecover(save.id)}
                        className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/80 bg-bg-2/70 px-3 py-2 text-left transition-colors hover:border-accent/40 hover:bg-bg-3 disabled:opacity-60"
                    >
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-fg">
                                {save.projectName}
                            </span>
                            <span className="block truncate text-[11px] text-fg-3">
                                {formatDate(save.timestamp)}
                            </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-fg-3">
                            {formatTimeAgo(save.timestamp, now)}
                        </span>
                    </button>
                ))}
            </div>
        </ScrollArea>
    );
}

function InlineRecoveryCard({
    summary,
    onRecover,
    onDismiss,
    onClearAll,
    disabled,
}: InlineRecoveryCardProps) {
    const t = useT();
    const olderSavesId = useId();
    const [olderOpen, setOlderOpen] = useState(false);
    const [page, setPage] = useState(0);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [clearing, setClearing] = useState(false);
    const [error, setError] = useState("");
    const [now, setNow] = useState(Date.now);
    const operationRef = useRef<"recover" | "clear" | null>(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        const timer = setInterval(() => setNow(Date.now()), 60000);
        return () => {
            mountedRef.current = false;
            clearInterval(timer);
        };
    }, []);

    const latest = summary.latest;
    if (!latest) {
        return null;
    }

    const busy = Boolean(disabled) || selectedId !== null || clearing;
    const olderCount = summary.total - 1;
    const pages = Math.max(1, Math.ceil(olderCount / OLDER_PAGE_SIZE));
    const activePage = Math.min(page, pages - 1);

    const handleRecover = async (id: string) => {
        if (operationRef.current || busy) {
            return;
        }
        operationRef.current = "recover";
        setSelectedId(id);
        setError("");
        try {
            const ok = await onRecover(id);
            if (ok === false && mountedRef.current) {
                setError(
                    translateNow(
                        "Could not recover this save. Try again or choose another draft.",
                    ),
                );
                setSelectedId(null);
            }
        } catch {
            if (mountedRef.current) {
                setError(
                    translateNow(
                        "Could not recover this save. Try again or choose another draft.",
                    ),
                );
                setSelectedId(null);
            }
        } finally {
            operationRef.current = null;
        }
    };

    const handleClear = async () => {
        if (!onClearAll || operationRef.current || busy) {
            return;
        }
        operationRef.current = "clear";
        setClearing(true);
        setError("");
        try {
            await onClearAll();
            if (mountedRef.current && onDismiss) {
                onDismiss();
            }
        } catch {
            if (mountedRef.current) {
                setError(
                    translateNow("Could not clear saved projects. Try again."),
                );
            }
        } finally {
            operationRef.current = null;
            if (mountedRef.current) {
                setClearing(false);
            }
        }
    };

    return (
        <section
            aria-label={t("Recover Your Work")}
            className="mb-7 overflow-hidden rounded-2xl border border-accent/30 bg-bg-1 shadow-sm"
        >
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="flex min-w-0 items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent">
                        <FileVideo size={20} aria-hidden />
                    </div>
                    <div className="min-w-0">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                                <RotateCcw size={10} aria-hidden />
                                {t("Pick up where you left off")}
                            </span>
                        </div>
                        <h2 className="truncate text-[15px] font-semibold text-fg">
                            {latest.projectName}
                        </h2>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
                            <Clock size={12} aria-hidden className="shrink-0" />
                            <span>
                                {t("Last saved")}{" "}
                                {formatTimeAgo(latest.timestamp, now)}
                            </span>
                            <span aria-hidden className="opacity-50">
                                •
                            </span>
                            <span>{formatDate(latest.timestamp)}</span>
                        </p>
                    </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {onDismiss && (
                        <Button
                            variant="outline"
                            type="button"
                            disabled={busy}
                            onClick={onDismiss}
                            className="h-9 rounded-lg border-border bg-bg-2 px-3.5 text-xs font-medium text-fg-2 hover:bg-bg-3 hover:text-fg"
                        >
                            {t("Start Fresh")}
                        </Button>
                    )}
                    <Button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRecover(latest.id)}
                        className="h-9 gap-1.5 rounded-lg bg-accent px-4 text-xs font-semibold text-white hover:bg-accent/90"
                    >
                        {selectedId === latest.id ? (
                            <Loader2
                                size={14}
                                aria-hidden
                                className="animate-spin"
                            />
                        ) : (
                            <ArrowRight size={14} aria-hidden />
                        )}
                        {selectedId === latest.id
                            ? t("Recovering...")
                            : t("Resume project")}
                    </Button>
                </div>
            </div>

            {error && (
                <div className="border-t border-border/70 bg-red-500/5 px-5 py-2">
                    <p role="alert" className="text-xs text-red-400">
                        {error}
                    </p>
                </div>
            )}

            {olderCount > 0 && (
                <div className="border-t border-border/70 bg-bg-2/40 px-4 py-2.5 sm:px-5">
                    <div className="flex items-center justify-between gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            aria-expanded={olderOpen}
                            aria-controls={olderOpen ? olderSavesId : undefined}
                            onClick={() => setOlderOpen((prev) => !prev)}
                            className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-fg-2 transition-colors hover:text-fg disabled:opacity-60"
                        >
                            <ChevronDown
                                size={14}
                                aria-hidden
                                className={cn(
                                    "shrink-0 transition-transform",
                                    olderOpen && "rotate-180",
                                )}
                            />
                            <span className="truncate">
                                {t(
                                    olderCount === 1
                                        ? "{count} older draft available"
                                        : "{count} older drafts available",
                                    { count: olderCount },
                                )}
                            </span>
                        </button>

                        {onClearAll && (
                            <Button
                                variant="ghost"
                                size="sm"
                                type="button"
                                aria-label={t("Clear all saved projects")}
                                title={t("Clear all saved projects")}
                                disabled={busy}
                                onClick={() => void handleClear()}
                                className="h-7 gap-1 px-2 text-xs text-fg-3 hover:bg-red-500/10 hover:text-red-400"
                            >
                                {clearing ? (
                                    <Loader2
                                        size={12}
                                        aria-hidden
                                        className="animate-spin"
                                    />
                                ) : (
                                    <Trash2 size={12} aria-hidden />
                                )}
                                <span>{t("Clear drafts")}</span>
                            </Button>
                        )}
                    </div>

                    {olderOpen && (
                        <div id={olderSavesId} className="mt-3 space-y-2">
                            <InlineOlderSaves
                                key={activePage}
                                summary={summary}
                                page={activePage}
                                now={now}
                                busy={busy}
                                onRecover={handleRecover}
                            />
                            {pages > 1 && (
                                <div className="flex items-center justify-between gap-2 pt-1 text-xs text-fg-3">
                                    <Button
                                        variant="ghost"
                                        type="button"
                                        disabled={busy || activePage === 0}
                                        onClick={() => setPage(activePage - 1)}
                                        className="h-7 px-2 text-xs"
                                    >
                                        {t("Previous saves")}
                                    </Button>
                                    <span>
                                        {activePage + 1} / {pages}
                                    </span>
                                    <Button
                                        variant="ghost"
                                        type="button"
                                        disabled={
                                            busy || activePage + 1 >= pages
                                        }
                                        onClick={() => setPage(activePage + 1)}
                                        className="h-7 px-2 text-xs"
                                    >
                                        {t("Next saves")}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

type ViewMode = "home" | "templates" | "recent";

interface WelcomeScreenProps {
    initialTab?: "templates" | "recent";
    recoverySummary?: RecoverySummary | null;
    onRecoverProject?: (
        saveId: string,
    ) => boolean | void | Promise<boolean | void>;
    onDismissRecovery?: () => void;
    onClearRecovery?: () => void | Promise<void>;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
    initialTab,
    recoverySummary,
    onRecoverProject,
    onDismissRecovery,
    onClearRecovery,
}) => {
    const t = useT();
    const phone = usePhoneEditor();
    const isDark = useThemeStore((state) => state.isDark);
    const toggleTheme = useThemeStore((state) => state.toggleTheme);
    const appOrigin = useSapieLabAuthStore((state) => state.appOrigin);
    const user = useSapieLabAuthStore((state) => state.user);
    const firstName =
        user?.firstName?.trim() || user?.name?.trim().split(/\s+/)[0] || "";
    const sapieLabUrl = (appOrigin || "https://sapielab.com").replace(
        /\/+$/,
        "",
    );
    const skipWelcomeScreen = useUIStore((state) => state.skipWelcomeScreen);
    const { navigate } = useRouter();
    const { track } = useAnalytics();
    const gate = useOnboardingGate();
    const bandOpen = useOnboardingStore((state) => state.bandOpen === true);

    const dismissBand = useCallback(() => {
        if (isDesktopRuntime()) {
            useOnboardingStore.getState().skip("user");
        }
    }, []);

    const [viewMode, setViewMode] = useState<ViewMode>(initialTab ?? "home");
    const [creating, setCreating] = useState(false);
    const [creationError, setCreationError] = useState<string | null>(null);
    const creation = useRef<AbortController | null>(null);
    useEffect(() => () => creation.current?.abort(), []);

    useEditorPreload(true);

    const handleCreateProject = useCallback(
        async (option: FormatOption) => {
            if (creation.current) {
                return;
            }
            const controller = new AbortController();
            creation.current = controller;
            setCreating(true);
            setCreationError(null);
            const preset = SOCIAL_MEDIA_PRESETS[option.preset];
            try {
                const created = await withUserProjectCreation(() =>
                    createEditorProject({
                        name: `New ${option.label} Video`,
                        settings: {
                            width: preset.width,
                            height: preset.height,
                            frameRate: preset.frameRate,
                        },
                        signal: controller.signal,
                    }),
                );
                if (useProjectStore.getState().project.id !== created.id) {
                    return;
                }
                if (isDesktopRuntime()) {
                    const onboarding = useOnboardingStore.getState();
                    onboarding.skip("format");
                    onboarding.markFormatChosen(created.id);
                }
                track(AnalyticsEvents.PROJECT_CREATED, {
                    preset: option.preset,
                    width: preset.width,
                    height: preset.height,
                    frameRate: preset.frameRate ?? 30,
                    source: "quick_start",
                });
                navigate("editor");
            } catch (reason) {
                if (!controller.signal.aborted) {
                    setCreationError(
                        reason instanceof Error
                            ? reason.message
                            : "Could not create project. Try again.",
                    );
                }
            } finally {
                if (creation.current === controller) {
                    creation.current = null;
                }
                if (!controller.signal.aborted) {
                    setCreating(false);
                }
            }
        },
        [navigate, track],
    );

    const handleTemplateApplied = useCallback(() => {
        navigate("editor");
    }, [navigate]);

    const handleProjectSelected = useCallback(() => {
        navigate("editor");
    }, [navigate]);

    useEffect(() => {
        if (skipWelcomeScreen && !initialTab && !bandOpen) {
            navigate("editor");
        }
    }, [skipWelcomeScreen, initialTab, navigate, bandOpen]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (
                phone ||
                e.defaultPrevented ||
                (e.target instanceof Element &&
                    e.target.closest(
                        "input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox]",
                    ))
            ) {
                return;
            }
            if (e.key === "Escape") {
                if (viewMode !== "home") {
                    e.preventDefault();
                    setViewMode("home");
                    if (initialTab) {
                        navigate("welcome");
                    }
                }
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [navigate, viewMode, phone, initialTab]);

    if (phone) {
        return (
            <Suspense fallback={<LoadingView />}>
                <MobileProjectHome initialTab={initialTab} />
            </Suspense>
        );
    }

    if (viewMode === "templates") {
        return (
            <div className="fixed inset-0 z-50 flex flex-col bg-background">
                <header className="flex items-center justify-between border-b border-border bg-bg-1/80 px-6 py-3.5 backdrop-blur-md">
                    <Button
                        onClick={() => setViewMode("home")}
                        type="button"
                        aria-label={t("Back")}
                        className="inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-transparent px-2.5 text-[12px] font-semibold text-fg-2 outline-none transition-colors hover:bg-bg-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                    >
                        <ArrowRight
                            className="rotate-180"
                            size={15}
                            aria-hidden
                        />
                        <span className="truncate">{t("Back")}</span>
                    </Button>
                    <span className="text-sm font-semibold text-fg">
                        {t("Templates")}
                    </span>
                    <div className="w-16" />
                </header>
                <div className="flex-1 overflow-y-auto p-6">
                    <Suspense fallback={<LoadingView />}>
                        <TemplateGallery
                            onTemplateApplied={handleTemplateApplied}
                        />
                    </Suspense>
                </div>
            </div>
        );
    }

    if (viewMode === "recent") {
        return (
            <div className="fixed inset-0 z-50 flex flex-col bg-background">
                <header className="flex items-center justify-between border-b border-border bg-bg-1/80 px-6 py-3.5 backdrop-blur-md">
                    <Button
                        onClick={() => setViewMode("home")}
                        type="button"
                        aria-label={t("Back")}
                        className="inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-transparent px-2.5 text-[12px] font-semibold text-fg-2 outline-none transition-colors hover:bg-bg-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                    >
                        <ArrowRight
                            className="rotate-180"
                            size={15}
                            aria-hidden
                        />
                        <span className="truncate">{t("Back")}</span>
                    </Button>
                    <span className="text-sm font-semibold text-fg">
                        {t("Recent Projects")}
                    </span>
                    <div className="w-16" />
                </header>
                <div className="flex-1 overflow-y-auto p-6">
                    <Suspense fallback={<LoadingView />}>
                        <RecentProjects
                            onProjectSelected={handleProjectSelected}
                        />
                    </Suspense>
                </div>
            </div>
        );
    }

    const compact = gate.showBand;
    const nativeDownload = isDesktopRuntime()
        ? window.openreel?.appleSiliconDownload
        : undefined;
    const hasRecovery = Boolean(recoverySummary?.latest && onRecoverProject);

    return (
        <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background text-fg">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(242,72,0,0.06),transparent_48%)]" />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_right,rgba(242,72,0,0.04),transparent_45%)]" />

            {/* Top Studio Header */}
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b border-border/70 bg-bg-1/80 px-5 backdrop-blur-md sm:px-7">
                <div className="flex min-w-0 items-center gap-3">
                    <SapieCutLogo size="sm" variant="wide" />
                    <span
                        className="hidden h-4 w-px bg-border sm:inline-block"
                        aria-hidden
                    />
                    <span className="hidden truncate text-xs font-medium text-fg-3 sm:inline-block">
                        {isDesktop
                            ? t("Desktop Video Editing Studio by")
                            : t("Video Editing Studio by")}{" "}
                        <a
                            href={sapieLabUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-fg-2 underline decoration-border underline-offset-2 transition-colors hover:text-[#F24800] hover:decoration-[#F24800]"
                        >
                            SapieLab
                        </a>
                    </span>
                </div>

                <div className="flex items-center gap-2.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={toggleTheme}
                        aria-label={
                            isDark
                                ? t("Switch to light mode")
                                : t("Switch to dark mode")
                        }
                        title={
                            isDark
                                ? t("Switch to light mode")
                                : t("Switch to dark mode")
                        }
                        className="h-8 w-8 rounded-full border-border bg-bg-2 text-fg-2 hover:bg-bg-3 hover:text-fg"
                    >
                        {isDark ? (
                            <Sun size={14} aria-hidden />
                        ) : (
                            <Moon size={14} aria-hidden />
                        )}
                    </Button>
                    <SapieLabAccountPill />
                </div>
            </header>

            {/* Main Scrollable Hub */}
            <main
                data-testid="welcome-scroller"
                className="relative z-10 flex-1 overflow-y-auto"
            >
                <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-5 py-6 sm:px-7 sm:py-9">
                    {/* Page Header */}
                    <div
                        className={cn(
                            "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between",
                            compact ? "mb-4" : "mb-7",
                        )}
                    >
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-[28px]">
                                {hasRecovery
                                    ? firstName
                                        ? t("Welcome back, {name}", {
                                              name: firstName,
                                          })
                                        : t("Welcome back")
                                    : firstName
                                      ? t("Welcome back, {name}", {
                                            name: firstName,
                                        })
                                      : t("Create a new video")}
                            </h1>
                            <p className="mt-1 text-sm text-fg-3">
                                {hasRecovery
                                    ? t(
                                          "Resume your unsaved draft below, or start a fresh project.",
                                      )
                                    : t(
                                          "Pick a canvas format to jump into the timeline. You can change it anytime.",
                                      )}
                            </p>
                        </div>

                        <Button
                            variant="outline"
                            type="button"
                            disabled={creating}
                            onClick={() => {
                                dismissBand();
                                navigate("editor");
                            }}
                            aria-label={t("Open editor")}
                            className="h-9 shrink-0 gap-1.5 self-start rounded-lg border-border bg-bg-1 px-3.5 text-xs font-semibold text-fg hover:bg-bg-2 sm:self-auto"
                        >
                            <FolderOpen size={14} aria-hidden />
                            <span>{t("Open blank editor")}</span>
                        </Button>
                    </div>

                    {nativeDownload && (
                        <p className="mb-5 rounded-xl border border-border bg-bg-1 px-4 py-2.5 text-sm text-text-secondary">
                            {t(
                                "You’re running the Intel version on an Apple silicon Mac.",
                            )}{" "}
                            <a
                                href={nativeDownload}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-primary underline"
                            >
                                {t("Download the faster Apple silicon version")}
                            </a>
                        </p>
                    )}

                    {/* Inline Recovery Card (no modal overlay) */}
                    {hasRecovery && recoverySummary && onRecoverProject && (
                        <InlineRecoveryCard
                            summary={recoverySummary}
                            onRecover={onRecoverProject}
                            onDismiss={onDismissRecovery}
                            onClearAll={onClearRecovery}
                            disabled={creating}
                        />
                    )}

                    <PathBand />

                    {/* Start Fresh Format Picker */}
                    <section aria-label={t("New project")} className="mb-7">
                        <div className="mb-3 flex items-center justify-between">
                            <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-3">
                                {hasRecovery
                                    ? t("Or start fresh")
                                    : t("Choose a canvas size")}
                            </h2>
                        </div>

                        <div
                            className={cn(
                                "grid grid-cols-1 gap-3.5 sm:grid-cols-3",
                                compact && "gap-3",
                            )}
                        >
                            {FORMAT_OPTIONS.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={() =>
                                        void handleCreateProject(option)
                                    }
                                    aria-label={t("Create {name} project", {
                                        name: t(option.label),
                                    })}
                                    disabled={creating}
                                    className={cn(
                                        "group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-bg-1 p-4 text-left transition-all duration-200 motion-reduce:transition-none",
                                        "hover:border-accent/50 hover:bg-bg-2 hover:shadow-sm",
                                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        "disabled:cursor-not-allowed disabled:opacity-50",
                                    )}
                                >
                                    {/* Visual Aspect-Ratio Stage */}
                                    <div
                                        className={cn(
                                            "relative mb-4 flex h-28 w-full items-center justify-center rounded-xl border border-border/60 bg-gradient-to-br from-bg-2 to-bg-2/60",
                                        )}
                                    >
                                        <div
                                            className={cn(
                                                "pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-br opacity-60 transition-opacity duration-200 group-hover:opacity-100",
                                                option.accentClass,
                                            )}
                                        />
                                        <div
                                            className={cn(
                                                "relative flex flex-col items-center justify-center gap-1.5 rounded-md border border-fg/15 bg-background/85 shadow-sm backdrop-blur-sm transition-transform duration-200 group-hover:scale-[1.04]",
                                                option.frameClass,
                                            )}
                                        >
                                            <span className="text-[11px] font-semibold tracking-tight text-fg">
                                                {option.ratio}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-semibold text-fg">
                                                    {t(option.label)}
                                                </span>
                                                <span className="rounded bg-bg-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-3">
                                                    {option.dimensions}
                                                </span>
                                            </div>
                                            <p className="mt-1 truncate text-xs text-fg-3">
                                                {t(option.description)}
                                            </p>
                                        </div>
                                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-fg-3 transition-all group-hover:border-accent/25 group-hover:bg-accent/10 group-hover:text-accent">
                                            <ArrowRight size={14} aria-hidden />
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </section>

                    {creating && (
                        <p
                            role="status"
                            className="mb-4 flex items-center gap-2 text-xs text-fg-3"
                        >
                            <Loader2
                                size={13}
                                aria-hidden
                                className="animate-spin text-accent"
                            />
                            {t("Saving current work and creating project...")}
                        </p>
                    )}
                    {creationError && (
                        <p
                            role="alert"
                            className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400"
                        >
                            {creationError}
                        </p>
                    )}

                    {/* Secondary Quick Actions */}
                    <section
                        aria-label={t("More ways to start")}
                        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                    >
                        <button
                            type="button"
                            disabled={creating}
                            onClick={() => {
                                dismissBand();
                                setViewMode("templates");
                            }}
                            aria-label={t("Browse templates")}
                            className="group flex items-center gap-3.5 rounded-xl border border-border bg-bg-1 p-3.5 text-left transition-colors hover:border-border/90 hover:bg-bg-2 disabled:opacity-50"
                        >
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-bg-2 text-fg-2 transition-colors group-hover:border-accent/30 group-hover:text-accent">
                                <Layers size={18} aria-hidden />
                            </div>
                            <div className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-fg">
                                    {t("Browse templates")}
                                </span>
                                <span className="block truncate text-xs text-fg-3">
                                    {t(
                                        "Start from a ready-made layout and timing preset",
                                    )}
                                </span>
                            </div>
                            <ArrowRight
                                size={15}
                                aria-hidden
                                className="shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5 group-hover:text-fg"
                            />
                        </button>

                        <button
                            type="button"
                            disabled={creating}
                            onClick={() => {
                                dismissBand();
                                setViewMode("recent");
                            }}
                            aria-label={t("Recent projects")}
                            className="group flex items-center gap-3.5 rounded-xl border border-border bg-bg-1 p-3.5 text-left transition-colors hover:border-border/90 hover:bg-bg-2 disabled:opacity-50"
                        >
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-bg-2 text-fg-2 transition-colors group-hover:border-accent/30 group-hover:text-accent">
                                <Clock size={18} aria-hidden />
                            </div>
                            <div className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-fg">
                                    {t("Recent projects")}
                                </span>
                                <span className="block truncate text-xs text-fg-3">
                                    {t(
                                        "Open any project saved in this browser",
                                    )}
                                </span>
                            </div>
                            <ArrowRight
                                size={15}
                                aria-hidden
                                className="shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5 group-hover:text-fg"
                            />
                        </button>
                    </section>

                    {gate.enabled && !gate.showBand && (
                        <footer className="mt-auto flex items-center pt-8 text-xs text-fg-3">
                            <button
                                type="button"
                                onClick={() =>
                                    useOnboardingStore.getState().reopenBand()
                                }
                                className="rounded text-xs text-fg-3 outline-none transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-accent"
                            >
                                {t("Setup")}
                            </button>
                        </footer>
                    )}
                </div>
            </main>
        </div>
    );
};
