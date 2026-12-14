// @ts-nocheck Expo UI widget DSL prop types lag behind the native widget runtime surface.
import { Box, Column, Image, Row, Spacer, Text, TextButton } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, height, paddingAll, size, width } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { initialGaanPlayerWidgetProps, type GaanPlayerWidgetProps } from "./types";

function GaanTurntableWidget(props: GaanPlayerWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const light = environment.colorScheme === "light";
  const w = environment.widgetSize?.width ?? 320;
  const h = environment.widgetSize?.height ?? 140;
  const accent = light ? "#C52D68" : "#FF6A9F";
  const surface = light ? "#F7F3F7" : "#211A24";
  const ink = light ? "#251B28" : "#F8F4F8";
  const muted = light ? "#716675" : "#B9AFBD";
  const title = props.title || "Start listening";
  const artist = props.artist || "Open GAAN to choose a song";
  const duration = Math.max(0, props.duration || 0);
  const position = duration > 0 ? Math.min(duration, Math.max(0, props.position || 0)) : 0;
  const fmt = (seconds: number) => {
    const value = Math.floor(Math.max(0, seconds));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
  };

  const recordSize = Math.max(64, Math.floor(Math.min(h - 16, w * 0.28)));
  const detailsWidth = Math.max(110, w - 16 - recordSize - 8);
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
  const record = disc(
    recordSize,
    props.playing ? accent : (light ? "#45404A" : "#514954"),
    disc(recordSize - 5, light ? "#19171B" : "#111014",
      disc(recordSize * 0.76, light ? "#302B33" : "#29242D",
        disc(recordSize * 0.58, light ? "#201D23" : "#1B171F", cover)))
  );
  const TextButtonT = TextButton as any;

  return (
    <Row verticalAlignment="center" modifiers={[fillMaxSize(), paddingAll(8), cornerRadius(22), background(surface)]}>
      {record}
      <Spacer modifiers={[width(8)]} />
      <Column modifiers={[width(detailsWidth), paddingAll(4)]}>
        <Text color={ink} fontSize={14} fontWeight="bold" maxLines={1}>{title}</Text>
        <Text color={muted} fontSize={11} maxLines={1}>{artist}</Text>
        <Spacer modifiers={[height(2)]} />
        <Row verticalAlignment="center">
          <TextButtonT target="previous" onClick={() => {}}><Text color={ink} fontSize={18}>⏮</Text></TextButtonT>
          <TextButtonT target="toggle" onClick={() => ({ playing: !props.playing })}>
            <Text color={accent} fontSize={24}>{props.playing ? "Ⅱ" : "▶"}</Text>
          </TextButtonT>
          <TextButtonT target="next" onClick={() => {}}><Text color={ink} fontSize={18}>⏭</Text></TextButtonT>
        </Row>
        {h >= 126 ? (
          <Text color={muted} fontSize={11} maxLines={1}>
            {duration > 0 ? `${fmt(position)}  /  ${fmt(duration)}` : "Ready when you are"}
          </Text>
        ) : null}
      </Column>
    </Row>
  );
}

export default createWidget("GaanTurntable", GaanTurntableWidget, initialGaanPlayerWidgetProps);
