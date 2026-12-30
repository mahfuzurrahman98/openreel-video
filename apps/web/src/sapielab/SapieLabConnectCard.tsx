import React from "react";
import { Button, Card } from "@openreel/ui";
import { ExternalLink, RefreshCw } from "@/icons/lucide-compat";
import { useSapieLabAuthStore } from "./auth-store";

interface SapieLabPanelHeaderProps {
  icon: React.ElementType;
  title: string;
}

export const SapieLabPanelHeader: React.FC<SapieLabPanelHeaderProps> = ({
  icon: Icon,
  title,
}) => {
  const {
    accessToken,
    creditBalance,
    planLabel,
    isLoadingBilling,
    isRestoringSession,
    refreshBilling,
  } = useSapieLabAuthStore();
  const isConnected = Boolean(accessToken);

  return (
    <Card className="min-w-0 rounded-xl shadow-none bg-primary/10 text-fg px-3.5 py-3 flex items-center justify-between gap-2.5 border border-primary/25 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="size-8 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
          <Icon size={16} className="text-primary" aria-hidden />
        </div>
        <div className="min-w-0 space-y-0.5">
          <span className="text-fg font-semibold block text-xs leading-tight truncate">
            {title}
          </span>
          <span className="text-fg-2 font-normal block text-[11px] leading-tight truncate">
            {isConnected
              ? creditBalance !== null
                ? `${creditBalance.toLocaleString()} credits${planLabel ? ` · ${planLabel}` : ""}`
                : "Connected to SapieLab"
              : isRestoringSession
                ? "Connecting to SapieLab..."
                : "Not connected to SapieLab"}
          </span>
        </div>
      </div>
      {isConnected && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => void refreshBilling()}
          disabled={isLoadingBilling}
          title="Refresh credit balance"
          aria-label="Refresh credit balance"
          className="h-8 w-8 shrink-0 text-fg-3 hover:text-fg"
        >
          <RefreshCw size={14} className={isLoadingBilling ? "animate-spin" : ""} />
        </Button>
      )}
    </Card>
  );
};

export const SapieLabNotConnectedCard: React.FC<{ description?: string }> = ({
  description = "Sign in to SapieLab to connect your account and credits automatically.",
}) => {
  const { appOrigin, isRestoringSession } = useSapieLabAuthStore();
  if (isRestoringSession) {
    return (
      <Card className="min-w-0 rounded-xl shadow-none bg-bg-1 text-fg p-4 flex items-center gap-2.5 border border-border">
        <RefreshCw size={14} className="animate-spin text-primary shrink-0" />
        <p className="text-xs text-fg-2">Connecting to your SapieLab account...</p>
      </Card>
    );
  }
  return (
    <Card className="min-w-0 rounded-xl shadow-none bg-bg-1 text-fg p-4 space-y-3 border border-border">
      <p className="text-xs text-fg-2 leading-relaxed">{description}</p>
      {appOrigin && (
        <Button
          type="button"
          size="sm"
          className="w-full h-9 text-xs font-medium gap-1.5"
          onClick={() => window.open(`${appOrigin}/signin`, "_blank", "noopener,noreferrer")}
        >
          <ExternalLink size={13} />
          Sign in to SapieLab
        </Button>
      )}
    </Card>
  );
};

export const SapieLabPlanWarning: React.FC = () => {
  const { appOrigin, canUseAiGeneration } = useSapieLabAuthStore();
  if (canUseAiGeneration) return null;
  return (
    <Card className="min-w-0 rounded-xl shadow-none bg-amber-500/10 text-fg px-3 py-2.5 border border-amber-500/30 flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
        No active plan or credits left.
      </span>
      {appOrigin && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-[11px] shrink-0"
          onClick={() => window.open(`${appOrigin}/app/plans`, "_blank", "noopener,noreferrer")}
        >
          View Plans
        </Button>
      )}
    </Card>
  );
};
