// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Button, Circle, HStack, Image, ProgressView, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

function GaanCompactWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const light = environment.colorScheme === "light";
  const accent = light ? "#C52D68" : "#FF6A9F";
  const surface = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const muted = light ? "#716675" : "#B9AFBD";
  const title = props.title || "Start listening";
  const artist = props.artist || "Open GAAN to choose a song";
  const duration = Math.max(0, props.duration || 0);
  const progress = duration > 0 ? Math.min(1, Math.max(0, (props.position || 0) / duration)) : 0;
  const coverSize = 88;

  const cover = props.artworkUri ? (
    <Image uiImage={props.artworkUri} modifiers={[frame({ width: coverSize, height: coverSize }), clipShape("roundedRectangle", 18)]} />
  ) : (
    <ZStack modifiers={[frame({ width: coverSize, height: coverSize }), clipShape("roundedRectangle", 18)]}>
      <Circle color={light ? "#EBDDE5" : "#382A3A"} modifiers={[frame({ width: coverSize, height: coverSize })]} />
      <Image systemName="music.note" color={accent} size={30} />
    </ZStack>
  );

  const step = (target: string, glyph: string) => (
    <Button target={target} onPress={() => ({})} modifiers={[buttonStyle("plain")]}>
      <Image systemName={glyph} color={ink} size={17} />
    </Button>
  );

  return (
    <HStack spacing={14} alignment="center" modifiers={[padding({ all: 12 }), containerBackground(surface, "widget")]}>
      {cover}
      <VStack alignment="leading" spacing={7} modifiers={[frame({ width: 190 })]}>
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 16, weight: "bold" }), foregroundStyle(ink), lineLimit(1)]}>{title}</Text>
          <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{artist}</Text>
        </VStack>
        <ProgressView value={progress} modifiers={[tint(accent)]} />
        <HStack spacing={18} alignment="center">
          {step("previous", "backward.end.fill")}
          <Button target="toggle" onPress={() => ({ playing: !props.playing })} modifiers={[buttonStyle("plain")]}>
            <ZStack modifiers={[frame({ width: 38, height: 38 })]}>
              <Circle color={accent} modifiers={[frame({ width: 38, height: 38 })]} />
              <Image systemName={props.playing ? "pause.fill" : "play.fill"} color="#FFFFFF" size={16} />
            </ZStack>
          </Button>
          {step("next", "forward.end.fill")}
        </HStack>
      </VStack>
    </HStack>
  );
}

export default createWidget("GaanCompact", GaanCompactWidget, initialGaanPlayerWidgetProps);
