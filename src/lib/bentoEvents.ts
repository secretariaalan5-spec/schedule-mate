import type { LumaMood } from "@/components/LumaMascot";

export interface BentoReactionEvent {
  mood: LumaMood;
  secondaryMood?: LumaMood | null;
  message?: string;
  durationMs?: number;
}

type Listener = (event: BentoReactionEvent) => void;

const listeners = new Set<Listener>();

/**
 * Emits a live reaction to Bento 3D from anywhere in the app
 * (scheduling, editing, deleting, printing, exporting, errors, etc.).
 */
export function emitBentoReaction(event: BentoReactionEvent): void {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // Never break operator flows because of a mascot reaction
    }
  });
}

export function subscribeBentoReaction(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
