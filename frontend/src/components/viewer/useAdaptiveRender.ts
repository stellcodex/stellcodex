"use client";

import * as React from "react";
import { adaptiveDpr, createAdaptiveRenderController, type AdaptivePhase } from "./adaptiveRender";

/** Owns the scheduler lifecycle across React strict-mode, route and tab changes. */
export function useAdaptiveRender(enabled: boolean, ready: boolean) {
  const [phase, setPhase] = React.useState<AdaptivePhase>("fast");
  const [viewport, setViewport] = React.useState({ width: 1, height: 1, nativeDpr: 1 });
  const controller = React.useRef<ReturnType<typeof createAdaptiveRenderController> | null>(null);

  React.useEffect(() => {
    const current = createAdaptiveRenderController({ onPhase: setPhase });
    controller.current = current;
    const visible = () => current.setVisible(document.visibilityState !== "hidden");
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      current.dispose();
      controller.current = null;
    };
  }, []);

  React.useEffect(() => {
    controller.current?.setEnabled(enabled && ready);
  }, [enabled, ready]);

  const start = React.useCallback(() => controller.current?.start(), []);
  const change = React.useCallback(() => controller.current?.change(), []);
  const end = React.useCallback(() => controller.current?.end(), []);
  const resize = React.useCallback((width: number, height: number) => {
    if (!width || !height) return;
    const nativeDpr = window.devicePixelRatio || 1;
    setViewport((prev) => prev.width === width && prev.height === height && prev.nativeDpr === nativeDpr
      ? prev : { width, height, nativeDpr });
    controller.current?.change();
  }, []);
  const highQuality = enabled && ready && phase === "studio";
  return {
    phase, highQuality, start, change, end, resize,
    dpr: enabled
      ? adaptiveDpr(viewport.width, viewport.height, viewport.nativeDpr, highQuality)
      : adaptiveDpr(viewport.width, viewport.height, viewport.nativeDpr, false),
  };
}
