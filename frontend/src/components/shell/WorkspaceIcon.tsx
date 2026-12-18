import type { SVGProps } from "react";

const paths = {
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  projects: "M3 19V6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v11z",
  files: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6",
  viewer: "m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10",
  shares: "M12 15V3m-4 4 4-4 4 4 M5 12v8h14v-8",
  admin: "m12 22 3-2c4-3 5-7 5-14l-8-3-8 3c0 7 1 11 5 14z M8 12l3 3 5-5",
  settings: "M4 6h16 M4 12h16 M4 18h16 M8 4v4 M16 10v4 M10 16v4",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
} as const;

export type WorkspaceIconName = keyof typeof paths;

export function WorkspaceIcon({ name, ...props }: SVGProps<SVGSVGElement> & { name: WorkspaceIconName }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3.5 : 1.65} strokeLinecap="round" strokeLinejoin="round" {...props}><path d={paths[name]} /></svg>;
}
