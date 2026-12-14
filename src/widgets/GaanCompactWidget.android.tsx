// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Box, Column, Image, LinearProgressIndicator, Row, Spacer, Text, TextButton } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, paddingAll, size, width } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

function GaanCompactWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const light = environment.colorScheme === "light";
  const w = environment.widgetSize?.width ?? 320;
  const h = environment.widgetSize?.height ?? 130;
  const accent = light ? "#C52D68" : "#FF6A9F";
  const surface = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const muted = light ? "#716675" : "#B9AFBD";
  const track = light ? "#E6DEE8" : "#4A404F";
  const title = props.title || "Start listening";
  const artist = props.artist || "Open GAAN to choose a song";
  const duration = Math.max(0, props.duration || 0);
  const progress = duration > 0 ? Math.min(1, Math.max(0, (props.position || 0) / duration)) : 0;
  const coverSize = Math.max(56, Math.min(h - 20, w * 0.26));
  const detailsWidth = Math.max(110, w - 16 - coverSize - 8);
  const TextButtonT = TextButton as any;

  const cover = props.artworkUri ? (
    <Image source={{ uri: props.artworkUri }} contentScale="crop" modifiers={[size(coverSize, coverSize), cornerRadius(18)]} />
  ) : (
    <Box contentAlignment="center" modifiers={[size(coverSize, coverSize), cornerRadius(18), background(light ? "#EBDDE5" : "#382A3A")]}>
      <Text color={accent} fontSize={28}>♫</Text>
    </Box>
  );

  return (
    <Row verticalAlignment="center" modifiers={[fillMaxSize(), paddingAll(8), cornerRadius(22), background(surface)]}>
      {cover}
      <Spacer modifiers={[width(8)]} />
      <Column modifiers={[width(detailsWidth), paddingAll(4)]}>
        <Text color={ink} fontSize={15} fontWeight="bold" maxLines={1}>{title}</Text>
        <Text color={muted} fontSize={12} maxLines={1}>{artist}</Text>
        <Spacer modifiers={[height(4)]} />
        {h >= 126 ? <LinearProgressIndicator progress={progress} color={accent} trackColor={track} modifiers={[fillMaxWidth()]} /> : null}
        <Row verticalAlignment="center">
          <TextButtonT target="previous" onClick={() => {}}><Text color={ink} fontSize={18}>⏮</Text></TextButtonT>
          <TextButtonT target="toggle" onClick={() => ({ playing: !props.playing })}>
            <Text color={accent} fontSize={24}>{props.playing ? "Ⅱ" : "▶"}</Text>
          </TextButtonT>
          <TextButtonT target="next" onClick={() => {}}><Text color={ink} fontSize={18}>⏭</Text></TextButtonT>
        </Row>
      </Column>
    </Row>
  );
}

export default createWidget("GaanCompact", GaanCompactWidget, initialGaanPlayerWidgetProps);
