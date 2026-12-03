/**
 * CarouselGallery — centered, scaled & gently tilted circular-arc carousel built with
 * Reanimated 4 + Gesture Handler. Active card stands forward with enlarged artwork & Play button;
 * neighboring cards tilt, scale down, and recede cleanly.
 */
import React, { useEffect } from "react";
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
import { MOTION, RADII, SHADOWS, TOUCH_TARGET_MIN, useDynamicTheme, useTheme } from "../../theme";
import { resolveArtworkUri } from "../../utils/artwork";
import type { HeroItem } from "./types";

export interface CarouselGalleryProps {
  items: HeroItem[];
  activeIndex: number;
  onChangeIndex: (index: number) => void;
  onPlayItem: (item: HeroItem) => void;
  onOpenItem?: (item: HeroItem) => void;
  height?: number;
}

function CarouselCard({
  item,
  index,
  smoothIndex,
  active,
  cardWidth,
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
  cardWidth: number;
  height: number;
  accentColor: string;
  onSelect: () => void;
  onPlay: () => void;
  onOpen?: () => void;
}) {
  const theme = useTheme();
  const uri = resolveArtworkUri(item.thumb, 600);
  const stepX = cardWidth * 0.72;

  const animStyle = useAnimatedStyle(() => {
    const diff = index - smoothIndex.value;
    const abs = Math.abs(diff);
    const translateX = diff * stepX;
    const translateY = interpolate(abs, [0, 1, 2], [0, 14, 28], Extrapolation.CLAMP);
    const scale = interpolate(abs, [0, 1, 2], [1, 0.84, 0.72], Extrapolation.CLAMP);
    const rotate = interpolate(diff, [-2, -1, 0, 1, 2], [-9, -5.5, 0, 5.5, 9], Extrapolation.CLAMP);
    const opacity = interpolate(abs, [0, 1, 2, 2.5], [1, 0.74, 0.36, 0], Extrapolation.CLAMP);
    const zIndex = Math.round(20 - abs * 5);

    return {
      opacity,
      zIndex,
      transform: [{ translateX }, { translateY }, { scale }, { rotateZ: `${rotate}deg` }],
    };
  });

  return (
    <Animated.View
      style={[
        styles.cardOuter,
        {
          width: cardWidth,
          height,
          marginLeft: -cardWidth / 2,
          borderRadius: RADII.xl,
          backgroundColor: theme.elevated,
          borderColor: active ? accentColor : theme.hairlineColor,
          borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
        },
        SHADOWS.lg,
        animStyle,
      ]}
    >
      <Pressable
        onPress={active && onOpen ? onOpen : onSelect}
        accessibilityRole="button"
        accessibilityLabel={`${item.title} by ${item.subtitle}${active ? "" : ", tap to center"}`}
        accessibilityState={{ selected: active }}
        style={StyleSheet.absoluteFill}
      >
        {uri ? (
          <Image
            source={{ uri }}
            recyclingKey={uri}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallbackArt, { backgroundColor: theme.panel }]}>
            <Music2 size={32} color={theme.inkGhost} />
          </View>
        )}

        <LinearGradient
          colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.88)"]}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.metaOverlay}>
          {!!item.badge && (
            <View style={styles.badge}>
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
            {active ? (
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
            ) : null}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function CarouselGallery({
  items,
  activeIndex,
  onChangeIndex,
  onPlayItem,
  onOpenItem,
  height = 276,
}: CarouselGalleryProps) {
  const { width } = useWindowDimensions();
  const dyn = useDynamicTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);

  const clampedActive = Math.max(0, Math.min(activeIndex, Math.max(0, items.length - 1)));
  const cardWidth = Math.min(width >= 768 ? 290 : 236, Math.round(width * 0.64));
  const smoothIndex = useSharedValue(clampedActive);

  useEffect(() => {
    if (reduceMotion) {
      smoothIndex.value = clampedActive;
    } else {
      smoothIndex.value = withSpring(clampedActive, MOTION.spring);
    }
  }, [clampedActive, reduceMotion, smoothIndex]);

  const commitIndex = (next: number) => {
    const safe = Math.max(0, Math.min(items.length - 1, next));
    if (safe !== clampedActive) {
      void Haptics.selectionAsync();
      onChangeIndex(safe);
    }
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .onUpdate((e) => {
      if (reduceMotion) return;
      const offset = -e.translationX / (cardWidth * 0.72);
      smoothIndex.value = Math.max(-0.35, Math.min(items.length - 0.65, clampedActive + offset));
    })
    .onEnd((e) => {
      const projected = clampedActive + (-e.translationX - e.velocityX * 0.12) / (cardWidth * 0.65);
      const next = Math.max(0, Math.min(items.length - 1, Math.round(projected)));
      if (!reduceMotion) {
        smoothIndex.value = withSpring(next, MOTION.spring);
      }
      runOnJS(commitIndex)(next);
    });

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.stage, { height: height + 16 }]}>
        {items.map((item, idx) => (
          <CarouselCard
            key={item.id}
            item={item}
            index={idx}
            smoothIndex={smoothIndex}
            active={idx === clampedActive}
            cardWidth={cardWidth}
            height={height}
            accentColor={dyn.glowBorder}
            onSelect={() => commitIndex(idx)}
            onPlay={() => onPlayItem(item)}
            onOpen={onOpenItem ? () => onOpenItem(item) : undefined}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stage: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
    justifyContent: "flex-start",
  },
  cardOuter: {
    position: "absolute",
    left: "50%",
    top: 4,
    overflow: "hidden",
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
    backgroundColor: "rgba(0,0,0,0.62)",
    borderColor: "rgba(255,255,255,0.16)",
    borderWidth: StyleSheet.hairlineWidth,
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
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: -0.3,
    lineHeight: 21,
  },
  subtitle: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 12.5,
    fontWeight: "600",
  },
  playBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
