import { requireWorkspaceSession } from "@/lib/server/auth";
import StellCadApp from "../../../stellcad/web/StellCadApp";

export default async function StellCadPage() {
  await requireWorkspaceSession("/stellcad");
  return <StellCadApp />;
}
