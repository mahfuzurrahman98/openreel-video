import React from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from "@openreel/ui";
import {
  ChevronDown,
  Coins,
  CreditCard,
  ExternalLink,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
} from "@/icons/lucide-compat";
import { useThemeStore } from "../stores/theme-store";
import { useSapieLabAuthStore, type SapieLabUser } from "./auth-store";

function getFullDisplayName(user: SapieLabUser | null): string {
  if (!user) return "";
  const full =
    [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
    (user.name?.trim() ?? "");
  if (full) return full;
  if (user.email) return user.email.split("@")[0] || user.email;
  return "";
}

function getShortPillName(user: SapieLabUser | null): string {
  if (!user) return "";
  const first = user.firstName?.trim() || user.name?.trim().split(/\s+/)[0] || "";
  if (first) return first;
  if (user.email) return user.email.split("@")[0] || "";
  return "";
}

function getInitial(user: SapieLabUser | null): string {
  const source = user?.firstName || user?.name || user?.email || "U";
  return source.trim().charAt(0).toUpperCase() || "U";
}

const THEME_OPTIONS = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
] as const;

export const SapieLabAccountPill: React.FC = () => {
  const {
    accessToken,
    user,
    appOrigin,
    creditBalance,
    planLabel,
    isLoadingBilling,
    isRestoringSession,
    openSignInPopup,
    refreshBilling,
    refreshSession,
    clearAuth,
  } = useSapieLabAuthStore();

  const isDark = useThemeStore((s) => s.isDark);
  const setThemeMode = useThemeStore((s) => s.setMode);

  const cleanOrigin = (appOrigin || "https://sapielab.com").replace(/\/+$/, "");

  const themeSection = (
    <div className="px-2 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-fg-2">Theme</span>
        <div
          role="group"
          aria-label="Theme"
          className="inline-flex items-center rounded-md border border-border bg-bg-2 p-0.5"
        >
          {THEME_OPTIONS.map(({ value, label, Icon }) => {
            const active = value === "dark" ? isDark : !isDark;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                title={`${label} theme`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setThemeMode(value);
                }}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-bg-1 text-fg shadow-xs"
                    : "text-fg-2 hover:text-fg",
                )}
              >
                <Icon size={11} aria-hidden />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (!accessToken) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6.5 rounded-full border-border bg-bg-2 px-2 text-[11px] font-medium text-fg hover:border-[#F24800]/50 hover:text-fg shrink-0 gap-1"
            aria-label="Account and appearance"
          >
            {isRestoringSession ? (
              <RefreshCw
                size={11}
                className="animate-spin text-[#F24800]"
                aria-hidden
              />
            ) : (
              <>
                <span
                  className="h-1.5 w-1.5 rounded-full bg-fg-3"
                  aria-hidden
                />
                <span>Sign in</span>
                <ChevronDown size={10} className="text-fg-3" aria-hidden />
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {themeSection}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              openSignInPopup();
            }}
          >
            <ExternalLink size={13} aria-hidden />
            <span>Sign in via SapieLab</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              void refreshSession().then((token) => {
                if (!token) {
                  openSignInPopup();
                }
              });
            }}
          >
            <RefreshCw size={13} aria-hidden />
            <span>Sync session</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const fullName = getFullDisplayName(user);
  const shortName = getShortPillName(user);
  const initial = getInitial(user);
  const balanceText =
    creditBalance !== null
      ? creditBalance.toLocaleString()
      : isLoadingBilling
        ? "…"
        : "—";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-6.5 rounded-full border-border bg-bg-2 pl-1 pr-1.5 text-[11px] font-medium text-fg hover:border-[#F24800]/50 shrink-0 gap-1",
          )}
          aria-label="Account menu"
          title={
            fullName
              ? `${fullName} · ${balanceText} credits`
              : `${balanceText} credits`
          }
        >
          <span
            className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#F24800]/15 text-[10px] font-semibold text-[#F24800] shrink-0"
            aria-hidden
          >
            {initial}
          </span>
          {shortName && (
            <span className="max-w-[76px] truncate font-medium leading-none">
              {shortName}
            </span>
          )}
          <ChevronDown size={10} className="text-fg-3 shrink-0" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <div className="px-2.5 py-2 space-y-0.5">
          {fullName && (
            <p className="text-xs font-semibold text-fg truncate">{fullName}</p>
          )}
          {user?.email && (
            <p className="text-[11px] text-fg-2 truncate">{user.email}</p>
          )}
          <div className="flex items-center justify-between pt-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-fg-2">
              <Coins size={12} className="text-[#F24800]" aria-hidden />
              <span className="tabular-nums font-semibold text-fg">
                {balanceText}
              </span>
              <span>credits</span>
            </span>
            {planLabel && (
              <span className="rounded bg-[#F24800]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#F24800] truncate max-w-[92px]">
                {planLabel}
              </span>
            )}
          </div>
        </div>
        <DropdownMenuSeparator />
        {themeSection}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void refreshBilling({ allowRefresh: true });
          }}
        >
          <RefreshCw
            size={13}
            className={cn(isLoadingBilling && "animate-spin")}
            aria-hidden
          />
          <span>Refresh balance</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            window.open(
              `${cleanOrigin}/app/billing`,
              "_blank",
              "noopener,noreferrer",
            );
          }}
        >
          <CreditCard size={13} aria-hidden />
          <span>Buy credits</span>
          <ExternalLink size={11} className="ml-auto text-fg-3" aria-hidden />
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            window.open(`${cleanOrigin}/app`, "_blank", "noopener,noreferrer");
          }}
        >
          <ExternalLink size={13} aria-hidden />
          <span>Back to SapieLab</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void refreshSession();
          }}
        >
          <RefreshCw size={13} aria-hidden />
          <span>Sync session</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="text-red-500 focus:text-red-500"
          onSelect={() => {
            clearAuth();
          }}
        >
          <LogOut size={13} aria-hidden />
          <span>Disconnect</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
