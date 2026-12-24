import { handleWorkspace } from "@/lib/server/studioWorkspace";

export function POST(req: Request) {
  return handleWorkspace(req, "test");
}
