import type { Kernel } from "../../commands";
import type { Exchange } from "../../io";
export interface Adapter<T>
  extends Kernel<T>, Exchange<T, "stl" | "3mf" | "glb"> {
  mesh: true;
  engine: "Manifold" | "trimesh";
}
