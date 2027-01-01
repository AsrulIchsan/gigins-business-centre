/**
 * lib/purchase-order-sp.ts
 * Surat Pesanan (SP) PBF / Supplier engine backed by Neon Postgres `AppSetting`
 * (zero DB migration required) + server-side A4 PDF generator via jsPDF & jspdf-autotable.
 *
 * Security & privacy:
 * - Share links use 192-bit CSPRNG `shareToken` (validated strictly before O(1) DB lookup).
 * - Never includes HPP / buyPrice / profit margin in stored SP JSON or generated PDF.
 */

import crypto from "crypto";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export const SP_KEY_PREFIX = "pbf_sp:";
export const SP_PROFILE_PREFIX = "pbf_sp_profile:";
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

export type SpType = "REGULER" | "OOT" | "PREKURSOR" | "PSIKOTROPIKA" | "UMUM";
export type SpStatus = "DRAFT" | "SENT" | "COMPLETED";

export interface SpItem {
  id: string;
  source: "MASTER" | "MANUAL";
  productId?: string | null;
  sku?: string | null;
  name: string;
  unit: string;
  qty: number;
  currentStock?: number | null;
  notes?: string;
}

export interface SpProfile {
  businessName: string;
  address: string;
  phone: string;
  responsibleName: string;
  responsibleRole: string;
  licenseNumber: string; // SIPA / SIA / NIB
  city: string;
}

export interface SpRecord {
  id: string; // same as shareToken for O(1) lookups
  shareToken: string;
  businessId: string;
  businessSlug: string;
  businessType: string;
  spNumber: string;
  spType: SpType;
  orderDate: string; // YYYY-MM-DD
  supplierName: string;
  supplierAddress: string;
  supplierPhone: string;
  senderName: string;
  senderAddress: string;
  senderPhone: string;
  responsibleName: string;
  responsibleRole: string;
  licenseNumber: string;
  city: string;
  notes: string;
  items: SpItem[];
  status: SpStatus;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export const SP_TYPE_LABELS: Record<SpType, { short: string; title: string }> = {
  REGULER: { short: "Reguler", title: "SURAT PESANAN BARANG / OBAT REGULER" },
  OOT: { short: "OOT", title: "SURAT PESANAN OBAT-OBAT TERTENTU (OOT)" },
  PREKURSOR: { short: "Prekursor", title: "SURAT PESANAN OBAT MENGANDUNG PREKURSOR FARMASI" },
  PSIKOTROPIKA: { short: "Psikotropika", title: "SURAT PESANAN PSIKOTROPIKA" },
  UMUM: { short: "Umum / Supplier", title: "SURAT PESANAN BARANG (PURCHASE ORDER)" },
};

export function generateShareToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function getDefaultSpProfile(
  businessName: string,
  businessType: string,
  businessAddress?: string | null,
  businessPhone?: string | null
): SpProfile {
  const isPharmacy = businessType === "PHARMACY";
  return {
    businessName: businessName || "Apotik Tamansari",
    address: businessAddress || "",
    phone: businessPhone || "",
    responsibleName: "",
    responsibleRole: isPharmacy ? "Apoteker Penanggung Jawab" : "Pemilik / Penanggung Jawab",
    licenseNumber: "",
    city: isPharmacy ? "Indramayu" : "",
  };
}

export function buildSpFileName(spNumber: string): string {
  const safe = (spNumber || "SP")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `Surat-Pesanan-${safe || "SP"}.pdf`;
}

export function formatSpDateIndo(dateStr: string): string {
  if (!dateStr) return "-";
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function getPublicOriginFromRequest(request: Request): string {
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  if (host && !host.includes("localhost") && !host.startsWith("127.")) {
    return `${proto}://${host}`;
  }
  if (host) return `${proto}://${host}`;
  return "https://gigins-business-centre.vercel.app";
}

export function buildSpWhatsAppMessage(sp: SpRecord, pdfUrl: string): string {
  const totalQty = sp.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const previewLines = sp.items
    .slice(0, 12)
    .map((it, idx) => `${idx + 1}. ${it.name} — ${it.qty} ${it.unit}${it.notes ? ` (${it.notes})` : ""}`)
    .join("\n");
  const extraLine =
    sp.items.length > 12 ? `\n... dan ${sp.items.length - 12} item lainnya (lihat PDF lengkap).` : "";

  return (
    `*SURAT PESANAN — ${sp.senderName.toUpperCase()}*\n` +
    `Nomor: ${sp.spNumber}\n` +
    `Tanggal: ${formatSpDateIndo(sp.orderDate)}\n` +
    `Jenis: ${SP_TYPE_LABELS[sp.spType]?.short || sp.spType}\n` +
    `Kepada Yth: ${sp.supplierName}\n` +
    `--------------------------------\n` +
    `Dengan hormat, kami memesan barang berikut (${sp.items.length} item, total ${totalQty}):\n` +
    `${previewLines}${extraLine}\n` +
    `--------------------------------\n` +
    `Download PDF A4 Surat Pesanan resmi:\n${pdfUrl}\n\n` +
    (sp.notes ? `Catatan: ${sp.notes}\n\n` : "") +
    `Terima kasih atas kerja samanya.\n` +
    `Hormat kami,\n${sp.responsibleName || sp.senderName}`
  );
}

/**
 * Generates a formal Indonesian A4 PDF (210mm x 297mm) binary Buffer for a Surat Pesanan.
 * Zero HPP/cost/margin fields ever rendered.
 */
export function generateSuratPesananPdfBuffer(sp: SpRecord): Buffer {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const isPharmacy = sp.businessType === "PHARMACY";

  // Accent top bar
  const accent: [number, number, number] = isPharmacy ? [5, 150, 105] : [217, 119, 6];
  doc.setFillColor(accent[0], accent[1], accent[2]);
  doc.rect(0, 0, pageWidth, 6, "F");

  // Letterhead (Kop Surat)
  let y = 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text((sp.senderName || "APOTIK TAMANSARI").toUpperCase(), marginX, y);

  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (sp.senderAddress) {
    const addrLines = doc.splitTextToSize(sp.senderAddress, contentWidth - 40);
    doc.text(addrLines, marginX, y);
    y += addrLines.length * 4;
  }
  const contactParts: string[] = [];
  if (sp.senderPhone) contactParts.push(`Telp/WA: ${sp.senderPhone}`);
  if (sp.licenseNumber) contactParts.push(`${isPharmacy ? "SIA/SIPA" : "Izin"}: ${sp.licenseNumber}`);
  if (contactParts.length > 0) {
    doc.text(contactParts.join("   |   "), marginX, y);
    y += 4.5;
  }

  // Badge label on top right
  doc.setFillColor(accent[0], accent[1], accent[2]);
  doc.roundedRect(pageWidth - marginX - 38, 11, 38, 8, 1.5, 1.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(
    (SP_TYPE_LABELS[sp.spType]?.short || "REGULER").toUpperCase(),
    pageWidth - marginX - 19,
    16.2,
    { align: "center" }
  );

  // Double divider line
  y = Math.max(y + 1, 29);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.2);
  doc.line(marginX, y + 1.2, pageWidth - marginX, y + 1.2);

  // Document Title
  y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(SP_TYPE_LABELS[sp.spType]?.title || "SURAT PESANAN", pageWidth / 2, y, {
    align: "center",
  });
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Nomor: ${sp.spNumber}`, pageWidth / 2, y, { align: "center" });

  // Meta grid: Left (Pengirim / Tanggal), Right (Kepada Yth PBF)
  y += 10;
  const leftColX = marginX;
  const rightColX = marginX + contentWidth * 0.52;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text("DETAIL SURAT", leftColX, y);
  doc.text("KEPADA YTH.", rightColX, y);

  y += 4.5;
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "normal");
  doc.text(`Tanggal : ${formatSpDateIndo(sp.orderDate)}`, leftColX, y);

  doc.setFont("helvetica", "bold");
  const supNameLines = doc.splitTextToSize(sp.supplierName || "-", contentWidth * 0.48);
  doc.text(supNameLines, rightColX, y);

  let leftY = y + 5;
  doc.setFont("helvetica", "normal");
  doc.text(`Jenis   : ${SP_TYPE_LABELS[sp.spType]?.short || sp.spType}`, leftColX, leftY);
  leftY += 5;
  doc.text(`Pemesan : ${sp.senderName}`, leftColX, leftY);

  let rightY = y + supNameLines.length * 4.5;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(51, 65, 85);
  if (sp.supplierAddress) {
    const supAddrLines = doc.splitTextToSize(sp.supplierAddress, contentWidth * 0.48);
    doc.text(supAddrLines, rightColX, rightY);
    rightY += supAddrLines.length * 4.2;
  }
  if (sp.supplierPhone) {
    doc.text(`Telp/WA: ${sp.supplierPhone}`, rightColX, rightY);
    rightY += 4.2;
  }

  y = Math.max(leftY, rightY) + 7;

  // Opening paragraph
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const openingText = isPharmacy
    ? "Dengan hormat, bersama ini kami mengajukan pesanan obat / sediaan farmasi / alat kesehatan kepada pihak Bapak/Ibu dengan rincian sebagai berikut:"
    : "Dengan hormat, bersama ini kami mengajukan pesanan barang kepada pihak Bapak/Ibu dengan rincian sebagai berikut:";
  const openingLines = doc.splitTextToSize(openingText, contentWidth);
  doc.text(openingLines, marginX, y);
  y += openingLines.length * 4.5 + 3;

  // Items Table
  const tableBody = sp.items.map((item, idx) => [
    String(idx + 1),
    item.name,
    item.unit || "-",
    String(item.qty),
    item.notes || "-",
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 22 },
    head: [["No", "Nama Barang / Obat", "Satuan", "Jumlah", "Keterangan"]],
    body: tableBody,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 9,
      textColor: [15, 23, 42],
      cellPadding: { top: 2.5, bottom: 2.5, left: 2.8, right: 2.8 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: "middle",
    },
    headStyles: {
      fillColor: accent,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 9,
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 11, halign: "center" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 26, halign: "center" },
      3: { cellWidth: 20, halign: "center", fontStyle: "bold" },
      4: { cellWidth: 42 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const afterTableY = (doc as any).lastAutoTable?.finalY || y + 20;
  y = afterTableY + 6;

  // Summary line
  const totalQty = sp.items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Total: ${sp.items.length} jenis item  (${totalQty} total satuan)`, marginX, y);

  // Notes box
  if (sp.notes && sp.notes.trim()) {
    y += 5.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text("Catatan Pengiriman / Tambahan:", marginX, y);
    y += 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const noteLines = doc.splitTextToSize(sp.notes.trim(), contentWidth);
    doc.text(noteLines, marginX, y);
    y += noteLines.length * 4.2;
  }

  // Ensure signature block fits on page
  const signatureNeeded = 48;
  if (y + signatureNeeded > pageHeight - 16) {
    doc.addPage();
    y = 22;
  } else {
    y += 8;
  }

  // Closing line
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const closingLines = doc.splitTextToSize(
    "Demikian surat pesanan ini kami sampaikan. Mohon barang dikirimkan sesuai rincian di atas. Atas perhatian dan kerja samanya kami ucapkan terima kasih.",
    contentWidth
  );
  doc.text(closingLines, marginX, y);
  y += closingLines.length * 4.5 + 8;

  // Signature block (right side)
  const sigX = pageWidth - marginX - 66;
  const placeDate = `${sp.city ? `${sp.city}, ` : ""}${formatSpDateIndo(sp.orderDate)}`;
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text(placeDate, sigX + 33, y, { align: "center" });
  y += 4.8;
  doc.setFont("helvetica", "bold");
  doc.text(sp.responsibleRole || "Penanggung Jawab,", sigX + 33, y, { align: "center" });
  y += 22;

  const signerName = sp.responsibleName || sp.senderName || "____________________";
  doc.setFont("helvetica", "bold");
  doc.text(signerName, sigX + 33, y, { align: "center" });
  const nameWidth = Math.min(62, Math.max(36, doc.getTextWidth(signerName) + 6));
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);
  doc.line(sigX + 33 - nameWidth / 2, y + 1, sigX + 33 + nameWidth / 2, y + 1);
  y += 5;
  if (sp.licenseNumber) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`${isPharmacy ? "No. SIPA/SIA" : "No. Izin"}: ${sp.licenseNumber}`, sigX + 33, y, {
      align: "center",
    });
  }

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Surat Pesanan ${sp.spNumber} • ${sp.senderName} • Halaman ${p} / ${totalPages}`,
      pageWidth / 2,
      pageHeight - 9,
      { align: "center" }
    );
  }

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}
