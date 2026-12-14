// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Button, Circle, HStack, Image, ProgressView, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  background,
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  offset,
  opacity,
  padding,
  rotationEffect,
  shadow,
  shapes,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

/**
 * GaanRecord — iOS systemSmall + systemLarge (design 2: ivory tile, record, red-dot tonearm).
 *
 * Small:  record (tap = play/pause) + a slim strip: previous / title+artist / next.
 * Large:  big record, title, progress bar, previous / play-pause / next.
 *
 * Everything is declared INSIDE the function (widget-runtime rule).
 */
function GaanRecordWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const large = environment.widgetFamily === "systemLarge";
  const light = environment.colorScheme === "light";

  // ---- tokens ----
  const accent = light ? "#C52D68" : "#FF6A9F";
  const tile = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const inkDim = light ? "#716675" : "#B9AFBD";

  // ---- data ----
  const title = props.title || "Open GAAN to start listening";
  const artist = props.artist || "Your music, in one place";
  const hasArt = Boolean(props.artworkUri);
  const duration = Math.max(0, props.duration || 0);
  const progress = duration > 0 ? Math.min(1, Math.max(0, (props.position || 0) / duration)) : 0;

  // ---- geometry (scales with rec) ----
  const rec = large ? 172 : 84;
  const r = rec / 2;
  const armLen = Math.round(rec * 0.59);
  const labelSize = Math.round(rec * 0.42);
  // Clockwise degrees from "pointing up". 160 parked, 182 outer groove, 203 inner groove.
  const armAngle = props.playing && duration > 0 ? 182 + 21 * progress : 160;

  const turntable = (
    <ZStack modifiers={[frame({ width: rec, height: rec })]}>
      <Circle
        color="#141416"
        modifiers={[frame({ width: rec, height: rec }), shadow({ color: "#00000055", radius: large ? 8 : 4, x: 0, y: 2 })]}
      />
      <Circle color="#222226" modifiers={[frame({ width: rec * 0.88, height: rec * 0.88 })]} />
      <Circle color="#161619" modifiers={[frame({ width: rec * 0.74, height: rec * 0.74 })]} />
      {/* warm amber glow, like the lit vinyl in the reference */}
        <Circle color={accent} modifiers={[frame({ width: rec * 0.8, height: rec * 0.8 }), opacity(0.08)]} />
      <Circle color="#1D1D21" modifiers={[frame({ width: rec * 0.6, height: rec * 0.6 })]} />
      {hasArt ? (
        <Image
          uiImage={props.artworkUri}
          modifiers={[frame({ width: labelSize, height: labelSize }), clipShape("circle")]}
        />
      ) : (
        <ZStack modifiers={[frame({ width: labelSize, height: labelSize })]}>
          <Circle color={accent} modifiers={[frame({ width: labelSize, height: labelSize })]} />
          <Image systemName="music.note" color="#FFFFFF" size={large ? 24 : 14} />
        </ZStack>
      )}
      <Circle color={tile} modifiers={[frame({ width: 5, height: 5 })]} />

      {/* Tonearm: frame is 2x arm length so its centre is the pivot; rotated about it. */}
      <ZStack
        modifiers={[
          frame({ width: 20, height: armLen * 2 }),
          rotationEffect(armAngle),
          offset({ x: r * 0.9, y: -r * 0.9 }),
        ]}
      >
        <VStack spacing={0}>
          <Spacer modifiers={[frame({ width: large ? 10 : 7, height: large ? 20 : 13 }), background("#9A9EA6", shapes.roundedRectangle({ cornerRadius: 2 }))]} />
          <Spacer modifiers={[frame({ width: large ? 5 : 3, height: armLen - (large ? 20 : 13) }), background("#C9CDD4", shapes.capsule())]} />
          <Spacer modifiers={[frame({ height: armLen })]} />
        </VStack>
        <Circle color="#DADDE2" modifiers={[frame({ width: large ? 26 : 16, height: large ? 26 : 16 }), shadow({ color: "#00000044", radius: 2, x: 0, y: 1 })]} />
        <Circle color={accent} modifiers={[frame({ width: large ? 9 : 6, height: large ? 9 : 6 })]} />
      </ZStack>
    </ZStack>
  );

  // Tapping the record toggles playback.
  const tappableRecord = (
    <Button target="toggle" onPress={() => ({ playing: !props.playing })} modifiers={[buttonStyle("plain")]}>
      {large ? turntable : (
        <ZStack modifiers={[frame({ width: rec, height: rec })]}>
          {turntable}
          <ZStack modifiers={[frame({ width: 28, height: 28 }), offset({ x: rec * 0.34, y: rec * 0.34 })]}>
            <Circle color={accent} modifiers={[frame({ width: 28, height: 28 })]} />
            <Image systemName={props.playing ? "pause.fill" : "play.fill"} color="#FFFFFF" size={12} />
          </ZStack>
        </ZStack>
      )}
    </Button>
  );

  const step = (target: string, glyph: string, s: number) => (
    <Button target={target} onPress={() => ({})} modifiers={[buttonStyle("plain")]}>
      <Image systemName={glyph} color={ink} size={s} />
    </Button>
  );

  if (!large) {
    return (
      <VStack
        alignment="center"
        spacing={4}
        modifiers={[padding({ all: 10 }), containerBackground(tile, "widget")]}
      >
        {tappableRecord}
        <HStack spacing={6} alignment="center">
          <VStack alignment="leading" spacing={0}>
            <Text modifiers={[font({ size: 11, weight: "bold" }), foregroundStyle(ink), lineLimit(1)]}>{title}</Text>
            <Text modifiers={[font({ size: 10 }), foregroundStyle(inkDim), lineLimit(1)]}>{artist}</Text>
          </VStack>
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack alignment="center" spacing={10} modifiers={[padding({ all: 18 }), containerBackground(tile, "widget")]}>
      {tappableRecord}
      <VStack alignment="center" spacing={2}>
        <Text modifiers={[font({ size: 20, weight: "bold" }), foregroundStyle(ink), lineLimit(1)]}>{title}</Text>
        <Text modifiers={[font({ size: 14 }), foregroundStyle(inkDim), lineLimit(1)]}>{artist}</Text>
      </VStack>
      <ProgressView value={progress} modifiers={[tint(accent)]} />
      <HStack spacing={30} alignment="center">
        {step("previous", "backward.end.fill", 24)}
        <Button target="toggle" onPress={() => ({ playing: !props.playing })} modifiers={[buttonStyle("plain")]}>
          <ZStack modifiers={[frame({ width: 52, height: 52 })]}>
            <Circle color={ink} modifiers={[frame({ width: 52, height: 52 })]} />
            <Image systemName={props.playing ? "pause.fill" : "play.fill"} color={tile} size={22} />
          </ZStack>
        </Button>
        {step("next", "forward.end.fill", 24)}
      </HStack>
    </VStack>
  );
}

export default createWidget("GaanRecord", GaanRecordWidget, initialGaanPlayerWidgetProps);
