import { solidGate, type Check } from "../validators/solid_gate";
export type Operation =
  | "Sketch"
  | "Push"
  | "Pull"
  | "Extrude"
  | "Revolve"
  | "Fillet"
  | "Surface"
  | "Boolean"
  | "Loft"
  | "Sweep"
  | "Shell"
  | "Chamfer"
  | "Hole"
  | "Repair";
export type Command = {
  id: string;
  bodyId: string;
  operation: Operation;
  params: Record<string, number | string>;
};
export interface Kernel<T> {
  mesh: boolean;
  execute: (command: Command) => Promise<T>;
  inspect: (body: T) => Check;
  sew: (body: T, mm: number) => T;
}
export async function preview<T>(kernel: Kernel<T>, command: Command) {
  const result = await kernel.execute(command);
  return solidGate<T>(
    result,
    kernel.mesh,
    (b) => kernel.inspect(b),
    (b, t) => kernel.sew(b, t),
  );
}
