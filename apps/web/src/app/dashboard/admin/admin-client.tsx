"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell, StatusBanner } from "@/components/dashboard-shell";
import { apiFetch, ROLE_LABELS, ROLES, type Role } from "@/lib/roles";
import type { SessionUser } from "@/lib/server-session";

interface Expert {
  id: number;
  nombre: string;
  email: string;
  rol: Role;
  especialidad: string;
}

interface Brigada {
  id: string;
  nombre: string;
  estado: string;
  miembros: Array<{ expertoId: number; nombre: string; email: string; rolEnBrigada: Role }>;
}

interface Investigacion {
  id: string;
  nombre: string;
  departamento: string;
  municipio: string;
  fechaInicio: string;
  fechaFin: string;
  estado: string;
  brigadaId: string | null;
  brigada?: Brigada | null;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  idIdeam: number | null;
  isActive: boolean;
}

interface ReporteRow {
  id: string;
  investigacionId: string;
  nombreArchivo: string;
  formato: "PDF" | "EXCEL";
  enviadoCorreo: boolean;
  correoDestino: string | null;
  createdAt: string;
}

export function AdminWorkspace({ user }: { user: SessionUser }) {
  const [tab, setTab] = useState<"investigaciones" | "brigadas" | "usuarios" | "reportes">("investigaciones");
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [investigaciones, setInvestigaciones] = useState<Investigacion[]>([]);
  const [brigadas, setBrigadas] = useState<Brigada[]>([]);
  const [expertos, setExpertos] = useState<Expert[]>([]);
  const [usuarios, setUsuarios] = useState<UserRow[]>([]);
  const [reportes, setReportes] = useState<ReporteRow[]>([]);

  // Form states
  const [invForm, setInvForm] = useState({
    nombre: "",
    departamento: "Santander",
    municipio: "Bucaramanga",
    fechaInicio: "",
    fechaFin: "",
  });
  const [brigadaNombre, setBrigadaNombre] = useState("");
  const [selectedExpertos, setSelectedExpertos] = useState<number[]>([]);
  const [assignMap, setAssignMap] = useState<Record<string, string>>({});
  const [userForm, setUserForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "JEFE_BRIGADA" as Role,
  });

  const loadAll = useCallback(async () => {
    try {
      const [invRes, briRes, expRes, usrRes, repRes] = await Promise.all([
        apiFetch<{ data: Investigacion[] }>("/investigaciones"),
        apiFetch<{ data: Brigada[] }>("/brigadas"),
        apiFetch<{ data: Expert[] }>("/expertos"),
        apiFetch<{ data: UserRow[] }>("/users"),
        apiFetch<{ data: ReporteRow[] }>("/reportes"),
      ]);
      setInvestigaciones(invRes.data);
      setBrigadas(briRes.data);
      setExpertos(expRes.data);
      setUsuarios(usrRes.data);
      setReportes(repRes.data);
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error cargando datos." });
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  async function handleCreateInvestigacion(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (invForm.fechaFin < invForm.fechaInicio) {
      setNotice({ type: "error", text: "La fecha final debe ser mayor o igual a la fecha de inicio (RF-003)." });
      return;
    }
    try {
      await apiFetch("/investigaciones", { method: "POST", body: JSON.stringify(invForm) });
      setInvForm({ nombre: "", departamento: "Santander", municipio: "Bucaramanga", fechaInicio: "", fechaFin: "" });
      setNotice({ type: "success", text: "Investigación registrada correctamente." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "No se pudo crear la investigación." });
    }
  }

  async function handleAssignBrigada(investigacionId: string) {
    const brigadaId = assignMap[investigacionId];
    if (!brigadaId) {
      setNotice({ type: "error", text: "Selecciona una brigada disponible para asignar." });
      return;
    }
    try {
      await apiFetch(`/investigaciones/${investigacionId}/asignar-brigada`, {
        method: "POST",
        body: JSON.stringify({ brigadaId }),
      });
      setNotice({ type: "success", text: "Brigada asignada a la investigación correctamente (RF-011)." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error asignando brigada." });
    }
  }

  async function handleCreateBrigada(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch("/brigadas", {
        method: "POST",
        body: JSON.stringify({ nombre: brigadaNombre, expertoIds: selectedExpertos }),
      });
      setBrigadaNombre("");
      setSelectedExpertos([]);
      setNotice({ type: "success", text: "Brigada conformada exitosamente con especialistas IDEAM (RF-006)." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error creando brigada." });
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch("/users", { method: "POST", body: JSON.stringify(userForm) });
      setUserForm({ name: "", email: "", password: "", role: "JEFE_BRIGADA" });
      setNotice({ type: "success", text: "Usuario aprovisionado correctamente." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error creando usuario." });
    }
  }

  const availableBrigadas = brigadas.filter((b) => b.estado === "DISPONIBLE");

  function toggleExpert(id: number) {
    setSelectedExpertos((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <DashboardShell
      user={user}
      title="Panel de Administración IFN"
      subtitle="Gestión de investigaciones forestales, conformación de brigadas IDEAM, usuarios y reportes oficiales."
    >
      <StatusBanner notice={notice} onClear={() => setNotice(null)} />

      {/* Live summary metrics */}
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        {[
          { label: "Investigaciones", value: investigaciones.length },
          { label: "Brigadas Activas", value: brigadas.length },
          { label: "Usuarios Registrados", value: usuarios.length },
          { label: "Reportes Generados", value: reportes.length },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{kpi.label}</p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Navigation tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ["investigaciones", "Investigaciones (RF-003 / RF-011)"],
            ["brigadas", "Brigadas IDEAM (RF-006)"],
            ["usuarios", "Usuarios"],
            ["reportes", "Reportes (RF-004 / RF-007)"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === key
                ? "bg-emerald-800 text-white"
                : "bg-white text-slate-700 hover:bg-emerald-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "investigaciones" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateInvestigacion} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-emerald-950">Nueva Investigación</h2>
            <input
              required
              placeholder="Nombre único de la investigación"
              value={invForm.nombre}
              onChange={(e) => setInvForm({ ...invForm, nombre: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Departamento"
                value={invForm.departamento}
                onChange={(e) => setInvForm({ ...invForm, departamento: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Municipio"
                value={invForm.municipio}
                onChange={(e) => setInvForm({ ...invForm, municipio: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-slate-500">Fecha inicio</label>
                <input
                  type="date"
                  required
                  value={invForm.fechaInicio}
                  onChange={(e) => setInvForm({ ...invForm, fechaInicio: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Fecha fin</label>
                <input
                  type="date"
                  required
                  value={invForm.fechaFin}
                  onChange={(e) => setInvForm({ ...invForm, fechaFin: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-800 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Registrar Investigación
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {investigaciones.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No hay investigaciones registradas todavía.
              </div>
            ) : (
              investigaciones.map((inv) => (
                <div key={inv.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">{inv.nombre}</h3>
                      <p className="text-xs text-slate-600">
                        {inv.municipio}, {inv.departamento} · {inv.fechaInicio} → {inv.fechaFin}
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                      {inv.estado}
                    </span>
                  </div>

                  {inv.brigada ? (
                    <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                      <strong>Brigada vinculada:</strong> {inv.brigada.nombre} ({inv.brigada.miembros.length} integrantes)
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <select
                        value={assignMap[inv.id] ?? ""}
                        onChange={(e) => setAssignMap({ ...assignMap, [inv.id]: e.target.value })}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                      >
                        <option value="">Seleccionar brigada disponible...</option>
                        {availableBrigadas.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.nombre} ({b.miembros.length} esp.)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleAssignBrigada(inv.id)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
                      >
                        Asignar Brigada
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "brigadas" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleCreateBrigada} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-emerald-950">Conformar Brigada (BD Externa IDEAM)</h2>
            <p className="text-xs text-slate-600">
              Regla RF-006: selecciona exactamente 1 Jefe de Brigada, al menos 1 Botánico, 1 Auxiliar Técnico y 1 o más Co-investigadores.
            </p>
            <input
              required
              placeholder="Nombre de la brigada (ej. Brigada Amazonía Norte)"
              value={brigadaNombre}
              onChange={(e) => setBrigadaNombre(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="max-h-80 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {expertos.map((exp) => (
                <label
                  key={exp.id}
                  className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-emerald-50"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedExpertos.includes(exp.id)}
                      onChange={() => toggleExpert(exp.id)}
                    />
                    <div>
                      <p className="font-medium text-slate-800">{exp.nombre}</p>
                      <p className="text-xs text-slate-500">{exp.especialidad}</p>
                    </div>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {ROLE_LABELS[exp.rol]}
                  </span>
                </label>
              ))}
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-800 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Crear Brigada ({selectedExpertos.length} seleccionados)
            </button>
          </form>

          <div className="space-y-3">
            {brigadas.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900">{b.nombre}</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {b.estado}
                  </span>
                </div>
                <ul className="mt-3 space-y-1 text-xs text-slate-600">
                  {b.miembros.map((m) => (
                    <li key={m.expertoId}>
                      • <strong>{ROLE_LABELS[m.rolEnBrigada]}:</strong> {m.nombre} ({m.email})
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "usuarios" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateUser} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-emerald-950">Aprovisionar Usuario</h2>
            <input
              required
              placeholder="Nombre completo"
              value={userForm.name}
              onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder="Correo electrónico"
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={12}
              placeholder="Contraseña segura (min 12 chars)"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as Role })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-800 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Crear Usuario
            </button>
          </form>

          <div className="lg:col-span-2 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">Correo</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {usuarios.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3 text-slate-600">{u.email}</td>
                    <td className="px-4 py-3">{ROLE_LABELS[u.role]}</td>
                    <td className="px-4 py-3">{u.isActive ? "Activo" : "Inactivo"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "reportes" && (
        <div className="space-y-3">
          {reportes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Aún no se han generado reportes consolidados.
            </div>
          ) : (
            reportes.map((rep) => (
              <div
                key={rep.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
              >
                <div>
                  <p className="font-semibold text-slate-900">{rep.nombreArchivo}</p>
                  <p className="text-xs text-slate-500">
                    Formato: {rep.formato} · Correo enviado: {rep.enviadoCorreo ? `Sí (${rep.correoDestino})` : "No"}
                  </p>
                </div>
                <a
                  href={`/api/proxy/reportes/${rep.id}/descargar`}
                  className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Descargar {rep.formato}
                </a>
              </div>
            ))
          )}
        </div>
      )}
    </DashboardShell>
  );
}
