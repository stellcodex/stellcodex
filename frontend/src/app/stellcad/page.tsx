import { notFound } from "next/navigation";
import { cadOwner } from "../../../stellcad/owner";
import { requireWorkspaceSession } from "@/lib/server/auth";
import StellCadApp from "../../../stellcad/web/StellCadApp";

export default async function StellCadPage({
  searchParams,
}: {
  searchParams: Promise<{ drive?: string | string[] }>;
}) {
  const { drive } = await searchParams;
  const id = typeof drive === "string" ? drive : "";
  if (
    !cadOwner(
      await requireWorkspaceSession(
        id ? "/stellcad?drive=" + encodeURIComponent(id) : "/stellcad",
      ),
    )
  )
    notFound();
  return <StellCadApp key={id} driveId={id} />;
}
