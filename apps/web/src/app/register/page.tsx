"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldAlert, Trees } from "lucide-react";
import { useState, type FormEvent } from "react";
import { FIELD_ROLES, ROLE_LABELS } from "@/lib/roles";

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<(typeof FIELD_ROLES)[number]>("JEFE_BRIGADA");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data?.error?.details?.[0]?.message;
        setError(detail || data?.error?.message || "No fue posible completar el registro.");
        return;
      }
      setSuccess("Cuenta verificada contra IDEAM y creada exitosamente. Redirigiendo a inicio de sesión...");
      setTimeout(() => router.push("/login"), 1500);
    } catch {
      setError("Error de conexión con el servidor.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f2f6f2] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-emerald-900/10 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2.5 text-emerald-900">
          <Trees className="h-7 w-7 text-emerald-700" />
          <span className="text-lg font-bold">IFN · IDEAM</span>
        </div>
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Registro de Expertos de Campo</h1>
        <p className="mt-1 text-sm text-slate-600">
          Tu correo y especialidad serán validados contra el registro oficial del IDEAM.
        </p>

        <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Por seguridad, las cuentas de <strong>Administrador</strong> no admiten auto-registro y
            solo pueden ser aprovisionadas internamente.
          </span>
        </div>

        {error ? (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </div>
        ) : null}
        {success ? (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            {success}
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Correo institucional IDEAM
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="carlos.mendoza@ideam.gov.co"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="role" className="block text-sm font-medium text-slate-700">
              Rol de campo asignado en IDEAM
            </label>
            <select
              id="role"
              value={role}
              onChange={(e) => setRole(e.target.value as (typeof FIELD_ROLES)[number])}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              {FIELD_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Contraseña segura
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mín. 12 caracteres, mayúscula, número y símbolo"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? "Validando en IDEAM..." : "Registrar cuenta"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          ¿Ya tienes cuenta?{" "}
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            Iniciar sesión
          </Link>
        </p>
      </div>
    </div>
  );
}
