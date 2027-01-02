import React from "react";
import { cn } from "@openreel/ui";
import { useThemeStore } from "../stores/theme-store";

interface SapieCutLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  variant?: "inline" | "wide";
}

const SIZE_CLASSES = {
  sm: { icon: "w-5 h-5", text: "text-sm", wide: "h-7 w-auto" },
  md: { icon: "w-9 h-9", text: "text-lg", wide: "h-9 w-auto" },
  lg: { icon: "w-12 h-12", text: "text-2xl", wide: "h-11 w-auto" },
} as const;

export const SapieCutLogo: React.FC<SapieCutLogoProps> = ({
  className,
  size = "md",
  showText = true,
  variant = "inline",
}) => {
  const isDark = useThemeStore((state) => state.isDark);
  const dims = SIZE_CLASSES[size];

  if (variant === "wide" && showText) {
    const logoFile = isDark ? "sapiecut-logo-dark.svg" : "sapiecut-logo-light.svg";
    return (
      <img
        src={`${import.meta.env.BASE_URL}icons/${logoFile}`}
        alt="SapieCut"
        className={cn(dims.wide, "shrink-0 select-none", className)}
      />
    );
  }

  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <img
        src={`${import.meta.env.BASE_URL}icons/sapiecut-icon.svg`}
        alt=""
        className={cn(dims.icon, "shrink-0")}
        aria-hidden="true"
      />
      {showText && (
        <span className={cn("font-semibold tracking-tight leading-none text-current", dims.text)}>
          SapieCut
        </span>
      )}
    </span>
  );
};
