// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Button, Circle, HStack, Image, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  background,
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  offset,
  padding,
  rotationEffect,
  shadow,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

/**
 * GaanTurntable — iOS systemMedium (design 1: rose-gold pill with record + tonearm).
 *
 * Widget-runtime rule: everything used below must be declared INSIDE this function.
 * Module-level constants/helpers are not serialized into the widget bundle.
 *
 * The record can't spin (position only refreshes every 5 s), so the tonearm carries the progress:
 * it sits parked off the record when paused and tracks outer -> inner groove while playing.
 */
function GaanTurntableWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const light = environment.colorScheme === "light";

  // ---- tokens (light / dark) ----
  const accent = light ? "#C52D68" : "#FF6A9F";
  const accentRing = light ? "#A92356" : "#B83E6D";
  const surface = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const inkDim = light ? "#716675" : "#B9AFBD";
  const keyFill = light ? "#EAE3EB" : "#352D39";
  const keyRing = light ? "#D5CAD7" : "#463B4B";

  // ---- data ----
  const title = props.title || "Open GAAN to start listening";
  const artist = props.artist || "Your music, in one place";
  const hasArt = Boolean(props.artworkUri);
  const duration = Math.max(0, props.duration || 0);
  const position = duration > 0 ? Math.min(duration, Math.max(0, props.position || 0)) : 0;
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  const fmt = (s: number) => {
    const t = Math.max(0, Math.floor(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };

  // ---- turntable geometry (all derived from rec, so it scales) ----
  const rec = 104;
  const r = rec / 2;
  const armLen = Math.round(rec * 0.59);
  const labelSize = Math.round(rec * 0.42);
  // Clockwise degrees from "pointing up". 160 = parked, 182 = outer groove, 203 = inner groove.
  const armAngle = props.playing && duration > 0 ? 182 + 21 * progress : 160;

  const key = (target: string, d: number, glyph: string, fill: string, ring: string, glyphColor: string, press: () => object) => (
    <Button target={target} onPress={press} modifiers={[buttonStyle("plain")]}>
      <ZStack modifiers={[frame({ width: d, height: d })]}>
        <Circle color={ring} modifiers={[frame({ width: d, height: d })]} />
        <Circle color={fill} modifiers={[frame({ width: d - 5, height: d - 5 })]} />
        <Image systemName={glyph} color={glyphColor} size={d * 0.4} />
      </ZStack>
    </Button>
  );

  const turntable = (
    <ZStack modifiers={[frame({ width: rec, height: rec })]}>
      <Circle
        color="#0E0E10"
        modifiers={[frame({ width: rec, height: rec }), shadow({ color: "#00000066", radius: 5, x: 0, y: 2 })]}
      />
      <Circle color="#1D1D21" modifiers={[frame({ width: rec * 0.88, height: rec * 0.88 })]} />
      <Circle color="#121215" modifiers={[frame({ width: rec * 0.74, height: rec * 0.74 })]} />
      <Circle color="#1B1B1F" modifiers={[frame({ width: rec * 0.6, height: rec * 0.6 })]} />
      {hasArt ? (
        <Image
          uiImage={props.artworkUri}
          modifiers={[frame({ width: labelSize, height: labelSize }), clipShape("circle")]}
        />
      ) : (
        <ZStack modifiers={[frame({ width: labelSize, height: labelSize })]}>
          <Circle color={accent} modifiers={[frame({ width: labelSize, height: labelSize })]} />
          <Image systemName="music.note" color="#FFFFFF" size={16} />
        </ZStack>
      )}
      <Circle color={surface} modifiers={[frame({ width: 5, height: 5 })]} />

      {/* Tonearm: the frame is 2x the arm length so its centre IS the pivot, then it is rotated about it. */}
      <ZStack
        modifiers={[
          frame({ width: 20, height: armLen * 2 }),
          rotationEffect(armAngle),
          offset({ x: r * 0.9, y: -r * 0.9 }),
        ]}
      >
        <VStack spacing={0}>
          <Spacer modifiers={[frame({ width: 7, height: 13 }), background("#8C9096", shapes.roundedRectangle({ cornerRadius: 2 }))]} />
          <Spacer modifiers={[frame({ width: 3, height: armLen - 13 }), background("#BCC0C7", shapes.capsule())]} />
          <Spacer modifiers={[frame({ height: armLen })]} />
        </VStack>
        <Circle color="#C9CDD4" modifiers={[frame({ width: 16, height: 16 }), shadow({ color: "#00000055", radius: 2, x: 0, y: 1 })]} />
        <Circle color="#7A7F87" modifiers={[frame({ width: 6, height: 6 })]} />
      </ZStack>
    </ZStack>
  );

  return (
    <HStack
      spacing={16}
      alignment="center"
      modifiers={[
        padding({ all: 12 }),
        containerBackground(surface, "widget"),
      ]}
    >
      {turntable}
      <VStack alignment="leading" spacing={6}>
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 15, weight: "bold" }), foregroundStyle(ink), lineLimit(1)]}>{title}</Text>
          <Text modifiers={[font({ size: 12 }), foregroundStyle(inkDim), lineLimit(1)]}>{artist}</Text>
        </VStack>
        <HStack spacing={8} alignment="center">
          {key("previous", 38, "backward.end.fill", keyFill, keyRing, ink, () => ({}))}
          {key("toggle", 46, props.playing ? "pause.fill" : "play.fill", accent, accentRing, "#FFFFFF", () => ({ playing: !props.playing }))}
          {key("next", 38, "forward.end.fill", keyFill, keyRing, ink, () => ({}))}
        </HStack>
        <Text modifiers={[font({ size: 12, weight: "medium" }), monospacedDigit(), foregroundStyle(inkDim)]}>
          {duration > 0 ? `${fmt(position)} / ${fmt(duration)}` : "0:00"}
        </Text>
      </VStack>
    </HStack>
  );
}

export default createWidget("GaanTurntable", GaanTurntableWidget, initialGaanPlayerWidgetProps);
