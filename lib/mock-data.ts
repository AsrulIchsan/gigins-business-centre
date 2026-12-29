export interface MockProductUnit {
  id: string;
  unitName: string;
  conversionFactor: number; // e.g. 1 Box = 10 Strip = 100 Tablet
  isBaseUnit: boolean;
  buyPrice: number;
  sellPrice: number;
}

export interface MockBatch {
  id: string;
  batchNumber: string;
  expiredDate: string; // ISO string
  quantity: number; // in base units
  buyPrice: number;
}

export interface MockProduct {
  id: string;
  name: string;
  genericName: string;
  category: string;
  barcode: string;
  isConsignment: boolean;
  supplierName: string;
  minStock: number;
  maxStock: number;
  baseUnit: string;
  units: MockProductUnit[];
  batches: MockBatch[];
  totalStock: number; // sum of batch quantities
  defaultMarginPct: number;
}

export const INITIAL_PRODUCTS: MockProduct[] = [];

export interface MockShift {
  id: string;
  shiftNumber: string;
  cashierName: string;
  cashierRole: string;
  openedAt: string;
  openingCash: number;
  status: "OPEN" | "CLOSED";
  salesCount: number;
  totalCashSales: number;
  totalNonCashSales: number;
  totalSales: number;
}

export const ACTIVE_SHIFT: MockShift = {
  id: "",
  shiftNumber: "-",
  cashierName: "-",
  cashierRole: "-",
  openedAt: "",
  openingCash: 0,
  status: "CLOSED",
  salesCount: 0,
  totalCashSales: 0,
  totalNonCashSales: 0,
  totalSales: 0,
};

export interface MockCustomer {
  id: string;
  name: string;
  phone: string;
  memberCode: string;
  tier: "REGULAR" | "SILVER" | "GOLD" | "PLATINUM";
  points: number;
  discountPct: number;
}

export const MOCK_CUSTOMERS: MockCustomer[] = [];

export const MOCK_DOCTORS: Array<{ id: string; name: string; sip: string; clinic: string }> = [];

export const MOCK_SUPPLIERS: Array<{ id: string; code: string; name: string; contact: string; phone: string; termDays: number; isConsignment: boolean }> = [];

export const MOCK_ONLINE_ORDERS: Array<{
  id: string;
  orderNumber: string;
  channel: string;
  customerName: string;
  phone: string;
  items: Array<{ name: string; qty: number; unit: string; price: number; subtotal: number }>;
  totalAmount: number;
  status: string;
  time: string;
}> = [];

export interface ResolvedProductUnit {
  id: string;
  unitName: string;
  conversionFactor: number;
  isBaseUnit: boolean;
  buyPrice: number;
  sellPrice: number;
}

/**
 * Mendapatkan daftar satuan yang valid untuk produk obat di POS.
 * Menyesuaikan bentuk sediaan obat:
 * - Obat non-liquid (padat: tablet, kapsul, kaplet, pil): menyediakan Tablet, Strip, dan Box
 *   dengan harga & faktor konversi berjenjang (1 Strip = 10 tablet/kapsul, 1 Box = 10 strip / 100 tablet/kapsul).
 * - Obat liquid (cair: botol, sirup, suspensi, drop, larutan): hanya menampilkan satuan yang sesuai
 *   (misal: Botol / Fls), TIDAK menampilkan opsi tablet atau strip.
 * - Obat semi-solid / bahan baku (tube, salep, krim, gram): hanya menampilkan satuan yang sesuai.
 */
export function getUnitsForProduct(
  product: MockProduct | undefined | null,
  currentUnitName?: string
): ResolvedProductUnit[] {
  if (!product) {
    const cur = currentUnitName || "Pcs";
    const curLower = cur.toLowerCase();
    const isSolid = ["tablet", "tab", "kapsul", "kaplet", "strip", "box", "dus", "pil"].some((s) => curLower.includes(s));
    if (isSolid) {
      return [
        { id: "u-tab", unitName: "Tablet", conversionFactor: 1, isBaseUnit: true, buyPrice: 500, sellPrice: 1000 },
        { id: "u-str", unitName: "Strip", conversionFactor: 10, isBaseUnit: false, buyPrice: 5000, sellPrice: 10000 },
        { id: "u-box", unitName: "Box", conversionFactor: 100, isBaseUnit: false, buyPrice: 50000, sellPrice: 95000 },
      ];
    }
    return [{ id: "u-fallback", unitName: cur, conversionFactor: 1, isBaseUnit: true, buyPrice: 0, sellPrice: 0 }];
  }

  const existingUnits = product.units || [];
  const baseUnitObj = existingUnits.find((u) => u.isBaseUnit) || existingUnits[0];
  const baseUnitName = product.baseUnit || (baseUnitObj ? baseUnitObj.unitName : "Pcs");
  const basePrice = baseUnitObj ? baseUnitObj.sellPrice : 1000;
  const baseBuyPrice = baseUnitObj ? baseUnitObj.buyPrice : 800;

  const baseLower = baseUnitName.toLowerCase();
  const nameLower = (product.name || "").toLowerCase();
  const catLower = (product.category || "").toLowerCase();

  // 1. Deteksi obat cair / liquid (Sirup, Suspensi, Drop, Larutan, Infus, Vial, Ampul, Botol, Fls)
  const isLiquid =
    baseLower.includes("botol") ||
    baseLower.includes("btl") ||
    baseLower.includes("sirup") ||
    baseLower.includes("syrup") ||
    baseLower.includes("fls") ||
    baseLower.includes("drop") ||
    baseLower.includes("susp") ||
    baseLower.includes("larutan") ||
    baseLower.includes("elixir") ||
    baseLower.includes("vial") ||
    baseLower.includes("ampul") ||
    baseLower.includes("infus") ||
    baseLower.includes("cair") ||
    baseLower.includes("ml") ||
    baseLower.includes("liter") ||
    nameLower.includes("sirup") ||
    nameLower.includes("syrup") ||
    nameLower.includes("drop") ||
    nameLower.includes("suspensi") ||
    nameLower.includes("larutan") ||
    catLower.includes("sirup") ||
    catLower.includes("cair");

  // 2. Deteksi semi-solid atau bahan racikan murni (Salep, Krim, Gel, Gram)
  const isSemiSolidOrRaw =
    baseLower.includes("gram") ||
    baseLower.includes("tube") ||
    baseLower.includes("pot") ||
    baseLower.includes("salep") ||
    baseLower.includes("krim") ||
    baseLower.includes("gel");

  // Jika liquid atau semi-solid/raw, hanya gunakan satuan yang telah terdaftar pada produk (jangan tampilkan tablet/strip)
  if (isLiquid || isSemiSolidOrRaw) {
    if (existingUnits.length > 0) {
      return existingUnits.map((u) => ({
        id: u.id,
        unitName: u.unitName,
        conversionFactor: u.conversionFactor || 1,
        isBaseUnit: !!u.isBaseUnit,
        buyPrice: u.buyPrice || 0,
        sellPrice: u.sellPrice || 0,
      }));
    }
    return [
      {
        id: `u-${product.id}`,
        unitName: baseUnitName,
        conversionFactor: 1,
        isBaseUnit: true,
        buyPrice: baseBuyPrice,
        sellPrice: basePrice,
      },
    ];
  }

  // 3. Deteksi non-liquid / obat sediaan padat (Tablet, Kapsul, Kaplet, Pil, Strip)
  const hasExplicitSingleUnit = existingUnits.some((u) => {
    const un = u.unitName.toLowerCase();
    return (
      un.includes("tablet") ||
      un === "tab" ||
      un.includes("kapsul") ||
      un === "cap" ||
      un.includes("kaplet") ||
      un.includes("pil")
    );
  });

  // 3-strip: Jika satuan dasar adalah Strip (mis. impor Aronium) tanpa definisi Tablet/Kapsul eksplisit,
  // tawarkan Strip (1x) dan Box (10x) tanpa menduplikasi Strip atau menebak jumlah tablet/strip.
  if (
    (baseLower === "strip" || baseLower === "str" || baseLower === "blister") &&
    !hasExplicitSingleUnit
  ) {
    const result: ResolvedProductUnit[] = [];
    const existingStrip =
      existingUnits.find((u) => {
        const un = u.unitName.toLowerCase();
        return un.includes("strip") || un === "str" || un.includes("blister");
      }) || baseUnitObj;

    result.push({
      id: existingStrip?.id || `u-strip-${product.id}`,
      unitName: existingStrip?.unitName || "Strip",
      conversionFactor: existingStrip?.conversionFactor || 1,
      isBaseUnit: true,
      buyPrice: existingStrip?.buyPrice || baseBuyPrice,
      sellPrice: existingStrip?.sellPrice || basePrice,
    });

    const existingBox = existingUnits.find(
      (u) => u.unitName.toLowerCase().includes("box") || u.unitName.toLowerCase().includes("dus")
    );
    if (existingBox) {
      result.push({
        id: existingBox.id,
        unitName: existingBox.unitName,
        conversionFactor: existingBox.conversionFactor || 10,
        isBaseUnit: false,
        buyPrice: existingBox.buyPrice,
        sellPrice: existingBox.sellPrice,
      });
    } else {
      const stripBuy = existingStrip?.buyPrice || baseBuyPrice;
      const stripSell = existingStrip?.sellPrice || basePrice;
      result.push({
        id: `u-box-${product.id}`,
        unitName: "Box",
        conversionFactor: 10,
        isBaseUnit: false,
        buyPrice: stripBuy * 10,
        sellPrice: stripSell * 10,
      });
    }

    for (const u of existingUnits) {
      if (!result.some((r) => r.unitName.toLowerCase() === u.unitName.toLowerCase())) {
        result.push({
          id: u.id,
          unitName: u.unitName,
          conversionFactor: u.conversionFactor || 1,
          isBaseUnit: !!u.isBaseUnit,
          buyPrice: u.buyPrice,
          sellPrice: u.sellPrice,
        });
      }
    }

    return result;
  }

  const isSolidMedicine =
    baseLower.includes("tablet") ||
    baseLower === "tab" ||
    baseLower.includes("kapsul") ||
    baseLower.includes("kaplet") ||
    baseLower.includes("pil") ||
    baseLower === "cap" ||
    hasExplicitSingleUnit;

  if (isSolidMedicine) {
    const result: ResolvedProductUnit[] = [];
    const baseLabel =
      baseLower.includes("kapsul")
        ? "Kapsul"
        : baseLower.includes("kaplet")
        ? "Kaplet"
        : baseLower.includes("pil")
        ? "Pil"
        : "Tablet";

    // 3a. Satuan Dasar (Tablet / Kapsul / Kaplet / Pil)
    const existingBase =
      existingUnits.find((u) => u.unitName.toLowerCase() === baseLabel.toLowerCase()) ||
      existingUnits.find((u) => u.isBaseUnit) ||
      existingUnits[0];

    result.push({
      id: existingBase?.id || `u-base-${product.id}`,
      unitName: existingBase?.unitName || baseLabel,
      conversionFactor: existingBase?.conversionFactor || 1,
      isBaseUnit: true,
      buyPrice: existingBase?.buyPrice || baseBuyPrice,
      sellPrice: existingBase?.sellPrice || basePrice,
    });

    // 3b. Satuan Strip
    const existingStrip = existingUnits.find(
      (u) => u.unitName.toLowerCase().includes("strip") || u.unitName.toLowerCase().includes("blister")
    );
    if (existingStrip) {
      result.push({
        id: existingStrip.id,
        unitName: existingStrip.unitName,
        conversionFactor: existingStrip.conversionFactor || 10,
        isBaseUnit: false,
        buyPrice: existingStrip.buyPrice,
        sellPrice: existingStrip.sellPrice,
      });
    } else {
      const conv = 10;
      result.push({
        id: `u-strip-${product.id}`,
        unitName: "Strip",
        conversionFactor: conv,
        isBaseUnit: false,
        buyPrice: baseBuyPrice * conv,
        sellPrice: basePrice * conv,
      });
    }

    // 3c. Satuan Box (10 Strip = 100 Tablet/Kapsul)
    const existingBox = existingUnits.find(
      (u) => u.unitName.toLowerCase().includes("box") || u.unitName.toLowerCase().includes("dus")
    );
    if (existingBox) {
      result.push({
        id: existingBox.id,
        unitName: existingBox.unitName,
        conversionFactor: existingBox.conversionFactor || 100,
        isBaseUnit: false,
        buyPrice: existingBox.buyPrice,
        sellPrice: existingBox.sellPrice,
      });
    } else {
      const stripUnit = result.find((u) => u.unitName.toLowerCase().includes("strip"));
      const stripConv = stripUnit ? stripUnit.conversionFactor : 10;
      const stripSell = stripUnit ? stripUnit.sellPrice : basePrice * 10;
      const stripBuy = stripUnit ? stripUnit.buyPrice : baseBuyPrice * 10;
      const boxConv = stripConv * 10;
      result.push({
        id: `u-box-${product.id}`,
        unitName: "Box",
        conversionFactor: boxConv,
        isBaseUnit: false,
        buyPrice: stripBuy * 10,
        sellPrice: stripSell * 10,
      });
    }

    // 3d. Masukkan satuan lain yang mungkin sudah didefinisikan secara khusus pada master obat
    for (const u of existingUnits) {
      if (!result.some((r) => r.unitName.toLowerCase() === u.unitName.toLowerCase())) {
        result.push({
          id: u.id,
          unitName: u.unitName,
          conversionFactor: u.conversionFactor || 1,
          isBaseUnit: !!u.isBaseUnit,
          buyPrice: u.buyPrice,
          sellPrice: u.sellPrice,
        });
      }
    }

    return result;
  }

  // 4. Fallback untuk kategori produk lain (misal: Alkes, Perlengkapan, Retail)
  if (existingUnits.length > 0) {
    return existingUnits.map((u) => ({
      id: u.id,
      unitName: u.unitName,
      conversionFactor: u.conversionFactor || 1,
      isBaseUnit: !!u.isBaseUnit,
      buyPrice: u.buyPrice || 0,
      sellPrice: u.sellPrice || 0,
    }));
  }

  return [
    {
      id: `u-def-${product.id}`,
      unitName: baseUnitName || "Pcs",
      conversionFactor: 1,
      isBaseUnit: true,
      buyPrice: baseBuyPrice,
      sellPrice: basePrice,
    },
  ];
}

