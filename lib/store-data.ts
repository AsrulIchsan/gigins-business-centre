/**
 * lib/store-data.ts
 * Data Katalog, Kategori, & Tipe Pelanggan Webstore Apotik Tamansari
 */

export interface StoreProduct {
  id: string;
  name: string;
  genericName: string;
  category: string;
  categoryKey: "BEBAS" | "LAMBUNG" | "VITAMIN" | "ALERGI" | "HERBAL" | "ALKES";
  price: number;
  unit: string;
  stock: number;
  prescriptionRequired: boolean;
  indication: string;
  dosage: string;
  sideEffects?: string;
  bpom: string;
  imageUrl?: string | null;
  rating: number;
  soldCount: number;
  colorTheme: string;
}

export interface CustomerVitalRegistration {
  name: string; // Wajib
  phone: string; // Wajib
  address: string; // Wajib
  email?: string; // Opsional (tidak wajib)
  password: string; // Wajib (untuk login)
}

export interface StoreCustomer {
  id: string;
  name: string;
  phone: string;
  address: string;
  email?: string;
  memberCode: string;
  points: number;
  tier: "REGULAR" | "SILVER" | "GOLD";
  createdAt: string;
}

export interface StoreCartItem {
  product: StoreProduct;
  quantity: number;
}

export const STORE_CATEGORIES = [
  { key: "ALL", label: "Semua Produk", icon: "Boxes" },
  { key: "BEBAS", label: "Obat Bebas & Flu", icon: "Pill" },
  { key: "LAMBUNG", label: "Lambung & Maag", icon: "ShieldCheck" },
  { key: "VITAMIN", label: "Vitamin & Imunitas", icon: "Sparkles" },
  { key: "ALERGI", label: "Antihistamin & Kulit", icon: "Heart" },
  { key: "HERBAL", label: "Herbal & Madu", icon: "Leaf" },
  { key: "ALKES", label: "P3K & Alat Kesehatan", icon: "Cross" },
] as const;

export const STORE_PRODUCTS: StoreProduct[] = [];

export const INITIAL_STORE_CUSTOMERS: StoreCustomer[] = [];
