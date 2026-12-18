import { requireServerRole } from "@/lib/server-session";
import { CoinvestigadorWorkspace } from "./coinvestigador-client";

export default async function CoinvestigadorDashboardPage() {
  const user = await requireServerRole(["COINVESTIGADOR"]);
  return <CoinvestigadorWorkspace user={user} />;
}
