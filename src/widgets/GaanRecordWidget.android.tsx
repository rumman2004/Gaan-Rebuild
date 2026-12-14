// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Box, Column, Image, LinearProgressIndicator, Row, Spacer, Text, TextButton } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, paddingAll, size, weight } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

function GaanRecordWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const light = environment.colorScheme === "light";
  const w = environment.widgetSize?.width ?? 150;
  const h = environment.widgetSize?.height ?? 150;
  const compact = w < 190 || h < 220;
  const accent = light ? "#C52D68" : "#FF6A9F";
  const surface = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const muted = light ? "#716675" : "#B9AFBD";
  const track = light ? "#E6DEE8" : "#4A404F";
  const title = props.title || "Start listening";
  const artist = props.artist || "Open GAAN to choose a song";
  const duration = Math.max(0, props.duration || 0);
  const progress = duration > 0 ? Math.min(1, Math.max(0, (props.position || 0) / duration)) : 0;
  const TextButtonT = TextButton as any;

  const recordSize = compact ? Math.max(52, Math.min(w - 24, h * 0.48)) : Math.min(w - 28, h * 0.48, 96);
  const labelSize = Math.round(recordSize * 0.4);
  const disc = (diameter: number, color: string, child?: any) => (
    <Box contentAlignment="center" modifiers={[size(diameter, diameter), cornerRadius(diameter / 2), background(color)]}>
      {child}
    </Box>
  );
  const cover = props.artworkUri ? (
    <Image source={{ uri: props.artworkUri }} contentScale="crop" modifiers={[size(labelSize, labelSize), cornerRadius(labelSize / 2)]} />
  ) : (
    disc(labelSize, accent, <Text color="#FFFFFF" fontSize={14}>♫</Text>)
  );
  const record = disc(recordSize, props.playing ? accent : (light ? "#45404A" : "#514954"),
    disc(recordSize - 4, light ? "#19171B" : "#111014",
      disc(recordSize * 0.76, light ? "#302B33" : "#29242D",
        disc(recordSize * 0.58, light ? "#201D23" : "#1B171F", cover))));

  if (compact) {
    return (
      <Column modifiers={[fillMaxSize(), paddingAll(10), cornerRadius(22), background(surface)]}>
        <Box contentAlignment="center" modifiers={[fillMaxWidth(), height(recordSize + 4)]}>
          <TextButtonT target="toggle" onClick={() => ({ playing: !props.playing })}>{record}</TextButtonT>
        </Box>
        <Text color={ink} fontSize={12} fontWeight="bold" maxLines={1}>{title}</Text>
        <Text color={muted} fontSize={10} maxLines={1}>{artist}</Text>
      </Column>
    );
  }

  return (
    <Column modifiers={[fillMaxSize(), paddingAll(12), cornerRadius(24), background(surface)]}>
      <Box contentAlignment="center" modifiers={[fillMaxWidth(), height(recordSize + 8)]}>{record}</Box>
      <Text color={ink} fontSize={13} fontWeight="bold" maxLines={1}>{title}</Text>
      <Text color={muted} fontSize={11} maxLines={1}>{artist}</Text>
      <Spacer modifiers={[height(5)]} />
      <LinearProgressIndicator progress={progress} color={accent} trackColor={track} modifiers={[fillMaxWidth()]} />
      <Row verticalAlignment="center">
        <TextButtonT target="previous" onClick={() => {}}><Text color={ink} fontSize={18}>⏮</Text></TextButtonT>
        <TextButtonT target="toggle" onClick={() => ({ playing: !props.playing })}>
          <Text color={accent} fontSize={24}>{props.playing ? "Ⅱ" : "▶"}</Text>
        </TextButtonT>
        <TextButtonT target="next" onClick={() => {}}><Text color={ink} fontSize={18}>⏭</Text></TextButtonT>
      </Row>
    </Column>
  );
}

export default createWidget("GaanRecord", GaanRecordWidget, initialGaanPlayerWidgetProps);
