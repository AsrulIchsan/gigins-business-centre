/**
 * app/api/public/[businessSlug]/ai-pharmacist/route.ts
 * Public standalone AI Pharmacist chat endpoint (NO login required).
 * - Strictly restricted to active PHARMACY businesses
 * - Reads LIVE positive stock (totalStock > 0) from Neon Postgres
 * - Never leaks HPP, cost, supplier, or internal product IDs to the client
 * - Per-IP rate limited to protect Gemini API quota
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import {
  buildLivePharmacyStock,
  selectRelevantStock,
  buildPublicSystemInstruction,
} from "@/lib/ai-pharmacist-server";
import type { AiPharmacistResponse } from "@/lib/ai-pharmacist";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const requestSchema = z.object({
  complaint: z
    .string()
    .trim()
    .min(2, "Pertanyaan atau keluhan minimal 2 karakter.")
    .max(500, "Pertanyaan maksimal 500 karakter."),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(400),
      })
    )
    .max(6)
    .optional(),
});

// Simple per-instance sliding-window rate limit (15 req / 60s per IP)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 15;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, prev);
    return true;
  }
  prev.push(now);
  ipHits.set(ip, prev);
  if (ipHits.size > 5000) {
    for (const [k, v] of Array.from(ipHits.entries())) {
      if (v.length === 0 || now - v[v.length - 1] > RATE_LIMIT_WINDOW_MS) {
        ipHits.delete(k);
      }
    }
  }
  return false;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { businessSlug: string } }
) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    if (isRateLimited(ip)) {
      return NextResponse.json(
        {
          success: false,
          message: "Terlalu banyak pertanyaan dalam waktu singkat. Mohon tunggu 1 menit lalu coba lagi.",
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      );
    }

    const { businessSlug } = params;
    const slug = (businessSlug || "").trim().toLowerCase();
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
      return NextResponse.json(
        { success: false, message: "Apotik tidak ditemukan." },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues[0]?.message || "Pesan tidak valid.",
        },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const { complaint, history } = parsed.data;

    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey || geminiApiKey === "your-gemini-api-key-here") {
      return NextResponse.json(
        {
          success: false,
          message: "Layanan Asisten AI sedang belum aktif. Silakan hubungi apotek langsung.",
        },
        { status: 503, headers: NO_CACHE_HEADERS }
      );
    }

    const { business, items: stockList } = await buildLivePharmacyStock(slug);
    if (!business) {
      return NextResponse.json(
        {
          success: false,
          message: "Layanan Asisten Obat tidak tersedia untuk tautan ini.",
        },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    const recentContext = (history || []).map((m) => m.content).join(" ");
    const promptStockList = selectRelevantStock(stockList, `${recentContext} ${complaint}`, 60);
    const systemInstruction = buildPublicSystemInstruction(business.name, promptStockList);

    const contents: any[] = [];
    if (history && history.length > 0) {
      for (const msg of history.slice(-6)) {
        contents.push({
          role: msg.role === "assistant" ? "model" : "user",
          parts: [{ text: msg.content }],
        });
      }
    }
    contents.push({
      role: "user",
      parts: [
        {
          text: `Pertanyaan/Keluhan pelanggan: "${complaint}"\n\nBerikan saran ramah dan rekomendasi obat yang TERSEDIA di stok ${business.name} dalam format JSON yang diminta.`,
        },
      ],
    });

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const candidateModels = [
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-2.5-flash-lite",
    ];

    let rawText = "";
    let lastError: any = null;
    for (const model of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            temperature: 0.35,
            responseMimeType: "application/json",
          },
        });
        rawText = response.text ?? "";
        if (rawText) break;
      } catch (err: any) {
        lastError = err;
        console.warn(`[Public AI Pharmacist] Model ${model} failed:`, err?.message || err);
      }
    }

    if (!rawText && lastError) {
      throw lastError;
    }

    let aiResult: AiPharmacistResponse;
    try {
      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
      aiResult = JSON.parse(cleaned);
    } catch {
      console.error("[Public AI Pharmacist] JSON parse failed");
      return NextResponse.json(
        {
          success: false,
          message: "Maaf, respons AI belum terbaca dengan baik. Silakan coba kirim ulang pertanyaan Anda.",
        },
        { status: 500, headers: NO_CACHE_HEADERS }
      );
    }

    // Strictly verify every recommended product against live positive DB stock
    // and strip internal productId before sending to public clients
    const byId = new Map(stockList.map((s) => [s.productId, s]));
    const byName = new Map(stockList.map((s) => [s.name.toLowerCase().trim(), s]));

    const verifiedProducts = (aiResult.recommendedProducts || [])
      .map((rec) => {
        const matched =
          (rec.productId ? byId.get(rec.productId) : undefined) ||
          (rec.name ? byName.get(rec.name.toLowerCase().trim()) : undefined);
        if (!matched || matched.totalStock <= 0) return null;
        return {
          name: matched.name,
          price: matched.sellingPrice,
          stock: matched.totalStock,
          baseUnit: matched.baseUnit,
          drugClass: matched.drugClass,
          requiresPrescription: matched.drugClass === "KERAS" || Boolean(rec.requiresPrescription),
          dosageNote: rec.dosageNote || "Ikuti petunjuk pada kemasan atau arahan apoteker.",
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return NextResponse.json(
      {
        success: true,
        data: {
          medicalNote: aiResult.medicalNote || "Berikut rekomendasi obat yang tersedia saat ini:",
          contraindications: aiResult.contraindications || "",
          disclaimer:
            aiResult.disclaimer ||
            "Informasi ini bersifat edukasi dan bukan pengganti konsultasi atau diagnosis dokter.",
          requiresPrescriptionOverall:
            Boolean(aiResult.requiresPrescriptionOverall) ||
            verifiedProducts.some((p) => p.requiresPrescription),
          recommendedProducts: verifiedProducts,
        },
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    console.error("[Public AI Pharmacist Error]", err?.message || err);
    return NextResponse.json(
      {
        success: false,
        message: "Maaf, Asisten AI sedang sibuk. Silakan coba beberapa saat lagi.",
      },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
