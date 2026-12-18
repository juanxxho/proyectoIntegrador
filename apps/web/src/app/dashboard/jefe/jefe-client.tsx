"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell, StatusBanner } from "@/components/dashboard-shell";
import { apiFetch, ROLE_LABELS, type Role } from "@/lib/roles";
import type { SessionUser } from "@/lib/server-session";

interface Member {
  expertoId: number;
  nombre: string;
  email: string;
  rolEnBrigada: Role;
}

interface ActiveInv {
  id: string;
  nombre: string;
  departamento: string;
  municipio: string;
  fechaInicio: string;
  fechaFin: string;
  estado: string;
  brigada?: { id: string; nombre: string; miembros: Member[] } | null;
}

interface Plantilla {
  id: string;
  titulo: string;
  descripcion: string;
}

interface Tarea {
  id: string;
  titulo: string;
  descripcion: string;
  asignadoExpertoId: number;
  asignadoNombre?: string;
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
  solucionAplicada: string;
  personalInvolucradoIds: number[];
}

interface CatalogoItem {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
}

interface ReporteItem {
  id: string;
  nombreArchivo: string;
  formato: "PDF" | "EXCEL";
  enviadoCorreo: boolean;
  correoDestino: string | null;
}

export function JefeWorkspace({ user }: { user: SessionUser }) {
  const [tab, setTab] = useState<"tareas" | "inventario" | "novedades" | "reportes">("tareas");
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [inv, setInv] = useState<ActiveInv | null>(null);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [novedades, setNovedades] = useState<Novedad[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [reportes, setReportes] = useState<ReporteItem[]>([]);

  // Filters
  const [estadoFilter, setEstadoFilter] = useState("");
  const [miembroFilter, setMiembroFilter] = useState("");

  // Task form
  const [tareaForm, setTareaForm] = useState({
    plantillaId: "",
    titulo: "",
    descripcion: "",
    asignadoExpertoId: "",
    fechaLimite: "",
  });

  // Inventory form (RF-002)
  const [fase, setFase] = useState<"INICIAL" | "FINAL">("INICIAL");
  const [invQuantities, setInvQuantities] = useState<Record<string, { cantidad: number; observaciones: string }>>({});

  // Novedad form (RF-001)
  const [novForm, setNovForm] = useState({
    nombre: "",
    fechaIncidente: new Date().toISOString().slice(0, 10),
    categoria: "CLIMA",
    gravedad: "MEDIA",
    descripcion: "",
    solucionAplicada: "",
    personalInvolucradoIds: [] as number[],
  });

  const loadData = useCallback(async () => {
    try {
      const [invRes, planRes, catRes] = await Promise.all([
        apiFetch<{ data: ActiveInv | null }>("/investigaciones/activa"),
        apiFetch<{ data: Plantilla[] }>("/tareas/plantillas"),
        apiFetch<{ data: CatalogoItem[] }>("/inventario/catalogo"),
      ]);
      setInv(invRes.data);
      setPlantillas(planRes.data);
      setCatalogo(catRes.data);

      if (invRes.data) {
        const [tRes, nRes, rRes] = await Promise.all([
          apiFetch<{ data: Tarea[] }>(`/tareas?investigacionId=${invRes.data.id}`),
          apiFetch<{ data: Novedad[] }>(`/novedades?investigacionId=${invRes.data.id}`),
          apiFetch<{ data: ReporteItem[] }>(`/reportes?investigacionId=${invRes.data.id}`),
        ]);
        setTareas(tRes.data);
        setNovedades(nRes.data);
        setReportes(rRes.data);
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

  const subordinates = (inv?.brigada?.miembros ?? []).filter((m) => m.rolEnBrigada !== "JEFE_BRIGADA");
  const allMembers = inv?.brigada?.miembros ?? [];

  async function handleCreateTarea(e: FormEvent) {
    e.preventDefault();
    if (!inv) return;
    setNotice(null);
    try {
      await apiFetch("/tareas", {
        method: "POST",
        body: JSON.stringify({
          investigacionId: inv.id,
          plantillaId: tareaForm.plantillaId || null,
          titulo: tareaForm.titulo,
          descripcion: tareaForm.descripcion,
          asignadoExpertoId: Number(tareaForm.asignadoExpertoId),
          fechaLimite: tareaForm.fechaLimite,
        }),
      });
      setTareaForm({ plantillaId: "", titulo: "", descripcion: "", asignadoExpertoId: "", fechaLimite: "" });
      setNotice({ type: "success", text: "Tarea asignada exitosamente (RF-008)." });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error creando tarea." });
    }
  }

  async function handleUpdateTareaEstado(id: string, estado: Tarea["estado"]) {
    try {
      await apiFetch(`/tareas/${id}/estado`, { method: "PATCH", body: JSON.stringify({ estado }) });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error actualizando estado." });
    }
  }

  async function handleSaveInventario(e: FormEvent) {
    e.preventDefault();
    if (!inv) return;
    const items = Object.entries(invQuantities)
      .filter(([, v]) => v.cantidad > 0)
      .map(([catalogoMaterialId, v]) => ({
        catalogoMaterialId,
        cantidad: v.cantidad,
        observaciones: v.observaciones,
      }));
    if (items.length === 0) {
      setNotice({ type: "error", text: "Indica cantidad > 0 en al menos un ítem del catálogo IFN." });
      return;
    }
    try {
      await apiFetch("/inventario", {
        method: "POST",
        body: JSON.stringify({ investigacionId: inv.id, fase, items }),
      });
      setNotice({ type: "success", text: `Inventario ${fase} registrado atómicamente (RF-002).` });
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error guardando inventario." });
    }
  }

  async function handleCreateNovedad(e: FormEvent) {
    e.preventDefault();
    if (!inv) return;
    try {
      await apiFetch("/novedades", {
        method: "POST",
        body: JSON.stringify({ ...novForm, investigacionId: inv.id }),
      });
      setNovForm({
        nombre: "",
        fechaIncidente: new Date().toISOString().slice(0, 10),
        categoria: "CLIMA",
        gravedad: "MEDIA",
        descripcion: "",
        solucionAplicada: "",
        personalInvolucradoIds: [],
      });
      setNotice({ type: "success", text: "Novedad registrada y vinculada a la investigación activa (RF-001)." });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error registrando novedad." });
    }
  }

  async function handleGenerateReport(formato: "PDF" | "EXCEL") {
    if (!inv) return;
    setNotice(null);
    try {
      await apiFetch("/reportes/generar", {
        method: "POST",
        body: JSON.stringify({ investigacionId: inv.id, formato, enviarCorreo: true }),
      });
      setNotice({
        type: "success",
        text: `Informe ${formato} generado, almacenado y despachado al correo del administrador (RF-004 / RF-007).`,
      });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error generando reporte." });
    }
  }

  const filteredTareas = tareas.filter((t) => {
    if (estadoFilter && t.estado !== estadoFilter) return false;
    if (miembroFilter && String(t.asignadoExpertoId) !== miembroFilter) return false;
    return true;
  });

  return (
    <DashboardShell
      user={user}
      title="Panel del Jefe de Brigada"
      subtitle="Coordinación operativa en campo: tareas, inventario inicial/final IFN, novedades y reportes consolidados."
    >
      <StatusBanner notice={notice} onClear={() => setNotice(null)} />

      {!inv ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Aún no tienes una investigación activa asignada a tu brigada. Un Administrador debe asignarte una investigación primero (RF-011).
        </div>
      ) : (
        <>
          <div className="mb-6 rounded-xl border border-emerald-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase text-emerald-700">Investigación Activa</p>
                <h2 className="text-lg font-bold text-slate-900">{inv.nombre}</h2>
                <p className="text-xs text-slate-600">
                  {inv.municipio}, {inv.departamento} · {inv.fechaInicio} → {inv.fechaFin} · Brigada:{" "}
                  <strong>{inv.brigada?.nombre}</strong>
                </p>
              </div>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                {inv.estado}
              </span>
            </div>
          </div>

          <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            {(
              [
                ["tareas", "Tablero de Tareas (RF-008/009)"],
                ["inventario", "Inventario IFN (RF-002)"],
                ["novedades", "Novedades (RF-001)"],
                ["reportes", "Reportes PDF/Excel (RF-004/007)"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-lg px-4 py-2 text-sm font-medium ${
                  tab === k ? "bg-emerald-800 text-white" : "bg-white text-slate-700 hover:bg-emerald-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "tareas" && (
            <div className="grid gap-6 lg:grid-cols-3">
              <form onSubmit={handleCreateTarea} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-semibold text-emerald-950">Asignar Nueva Tarea</h3>
                <select
                  value={tareaForm.plantillaId}
                  onChange={(e) => {
                    const p = plantillas.find((x) => x.id === e.target.value);
                    setTareaForm({
                      ...tareaForm,
                      plantillaId: e.target.value,
                      titulo: p ? p.titulo : tareaForm.titulo,
                      descripcion: p ? p.descripcion : tareaForm.descripcion,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Tarea predefinida (Manual IFN)...</option>
                  {plantillas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.titulo}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Título de la tarea"
                  value={tareaForm.titulo}
                  onChange={(e) => setTareaForm({ ...tareaForm, titulo: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  placeholder="Descripción"
                  value={tareaForm.descripcion}
                  onChange={(e) => setTareaForm({ ...tareaForm, descripcion: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  required
                  value={tareaForm.asignadoExpertoId}
                  onChange={(e) => setTareaForm({ ...tareaForm, asignadoExpertoId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Asignar a miembro de brigada...</option>
                  {subordinates.map((m) => (
                    <option key={m.expertoId} value={m.expertoId}>
                      {m.nombre} ({ROLE_LABELS[m.rolEnBrigada]})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={tareaForm.fechaLimite}
                  onChange={(e) => setTareaForm({ ...tareaForm, fechaLimite: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="w-full rounded-lg bg-emerald-800 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Asignar Tarea
                </button>
              </form>

              <div className="lg:col-span-2 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={estadoFilter}
                    onChange={(e) => setEstadoFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="">Todos los estados</option>
                    <option value="PENDIENTE">Pendiente</option>
                    <option value="EN_CURSO">En curso</option>
                    <option value="COMPLETADA">Completada</option>
                  </select>
                  <select
                    value={miembroFilter}
                    onChange={(e) => setMiembroFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="">Todos los integrantes</option>
                    {subordinates.map((m) => (
                      <option key={m.expertoId} value={m.expertoId}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                {filteredTareas.map((t) => (
                  <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div>
                      <h4 className="font-semibold text-slate-900">{t.titulo}</h4>
                      <p className="text-xs text-slate-600">
                        Responsable: {t.asignadoNombre ?? `#${t.asignadoExpertoId}`} · Límite: {t.fechaLimite}
                      </p>
                    </div>
                    <select
                      value={t.estado}
                      onChange={(e) => handleUpdateTareaEstado(t.id, e.target.value as Tarea["estado"])}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="PENDIENTE">PENDIENTE</option>
                      <option value="EN_CURSO">EN_CURSO</option>
                      <option value="COMPLETADA">COMPLETADA</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "inventario" && (
            <form onSubmit={handleSaveInventario} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-emerald-950">Catálogo Oficial Manual de Campo IFN</h3>
                  <p className="text-xs text-slate-600">
                    Lista precargada no editable por usuarios. Registra las cantidades entregadas al inicio o devueltas al finalizar.
                  </p>
                </div>
                <select
                  value={fase}
                  onChange={(e) => setFase(e.target.value as "INICIAL" | "FINAL")}
                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900"
                >
                  <option value="INICIAL">Fase: INVENTARIO INICIAL</option>
                  <option value="FINAL">Fase: INVENTARIO FINAL</option>
                </select>
              </div>

              <div className="max-h-96 overflow-y-auto divide-y rounded-lg border">
                {catalogo.map((item) => (
                  <div key={item.id} className="grid items-center gap-2 p-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <p className="text-sm font-medium text-slate-900">
                        {item.codigo} · {item.nombre}
                      </p>
                      <p className="text-xs text-slate-500">
                        {item.categoria} ({item.unidad})
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="Cant."
                      value={invQuantities[item.id]?.cantidad ?? 0}
                      onChange={(e) =>
                        setInvQuantities({
                          ...invQuantities,
                          [item.id]: {
                            cantidad: Number(e.target.value),
                            observaciones: invQuantities[item.id]?.observaciones ?? "",
                          },
                        })
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                    <input
                      placeholder="Observaciones"
                      value={invQuantities[item.id]?.observaciones ?? ""}
                      onChange={(e) =>
                        setInvQuantities({
                          ...invQuantities,
                          [item.id]: {
                            cantidad: invQuantities[item.id]?.cantidad ?? 0,
                            observaciones: e.target.value,
                          },
                        })
                      }
                      className="sm:col-span-4 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                ))}
              </div>
              <button
                type="submit"
                className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Guardar Inventario {fase}
              </button>
            </form>
          )}

          {tab === "novedades" && (
            <div className="grid gap-6 lg:grid-cols-2">
              <form onSubmit={handleCreateNovedad} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-semibold text-emerald-950">Registrar Novedad de Campo (RF-001)</h3>
                <input
                  required
                  placeholder="Nombre del incidente"
                  value={novForm.nombre}
                  onChange={(e) => setNovForm({ ...novForm, nombre: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    required
                    value={novForm.fechaIncidente}
                    onChange={(e) => setNovForm({ ...novForm, fechaIncidente: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  />
                  <select
                    value={novForm.categoria}
                    onChange={(e) => setNovForm({ ...novForm, categoria: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                  >
                    <option value="CLIMA">Clima</option>
                    <option value="EQUIPO_DANADO">Equipo dañado</option>
                    <option value="CAMBIO_RUTA">Cambio de ruta</option>
                    <option value="AUSENCIA_PERSONAL">Ausencia personal</option>
                    <option value="SEGURIDAD">Seguridad</option>
                    <option value="LOGISTICA">Logística</option>
                    <option value="OTRA">Otra</option>
                  </select>
                  <select
                    value={novForm.gravedad}
                    onChange={(e) => setNovForm({ ...novForm, gravedad: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                  >
                    <option value="BAJA">Baja</option>
                    <option value="MEDIA">Media</option>
                    <option value="GRAVE">Grave</option>
                  </select>
                </div>
                <textarea
                  required
                  rows={3}
                  placeholder="Descripción detallada del evento"
                  value={novForm.descripcion}
                  onChange={(e) => setNovForm({ ...novForm, descripcion: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  placeholder="Solución aplicada"
                  value={novForm.solucionAplicada}
                  onChange={(e) => setNovForm({ ...novForm, solucionAplicada: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="rounded-lg border p-3">
                  <p className="mb-2 text-xs font-semibold text-slate-700">Personal involucrado:</p>
                  {allMembers.map((m) => (
                    <label key={m.expertoId} className="mr-3 inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={novForm.personalInvolucradoIds.includes(m.expertoId)}
                        onChange={() =>
                          setNovForm((prev) => ({
                            ...prev,
                            personalInvolucradoIds: prev.personalInvolucradoIds.includes(m.expertoId)
                              ? prev.personalInvolucradoIds.filter((id) => id !== m.expertoId)
                              : [...prev.personalInvolucradoIds, m.expertoId],
                          }))
                        }
                      />
                      {m.nombre}
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-emerald-800 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Registrar Novedad
                </button>
              </form>

              <div className="space-y-3">
                {novedades.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-slate-900">{n.nombre}</h4>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                        {n.gravedad} · {n.categoria}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{n.fechaIncidente}</p>
                    <p className="mt-2 text-sm text-slate-700">{n.descripcion}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "reportes" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-5">
                <button
                  type="button"
                  onClick={() => handleGenerateReport("PDF")}
                  className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Generar y Enviar Informe PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateReport("EXCEL")}
                  className="rounded-lg border border-emerald-700 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  Generar y Enviar Informe Excel (.xlsx)
                </button>
              </div>

              {reportes.map((rep) => (
                <div
                  key={rep.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{rep.nombreArchivo}</p>
                    <p className="text-xs text-slate-500">
                      {rep.formato} · Enviado por correo: {rep.enviadoCorreo ? "Sí" : "No"}
                    </p>
                  </div>
                  <a
                    href={`/api/proxy/reportes/${rep.id}/descargar`}
                    className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Descargar
                  </a>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </DashboardShell>
  );
}
