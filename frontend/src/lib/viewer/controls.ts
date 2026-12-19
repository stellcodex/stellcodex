export type SectionAxis = "x" | "y" | "z";

export function sectionCoordinate(minimum: number, maximum: number, percentage: number) {
  return minimum + (maximum - minimum) * (Math.min(100, Math.max(0, percentage)) / 100);
}

export function stepZoomDistance(distance: number, extent: number, direction: "in" | "out") {
  const factor = direction === "in" ? 0.8 : 1.25;
  return Math.min(extent * 20, Math.max(extent * 0.03, distance * factor));
}
