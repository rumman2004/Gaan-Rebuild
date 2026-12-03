/**
 * AccordionGallery — tall rounded image strip panels powered by Reanimated 4 + Gesture Handler.
 * Active panel springs open to reveal artwork parallax, gradient overlay, metadata, and Play button;
 * non-active panels collapse into slim vertical strips. Supports tap-to-expand and horizontal swipe.
 * Uses memoized expo-image sources, transition={0}, and wrapper-level parallax transforms so
 * Android Fabric never flickers or re-decodes artwork during scroll or expansion.
 */
import React, { useEffect, useMemo } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { Music2, Play } from "lucide-react-native";
import { useSettings } from "../../store/settings";
import { MOTION, RADII, SHADOWS, SPACING, TOUCH_TARGET_MIN, useDynamicTheme, useTheme } from "../../theme";
import { resolveArtworkUri } from "../../utils/artwork";
import type { HeroItem } from "./types";

export interface AccordionGalleryProps {
  items: HeroItem[];
  activeIndex: number;
  onChangeIndex: (index: number) => void;
  onPlayItem: (item: HeroItem) => void;
  onOpenItem?: (item: HeroItem) => void;
  height?: number;
}

const AccordionPanel = React.memo(function AccordionPanel({
  item,
  index,
  smoothIndex,
  active,
  collapsedWidth,
  expandedWidth,
  height,
  accentColor,
  onSelect,
  onPlay,
  onOpen,
}: {
  item: HeroItem;
  index: number;
  smoothIndex: SharedValue<number>;
  active: boolean;
  collapsedWidth: number;
  expandedWidth: number;
  height: number;
  accentColor: string;
  onSelect: () => void;
  onPlay: () => void;
  onOpen?: () => void;
}) {
  const theme = useTheme();
  const uri = resolveArtworkUri(item.thumb, 600);
  const imageSource = useMemo(() => (uri ? { uri } : undefined), [uri]);

  const panelAnimStyle = useAnimatedStyle(() => {
    const dist = Math.abs(smoothIndex.value - index);
    const focus = interpolate(dist, [0, 1], [1, 0], Extrapolation.CLAMP);
    const width = collapsedWidth + (expandedWidth - collapsedWidth) * focus;
    return { width };
  });

  const parallaxStyle = useAnimatedStyle(() => {
    const offset = smoothIndex.value - index;
    const tx = interpolate(offset, [-2, 0, 2], [-14, 0, 14], Extrapolation.CLAMP);
    const scale = interpolate(Math.abs(offset), [0, 1], [1.04, 1.12], Extrapolation.CLAMP);
    return {
      transform: [{ translateX: tx }, { scale }],
    };
  });

  const metaAnimStyle = useAnimatedStyle(() => {
    const dist = Math.abs(smoothIndex.value - index);
    const opacity = interpolate(dist, [0, 0.45], [1, 0], Extrapolation.CLAMP);
    const translateY = interpolate(dist, [0, 0.5], [0, 10], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  return (
    <Animated.View
      style={[
        styles.panelOuter,
        {
          height,
          borderRadius: RADII.xl,
          backgroundColor: theme.elevated,
          borderColor: active ? accentColor : theme.hairlineColor,
          borderWidth: active ? 1.25 : StyleSheet.hairlineWidth,
        },
        SHADOWS.md,
        panelAnimStyle,
      ]}
    >
      <Pressable
        onPress={active && onOpen ? onOpen : onSelect}
        accessibilityRole="button"
        accessibilityLabel={`${item.title} by ${item.subtitle}${active ? "" : ", tap to expand"}`}
        accessibilityState={{ selected: active }}
        style={StyleSheet.absoluteFill}
      >
        {imageSource ? (
          <Animated.View style={[StyleSheet.absoluteFill, parallaxStyle]} renderToHardwareTextureAndroid>
            <Image
              source={imageSource}
              recyclingKey={uri ?? item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={0}
            />
          </Animated.View>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallbackArt, { backgroundColor: theme.panel }]}>
            <Music2 size={28} color={theme.inkGhost} />
          </View>
        )}

        <LinearGradient
          colors={
            active
              ? ["rgba(0,0,0,0.06)", "rgba(0,0,0,0.32)", "rgba(0,0,0,0.88)"]
              : ["rgba(0,0,0,0.22)", "rgba(0,0,0,0.58)"]
          }
          locations={active ? [0, 0.48, 1] : [0, 1]}
          style={StyleSheet.absoluteFill}
        />

        {active ? (
          <Animated.View style={[styles.metaOverlay, metaAnimStyle]}>
            {!!item.badge && (
              <View style={[styles.badge, { backgroundColor: "rgba(0,0,0,0.62)", borderColor: "rgba(255,255,255,0.16)", borderWidth: StyleSheet.hairlineWidth }]}>
                <Text style={styles.badgeText} numberOfLines={1}>
                  {item.badge}
                </Text>
              </View>
            )}

            <View style={styles.bottomRow}>
              <View style={styles.textCol}>
                <Text style={styles.title} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {item.subtitle}
                </Text>
              </View>

              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onPlay();
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={`Play ${item.title} by ${item.subtitle}`}
                style={({ pressed }) => [
                  styles.playBtn,
                  { backgroundColor: theme.primary, opacity: pressed ? 0.84 : 1 },
                ]}
              >
                <Play size={18} color={theme.onPrimary} fill={theme.onPrimary} style={{ marginLeft: 2 }} />
              </Pressable>
            </View>
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

export function AccordionGallery({
  items,
  activeIndex,
  onChangeIndex,
  onPlayItem,
  onOpenItem,
  height = 276,
}: AccordionGalleryProps) {
  const { width } = useWindowDimensions();
  const dyn = useDynamicTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);

  const isWide = width >= 680;
  const maxVisible = width >= 980 ? 6 : isWide ? 5 : 4;
  const visibleItems = items.slice(0, maxVisible);
  const clampedActive = Math.max(0, Math.min(activeIndex, Math.max(0, visibleItems.length - 1)));

  const smoothIndex = useSharedValue(clampedActive);

  useEffect(() => {
    if (reduceMotion) {
      smoothIndex.value = clampedActive;
    } else {
      smoothIndex.value = withSpring(clampedActive, MOTION.spring);
    }
  }, [clampedActive, reduceMotion, smoothIndex]);

  const gap = 8;
  const innerWidth = Math.max(240, width - SPACING.lg * 2);
  const collapsedCount = Math.max(0, visibleItems.length - 1);
  const collapsedWidth = collapsedCount > 0 ? Math.max(44, Math.min(62, Math.floor((innerWidth * 0.42) / collapsedCount))) : 0;
  const expandedWidth = Math.max(
    140,
    innerWidth - collapsedCount * collapsedWidth - collapsedCount * gap
  );

  const stepBy = (delta: number) => {
    const next = Math.max(0, Math.min(visibleItems.length - 1, clampedActive + delta));
    if (next !== clampedActive) {
      void Haptics.selectionAsync();
      onChangeIndex(next);
    }
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-18, 18])
    .failOffsetY([-10, 10])
    .onEnd((e) => {
      if (e.translationX < -36 || e.velocityX < -420) {
        runOnJS(stepBy)(1);
      } else if (e.translationX > 36 || e.velocityX > 420) {
        runOnJS(stepBy)(-1);
      }
    });

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.row, { paddingHorizontal: SPACING.lg, gap }]}>
        {visibleItems.map((item, idx) => (
          <AccordionPanel
            key={item.id}
            item={item}
            index={idx}
            smoothIndex={smoothIndex}
            active={idx === clampedActive}
            collapsedWidth={collapsedWidth}
            expandedWidth={expandedWidth}
            height={height}
            accentColor={dyn.glowBorder}
            onSelect={() => {
              void Haptics.selectionAsync();
              onChangeIndex(idx);
            }}
            onPlay={() => onPlayItem(item)}
            onOpen={onOpenItem ? () => onOpenItem(item) : undefined}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  panelOuter: {
    overflow: "hidden",
    position: "relative",
  },
  fallbackArt: {
    alignItems: "center",
    justifyContent: "center",
  },
  metaOverlay: {
    flex: 1,
    justifyContent: "space-between",
    padding: 14,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.4,
    lineHeight: 22,
  },
  subtitle: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 13,
    fontWeight: "600",
  },
  playBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
});
