import { notFound } from "next/navigation";
import { cadOwner } from "../../../stellcad/owner";
import { requireWorkspaceSession } from "@/lib/server/auth";
import StellCadApp from "../../../stellcad/web/StellCadApp";

export default async function StellCadPage() {
  if (!cadOwner(await requireWorkspaceSession("/stellcad"))) notFound();
  return <StellCadApp />;
}
