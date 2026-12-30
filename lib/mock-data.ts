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
  purchaseDate?: string | null; // ISO string or null
  expiredDate: string | null; // ISO string or null when not yet set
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
  location?: string;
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
 * Mendapatkan daftar satuan produk STRICT sesuai data yang terdaftar di database.
 * Tidak menambahkan/mengarang konversi Box/Strip/Tablet jika tidak ada di database.
 */
export function getUnitsForProduct(
  product: MockProduct | undefined | null,
  currentUnitName?: string
): ResolvedProductUnit[] {
  if (!product) {
    return [
      {
        id: "u-fallback",
        unitName: currentUnitName || "Pcs",
        conversionFactor: 1,
        isBaseUnit: true,
        buyPrice: 0,
        sellPrice: 0,
      },
    ];
  }

  const existingUnits = product.units || [];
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
      unitName: product.baseUnit || currentUnitName || "Pcs",
      conversionFactor: 1,
      isBaseUnit: true,
      buyPrice: 0,
      sellPrice: 0,
    },
  ];
}

