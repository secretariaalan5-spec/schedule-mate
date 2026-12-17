import { useCallback, useEffect, useRef, useState } from "react";
import { LumaMascot, type LumaMood } from "@/components/LumaMascot";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "bento_dock_pos_v1";
const DRAG_THRESHOLD_PX = 6;

interface StoredDockPos {
  side: "left" | "right";
  yRatio: number;
}

interface BentoDraggableDockProps {
  mood: LumaMood;
  secondaryMood?: LumaMood | null;
  bubble: string | null;
  isMobile: boolean;
  onOpen: () => void;
  onSideChange?: (side: "left" | "right") => void;
}

function getBounds(isMobile: boolean) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const widgetW = isMobile ? 56 : 74;
  const widgetH = isMobile ? 66 : 84;
  const edgeMargin = 8;
  const topMargin = isMobile ? 64 : 72;
  const bottomMargin = isMobile ? 84 : 10;
  const minY = topMargin;
  const maxY = Math.max(minY, vh - widgetH - bottomMargin);
  const leftX = edgeMargin;
  const rightX = Math.max(edgeMargin, vw - widgetW - edgeMargin);
  return { vw, vh, widgetW, widgetH, leftX, rightX, minY, maxY };
}

function readStoredPosition(): StoredDockPos {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredDockPos>;
      if (
        (parsed.side === "left" || parsed.side === "right") &&
        typeof parsed.yRatio === "number" &&
        Number.isFinite(parsed.yRatio)
      ) {
        return {
          side: parsed.side,
          yRatio: Math.max(0, Math.min(1, parsed.yRatio)),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { side: "right", yRatio: 0.96 };
}

function computeSnappedCoords(side: "left" | "right", yRatio: number, isMobile: boolean) {
  const b = getBounds(isMobile);
  const x = side === "left" ? b.leftX : b.rightX;
  const y = Math.round(b.minY + yRatio * (b.maxY - b.minY));
  return { x, y };
}

/**
 * Draggable floating Bento 3D dock (Apple AssistiveTouch / Mercado Pago style).
 * Snaps magnetically to the left or right viewport edge with zero white box background.
 */
export default function BentoDraggableDock({
  mood,
  secondaryMood = null,
  bubble,
  isMobile,
  onOpen,
  onSideChange,
}: BentoDraggableDockProps) {
  const initialStored = useRef<StoredDockPos>(readStoredPosition());

  const [side, setSide] = useState<"left" | "right">(initialStored.current.side);
  const [yRatio, setYRatio] = useState<number>(initialStored.current.yRatio);
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    computeSnappedCoords(initialStored.current.side, initialStored.current.yRatio, isMobile),
  );
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Notify parent on initial mount & whenever side changes
  useEffect(() => {
    onSideChange?.(side);
  }, [side, onSideChange]);

  // Re-clamp smoothly on viewport resize or mobile/desktop switch
  const syncSnappedPosition = useCallback(() => {
    setPos(computeSnappedCoords(side, yRatio, isMobile));
  }, [side, yRatio, isMobile]);

  useEffect(() => {
    syncSnappedPosition();
  }, [syncSnappedPosition]);

  useEffect(() => {
    const handleResize = () => {
      if (dragRef.current.active) return;
      setPos(computeSnappedCoords(side, yRatio, isMobile));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [side, yRatio, isMobile]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!d.moved) {
      d.moved = true;
      setIsDragging(true);
    }

    const b = getBounds(isMobile);
    const nextX = Math.max(b.leftX, Math.min(b.rightX, d.originX + dx));
    const nextY = Math.max(b.minY, Math.min(b.maxY, d.originY + dy));
    setPos({ x: nextX, y: nextY });
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore release failure
    }

    const wasMoved = d.moved;
    dragRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      originX: 0,
      originY: 0,
      moved: false,
    };
    setIsDragging(false);

    if (!wasMoved) {
      if (!cancelled) onOpen();
      return;
    }

    const b = getBounds(isMobile);
    const centerX = pos.x + b.widgetW / 2;
    const nextSide: "left" | "right" = centerX < b.vw / 2 ? "left" : "right";
    const spanY = b.maxY - b.minY;
    const nextRatio = spanY > 0 ? Math.max(0, Math.min(1, (pos.y - b.minY) / spanY)) : 0.82;

    setSide(nextSide);
    setYRatio(nextRatio);
    setPos(computeSnappedCoords(nextSide, nextRatio, isMobile));

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ side: nextSide, yRatio: nextRatio }),
      );
    } catch {
      // ignore storage errors
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Conversar com o Bento (arraste para mover de canto)"
      title="Clique para conversar ou arraste para mover"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onKeyDown={handleKeyDown}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        touchAction: "none",
        transitionTimingFunction: isDragging ? undefined : "cubic-bezier(0.22, 1.2, 0.36, 1)",
      }}
      className={cn(
        "fixed z-40 select-none bg-transparent border-0 shadow-none outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-2xl",
        isDragging
          ? "transition-none cursor-grabbing scale-105"
          : "transition-[left,top,transform] duration-300 cursor-grab hover:scale-105 active:scale-95",
      )}
    >
      {/* Side-aware live reaction bubble above Bento */}
      {bubble && !isDragging && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "pointer-events-none absolute bottom-full mb-1 z-50 max-w-[210px] whitespace-nowrap rounded-2xl bg-card border border-border px-3 py-1.5 text-xs font-medium text-foreground shadow-md animate-in fade-in slide-in-from-bottom-1 duration-200",
            side === "right" ? "right-0 rounded-br-sm" : "left-0 rounded-bl-sm",
          )}
        >
          {bubble}
        </div>
      )}

      {/* Transparent floating container: only Bento 3D + "Bento" name, zero white box */}
      <div className="relative flex flex-col items-center justify-center bg-transparent border-0 shadow-none pointer-events-none">
        <div className="drop-shadow-[0_6px_12px_rgba(15,23,42,0.22)]">
          <LumaMascot
            mood={isDragging ? "assustado" : mood}
            secondaryMood={isDragging ? "surpreso" : secondaryMood}
            size={isMobile ? "sm" : "md"}
            mode="3d"
            interactive={!isDragging}
          />
        </div>
        <span className="mt-0.5 text-[11px] font-semibold leading-none tracking-tight text-foreground [text-shadow:0_1px_4px_rgba(255,255,255,0.95),0_0_2px_rgba(255,255,255,0.95)]">
          Bento
        </span>
      </div>
    </div>
  );
}
