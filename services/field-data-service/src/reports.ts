import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export interface ReportDataBundle {
  investigacion: {
    id: string;
    nombre: string;
    departamento: string;
    municipio: string;
    fechaInicio: string;
    fechaFin: string;
    estado: string;
    brigada?: {
      id: string;
      nombre: string;
      estado: string;
      miembros: Array<{
        expertoId: number;
        nombre: string;
        email: string;
        rolEnBrigada: string;
      }>;
    } | null;
  };
  tareas: Array<{
    titulo: string;
    asignadoNombre?: string;
    asignadoExpertoId: number;
    fechaLimite: string;
    estado: string;
  }>;
  novedades: Array<{
    nombre: string;
    fechaIncidente: string;
    categoria: string;
    gravedad: string;
    descripcion: string;
    solucionAplicada: string;
  }>;
  inventario: Array<{
    fase: string;
    codigo: string;
    nombre: string;
    categoria: string;
    cantidad: number;
    observaciones: string;
  }>;
  muestras: Array<{
    codigoMuestra: string;
    nombreComun: string;
    especie: string;
    ubicacion: string;
    fisonomiaBosque: string;
    presenciaLianas: boolean;
    tamanoIndividuoCm: number;
    determinacionCampo: string;
    fechaRecoleccion: string;
  }>;
  fotos: Array<{
    id: string;
    descripcion: string;
    latitud: number;
    longitud: number;
    createdAt: string;
  }>;
}

/**
 * Builds the exact RF-004 filename convention:
 * "NombreInvestigacion_FechaInicio_FechaFinal.{pdf|xlsx}"
 */
export function buildReportFilename(
  nombreInvestigacion: string,
  fechaInicio: string,
  fechaFin: string,
  formato: "PDF" | "EXCEL"
): string {
  const safeName = nombreInvestigacion
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  const ext = formato === "PDF" ? "pdf" : "xlsx";
  return `${safeName || "Investigacion"}_${fechaInicio}_${fechaFin}.${ext}`;
}

export async function generatePdfReport(bundle: ReportDataBundle): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const inv = bundle.investigacion;

    doc.fontSize(18).fillColor("#14532d").text("INVENTARIO FORESTAL NACIONAL (IFN) - IDEAM", { align: "center" });
    doc.fontSize(12).fillColor("#334155").text("Informe Consolidado de Investigación de Campo", { align: "center" });
    doc.moveDown(1.2);

    doc.fontSize(13).fillColor("#0f172a").text("1. Datos Generales de la Investigación");
    doc.fontSize(10).fillColor("#1e293b");
    doc.text(`Nombre: ${inv.nombre}`);
    doc.text(`Ubicación: ${inv.municipio}, ${inv.departamento}`);
    doc.text(`Periodo: ${inv.fechaInicio} a ${inv.fechaFin}`);
    doc.text(`Estado: ${inv.estado}`);
    doc.text(`Brigada Asignada: ${inv.brigada ? `${inv.brigada.nombre} (${inv.brigada.estado})` : "Sin asignar"}`);
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text("2. Integrantes de la Brigada");
    doc.fontSize(10).fillColor("#1e293b");
    if (inv.brigada?.miembros.length) {
      for (const m of inv.brigada.miembros) {
        doc.text(`• ${m.nombre} — ${m.rolEnBrigada} (${m.email})`);
      }
    } else {
      doc.text("Sin integrantes registrados.");
    }
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text(`3. Tareas Asignadas (${bundle.tareas.length})`);
    doc.fontSize(10).fillColor("#1e293b");
    if (bundle.tareas.length === 0) {
      doc.text("No se registraron tareas.");
    } else {
      for (const t of bundle.tareas) {
        doc.text(`• [${t.estado}] ${t.titulo} — Responsable: ${t.asignadoNombre ?? `#${t.asignadoExpertoId}`} (Límite: ${t.fechaLimite})`);
      }
    }
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text(`4. Inventario de Equipos, Herramientas y EPP (${bundle.inventario.length})`);
    doc.fontSize(10).fillColor("#1e293b");
    if (bundle.inventario.length === 0) {
      doc.text("No se registraron ítems de inventario.");
    } else {
      for (const item of bundle.inventario) {
        doc.text(
          `• [${item.fase}] ${item.codigo} - ${item.nombre} (${item.categoria}): Cant. ${item.cantidad}${item.observaciones ? ` — Obs: ${item.observaciones}` : ""}`
        );
      }
    }
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text(`5. Registro de Muestras Botánicas (${bundle.muestras.length})`);
    doc.fontSize(10).fillColor("#1e293b");
    if (bundle.muestras.length === 0) {
      doc.text("No se registraron muestras botánicas.");
    } else {
      for (const m of bundle.muestras) {
        doc.text(
          `• ${m.codigoMuestra} | ${m.nombreComun} (${m.especie}) | Bosque: ${m.fisonomiaBosque} | Lianas: ${m.presenciaLianas ? "Sí" : "No"} | Tamaño: ${m.tamanoIndividuoCm} cm | Det: ${m.determinacionCampo}`
        );
      }
    }
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text(`6. Novedades Registradas (${bundle.novedades.length})`);
    doc.fontSize(10).fillColor("#1e293b");
    if (bundle.novedades.length === 0) {
      doc.text("No se presentaron novedades.");
    } else {
      for (const n of bundle.novedades) {
        doc.text(`• [${n.gravedad} / ${n.categoria}] ${n.fechaIncidente} — ${n.nombre}: ${n.descripcion}`);
      }
    }
    doc.moveDown();

    doc.fontSize(13).fillColor("#0f172a").text(`7. Registro Fotográfico Georreferenciado (${bundle.fotos.length})`);
    doc.fontSize(10).fillColor("#1e293b");
    if (bundle.fotos.length === 0) {
      doc.text("No se registraron fotografías.");
    } else {
      for (const f of bundle.fotos) {
        doc.text(`• GPS (${f.latitud}, ${f.longitud}) — ${f.descripcion} [${f.createdAt}]`);
      }
    }

    doc.end();
  });
}

export async function generateExcelReport(bundle: ReportDataBundle): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sistema IFN - IDEAM";
  wb.created = new Date();

  const inv = bundle.investigacion;

  const resumen = wb.addWorksheet("Resumen");
  resumen.columns = [
    { header: "Campo", key: "campo", width: 28 },
    { header: "Valor", key: "valor", width: 55 },
  ];
  resumen.addRows([
    { campo: "Investigación", valor: inv.nombre },
    { campo: "Departamento", valor: inv.departamento },
    { campo: "Municipio", valor: inv.municipio },
    { campo: "Fecha Inicio", valor: inv.fechaInicio },
    { campo: "Fecha Fin", valor: inv.fechaFin },
    { campo: "Estado", valor: inv.estado },
    { campo: "Brigada", valor: inv.brigada?.nombre ?? "Sin asignar" },
    { campo: "Total Tareas", valor: bundle.tareas.length },
    { campo: "Total Muestras", valor: bundle.muestras.length },
    { campo: "Total Novedades", valor: bundle.novedades.length },
    { campo: "Total Fotos GPS", valor: bundle.fotos.length },
  ]);

  const brigadaSheet = wb.addWorksheet("Brigada");
  brigadaSheet.columns = [
    { header: "ID IDEAM", key: "expertoId", width: 14 },
    { header: "Nombre", key: "nombre", width: 32 },
    { header: "Rol", key: "rolEnBrigada", width: 20 },
    { header: "Correo", key: "email", width: 32 },
  ];
  brigadaSheet.addRows(inv.brigada?.miembros ?? []);

  const tareasSheet = wb.addWorksheet("Tareas");
  tareasSheet.columns = [
    { header: "Título", key: "titulo", width: 38 },
    { header: "Responsable", key: "asignadoNombre", width: 28 },
    { header: "Fecha Límite", key: "fechaLimite", width: 16 },
    { header: "Estado", key: "estado", width: 16 },
  ];
  tareasSheet.addRows(bundle.tareas);

  const invSheet = wb.addWorksheet("Inventario");
  invSheet.columns = [
    { header: "Fase", key: "fase", width: 14 },
    { header: "Código IFN", key: "codigo", width: 16 },
    { header: "Material / Equipo", key: "nombre", width: 38 },
    { header: "Categoría", key: "categoria", width: 18 },
    { header: "Cantidad", key: "cantidad", width: 12 },
    { header: "Observaciones", key: "observaciones", width: 35 },
  ];
  invSheet.addRows(bundle.inventario);

  const muestrasSheet = wb.addWorksheet("Muestras");
  muestrasSheet.columns = [
    { header: "Código", key: "codigoMuestra", width: 18 },
    { header: "Nombre Común", key: "nombreComun", width: 22 },
    { header: "Especie", key: "especie", width: 28 },
    { header: "Ubicación", key: "ubicacion", width: 28 },
    { header: "Fisonomía", key: "fisonomiaBosque", width: 24 },
    { header: "Lianas", key: "presenciaLianas", width: 10 },
    { header: "Tamaño (cm)", key: "tamanoIndividuoCm", width: 14 },
    { header: "Determinación", key: "determinacionCampo", width: 26 },
    { header: "Fecha", key: "fechaRecoleccion", width: 14 },
  ];
  muestrasSheet.addRows(bundle.muestras);

  const novSheet = wb.addWorksheet("Novedades");
  novSheet.columns = [
    { header: "Fecha", key: "fechaIncidente", width: 14 },
    { header: "Nombre", key: "nombre", width: 28 },
    { header: "Categoría", key: "categoria", width: 20 },
    { header: "Gravedad", key: "gravedad", width: 14 },
    { header: "Descripción", key: "descripcion", width: 45 },
    { header: "Solución", key: "solucionAplicada", width: 35 },
  ];
  novSheet.addRows(bundle.novedades);

  const fotosSheet = wb.addWorksheet("Fotos");
  fotosSheet.columns = [
    { header: "ID", key: "id", width: 38 },
    { header: "Descripción", key: "descripcion", width: 42 },
    { header: "Latitud", key: "latitud", width: 14 },
    { header: "Longitud", key: "longitud", width: 14 },
    { header: "Fecha", key: "createdAt", width: 24 },
  ];
  fotosSheet.addRows(bundle.fotos);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export interface EmailDispatcher {
  sendReportEmail(input: {
    to: string;
    subject: string;
    text: string;
    filename: string;
    content: Buffer;
    contentType: string;
  }): Promise<boolean>;
}
