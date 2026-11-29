/**
 * Idle timer hook (auto-fade player chrome after inactivity) — mobile port of SOURCE src/lib/useIdle.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export function useIdle(active: boolean, delayMs = 3000): { idle: boolean; bump: () => void } {
  const [idle, setIdle] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const arm = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setIdle(false);
    if (!active) return;
    timer.current = setTimeout(() => setIdle(true), delayMs);
  }, [active, delayMs]);

  useEffect(() => {
    arm();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [arm]);

  return { idle: active && idle, bump: arm };
}
