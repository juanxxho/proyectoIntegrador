import type { Metadata } from "next";
import type React from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "IFN - IDEAM | Sistema de Gestión de Brigadas e Inventario Forestal",
  description:
    "Plataforma integral segura para la planificación, ejecución y reporte del Inventario Forestal Nacional (IDEAM).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
