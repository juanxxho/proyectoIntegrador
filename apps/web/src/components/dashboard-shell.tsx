"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, ShieldCheck, Trees } from "lucide-react";
import type React from "react";
import { ROLE_LABELS, type Role } from "@/lib/roles";

export interface DashboardShellProps {
  user: {
    name: string;
    email: string;
    role: Role;
    idIdeam: number | null;
  };
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function DashboardShell({ user, title, subtitle, children }: DashboardShellProps) {
  const router = useRouter();

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[#f5f8f5] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-emerald-900/10 bg-emerald-950 text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
              <Trees className="h-5 w-5" />
            </div>
            <div>
              <Link href="/" className="text-sm font-semibold tracking-wide text-white">
                IFN · IDEAM v2
              </Link>
              <p className="text-xs text-emerald-200/80">Inventario Forestal Nacional</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight">{user.name}</p>
              <div className="flex items-center justify-end gap-1.5 text-xs text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{ROLE_LABELS[user.role]}</span>
                {user.idIdeam ? <span>· IDEAM #{user.idIdeam}</span> : null}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-900/70 px-3 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-emerald-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-emerald-950">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>
        {children}
      </main>
    </div>
  );
}

export function StatusBanner({
  notice,
  onClear,
}: {
  notice: { type: "success" | "error"; text: string } | null;
  onClear?: () => void;
}) {
  if (!notice) return null;
  const styles =
    notice.type === "success"
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : "border-red-300 bg-red-50 text-red-900";
  return (
    <div
      role="status"
      className={`mb-4 flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${styles}`}
    >
      <span>{notice.text}</span>
      {onClear ? (
        <button
          type="button"
          onClick={onClear}
          className="ml-4 text-xs font-semibold underline opacity-80 hover:opacity-100"
        >
          Cerrar
        </button>
      ) : null}
    </div>
  );
}
