import { create } from "zustand";
import { persist } from "zustand/middleware";

export type BusinessType = "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC";
export type BusinessRole = "OWNER" | "MANAGER" | "KASIR";

export interface BusinessStats {
  todaySales: number;
  txCount: number;
  totalStockValue: number;
  stockAlerts: number;
  lowStockCount: number;
}

export interface BusinessUnit {
  id: string;
  name: string;
  slug: string;
  type: BusinessType;
  typeLabel: string;
  tagline: string;
  description: string;
  address: string;
  phone: string;
  logoUrl?: string;
  themeColor: "emerald" | "amber" | "indigo";
  role: BusinessRole;
  responsiblePerson: string;
  licenseNumber: string;
  enabledModules: string[];
  stats: BusinessStats;
}

export const BUSINESS_UNITS: BusinessUnit[] = [
  {
    id: "biz-apotik-tamansari",
    name: "Apotik Tamansari",
    slug: "apotik-tamansari",
    type: "PHARMACY",
    typeLabel: "Apotek & Farmasi",
    tagline: "Sistem Informasi Manajemen & POS Apotek Terpadu",
    description: "Unit Bisnis Farmasi, Resep Dokter, Obat Keras/Bebas, Konsinyasi & Pelaporan BPOM",
    address: "Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia.",
    phone: "083121415683",
    logoUrl: "/logo-apotek-tamansari.png",
    themeColor: "emerald",
    role: "OWNER",
    responsiblePerson: "apt. SATRIO, S.Farm (APJ)",
    licenseNumber: "SIA: 17062501117540004 | SIPA: 503/0262/SIPA/BIDANG PERIZINAN/2026 | STRA: TO000001131968847",
    enabledModules: [
      "pos",
      "pos_mobile",
      "inventory",
      "kartu_stok",
      "opname",
      "konsinyasi",
      "purchasing",
      "pbf_orders",
      "pbf_invoices",
      "retur",
      "crm",
      "whatsapp",
      "online_orders",
      "accounting",
      "reports",
      "prescription",
      "compounding",
      "bpom_expiry",
    ],
    stats: {
      todaySales: 0,
      txCount: 0,
      totalStockValue: 0,
      stockAlerts: 0,
      lowStockCount: 0,
    },
  },
  {
    id: "biz-toko-mainan-lelea",
    name: "Happy Kids",
    slug: "toko-mainan-pasar-lelea",
    type: "RETAIL_TOYS",
    typeLabel: "Retail & Grosir Mainan",
    tagline: "Pusat Mainan Anak, Edukasi, RC & Hobi Terlengkap",
    description: "Unit Bisnis Penjualan Grosir & Eceran Aneka Mainan, Barcode Scanner Cepat, & Diskon Partai",
    address: "Pasar Lelea Blok B No. 12, Lelea, Indramayu, Jawa Barat",
    phone: "0812-3456-7890",
    themeColor: "amber",
    role: "OWNER",
    responsiblePerson: "Gigin (Owner / Pengelola Toko)",
    licenseNumber: "NIB: 9120003418821 / IUMK Pasar Lelea",
    enabledModules: [
      "pos",
      "pos_mobile",
      "inventory",
      "kartu_stok",
      "opname",
      "purchasing",
      "retur",
      "crm",
      "whatsapp",
      "accounting",
      "reports",
      "barcode_scanning",
      "wholesale_pricing",
    ],
    stats: {
      todaySales: 0,
      txCount: 0,
      totalStockValue: 0,
      stockAlerts: 0,
      lowStockCount: 0,
    },
  },
  {
    id: "biz-toko-plastik",
    name: "Toko Plastik",
    slug: "toko-plastik",
    type: "RETAIL_PLASTIC",
    typeLabel: "Retail & Grosir Plastik",
    tagline: "Pusat Kantong Plastik, Kemasan & Perlengkapan Usaha",
    description: "Unit Bisnis Penjualan Grosir & Eceran Aneka Plastik, Kantong Kresek, Cup, Sedotan & Kemasan",
    address: "Alamat Toko Plastik (dapat diperbarui oleh Owner)",
    phone: "-",
    themeColor: "indigo",
    role: "OWNER",
    responsiblePerson: "Gigin (Owner / Pengelola Toko)",
    licenseNumber: "-",
    enabledModules: [
      "pos",
      "pos_mobile",
      "inventory",
      "kartu_stok",
      "opname",
      "purchasing",
      "retur",
      "crm",
      "whatsapp",
      "accounting",
      "reports",
      "barcode_scanning",
      "wholesale_pricing",
    ],
    stats: {
      todaySales: 0,
      txCount: 0,
      totalStockValue: 0,
      stockAlerts: 0,
      lowStockCount: 0,
    },
  },
];

export interface LiveBusinessSummary {
  id: string;
  slug: string;
  name?: string;
  todayRevenue: number;
  todayTransactions: number;
  totalStockValue: number;
  lowStockCount: number;
}

interface BusinessStoreState {
  platformName: string;
  activeBusiness: BusinessUnit;
  availableBusinesses: BusinessUnit[];
  statsLoaded: boolean;
  switchBusiness: (slugOrId: string) => void;
  syncLiveSummaries: (summaries: LiveBusinessSummary[]) => void;
  isModuleEnabled: (moduleKey: string) => boolean;
}

export const useBusinessStore = create<BusinessStoreState>()(
  persist(
    (set, get) => ({
      platformName: "Gigin's Business Centre",
      activeBusiness: BUSINESS_UNITS[0],
      availableBusinesses: BUSINESS_UNITS,
      statsLoaded: false,

      switchBusiness: (slugOrId: string) => {
        const list = get().availableBusinesses;
        const found = list.find(
          (b) => b.slug === slugOrId || b.id === slugOrId
        );
        if (found) {
          set({ activeBusiness: found });
        }
      },

      syncLiveSummaries: (summaries: LiveBusinessSummary[]) => {
        if (!Array.isArray(summaries) || summaries.length === 0) return;
        const bySlug = new Map(summaries.map((s) => [s.slug, s]));
        const nextBusinesses = get().availableBusinesses.map((b) => {
          const live = bySlug.get(b.slug);
          if (!live) return b;
          return {
            ...b,
            name: live.name || b.name,
            stats: {
              todaySales: Number(live.todayRevenue || 0),
              txCount: Number(live.todayTransactions || 0),
              totalStockValue: Number(live.totalStockValue || 0),
              stockAlerts: Number(live.lowStockCount || 0),
              lowStockCount: Number(live.lowStockCount || 0),
            },
          };
        });
        const currentSlug = get().activeBusiness.slug;
        const nextActive =
          nextBusinesses.find((b) => b.slug === currentSlug) || nextBusinesses[0];
        set({
          availableBusinesses: nextBusinesses,
          activeBusiness: nextActive,
          statsLoaded: true,
        });
      },

      isModuleEnabled: (moduleKey: string) => {
        const current = get().activeBusiness;
        return current.enabledModules.includes(moduleKey);
      },
    }),
    {
      name: "gigins_business_centre_session",
      version: 3,
      partialize: (state) => ({
        platformName: state.platformName,
        activeBusiness: { slug: state.activeBusiness.slug },
      }),
      merge: (persistedState: any, currentState) => {
        const slug = persistedState?.activeBusiness?.slug;
        const fresh = BUSINESS_UNITS.find((b) => b.slug === slug) || BUSINESS_UNITS[0];
        return {
          ...currentState,
          platformName: "Gigin's Business Centre",
          activeBusiness: fresh,
          availableBusinesses: BUSINESS_UNITS,
          statsLoaded: false,
        };
      },
      migrate: (persistedState: any) => {
        const slug = persistedState?.activeBusiness?.slug;
        const fresh = BUSINESS_UNITS.find((b) => b.slug === slug) || BUSINESS_UNITS[0];
        return {
          platformName: "Gigin's Business Centre",
          activeBusiness: fresh,
          availableBusinesses: BUSINESS_UNITS,
          statsLoaded: false,
        };
      },
    }
  )
);
