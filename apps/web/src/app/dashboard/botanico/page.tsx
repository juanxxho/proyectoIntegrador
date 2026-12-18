import { requireServerRole } from "@/lib/server-session";
import { BotanicoWorkspace } from "./botanico-client";

export default async function BotanicoDashboardPage() {
  const user = await requireServerRole(["BOTANICO"]);
  return <BotanicoWorkspace user={user} />;
}
