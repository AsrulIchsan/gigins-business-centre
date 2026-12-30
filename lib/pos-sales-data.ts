/**
 * lib/pos-sales-data.ts
 * Shared TypeScript types for POS Cashier Transactions (persisted in Neon Postgres via Prisma).
 * Filesystem JSON / /tmp caches have been removed.
 */

export interface PosSaleItem {
  productId?: string;
  name: string;
  unitName?: string;
  qty: number;
  sellPrice: number;
  costPrice?: number;
  subtotal: number;
  batchNumber?: string;
  isCompounding?: boolean;
}

export interface PosSaleRecord {
  id: string;
  saleNumber: string;
  date: string;
  saleType: "GENERAL" | "PRESCRIPTION" | "COMPOUNDING" | string;
  items: PosSaleItem[];
  customer?: {
    id?: string;
    name: string;
    phone?: string;
    tier?: string;
    memberCode?: string;
  } | null;
  doctor?: {
    id?: string;
    name: string;
    clinic?: string;
    sip?: string;
  } | null;
  prescriptionNumber?: string;
  subtotal: number;
  compoundingFee?: number;
  embalaseFee?: number;
  discountAmount?: number;
  totalAmount: number;
  totalCOGS?: number;
  paymentMethod: string;
  paymentNote?: string;
  cashGiven: number;
  roundingAmount?: number;
  change: number;
  cashier: string;
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  status: "COMPLETED" | "RETURNED" | "PARTIAL_RETURN";
  createdAt: string;
}
