/**
 * lib/ai-pharmacist-server.ts
 * Shared server-only helpers for live Neon Postgres pharmacy stock lookup
 * and relevant symptom-to-product selection for Gemini AI.
 */

import { prisma } from "@/lib/prisma";
import type { PharmacyStockItem, DrugClass } from "@/lib/ai-pharmacist";

export function inferDrugClass(category: string, genericName?: string): DrugClass {
  const cat = category.toLowerCase();
  const gen = (genericName || "").toLowerCase();

  if (
    cat.includes("antibiotik") ||
    cat.includes("kardiovaskular") ||
    cat.includes("hipertensi") ||
    cat.includes("diabetes") ||
    cat.includes("psikiatri") ||
    cat.includes("narkotika") ||
    gen.includes("amoxicillin") ||
    gen.includes("amlodipine") ||
    gen.includes("metformin") ||
    gen.includes("omeprazole") ||
    gen.includes("captopril") ||
    gen.includes("diazepam") ||
    gen.includes("tramadol")
  ) {
    return "KERAS";
  }

  if (
    cat.includes("antihistamin") ||
    cat.includes("anti histamin") ||
    cat.includes("alergi") ||
    gen.includes("cetirizine") ||
    gen.includes("loratadine") ||
    gen.includes("chlorpheniramine") ||
    gen.includes("ctm") ||
    gen.includes("pseudoephedrine") ||
    gen.includes("dextromethorphan")
  ) {
    return "BEBAS_TERBATAS";
  }

  return "BEBAS";
}

export async function buildLivePharmacyStock(businessSlug: string): Promise<{
  business: { id: string; name: string; slug: string; type: string; address: string | null; phone: string | null } | null;
  items: PharmacyStockItem[];
}> {
  const business = await prisma.business.findUnique({
    where: { slug: businessSlug },
    select: { id: true, name: true, slug: true, type: true, address: true, phone: true, isActive: true },
  });

  if (!business || !business.isActive || business.type !== "PHARMACY") {
    return { business: null, items: [] };
  }

  const dbProducts = await prisma.product.findMany({
    where: { businessId: business.id, isActive: true },
    select: {
      id: true,
      name: true,
      genericName: true,
      category: { select: { name: true } },
      productUnits: {
        select: { isBaseUnit: true, sellPrice: true, conversionFactor: true, unit: { select: { name: true } } },
        orderBy: { conversionFactor: "asc" },
      },
      productBatches: {
        select: { quantity: true },
      },
    },
  });

  const items: PharmacyStockItem[] = dbProducts
    .map((p) => {
      const totalStock = p.productBatches.reduce((sum, b) => sum + Number(b.quantity), 0);
      const baseUnit = p.productUnits.find((u) => u.isBaseUnit) || p.productUnits[0];
      const catName = p.category?.name || "Umum";
      return {
        productId: p.id,
        name: p.name,
        genericName: p.genericName || "",
        category: catName,
        description: p.genericName || undefined,
        indication: undefined,
        drugClass: inferDrugClass(catName, p.genericName || undefined),
        sellingPrice: baseUnit ? Number(baseUnit.sellPrice) : 0,
        totalStock,
        baseUnit: baseUnit?.unit?.name || "Pcs",
      };
    })
    .filter((item) => item.totalStock > 0);

  return {
    business: {
      id: business.id,
      name: business.name,
      slug: business.slug,
      type: business.type,
      address: business.address,
      phone: business.phone,
    },
    items,
  };
}

const SYMPTOM_CATEGORY_HINTS: Array<{ keywords: string[]; categories: string[] }> = [
  { keywords: ["demam", "panas", "pusing", "sakit kepala", "nyeri", "pegal", "sakit gigi", "haid"], categories: ["NSAID", "OTC"] },
  { keywords: ["batuk", "pilek", "flu", "hidung", "bersin", "dahak", "tenggorokan", "radang"], categories: ["FLU DAN BATUK", "SALURAN NAFAS", "HERBAL"] },
  { keywords: ["maag", "lambung", "mual", "muntah", "diare", "mencret", "perut", "kembung", "asam lambung", "gerd", "bab"], categories: ["SALURAN CERNA", "ANTI DIARE", "ANTI EMETIK"] },
  { keywords: ["alergi", "gatal", "biduran", "ruam", "bengkak", "bentol"], categories: ["ANTI HISTAMIN", "TOPIKAL", "KORTIKOSTEROID"] },
  { keywords: ["jamur", "panu", "kadas", "kurap", "kutu air", "salep", "krim", "luka", "kulit", "jerawat"], categories: ["ANTI FUNGI", "TOPIKAL"] },
  { keywords: ["mata", "merah", "perih", "belekan", "kering"], categories: ["TETES MATA", "SALEP MATA", "MATA"] },
  { keywords: ["telinga", "kuping"], categories: ["TETES TELINGA"] },
  { keywords: ["vitamin", "lemas", "capek", "imun", "daya tahan", "nafsu makan", "stamina", "pegel", "suplemen"], categories: ["VITAMIN", "MADU", "HERBAL"] },
  { keywords: ["darah tinggi", "hipertensi", "tensi", "jantung"], categories: ["KARDIOVASKULAR"] },
  { keywords: ["kolesterol", "lipid", "asam urat", "sendi", "encok", "rematik"], categories: ["ANTI LIPID", "RHEUMATOID-GOUT", "NSAID"] },
  { keywords: ["gula", "diabetes", "kencing manis"], categories: ["ANTI DIABETIK"] },
  { keywords: ["infeksi", "antibiotik", "bakteri", "nanah", "bisul"], categories: ["ANTIBIOTIK", "TOPIKAL"] },
  { keywords: ["pusing berputar", "vertigo", "migren", "migrain"], categories: ["ANTI VERTIGO", "ANTI MIGREN", "NSAID"] },
  { keywords: ["kesemutan", "saraf", "kebas", "nyeri saraf"], categories: ["NEUROPATI", "VITAMIN"] },
  { keywords: ["sesak", "asma", "napas", "nafas"], categories: ["SALURAN NAFAS"] },
  { keywords: ["kencing", "pipis", "anyang", "isk"], categories: ["SALURAN KEMIH", "DIURETIK"] },
];

export function selectRelevantStock(
  allStock: PharmacyStockItem[],
  queryText: string,
  maxItems = 60
): PharmacyStockItem[] {
  if (allStock.length <= maxItems) return allStock;

  const lower = queryText.toLowerCase();
  const tokens = lower.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);

  const boostedCategories = new Set<string>();
  for (const hint of SYMPTOM_CATEGORY_HINTS) {
    if (hint.keywords.some((kw) => lower.includes(kw))) {
      for (const c of hint.categories) boostedCategories.add(c);
    }
  }

  const scored = allStock.map((item) => {
    const nameL = item.name.toLowerCase();
    const genL = (item.genericName || "").toLowerCase();
    const catU = item.category.toUpperCase();
    let score = 0;

    if (boostedCategories.has(catU)) score += 6;
    for (const t of tokens) {
      if (nameL.includes(t)) score += 10;
      else if (genL.includes(t)) score += 8;
      else if (catU.toLowerCase().includes(t)) score += 4;
    }
    if (score > 0 && item.totalStock > 0) score += 1;
    return { item, score };
  });

  const matched = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || b.item.totalStock - a.item.totalStock)
    .slice(0, maxItems)
    .map((s) => s.item);

  if (matched.length >= 15) return matched;

  const chosenIds = new Set(matched.map((m) => m.productId));
  const fallback = allStock
    .filter(
      (i) =>
        !chosenIds.has(i.productId) &&
        ["OTC", "NSAID", "FLU DAN BATUK", "VITAMIN", "SALURAN CERNA", "ANTI HISTAMIN", "TOPIKAL"].includes(
          i.category.toUpperCase()
        )
    )
    .sort((a, b) => b.totalStock - a.totalStock)
    .slice(0, maxItems - matched.length);

  return [...matched, ...fallback];
}

export function buildPublicSystemInstruction(
  businessName: string,
  stockList: PharmacyStockItem[]
): string {
  const stockJson = JSON.stringify(
    stockList.map((s) => ({
      productId: s.productId,
      nama: s.name,
      namaGenerik: s.genericName || "-",
      kategori: s.category,
      golongan: s.drugClass,
      harga: s.sellingPrice,
      stok: s.totalStock,
      satuan: s.baseUnit,
    })),
    null,
    2
  );

  return `Kamu adalah Asisten Apoteker AI resmi di ${businessName}.
Tugasmu adalah menjawab pertanyaan dan keluhan kesehatan pelanggan/pasien secara ramah, santai, akurat, dan informatif berdasarkan stok obat yang benar-benar tersedia di ${businessName}.

PANDUAN KOMUNIKASI (UNTUK PELANGGAN/PASIEN):
1. Sapa pelanggan dengan ramah dan hangat (misal: "Halo Kak!", "Baik Kak, untuk keluhan ini...").
2. medicalNote harus berupa penjelasan percakapan yang mudah dipahami orang awam (boleh gunakan emoji farmasi seperlunya seperti 💊, 🌿, 💧).
3. HANYA boleh merekomendasikan obat yang ada pada DAFTAR STOK ${businessName} di bawah ini (stok > 0). Jika tidak ada yang sesuai atau stok habis, sampaikan terus terang dengan ramah dan sarankan berkonsultasi langsung ke apoteker/dokter.
4. Periksa golongan obat:
   - KERAS: Wajib menggunakan resep dokter atau konsultasi apoteker penanggung jawab sebelum membeli/mengonsumsi.
   - BEBAS_TERBATAS: Cantumkan peringatan khusus (misal: dapat menyebabkan kantuk, baca aturan pakai).
   - BEBAS: Obat bebas yang dapat dibeli langsung sesuai dosis.
5. Ingatkan hal penting yang perlu diperhatikan pasien (usia anak/dewasa, riwayat alergi obat, kondisi hamil/menyusui, atau riwayat maag/penyakit kronis). Jika ada tanda bahaya (demam sangat tinggi berkepanjangan, sesak berat, nyeri dada, dehidrasi berat), segera sarankan ke dokter/IGD.
6. Pada recommendedProducts, isi dosageNote dengan aturan pakai praktis (contoh: "3x sehari 1 tablet sesudah makan").
7. Respons WAJIB berupa JSON valid persis sesuai schema di bawah (tanpa teks tambahan di luar JSON).

SCHEMA RESPONS JSON:
{
  "medicalNote": "string — penjelasan ramah & praktis untuk pasien",
  "contraindications": "string — hal yang perlu diperhatikan/dikonfirmasi sebelum minum obat",
  "recommendedProducts": [
    {
      "productId": "string — productId persis dari daftar stok",
      "name": "string — nama produk persis dari daftar stok",
      "price": number,
      "dosageNote": "string — aturan pakai & waktu konsumsi jelas",
      "requiresPrescription": boolean,
      "drugClass": "BEBAS | BEBAS_TERBATAS | KERAS",
      "stock": number,
      "baseUnit": "string"
    }
  ],
  "disclaimer": "string — edukasi singkat bahwa informasi AI bukan pengganti diagnosis dokter",
  "requiresPrescriptionOverall": boolean
}

DAFTAR STOK ${businessName.toUpperCase()} (hanya gunakan produk dari daftar ini):
${stockJson}`;
}
