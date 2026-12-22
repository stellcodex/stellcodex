import type { Kernel } from "../../commands";
import type { Exchange } from "../../io";
export interface Adapter<T> extends Kernel<T>, Exchange<T, "step" | "iges"> {
  mesh: false;
  engine: "OCCT" | "FreeCAD";
}
