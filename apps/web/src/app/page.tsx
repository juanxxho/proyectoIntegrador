import Link from "next/link";
import { FileSpreadsheet, MapPin, ShieldCheck, Trees, Users } from "lucide-react";
import { getRoleHomePath, getServerSession } from "@/lib/server-session";

export default async function HomePage() {
  const session = await getServerSession();

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-950 text-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <Trees className="h-7 w-7 text-emerald-400" />
          <span className="text-lg font-bold tracking-tight">IFN · IDEAM</span>
        </div>
        <div className="flex items-center gap-3">
          {session ? (
            <Link
              href={getRoleHomePath(session.role)}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400"
            >
              Ir a mi Panel
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10"
              >
                Iniciar sesión
              </Link>
              <Link
                href="/register"
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400"
              >
                Registro de Expertos
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Arquitectura de Microservicios Endurecida · v2.0
          </span>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-5xl">
            Sistema Integral para el Inventario Forestal Nacional
          </h1>
          <p className="mt-4 text-lg text-emerald-100/80">
            Planificación de investigaciones, conformación de brigadas IDEAM, control de tareas,
            inventario oficial IFN, muestreo botánico extensible, evidencia fotográfica con GPS y
            reportes automáticos en PDF y Excel.
          </p>
        </div>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Users,
              title: "Brigadas y Roles IDEAM",
              desc: "Validación contra BD externa de expertos y control de acceso RBAC + anti-IDOR.",
            },
            {
              icon: Trees,
              title: "Muestras e Inventario IFN",
              desc: "Catálogo precargado inicial/final y muestras botánicas extensibles en campo.",
            },
            {
              icon: MapPin,
              title: "Fotografía con GPS",
              desc: "Verificación obligatoria de geolocalización, magic-bytes y almacenamiento privado.",
            },
            {
              icon: FileSpreadsheet,
              title: "Reportes PDF y Excel",
              desc: "Informes consolidados con nomenclatura oficial, descarga y envío por correo.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-white/10 bg-white/5 p-5 backdrop-blur-sm"
            >
              <item.icon className="h-6 w-6 text-emerald-400" />
              <h2 className="mt-3 text-base font-semibold">{item.title}</h2>
              <p className="mt-1.5 text-sm text-emerald-100/70">{item.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
