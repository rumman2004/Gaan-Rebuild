/**
 * GAAN Design-System Primitives for React Native — ported from SOURCE src/components/primitives.tsx.
 * Enforces 44pt min touch targets, safe theme tokens, localart URI resolution, and LinearGradient sleeves.
 */
import React, { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { AlertTriangle, Music2, Play, type LucideIcon } from "lucide-react-native";
import Svg, { Circle, Defs, G, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { RADII, SPACING, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { SLEEVE_SPECS, sleeveKindFromSrc, type CollectionSleeveKind } from "../utils/libraryCovers";

export function CollectionSleeveArt({
  kind,
  size = 64,
  radius = 10,
}: {
  kind: CollectionSleeveKind;
  size?: number;
  radius?: number;
}) {
  const spec = SLEEVE_SPECS[kind];
  const uid = useId();
  const iconSize = Math.round(size * 0.45);
  if (kind === "spotify-liked") {
    const gradId = `spotifyLikedGlow-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    return (
      <View
        testID="spotify-liked-sleeve"
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          overflow: "hidden",
          backgroundColor: "#0c120e",
        }}
      >
        <Svg width={size} height={size} viewBox="0 0 240 240">
          <Defs>
            <RadialGradient id={gradId} cx="50%" cy="115%" r="100%">
              <Stop offset="0" stopColor="#1ed760" stopOpacity="0.95" />
              <Stop offset="0.45" stopColor="#1ed760" stopOpacity="0.3" />
              <Stop offset="1" stopColor="#1ed760" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width={240} height={240} fill="#0c120e" />
          <Rect width={240} height={240} fill={`url(#${gradId})`} />
          <Path
            transform="translate(84 82) scale(3)"
            fill="#fff"
            d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
          />
        </Svg>
      </View>
    );
  }
  return (
    <LinearGradient
      colors={[spec.stops[0], spec.stops[1], spec.stops[2]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24">
        {kind === "liked" && (
          <Path
            d="M12 20.4 4.6 13.1C2.5 11 2.2 7.7 4.1 5.6 6 3.5 9.3 3.4 11.4 5.4L12 6l.6-.6c2.1-2 5.4-1.9 7.3.2 1.9 2.1 1.6 5.4-.5 7.5Z"
            fill="#fff"
            stroke="#fff"
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
        )}
        {kind === "replay" && (
          <G fill="#fff">
            <Rect x={4.2} y={11} width={4.2} height={9} rx={2.1} />
            <Rect x={9.9} y={4} width={4.2} height={16} rx={2.1} />
            <Rect x={15.6} y={8} width={4.2} height={12} rx={2.1} />
          </G>
        )}
        {kind === "history" && (
          <G fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <Circle cx={12} cy={12} r={8.2} />
            <Path d="M12 7.8V12l3 1.8" />
          </G>
        )}
        {kind === "downloads" && (
          <G fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M12 3.8v10.4" />
            <Path d="m7.4 9.8 4.6 4.6 4.6-4.6" />
            <Path d="M4.8 19.6h14.4" />
          </G>
        )}
        {kind === "local" && (
          <G>
            <Path
              fill="#fff"
              d="M3.2 7.4c0-1.4 1.1-2.5 2.5-2.5h3.7c.7 0 1.3.3 1.8.8l1.2 1.3h5.9c1.4 0 2.5 1.1 2.5 2.5v8.3c0 1.4-1.1 2.5-2.5 2.5H5.7c-1.4 0-2.5-1.1-2.5-2.5Z"
            />
            <Circle cx={11.6} cy={15.2} r={1.9} fill={spec.stops[1]} />
            <Rect x={12.7} y={9.2} width={1.5} height={6.2} rx={0.7} fill={spec.stops[1]} />
            <Path d="M13.4 9.2h2.9c.4 0 .7.3.7.7v.9h-3.6Z" fill={spec.stops[1]} />
          </G>
        )}
      </Svg>
    </LinearGradient>
  );
}

export function Artwork({
  src,
  size = 48,
  radius = 8,
  iconSize = 20,
  targetPx = 544,
  style,
}: {
  src?: string | null;
  size?: number;
  radius?: number;
  iconSize?: number;
  targetPx?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const sleeve = sleeveKindFromSrc(src);
  const uri = sleeve ? null : resolveArtworkUri(src, targetPx);
  const imageSource = useMemo(() => (uri ? { uri } : undefined), [uri]);
  if (sleeve) {
    return (
      <View
        style={[
          { width: size, height: size, borderRadius: radius, overflow: "hidden", alignItems: "center", justifyContent: "center" },
          style,
        ]}
      >
        <CollectionSleeveArt kind={sleeve} size={size} radius={radius} />
      </View>
    );
  }
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: theme.elevated,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      {imageSource ? (
        <Image
          source={imageSource}
          recyclingKey={uri ?? undefined}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
        />
      ) : (
        <Music2 size={iconSize} color={theme.inkGhost} />
      )}
    </View>
  );
}

export function Page({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: 32 }, style]}>{children}</View>;
}

export function Shelf({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={{ marginBottom: 24 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 12, paddingHorizontal: 16 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.4, color: theme.inkHi }}>{title}</Text>
          {!!subtitle && <Text style={{ fontSize: 13, color: theme.inkFaint, marginTop: 2 }}>{subtitle}</Text>}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

export function ShelfScroller({ children, contentStyle }: { children: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[{ paddingHorizontal: 16, gap: 12, alignItems: "flex-start" }, contentStyle]}
    >
      {children}
    </ScrollView>
  );
}

export function PlayOverlay({ onPress, title }: { onPress?: () => void; title?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title || "Play"}
      hitSlop={8}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: theme.primary,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: "#000",
        shadowOpacity: 0.35,
        shadowRadius: 8,
        elevation: 6,
      }}
    >
      <Play size={18} color={theme.onPrimary} fill={theme.onPrimary} style={{ marginLeft: 2 }} />
    </Pressable>
  );
}

export function Btn({
  variant = "glass",
  size = "md",
  icon: Icon,
  loading,
  disabled,
  onPress,
  children,
  style,
}: {
  variant?: "white" | "primary" | "glass" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const minH = Math.max(TOUCH_TARGET_MIN, size === "lg" ? 48 : 44);
  const bg =
    variant === "white" || variant === "primary"
      ? theme.primary
      : variant === "danger"
      ? "rgba(255,69,58,0.16)"
      : variant === "glass"
      ? theme.elevated
      : "transparent";
  const fg =
    variant === "white" || variant === "primary"
      ? theme.onPrimary
      : variant === "danger"
      ? theme.destructiveRed
      : theme.inkHi;

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        {
          minHeight: minH,
          paddingHorizontal: size === "sm" ? 14 : 20,
          borderRadius: RADII.pill,
          backgroundColor: bg,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          borderWidth: variant === "glass" ? StyleSheet.hairlineWidth : 0,
          borderColor: theme.hairlineColor,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : Icon ? <Icon size={17} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: size === "sm" ? 13 : 15, fontWeight: "700" }}>{children}</Text>
    </Pressable>
  );
}

export function IconBtn({
  icon: Icon,
  title,
  size = 20,
  color,
  onPress,
  disabled,
  style,
}: {
  icon: LucideIcon;
  title: string;
  size?: number;
  color?: string;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      hitSlop={6}
      style={({ pressed }) => [
        {
          minWidth: TOUCH_TARGET_MIN,
          minHeight: TOUCH_TARGET_MIN,
          borderRadius: TOUCH_TARGET_MIN / 2,
          alignItems: "center",
          justifyContent: "center",
          opacity: disabled ? 0.4 : pressed ? 0.65 : 1,
        },
        style,
      ]}
    >
      <Icon size={size} color={color ?? theme.inkHi} />
    </Pressable>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  const theme = useTheme();
  return (
    <RNSwitch
      value={checked}
      onValueChange={onChange}
      disabled={disabled}
      accessibilityLabel={label}
      trackColor={{ false: theme.inkGhost, true: theme.isDark ? "rgba(255,255,255,0.45)" : theme.accent }}
      thumbColor={checked ? theme.primary : "#f4f3f4"}
    />
  );
}

export function ExplicitBadge() {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 15,
        height: 15,
        borderRadius: 3,
        backgroundColor: theme.inkFaint,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: 9, fontWeight: "900", color: theme.base }}>E</Text>
    </View>
  );
}

export function EqBars({ size = 14 }: { size?: number }) {
  const theme = useTheme();
  const a1 = useRef(new Animated.Value(0.35)).current;
  const a2 = useRef(new Animated.Value(0.85)).current;
  const a3 = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    const loop = (val: Animated.Value, to: number, dur: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: to, duration: dur, useNativeDriver: false }),
          Animated.timing(val, { toValue: 0.25, duration: dur, useNativeDriver: false }),
        ])
      );
    const l1 = loop(a1, 1, 420);
    const l2 = loop(a2, 0.3, 360);
    const l3 = loop(a3, 0.95, 500);
    l1.start();
    l2.start();
    l3.start();
    return () => {
      l1.stop();
      l2.stop();
      l3.stop();
    };
  }, []);

  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 2, height: size, width: size }}>
      {[a1, a2, a3].map((v, idx) => (
        <Animated.View
          key={idx}
          style={{
            width: Math.max(2, size / 5),
            borderRadius: 2,
            backgroundColor: theme.accent,
            height: v.interpolate({ inputRange: [0, 1], outputRange: [3, size] }),
          }}
        />
      ))}
    </View>
  );
}

export function Pills<T extends string>({
  items,
  active,
  onSelect,
}: {
  items: ReadonlyArray<{ key: T; label: string; icon?: LucideIcon }>;
  active: T;
  onSelect: (k: T) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 4 }}
    >
      {items.map((it) => {
        const on = it.key === active;
        const Icon = it.icon;
        return (
          <Pressable
            key={it.key}
            onPress={() => onSelect(it.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{
              minHeight: 36,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: RADII.pill,
              backgroundColor: on ? theme.primary : theme.elevated,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            }}
          >
            {Icon && <Icon size={14} color={on ? theme.onPrimary : theme.inkDim} />}
            <Text style={{ fontSize: 13, fontWeight: "700", color: on ? theme.onPrimary : theme.inkHi }}>
              {it.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function EmptyState({
  icon: Icon = Music2,
  title,
  body,
  action,
  style,
}: {
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={[{ alignItems: "center", justifyContent: "center", padding: 32 }, style]}>
      <View
        style={{
          width: 60,
          height: 60,
          borderRadius: 30,
          backgroundColor: theme.elevated,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 14,
        }}
      >
        <Icon size={28} color={theme.inkDim} />
      </View>
      <Text style={{ fontSize: 17, fontWeight: "700", color: theme.inkHi, textAlign: "center" }}>{title}</Text>
      {!!body && (
        <Text style={{ fontSize: 13.5, color: theme.inkDim, textAlign: "center", marginTop: 6, maxWidth: 320, lineHeight: 20 }}>
          {body}
        </Text>
      )}
      {action && <View style={{ marginTop: 18 }}>{action}</View>}
    </View>
  );
}

export function ErrorState({ title = "Something went wrong", body, onRetry }: { title?: string; body?: string; onRetry?: () => void }) {
  const theme = useTheme();
  return (
    <EmptyState
      icon={AlertTriangle}
      title={title}
      body={body}
      action={
        onRetry ? (
          <Btn variant="white" onPress={onRetry}>
            Try again
          </Btn>
        ) : undefined
      }
      style={{ backgroundColor: "transparent", borderColor: theme.hairlineColor }}
    />
  );
}

export function ShelfSkeleton() {
  const theme = useTheme();
  return (
    <View style={{ paddingHorizontal: 16, marginBottom: 24 }}>
      <View style={{ width: 140, height: 20, borderRadius: 6, backgroundColor: theme.elevated, marginBottom: 12 }} />
      <View style={{ flexDirection: "row", gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: 150 }}>
            <View style={{ width: 150, height: 150, borderRadius: 12, backgroundColor: theme.elevated }} />
            <View style={{ width: 110, height: 13, borderRadius: 4, backgroundColor: theme.elevated, marginTop: 8 }} />
            <View style={{ width: 75, height: 11, borderRadius: 4, backgroundColor: theme.panel, marginTop: 5 }} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  const theme = useTheme();
  return (
    <View style={{ paddingHorizontal: 16, gap: 10 }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, height: 58 }}>
          <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: theme.elevated }} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={{ width: "60%", height: 14, borderRadius: 4, backgroundColor: theme.elevated }} />
            <View style={{ width: "36%", height: 11, borderRadius: 4, backgroundColor: theme.panel }} />
          </View>
        </View>
      ))}
    </View>
  );
}
