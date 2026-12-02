import { useSyncExternalStore } from "react";
import type { ConnectDevicesController } from "./connectDevices";

export function useConnectDevices(controller: ConnectDevicesController) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { ...state, selectDevice: controller.select, retry: controller.retry };
}
