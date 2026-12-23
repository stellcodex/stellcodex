const paths = {
  step: "M5 3v14h8 M5 8h8 M14 5h6v6h-6z M14 14h6v6h-6z",
  tree: "M3 4h18v16H3z M9 4v16 M5.5 8h1 M5.5 12h1",
  select: "M5 3l15 10-7 1-3 7z",
  draw: "M4 16L16 4l4 4L8 20H4z M13 7l4 4 M12 20h9",
  surface:
    "M3 8Q9 1 15 7Q18 10 21 7L19 17Q15 21 10 17Q6 13 2 18Z M3 13Q8 8 13 12T20 12",
  cube: "M12 2L2 7v10l10 5 10-5V7z M2 7l10 5 10-5 M12 12v10",
  open: "M3 19V5h7l2 3h8v3 M3 19l3-8h16l-3 8z",
  undo: "M9 5L3 11l6 6 M4 11h10q7 0 7 8",
  redo: "M15 5l6 6-6 6 M20 11H10q-7 0-7 8",
  fit: "M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6 M8 8h8v8H8z",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export const views = {
  İzometrik: [95, 90, 120],
  Ön: [0, 0, 1],
  Üst: [0, 1, 0.00001],
  Sağ: [1, 0, 0],
} as const;
export type ViewRequest = { direction?: keyof typeof views };
