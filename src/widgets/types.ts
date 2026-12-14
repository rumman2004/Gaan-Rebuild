export interface GaanPlayerWidgetProps {
  title: string;
  artist: string;
  artworkUri: string;
  playing: boolean;
  position: number;
  duration: number;
}

export const initialGaanPlayerWidgetProps: GaanPlayerWidgetProps = {
  title: "Open GAAN to start listening",
  artist: "Your music, in one place",
  artworkUri: "",
  playing: false,
  position: 0,
  duration: 0,
};
