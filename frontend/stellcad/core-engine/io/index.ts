export type Format = "step" | "iges" | "stl" | "3mf" | "glb";
export interface Exchange<T, F extends Format> {
  read(bytes: Uint8Array, format: F): Promise<T>;
  write(body: T, format: F): Promise<Uint8Array>;
}
