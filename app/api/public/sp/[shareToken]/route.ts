/**
 * API /api/public/sp/[shareToken]
 * Public CSPRNG-token-gated endpoint that generates and returns a formal A4 PDF
 * for a PBF Surat Pesanan.
 * - Default: `Content-Disposition: attachment` so opening the WA share link auto-downloads the PDF!
 * - `?preview=1`: `Content-Disposition: inline` for quick browser tab preview.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  SP_KEY_PREFIX,
  SP_SIGNATURE_PREFIX,
  SP_LOGO_PREFIX,
  SHARE_TOKEN_RE,
  SpRecord,
  buildSpFileName,
  generateSuratPesananPdfBuffer,
} from "@/lib/purchase-order-sp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: { shareToken: string } }
) {
  try {
    const shareToken = (context.params?.shareToken || "").trim();
    if (!SHARE_TOKEN_RE.test(shareToken)) {
      return new NextResponse("Link Surat Pesanan tidak valid.", { status: 404 });
    }

    const row = await prisma.appSetting.findUnique({
      where: { key: `${SP_KEY_PREFIX}${shareToken}` },
      select: { value: true },
    });
    if (!row?.value) {
      return new NextResponse("Surat Pesanan tidak ditemukan atau link telah dihapus.", {
        status: 404,
      });
    }

    let sp: SpRecord;
    try {
      sp = JSON.parse(row.value) as SpRecord;
    } catch {
      return new NextResponse("Data Surat Pesanan tidak valid.", { status: 500 });
    }

    if (!sp || !Array.isArray(sp.items) || sp.items.length === 0) {
      return new NextResponse("Surat Pesanan kosong.", { status: 404 });
    }

    let signatureDataUrl: string | null = null;
    let logoDataUrl: string | null = null;
    if (sp.businessType === "PHARMACY") {
      const slugKey = sp.businessSlug || "apotik-tamansari";
      const sigKey = `${SP_SIGNATURE_PREFIX}${slugKey}`;
      const logoKey = `${SP_LOGO_PREFIX}${slugKey}`;
      const assetRows = await prisma.appSetting.findMany({
        where: { key: { in: [sigKey, logoKey] } },
        select: { key: true, value: true },
      });
      for (const r of assetRows) {
        if (r.key === sigKey && r.value?.startsWith("data:image/png;base64,")) {
          signatureDataUrl = r.value;
        }
        if (
          r.key === logoKey &&
          (r.value?.startsWith("data:image/jpeg;base64,") ||
            r.value?.startsWith("data:image/png;base64,"))
        ) {
          logoDataUrl = r.value;
        }
      }
    }

    const pdfBuffer = generateSuratPesananPdfBuffer(sp, signatureDataUrl, logoDataUrl);
    const fileName = buildSpFileName(sp.spNumber);
    const { searchParams } = new URL(request.url);
    const isPreview = searchParams.get("preview") === "1";

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${isPreview ? "inline" : "attachment"}; filename="${fileName}"`,
        "Content-Length": String(pdfBuffer.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (err: any) {
    console.error("[Public SP PDF GET Error]", err?.message || err);
    return new NextResponse("Gagal membuat PDF Surat Pesanan.", { status: 500 });
  }
}
