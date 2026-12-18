"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell, StatusBanner } from "@/components/dashboard-shell";
import { apiFetch } from "@/lib/roles";
import type { SessionUser } from "@/lib/server-session";

interface ActiveInv {
  id: string;
  nombre: string;
  departamento: string;
  municipio: string;
}

interface Tarea {
  id: string;
  titulo: string;
  fechaLimite: string;
  estado: "PENDIENTE" | "EN_CURSO" | "COMPLETADA";
}

interface Muestra {
  id: string;
  codigoMuestra: string;
  nombreComun: string;
  especie: string;
  ubicacion: string;
  fisonomiaBosque: string;
  presenciaLianas: boolean;
  tamanoIndividuoCm: number;
  determinacionCampo: string;
  fechaRecoleccion: string;
  camposPersonalizados: Record<string, string | number | boolean>;
}

export function BotanicoWorkspace({ user }: { user: SessionUser }) {
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [inv, setInv] = useState<ActiveInv | null>(null);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [muestras, setMuestras] = useState<Muestra[]>([]);

  const [form, setForm] = useState({
    codigoMuestra: "",
    nombreComun: "",
    especie: "",
    ubicacion: "",
    fisonomiaBosque: "BOSQUE_DENSO_ALTO",
    presenciaLianas: false,
    caracteristicasSimpleVista: "",
    tamanoIndividuoCm: "",
    determinacionCampo: "",
    observaciones: "",
    extraKey: "",
    extraVal: "",
  });

  const loadData = useCallback(async () => {
    try {
      const [invRes, tRes] = await Promise.all([
        apiFetch<{ data: ActiveInv | null }>("/investigaciones/activa"),
        apiFetch<{ data: Tarea[] }>("/tareas"),
      ]);
      setInv(invRes.data);
      setTareas(tRes.data);
      if (invRes.data) {
        const mRes = await apiFetch<{ data: Muestra[] }>(`/muestras?investigacionId=${invRes.data.id}`);
        setMuestras(mRes.data);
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

  async function handleSubmitMuestra(e: FormEvent) {
    e.preventDefault();
    if (!inv) return;
    setNotice(null);
    const camposPersonalizados: Record<string, string> = {};
    if (form.extraKey.trim() && form.extraVal.trim()) {
      camposPersonalizados[form.extraKey.trim()] = form.extraVal.trim();
    }
    try {
      await apiFetch("/muestras", {
        method: "POST",
        body: JSON.stringify({
          investigacionId: inv.id,
          codigoMuestra: form.codigoMuestra,
          nombreComun: form.nombreComun,
          especie: form.especie,
          ubicacion: form.ubicacion,
          fisonomiaBosque: form.fisonomiaBosque,
          presenciaLianas: form.presenciaLianas,
          caracteristicasSimpleVista: form.caracteristicasSimpleVista,
          tamanoIndividuoCm: Number(form.tamanoIndividuoCm),
          determinacionCampo: form.determinacionCampo,
          observaciones: form.observaciones,
          camposPersonalizados,
        }),
      });
      setForm({
        codigoMuestra: "",
        nombreComun: "",
        especie: "",
        ubicacion: "",
        fisonomiaBosque: "BOSQUE_DENSO_ALTO",
        presenciaLianas: false,
        caracteristicasSimpleVista: "",
        tamanoIndividuoCm: "",
        determinacionCampo: "",
        observaciones: "",
        extraKey: "",
        extraVal: "",
      });
      setNotice({ type: "success", text: "Muestra botánica registrada con atribución automática de identidad (RF-010)." });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error registrando muestra." });
    }
  }

  async function updateTarea(id: string, estado: Tarea["estado"]) {
    await apiFetch(`/tareas/${id}/estado`, { method: "PATCH", body: JSON.stringify({ estado }) });
    await loadData();
  }

  return (
    <DashboardShell
      user={user}
      title="Panel del Botánico"
      subtitle="Registro estructurado y extensible de muestras botánicas (RF-010) y seguimiento de tus tareas asignadas."
    >
      <StatusBanner notice={notice} onClear={() => setNotice(null)} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-emerald-950">Mis Tareas Asignadas (RF-009)</h2>
            <p className="text-xs text-slate-500">Solo visualizas las tareas asignadas directamente a ti.</p>
            <div className="mt-3 space-y-2">
              {tareas.length === 0 ? (
                <p className="text-xs text-slate-500">Sin tareas asignadas.</p>
              ) : (
                tareas.map((t) => (
                  <div key={t.id} className="rounded-lg border p-3 text-xs">
                    <p className="font-semibold text-slate-900">{t.titulo}</p>
                    <p className="text-slate-500">Límite: {t.fechaLimite}</p>
                    <select
                      value={t.estado}
                      onChange={(e) => updateTarea(t.id, e.target.value as Tarea["estado"])}
                      className="mt-2 rounded border bg-slate-50 px-2 py-1 font-semibold"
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
        </div>

        <div className="lg:col-span-2 space-y-6">
          {inv ? (
            <form onSubmit={handleSubmitMuestra} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="font-semibold text-emerald-950">
                Registrar Muestra Botánica — {inv.nombre}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  placeholder="Código ID Muestra (ej. MUE-2026-001)"
                  value={form.codigoMuestra}
                  onChange={(e) => setForm({ ...form, codigoMuestra: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Nombre común"
                  value={form.nombreComun}
                  onChange={(e) => setForm({ ...form, nombreComun: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Especie científica"
                  value={form.especie}
                  onChange={(e) => setForm({ ...form, especie: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Ubicación / Parcela"
                  value={form.ubicacion}
                  onChange={(e) => setForm({ ...form, ubicacion: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={form.fisonomiaBosque}
                  onChange={(e) => setForm({ ...form, fisonomiaBosque: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="BOSQUE_DENSO_ALTO">Bosque denso alto</option>
                  <option value="BOSQUE_DENSO_BAJO">Bosque denso bajo</option>
                  <option value="BOSQUE_ABIERTO">Bosque abierto</option>
                  <option value="BOSQUE_FRAGMENTADO">Bosque fragmentado</option>
                  <option value="BOSQUE_GALERIA">Bosque de galería</option>
                  <option value="VEGETACION_SECUNDARIA">Vegetación secundaria</option>
                </select>
                <input
                  required
                  type="number"
                  step="0.1"
                  min="0.1"
                  placeholder="Tamaño individuo (cm)"
                  value={form.tamanoIndividuoCm}
                  onChange={(e) => setForm({ ...form, tamanoIndividuoCm: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.presenciaLianas}
                  onChange={(e) => setForm({ ...form, presenciaLianas: e.target.checked })}
                />
                ¿Presenta lianas?
              </label>

              <input
                required
                placeholder="Determinación de campo"
                value={form.determinacionCampo}
                onChange={(e) => setForm({ ...form, determinacionCampo: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <textarea
                required
                rows={2}
                placeholder="Características a simple vista"
                value={form.caracteristicasSimpleVista}
                onChange={(e) => setForm({ ...form, caracteristicasSimpleVista: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  placeholder="Campo extensible opcional (clave, ej. altitud_msnm)"
                  value={form.extraKey}
                  onChange={(e) => setForm({ ...form, extraKey: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Valor del campo extensible"
                  value={form.extraVal}
                  onChange={(e) => setForm({ ...form, extraVal: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Registrar Muestra
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              No tienes una investigación activa asignada aún.
            </div>
          )}

          <div className="space-y-2">
            {muestras.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <div className="flex justify-between">
                  <span className="font-semibold text-emerald-950">
                    {m.codigoMuestra} · {m.nombreComun} ({m.especie})
                  </span>
                  <span className="text-xs text-slate-500">{m.fechaRecoleccion}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {m.ubicacion} · {m.fisonomiaBosque} · Lianas: {m.presenciaLianas ? "Sí" : "No"} · {m.tamanoIndividuoCm} cm
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
