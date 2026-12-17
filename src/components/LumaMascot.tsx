import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import {
  normalizeExpression,
  type BentoExpression,
  type LumaMood,
} from "@/lib/bentoExpressions";

export type { BentoExpression, LumaMood };

interface LumaMascotProps {
  mood?: LumaMood;
  secondaryMood?: LumaMood | null;
  isTalking?: boolean;
  size?: "xs" | "sm" | "md" | "lg" | "stage";
  mode?: "3d" | "mini";
  interactive?: boolean;
  onClickCharacter?: () => void;
  className?: string;
}

const SIZE_PX: Record<NonNullable<LumaMascotProps["size"]>, number> = {
  xs: 26,
  sm: 50,
  md: 70,
  lg: 88,
  stage: 134,
};

// Lazy-load the Three.js WebGL renderer so the initial bundle stays light on 4G
const BentoMascot3D = lazy(() => import("@/components/BentoMascot3D"));

/**
 * Lightweight 2D representation of Bento used inside chat message bubbles
 * and as an instant Suspense fallback while Three.js streams in.
 */
export function BentoMiniBadge({
  mood = "calm",
  px,
  className,
}: {
  mood: LumaMood;
  px: number;
  className?: string;
}) {
  const expr = normalizeExpression(mood);
  const isSurprised = expr === "surpreso" || expr === "assustado";
  const isHappy = expr === "feliz" || expr === "muito_feliz" || expr === "orgulhoso";
  const isFrown = expr === "triste" || expr === "timido" || expr === "preocupado";
  const isWink = expr === "travesso";

  return (
    <span
      style={{
        width: px,
        height: px,
        background: "radial-gradient(circle at 32% 28%, #6eb8ff 0%, #1d74f5 52%, #083b99 100%)",
      }}
      className={cn(
        "relative inline-flex flex-col items-center justify-center rounded-full shadow-xs border border-sky-300/40 shrink-0 select-none overflow-hidden",
        className,
      )}
      aria-hidden="true"
    >
      <span className="flex items-center justify-center gap-[1px] -mt-0.5">
        <span className="w-[34%] min-w-[7px] h-[9px] rounded-full bg-white flex items-center justify-center shadow-2xs">
          <span className="w-[4px] h-[4px] rounded-full bg-slate-950" />
        </span>
        <span className="w-[34%] min-w-[7px] h-[9px] rounded-full bg-white flex items-center justify-center shadow-2xs">
          <span
            className={cn(
              "w-[4px] rounded-full bg-slate-950",
              isWink ? "h-[1.5px]" : expr === "sonolento" ? "h-[2px]" : "h-[4px]",
            )}
          />
        </span>
      </span>
      {isSurprised ? (
        <span className="w-[5px] h-[5px] rounded-full bg-slate-950 mt-[1.5px]" />
      ) : isHappy ? (
        <span className="w-[9px] h-[4px] rounded-b-full bg-slate-950 mt-[1.5px]" />
      ) : (
        <span
          className={cn(
            "w-[8px] h-[3px] border-slate-950 mt-[2px]",
            isFrown ? "border-t-[1.8px] rounded-t-full" : "border-b-[1.8px] rounded-b-full",
          )}
        />
      )}
    </span>
  );
}

export function LumaMascot({
  mood = "timido",
  secondaryMood = null,
  isTalking = false,
  size = "md",
  mode = "3d",
  interactive = true,
  onClickCharacter,
  className,
}: LumaMascotProps) {
  const px = SIZE_PX[size];
  const shouldRenderMini = mode === "mini" || size === "xs";

  if (shouldRenderMini) {
    return <BentoMiniBadge mood={mood} px={px} className={className} />;
  }

  return (
    <Suspense
      fallback={
        <div
          style={{ width: px, height: px }}
          className={cn("relative shrink-0 select-none flex items-center justify-center", className)}
          aria-hidden="true"
        >
          <BentoMiniBadge mood={mood} px={Math.round(px * 0.76)} />
        </div>
      }
    >
      <BentoMascot3D
        mood={mood}
        secondaryMood={secondaryMood}
        isTalking={isTalking}
        px={px}
        interactive={interactive}
        onClickCharacter={onClickCharacter}
        className={className}
      />
    </Suspense>
  );
}
