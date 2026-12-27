"use client";

import * as React from "react";

/** Native fullscreen when available, viewport fallback for mobile browsers. */
export function useViewerFullscreen(root: React.RefObject<HTMLDivElement | null>) {
  const [native, setNative] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const busy = React.useRef(false);
  const active = native || expanded;
  React.useEffect(() => {
    const change = () => {
      const ours = document.fullscreenElement === root.current;
      setNative(ours);
      if (ours) setExpanded(false);
    };
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, [root]);
  React.useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const exit = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    document.addEventListener("keydown", exit);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", exit);
    };
  }, [expanded]);
  async function toggle() {
    if (busy.current || !root.current) return;
    busy.current = true;
    try {
      if (expanded) setExpanded(false);
      else if (document.fullscreenElement === root.current) { try { await document.exitFullscreen(); } catch { setNative(Boolean(document.fullscreenElement === root.current)); } }
      else if (document.fullscreenElement) return;
      else if (root.current.requestFullscreen && document.fullscreenEnabled) {
        try { await root.current.requestFullscreen(); setNative(true); }
        catch { setExpanded(true); }
      } else setExpanded(true);
    } finally { busy.current = false; }
  }
  return { active, expanded, toggle };
}
