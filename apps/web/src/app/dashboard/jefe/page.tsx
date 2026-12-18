import { requireServerRole } from "@/lib/server-session";
import { JefeWorkspace } from "./jefe-client";

export default async function JefeDashboardPage() {
  const user = await requireServerRole(["JEFE_BRIGADA"]);
  return <JefeWorkspace user={user} />;
}
