/**
 * src/components/layout/BlurTargetContext.ts
 *
 * On Android (expo-blur, SDK 55+) a BlurView only blurs the content of a <BlurTargetView>
 * whose ref is passed as `blurTarget`. AppShell owns the BlurTargetView (the screen content)
 * and shares its ref here so any floating chrome (mini player, tab bar) can blur it.
 */
import { createContext, useContext, type ComponentRef, type RefObject } from "react";
import type { View } from "react-native";

export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

export const BlurTargetContext = createContext<BlurTargetRef | null>(null);

export function useBlurTarget(): BlurTargetRef | null {
  return useContext(BlurTargetContext);
}
