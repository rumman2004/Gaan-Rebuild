/**
 * Animated Flame & Listening Streak Chip — mobile port of SOURCE src/components/Streak.tsx.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, AppState, Pressable, Text, View } from "react-native";
import Svg, { Ellipse, Path } from "react-native-svg";
import * as stats from "../services/stats";
import { useSyncRevision } from "../services/syncRestore";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { isoDay, streakNow } from "../utils/replayFormat";

export function FireMark({ lit, size = 22 }: { lit: boolean; size?: number }) {
  const reduce = useSettings((s) => s.reduceAnimation);
  const rock = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!lit || reduce) {
      rock.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(rock, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(rock, { toValue: -1, duration: 1500, useNativeDriver: true }),
        Animated.timing(rock, { toValue: 0, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [lit, reduce]);

  const rotate = rock.interpolate({ inputRange: [-1, 1], outputRange: ["-4deg", "4deg"] });

  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Svg width={size} height={Math.round(size * 1.2)} viewBox="0 0 40 48">
        <Path
          fill={lit ? "#FF6A1A" : "rgba(142,142,147,0.45)"}
          d="M20 46C10 46 5 39 5 31C5 24 9 20 12 15C12.5 19 14 21 15.5 21.5C15 14 17 8 21 2C22 9 26 12 27.5 17C28.5 15 30 13.5 31 11C34 18 35 25 35 31C35 39 30 46 20 46Z"
        />
        <Path
          fill={lit ? "#FFB224" : "rgba(142,142,147,0.25)"}
          d="M20 44C13.5 44 10.5 39.5 10.5 34C10.5 28 15 25 18 19C18.5 23 20 25 21.5 25.5C22.5 22 24 20.5 25 19C28 24 29.5 28.5 29.5 33.5C29.5 39.5 26 44 20 44Z"
        />
        {lit && (
          <>
            <Path
              fill="#FFF3D1"
              d="M20 42C16.5 42 15 39.5 15 37C15 33.5 17.5 31 20 27C22.5 31 25 33.5 25 37C25 39.5 23.5 42 20 42Z"
            />
            <Ellipse cx={11.5} cy={31} rx={1.7} ry={3.2} fill="rgba(255,255,255,0.4)" transform="rotate(-18 11.5 31)" />
          </>
        )}
      </Svg>
    </Animated.View>
  );
}

export function useStreak(): { current: number; best: number } | null {
  const listeningNow = usePlayer((s) => s.playing && !s.queue[s.index]?.episode);
  const statsVersion = useSyncRevision((s) => s.statsVersion);
  const [days, setDays] = useState<{ date: string; ms: number }[] | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    try {
      stats.initStats();
      setDays(stats.summary("all").days);
    } catch {
      /* ignore */
    }
  }, [listeningNow, tick, statsVersion]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setTick((n) => n + 1);
    });
    const now = new Date();
    const toMidnight =
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5).getTime() - now.getTime();
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(1000, toMidnight));
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, []);

  if (!days) return null;
  const now = new Date();
  const s = streakNow(listeningNow ? [...days, { date: isoDay(now), ms: 1 }] : days, now);
  return { current: s.current, best: s.best };
}

export function StreakChip() {
  const theme = useTheme();
  const streak = useStreak();
  const navigate = useUI((s) => s.navigate);
  if (!streak) return null;
  const n = streak.current;
  const lit = n > 0;

  return (
    <Pressable
      onPress={() => navigate({ name: "replay" })}
      accessibilityRole="button"
      accessibilityLabel={`Listening streak: ${n} ${n === 1 ? "day" : "days"}`}
      style={({ pressed }) => ({
        minHeight: TOUCH_TARGET_MIN - 8,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: RADII.pill,
        backgroundColor: theme.elevated,
        borderWidth: 1,
        borderColor: lit ? "rgba(255,140,40,0.35)" : theme.hairlineColor,
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <FireMark lit={lit} size={14} />
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: lit ? theme.inkHi : theme.inkDim }}>
        {n} {n === 1 ? "day" : "days"}
      </Text>
    </Pressable>
  );
}
