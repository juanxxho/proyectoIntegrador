import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { getRoleHomePath, getServerSession } from "@/lib/server-session";

export default async function UnauthorizedPage() {
  const session = await getServerSession();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f8f5] px-4">
      <div className="max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <ShieldOff className="mx-auto h-12 w-12 text-red-600" />
        <h1 className="mt-4 text-xl font-bold text-slate-900">Acceso no autorizado</h1>
        <p className="mt-2 text-sm text-slate-600">
          Tu rol actual no tiene permisos para acceder a esta sección del sistema IFN.
        </p>
        <div className="mt-6">
          <Link
            href={session ? getRoleHomePath(session.role) : "/login"}
            className="inline-block rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            {session ? "Volver a mi Panel" : "Ir al inicio de sesión"}
          </Link>
        </div>
      </div>
    </div>
  );
}
