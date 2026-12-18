import { requireServerRole } from "@/lib/server-session";
import { AuxiliarWorkspace } from "./auxiliar-client";

export default async function AuxiliarDashboardPage() {
  const user = await requireServerRole(["AUXILIAR"]);
  return <AuxiliarWorkspace user={user} />;
}
