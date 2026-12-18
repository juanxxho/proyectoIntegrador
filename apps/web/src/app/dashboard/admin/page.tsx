import { requireServerRole } from "@/lib/server-session";
import { AdminWorkspace } from "./admin-client";

export default async function AdminDashboardPage() {
  const user = await requireServerRole(["ADMIN"]);
  return <AdminWorkspace user={user} />;
}
