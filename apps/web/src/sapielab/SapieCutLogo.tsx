import React from "react";
import { cn } from "@openreel/ui";

interface SapieCutLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showText?: boolean;
}

const SIZE_CLASSES = {
  sm: { icon: "w-5 h-5", text: "text-sm" },
  md: { icon: "w-9 h-9", text: "text-lg" },
  lg: { icon: "w-12 h-12", text: "text-2xl" },
} as const;

export const SapieCutLogo: React.FC<SapieCutLogoProps> = ({
  className,
  size = "md",
  showText = true,
}) => {
  const dims = SIZE_CLASSES[size];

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
          Sapie<span className="text-[#F24800]">Cut</span>
        </span>
      )}
    </span>
  );
};
