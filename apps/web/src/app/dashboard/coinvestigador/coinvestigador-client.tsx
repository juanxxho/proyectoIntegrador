"use client";

import { useCallback, useEffect, useState } from "react";
import { DashboardShell, StatusBanner } from "@/components/dashboard-shell";
import { apiFetch, ROLE_LABELS, type Role } from "@/lib/roles";
import type { SessionUser } from "@/lib/server-session";

interface ActiveInv {
  id: string;
  nombre: string;
  departamento: string;
  municipio: string;
  fechaInicio: string;
  fechaFin: string;
  estado: string;
  brigada?: {
    nombre: string;
    miembros: Array<{ expertoId: number; nombre: string; rolEnBrigada: Role }>;
  } | null;
}

interface Tarea {
  id: string;
  titulo: string;
  descripcion: string;
  fechaLimite: string;
  estado: "PENDIENTE" | "EN_CURSO" | "COMPLETADA";
}

interface Novedad {
  id: string;
  nombre: string;
  fechaIncidente: string;
  categoria: string;
  gravedad: string;
  descripcion: string;
}

export function CoinvestigadorWorkspace({ user }: { user: SessionUser }) {
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [inv, setInv] = useState<ActiveInv | null>(null);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [novedades, setNovedades] = useState<Novedad[]>([]);

  const loadData = useCallback(async () => {
    try {
      const [invRes, tRes] = await Promise.all([
        apiFetch<{ data: ActiveInv | null }>("/investigaciones/activa"),
        apiFetch<{ data: Tarea[] }>("/tareas"),
      ]);
      setInv(invRes.data);
      setTareas(tRes.data);
      if (invRes.data) {
        const nRes = await apiFetch<{ data: Novedad[] }>(`/novedades?investigacionId=${invRes.data.id}`);
        setNovedades(nRes.data);
      }
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error cargando datos." });
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function updateTarea(id: string, estado: Tarea["estado"]) {
    try {
      await apiFetch(`/tareas/${id}/estado`, { method: "PATCH", body: JSON.stringify({ estado }) });
      setNotice({ type: "success", text: "Estado de tarea actualizado." });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error actualizando tarea." });
    }
  }

  return (
    <DashboardShell
      user={user}
      title="Panel del Co-investigador"
      subtitle="Seguimiento de tus tareas asignadas (RF-009) y consulta de la investigación y novedades de tu brigada."
    >
      <StatusBanner notice={notice} onClear={() => setNotice(null)} />

      {inv ? (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-white p-5">
          <h2 className="text-lg font-bold text-emerald-950">{inv.nombre}</h2>
          <p className="text-xs text-slate-600">
            {inv.municipio}, {inv.departamento} · {inv.fechaInicio} → {inv.fechaFin} · Brigada:{" "}
            <strong>{inv.brigada?.nombre}</strong>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {inv.brigada?.miembros.map((m) => (
              <span key={m.expertoId} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
                {m.nombre} ({ROLE_LABELS[m.rolEnBrigada]})
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Aún no estás asignado a una investigación activa.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-semibold text-emerald-950">Mis Tareas Asignadas</h3>
          <div className="mt-3 space-y-3">
            {tareas.length === 0 ? (
              <p className="text-xs text-slate-500">Sin tareas asignadas actualmente.</p>
            ) : (
              tareas.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{t.titulo}</p>
                    <p className="text-slate-500">Límite: {t.fechaLimite}</p>
                  </div>
                  <select
                    value={t.estado}
                    onChange={(e) => updateTarea(t.id, e.target.value as Tarea["estado"])}
                    className="rounded border bg-slate-50 px-2 py-1 font-semibold"
                  >
                    <option value="PENDIENTE">PENDIENTE</option>
                    <option value="EN_CURSO">EN_CURSO</option>
                    <option value="COMPLETADA">COMPLETADA</option>
                  </select>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-semibold text-emerald-950">Novedades de la Brigada (RF-001)</h3>
          <div className="mt-3 space-y-3">
            {novedades.length === 0 ? (
              <p className="text-xs text-slate-500">No hay novedades registradas en esta investigación.</p>
            ) : (
              novedades.map((n) => (
                <div key={n.id} className="rounded-lg border p-3 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold text-slate-900">{n.nombre}</span>
                    <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                      {n.gravedad}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{n.descripcion}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
