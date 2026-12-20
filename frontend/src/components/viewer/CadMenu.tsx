"use client";
import * as React from "react";

export type Direction = [number, number, number];
export type CadPopup = {
  x: number;
  y: number;
  views: boolean;
  id?: string;
  normal?: Direction;
};
const views: [string, Direction][] = [
  ["Ön", [0, 0, 1]],
  ["Arka", [0, 0, -1]],
  ["Sol", [-1, 0, 0]],
  ["Sağ", [1, 0, 0]],
  ["Üst", [0, 1, 0]],
  ["Alt", [0, -1, 0]],
  ["İzometrik", [1, 1, 1]],
];
const item =
  "w-full rounded-md px-3 py-2 text-left text-sm hover:bg-blue-50 hover:text-blue-800 focus-visible:bg-blue-50";
export function CadMenu({
  popup,
  close,
  orient,
  actions,
  showViews,
  title,
}: {
  popup: CadPopup;
  close: () => void;
  orient: (d: Direction) => void;
  actions: [string, () => void][];
  showViews: () => void;
  title: string;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const node = box.current!;
    const parent = node.parentElement!.getBoundingClientRect();
    node.style.left =
      Math.max(
        4,
        Math.min(
          popup.x - parent.left + 4,
          parent.width - node.offsetWidth - 5,
        ),
      ) + "px";
    node.style.top =
      Math.max(
        4,
        Math.min(
          popup.y - parent.top + 4,
          parent.height - node.offsetHeight - 5,
        ),
      ) + "px";
  }, [popup, actions.length]);
  React.useEffect(() => {
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [close]);
  return (
    <div
      ref={box}
      role="group"
      aria-label={popup.views ? "Görünüm yönü" : "Model işlemleri"}
      onContextMenu={(e) => e.preventDefault()}
      className="absolute z-20 max-h-[96%] w-60 max-w-[96%] overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl"
    >
      <div className="truncate border-b border-slate-100 px-3 py-2 text-xs font-semibold text-slate-500">
        {popup.views ? "Görünüm yönü" : title}
      </div>
      {popup.views ? (
        <div className="grid grid-cols-2 gap-1 pt-1">
          {views.map(([name, d]) => (
            <button
              key={name}
              className={
                item + (name === "İzometrik" ? " col-span-2 bg-slate-50" : "")
              }
              onClick={() => {
                orient(d);
                close();
              }}
            >
              {name}
            </button>
          ))}
        </div>
      ) : (
        <>
          {actions.map(([name, action]) => (
            <button
              className={item}
              key={name}
              onClick={() => {
                action();
                close();
              }}
            >
              {name}
            </button>
          ))}
          <button
            className={item + " flex justify-between"}
            onClick={showViews}
          >
            Görünüm yönü <span aria-hidden>›</span>
          </button>
        </>
      )}
    </div>
  );
}
