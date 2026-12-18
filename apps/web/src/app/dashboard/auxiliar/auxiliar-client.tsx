"use client";

import { MapPin, MapPinOff } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell, StatusBanner } from "@/components/dashboard-shell";
import { apiFetch } from "@/lib/roles";
import type { SessionUser } from "@/lib/server-session";

interface ActiveInv {
  id: string;
  nombre: string;
  municipio: string;
  departamento: string;
}

interface Tarea {
  id: string;
  titulo: string;
  fechaLimite: string;
  estado: "PENDIENTE" | "EN_CURSO" | "COMPLETADA";
}

interface FotoItem {
  id: string;
  descripcion: string;
  latitud: number;
  longitud: number;
  createdAt: string;
}

export function AuxiliarWorkspace({ user }: { user: SessionUser }) {
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [inv, setInv] = useState<ActiveInv | null>(null);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [fotos, setFotos] = useState<FotoItem[]>([]);

  // RF-005 Mandatory GPS verification before photo capture/upload
  const [gps, setGps] = useState<{ active: boolean; lat: number | null; lng: number | null; msg: string }>({
    active: false,
    lat: null,
    lng: null,
    msg: "GPS no verificado. Activa la ubicación del dispositivo antes de subir fotografías (RF-005).",
  });
  const [file, setFile] = useState<File | null>(null);
  const [descripcion, setDescripcion] = useState("");
  const [uploading, setUploading] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [invRes, tRes] = await Promise.all([
        apiFetch<{ data: ActiveInv | null }>("/investigaciones/activa"),
        apiFetch<{ data: Tarea[] }>("/tareas"),
      ]);
      setInv(invRes.data);
      setTareas(tRes.data);
      if (invRes.data) {
        const fRes = await apiFetch<{ data: FotoItem[] }>(`/fotos?investigacionId=${invRes.data.id}`);
        setFotos(fRes.data);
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

  function checkDeviceGps() {
    if (!("geolocation" in navigator)) {
      setGps({
        active: false,
        lat: null,
        lng: null,
        msg: "Este navegador no soporta geolocalización. Debes usar un dispositivo con GPS activo (RF-005).",
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          active: true,
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          msg: `GPS activo: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
        });
      },
      () => {
        setGps({
          active: false,
          lat: null,
          lng: null,
          msg: "Alerta RF-005: Debes activar el GPS y conceder permiso de ubicación antes de continuar.",
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!inv || !file) return;
    if (!gps.active || gps.lat === null || gps.lng === null) {
      setNotice({ type: "error", text: "Debes verificar que el GPS esté activo antes de subir la fotografía (RF-005)." });
      return;
    }

    setUploading(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("foto", file);
      formData.append("investigacionId", inv.id);
      formData.append("descripcion", descripcion);
      formData.append("gpsActivo", "true");
      formData.append("latitud", String(gps.lat));
      formData.append("longitud", String(gps.lng));

      await apiFetch("/fotos", { method: "POST", body: formData });
      setFile(null);
      setDescripcion("");
      setNotice({ type: "success", text: "Fotografía validada, saneada y almacenada en bucket privado MinIO." });
      await loadData();
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Error subiendo fotografía." });
    } finally {
      setUploading(false);
    }
  }

  async function updateTarea(id: string, estado: Tarea["estado"]) {
    await apiFetch(`/tareas/${id}/estado`, { method: "PATCH", body: JSON.stringify({ estado }) });
    await loadData();
  }

  return (
    <DashboardShell
      user={user}
      title="Panel del Auxiliar Técnico"
      subtitle="Registro fotográfico georreferenciado con validación obligatoria de GPS (RF-005) y tus tareas asignadas."
    >
      <StatusBanner notice={notice} onClear={() => setNotice(null)} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-emerald-950">Mis Tareas Asignadas (RF-009)</h2>
          <div className="mt-3 space-y-2">
            {tareas.length === 0 ? (
              <p className="text-xs text-slate-500">Sin tareas asignadas.</p>
            ) : (
              tareas.map((t) => (
                <div key={t.id} className="rounded-lg border p-3 text-xs">
                  <p className="font-semibold">{t.titulo}</p>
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

        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-semibold text-emerald-950">Registro Fotográfico de Campo (RF-005)</h2>

            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs ${
                gps.active
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-amber-300 bg-amber-50 text-amber-900"
              }`}
            >
              <div className="flex items-center gap-2">
                {gps.active ? <MapPin className="h-4 w-4" /> : <MapPinOff className="h-4 w-4" />}
                <span>{gps.msg}</span>
              </div>
              <button
                type="button"
                onClick={checkDeviceGps}
                className="rounded-md bg-emerald-800 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
              >
                Verificar GPS
              </button>
            </div>

            {inv ? (
              <form onSubmit={handleUpload} className="space-y-3">
                <input
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-slate-600"
                />
                <textarea
                  required
                  rows={2}
                  placeholder="Descripción técnica de la fotografía (parcela, especie, estado)"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={!gps.active || uploading}
                  className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {uploading ? "Validando y subiendo..." : "Subir Fotografía Georreferenciada"}
                </button>
              </form>
            ) : (
              <p className="text-sm text-slate-600">No tienes investigación activa asignada.</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {fotos.map((f) => (
              <div key={f.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {/* Served exclusively via authenticated BFF proxy (never unauthenticated /uploads) */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/proxy/fotos/${f.id}/archivo`}
                  alt={f.descripcion}
                  className="h-44 w-full object-cover"
                />
                <div className="p-3 text-xs">
                  <p className="font-medium text-slate-900">{f.descripcion}</p>
                  <p className="mt-1 text-slate-500">
                    GPS: {f.latitud}, {f.longitud}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
