"use client";
import * as React from "react";
export function useInspectionFullscreen() {
  const root = React.useRef<HTMLDivElement>(null);
  const [native, setNative] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  React.useEffect(() => {
    const change = () => setNative(document.fullscreenElement === root.current);
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  async function toggle() {
    if (expanded) { setExpanded(false); return; }
    if (document.fullscreenElement === root.current) {
      try { await document.exitFullscreen(); } catch { /* state follows fullscreenchange */ }
      return;
    }
    try {
      if (!root.current?.requestFullscreen) throw Error();
      await root.current.requestFullscreen();
      if (document.fullscreenElement !== root.current) setExpanded(true);
    } catch { setExpanded(true); }
  }
  return { root, expanded, full: native || expanded, toggle };
}
