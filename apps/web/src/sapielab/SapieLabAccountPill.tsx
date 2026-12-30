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
  Coins,
  CreditCard,
  ExternalLink,
  LogOut,
  RefreshCw,
} from "@/icons/lucide-compat";
import { useSapieLabAuthStore } from "./auth-store";

function getDisplayName(user: {
  firstName?: string;
  lastName?: string;
  email?: string;
} | null): string {
  if (!user) return "SapieLab Account";
  const full = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return full || user.email || "SapieLab Account";
}

function getInitial(user: {
  firstName?: string;
  lastName?: string;
  email?: string;
} | null): string {
  const source = user?.firstName || user?.email || "S";
  return source.trim().charAt(0).toUpperCase() || "S";
}

export const SapieLabAccountPill: React.FC = () => {
  const {
    accessToken,
    user,
    appOrigin,
    creditBalance,
    planLabel,
    isLoadingBilling,
    isRestoringSession,
    refreshBilling,
    refreshSession,
    clearAuth,
  } = useSapieLabAuthStore();

  const cleanOrigin = (appOrigin || "https://sapielab.com").replace(/\/+$/, "");

  if (!accessToken) {
    if (isRestoringSession) {
      return (
        <div
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-bg-2 px-2.5 text-[11px] font-medium text-fg-2 shrink-0"
          aria-live="polite"
        >
          <RefreshCw size={12} className="animate-spin text-[#F24800]" aria-hidden />
          <span className="hidden xl:inline">Connecting…</span>
        </div>
      );
    }

    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 rounded-full border-border bg-bg-2 px-2.5 text-[11px] font-medium text-fg hover:border-[#F24800]/50 hover:text-fg shrink-0 gap-1.5"
        onClick={() => {
          window.open(`${cleanOrigin}/app`, "_blank", "noopener,noreferrer");
        }}
        title="Sign in to SapieLab to sync your credits and AI tools"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-fg-3" aria-hidden />
        <span>Sign in</span>
        <ExternalLink size={11} className="text-fg-3" aria-hidden />
      </Button>
    );
  }

  const displayName = getDisplayName(user);
  const initial = getInitial(user);
  const balanceText =
    creditBalance !== null ? creditBalance.toLocaleString() : isLoadingBilling ? "…" : "—";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-7 rounded-full border-border bg-bg-2 pl-2 pr-1 text-[11px] font-medium text-fg hover:border-[#F24800]/50 shrink-0 gap-1.5",
          )}
          aria-label="SapieLab account and credits"
          title={`${displayName} · ${balanceText} credits`}
        >
          <Coins size={12} className="text-[#F24800] shrink-0" aria-hidden />
          <span className="tabular-nums font-semibold leading-none">{balanceText}</span>
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F24800]/15 text-[10px] font-semibold text-[#F24800] shrink-0"
            aria-hidden
          >
            {initial}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <div className="px-2.5 py-2 space-y-0.5">
          <p className="text-xs font-semibold text-fg truncate">{displayName}</p>
          {user?.email && (
            <p className="text-[11px] text-fg-2 truncate">{user.email}</p>
          )}
          <div className="flex items-center justify-between pt-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-fg-2">
              <Coins size={12} className="text-[#F24800]" aria-hidden />
              <span className="tabular-nums font-semibold text-fg">{balanceText}</span>
              <span>credits</span>
            </span>
            {planLabel && (
              <span className="rounded bg-[#F24800]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#F24800] truncate max-w-[90px]">
                {planLabel}
              </span>
            )}
          </div>
        </div>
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
            window.open(`${cleanOrigin}/app/billing`, "_blank", "noopener,noreferrer");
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
