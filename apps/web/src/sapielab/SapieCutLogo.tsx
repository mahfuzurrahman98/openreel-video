import React from "react";
import { cn } from "@openreel/ui";

interface SapieCutLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showText?: boolean;
}

const SIZE_CLASSES = {
  sm: { icon: "w-6 h-6", text: "text-sm" },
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
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cn(dims.icon, "shrink-0 rounded-xl shadow-md")}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="sapiecut-bg" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F97316" />
            <stop offset="55%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#9A3412" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="url(#sapiecut-bg)" />
        {/* Film / play frame split by a razor diagonal cut */}
        <path
          d="M17 18.5C17 16.567 18.567 15 20.5 15H39.5L26 49H20.5C18.567 49 17 47.433 17 45.5V18.5Z"
          fill="#FFFFFF"
          fillOpacity="0.95"
        />
        <path
          d="M44.5 15H45.5C47.433 15 49 16.567 49 18.5V45.5C49 47.433 47.433 49 45.5 49H31L44.5 15Z"
          fill="#FFFFFF"
          fillOpacity="0.34"
        />
        {/* Integrated subtle audio waveform bars on the left half */}
        <rect x="22" y="29" width="3" height="6" rx="1.5" fill="#C2410C" />
        <rect x="27" y="23" width="3" height="18" rx="1.5" fill="#C2410C" />
        {/* Razor timeline blade line */}
        <path
          d="M42.8 11L27.2 53"
          stroke="#FFF7ED"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Tiny play notch accent on right */}
        <path d="M39 27L46 32L39 37V27Z" fill="#FFFFFF" />
      </svg>
      {showText && (
        <span className={cn("font-bold tracking-tight text-text-primary leading-none", dims.text)}>
          Sapie<span className="text-primary">Cut</span>
        </span>
      )}
    </span>
  );
};
