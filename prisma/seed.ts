import {
  PrismaClient,
  UserRole,
  BusinessRole,
  BusinessType,
  CustomerTier,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { DEFAULT_COA } from "../lib/accounting";
import { DEFAULT_PERMISSIONS } from "../lib/auth";
import {
  INITIAL_PRODUCTS,
  MOCK_CUSTOMERS,
  MOCK_DOCTORS,
  MOCK_SUPPLIERS,
} from "../lib/mock-data";
import { DEFAULT_WEBSTORE_SETTINGS } from "../lib/store-settings";

const prisma = new PrismaClient();

function resolveSeedPassword(envKey: string): { password: string; generated: boolean } {
  const fromEnv = process.env[envKey]?.trim();
  if (fromEnv && fromEnv.length >= 10) {
    return { password: fromEnv, generated: false };
  }
  const generated = crypto.randomBytes(12).toString("base64url");
  return { password: generated, generated: true };
}

async function main() {
  console.log("🌱 Mulai seeding database Neon Postgres — Gigin's Business Centre...");

  const ownerPass = resolveSeedPassword("SEED_OWNER_PASSWORD");
  const staffPass = resolveSeedPassword("SEED_STAFF_PASSWORD");

  const ownerHash = await bcrypt.hash(ownerPass.password, 12);
  const staffHash = await bcrypt.hash(staffPass.password, 12);

  // 1. Unit Bisnis Multi-Tenant
  console.log("🏢 1. Inisialisasi Unit Bisnis...");
  const apotik = await prisma.business.upsert({
    where: { slug: "apotik-tamansari" },
    update: {
      name: "Apotik Tamansari",
      type: BusinessType.PHARMACY,
      isActive: true,
      address: "Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia.",
      phone: "083121415683",
      description: "Unit Bisnis Farmasi, Resep Dokter, Obat-Obatan & Layanan Apotek Terpadu",
    },
    create: {
      id: "biz-apotik-tamansari",
      name: "Apotik Tamansari",
      slug: "apotik-tamansari",
      type: BusinessType.PHARMACY,
      isActive: true,
      address: "Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia.",
      phone: "083121415683",
      description: "Unit Bisnis Farmasi, Resep Dokter, Obat-Obatan & Layanan Apotek Terpadu",
      enabledModules: [
        "pos",
        "inventory",
        "purchasing",
        "crm",
        "accounting",
        "reports",
        "prescription",
        "compounding",
        "consignment",
        "pbf",
        "bpom_expiry",
      ],
    },
  });

  const tokoMainan = await prisma.business.upsert({
    where: { slug: "toko-mainan-pasar-lelea" },
    update: {
      name: "Toko Mainan Pasar Lelea",
      type: BusinessType.RETAIL_TOYS,
      isActive: true,
      address: "Pasar Lelea Blok B No. 12, Lelea, Indramayu, Jawa Barat",
      phone: "0812-3456-7890",
      description: "Unit Bisnis Retail Grosir & Eceran Mainan Anak, Edukasi & Hobi",
    },
    create: {
      id: "biz-toko-mainan-lelea",
      name: "Toko Mainan Pasar Lelea",
      slug: "toko-mainan-pasar-lelea",
      type: BusinessType.RETAIL_TOYS,
      isActive: true,
      address: "Pasar Lelea Blok B No. 12, Lelea, Indramayu, Jawa Barat",
      phone: "0812-3456-7890",
      description: "Unit Bisnis Retail Grosir & Eceran Mainan Anak, Edukasi & Hobi",
      enabledModules: [
        "pos",
        "inventory",
        "purchasing",
        "crm",
        "accounting",
        "reports",
        "barcode_scanning",
        "wholesale_pricing",
      ],
    },
  });

  const tokoPlastik = await prisma.business.upsert({
    where: { slug: "toko-plastik" },
    update: {
      name: "Toko Plastik",
      type: BusinessType.RETAIL_PLASTIC,
      isActive: true,
      description: "Unit Bisnis Retail & Grosir Kantong Plastik, Kemasan, Cup & Perlengkapan Usaha",
    },
    create: {
      id: "biz-toko-plastik",
      name: "Toko Plastik",
      slug: "toko-plastik",
      type: BusinessType.RETAIL_PLASTIC,
      isActive: true,
      address: "Alamat Toko Plastik",
      phone: "-",
      description: "Unit Bisnis Retail & Grosir Kantong Plastik, Kemasan, Cup & Perlengkapan Usaha",
      enabledModules: [
        "pos",
        "inventory",
        "purchasing",
        "crm",
        "accounting",
        "reports",
        "barcode_scanning",
        "wholesale_pricing",
      ],
    },
  });

  // 2. Akun Resmi Pengguna (bcrypt cost 12, hanya buat password saat create agar re-seed tidak menimpa password yang sudah diganti!)
  console.log("👥 2. Inisialisasi Akun Pengguna (bcrypt cost 12)...");
  const forceReset = process.env.SEED_FORCE_RESET_PASSWORDS === "true";

  const userConfigs: Array<{
    email: string;
    name: string;
    role: UserRole;
    isActive: boolean;
    hash: string;
    accesses: Array<{ businessId: string; role: BusinessRole; permissions: string[] }>;
  }> = [
    {
      email: "admin@apotiktamansari.com",
      name: "Gigin",
      role: UserRole.OWNER,
      isActive: true,
      hash: ownerHash,
      accesses: [
        { businessId: apotik.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
        { businessId: tokoMainan.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
        { businessId: tokoPlastik.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
      ],
    },
    {
      email: "owner@gigin.com",
      name: "Gigin (Owner)",
      role: UserRole.OWNER,
      isActive: true,
      hash: ownerHash,
      accesses: [
        { businessId: apotik.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
        { businessId: tokoMainan.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
        { businessId: tokoPlastik.id, role: BusinessRole.OWNER, permissions: DEFAULT_PERMISSIONS.OWNER },
      ],
    },
    {
      email: "nurul.aulia@apotiktamansari.com",
      name: "apt. SATRIO, S.Farm",
      role: UserRole.MANAJER,
      isActive: true,
      hash: staffHash,
      accesses: [
        { businessId: apotik.id, role: BusinessRole.MANAGER, permissions: DEFAULT_PERMISSIONS.MANAGER },
      ],
    },
    {
      email: "kasir@apotiktamansari.com",
      name: "Siti Rahma, A.Md.Farm",
      role: UserRole.KASIR,
      isActive: true,
      hash: staffHash,
      accesses: [
        { businessId: apotik.id, role: BusinessRole.KASIR, permissions: ["can_stock_opname"] },
      ],
    },
    {
      email: "budi@pasarlelea.com",
      name: "Budi Santoso",
      role: UserRole.MANAJER,
      isActive: true,
      hash: staffHash,
      accesses: [
        { businessId: tokoMainan.id, role: BusinessRole.MANAGER, permissions: DEFAULT_PERMISSIONS.MANAGER },
      ],
    },
    {
      email: "ahmad@pasarlelea.com",
      name: "Ahmad Fauzi",
      role: UserRole.KASIR,
      isActive: false,
      hash: staffHash,
      accesses: [
        { businessId: tokoMainan.id, role: BusinessRole.KASIR, permissions: ["can_stock_opname"] },
      ],
    },
    {
      email: "dewi.multicabang@gigins.com",
      name: "Dewi Lestari",
      role: UserRole.KASIR,
      isActive: true,
      hash: staffHash,
      accesses: [
        { businessId: apotik.id, role: BusinessRole.KASIR, permissions: ["can_stock_opname"] },
        { businessId: tokoMainan.id, role: BusinessRole.KASIR, permissions: ["can_stock_opname"] },
      ],
    },
  ];

  for (const cfg of userConfigs) {
    const user = await prisma.user.upsert({
      where: { email: cfg.email },
      update: {
        name: cfg.name,
        role: cfg.role,
        ...(forceReset ? { hashedPassword: cfg.hash, isActive: cfg.isActive } : {}),
      },
      create: {
        email: cfg.email,
        name: cfg.name,
        role: cfg.role,
        isActive: cfg.isActive,
        hashedPassword: cfg.hash,
      },
    });

    for (const acc of cfg.accesses) {
      await prisma.userBusinessAccess.upsert({
        where: { userId_businessId: { userId: user.id, businessId: acc.businessId } },
        update: { role: acc.role, permissions: acc.permissions },
        create: {
          userId: user.id,
          businessId: acc.businessId,
          role: acc.role,
          permissions: acc.permissions,
        },
      });
    }
  }

  // 3. Chart of Accounts
  console.log("📊 3. Inisialisasi Chart of Accounts (COA)...");
  for (const acc of DEFAULT_COA) {
    await prisma.chartOfAccount.upsert({
      where: { accountCode: acc.code },
      update: {},
      create: {
        accountCode: acc.code,
        accountName: acc.name,
        accountType: acc.type,
        description: acc.desc,
        businessId: apotik.id,
      },
    });
  }

  // 4. Master Units
  console.log("📦 4. Inisialisasi Master Satuan...");
  const baseUnits = ["Tablet", "Kapsul", "Kaplet", "Pil", "Strip", "Box", "Botol", "Gram", "Ampul", "Tube", "Pot", "Pcs", "Pack", "Bal", "Roll", "Kg", "Dus"];
  for (const u of baseUnits) {
    await prisma.unit.upsert({
      where: { name: u },
      update: {},
      create: { name: u, businessId: apotik.id },
    });
  }

  // 5. Suppliers
  console.log("🚚 5. Inisialisasi Supplier PBF...");
  const supplierIdByName = new Map<string, string>();
  for (const s of MOCK_SUPPLIERS) {
    const sup = await prisma.supplier.upsert({
      where: { code: s.code },
      update: {},
      create: {
        businessId: apotik.id,
        code: s.code,
        name: s.name,
        contactPerson: s.contact,
        phone: s.phone,
        paymentTermDays: s.termDays,
        isConsignmentSupplier: s.isConsignment,
      },
    });
    supplierIdByName.set(s.name, sup.id);
  }

  // 6. Products, ProductUnits, Barcodes & Batches (idempotent!)
  console.log("💊 6. Inisialisasi Master Obat & Batch FIFO...");
  for (const prod of INITIAL_PRODUCTS) {
    let category = await prisma.productCategory.findFirst({
      where: { businessId: apotik.id, name: prod.category },
    });
    if (!category) {
      category = await prisma.productCategory.create({
        data: { businessId: apotik.id, name: prod.category },
      });
    }

    const existingProduct = await prisma.product.findFirst({
      where: { businessId: apotik.id, name: prod.name },
    });
    if (existingProduct) continue;

    const matchedSup =
      Array.from(supplierIdByName.entries()).find(([supName]) =>
        supName.toLowerCase().includes(prod.supplierName.toLowerCase().slice(0, 10))
      )?.[1] ?? null;

    const dbProd = await prisma.product.create({
      data: {
        businessId: apotik.id,
        name: prod.name,
        genericName: prod.genericName,
        categoryId: category.id,
        supplierId: matchedSup,
        isConsignment: prod.isConsignment,
        minStock: prod.minStock,
        maxStock: prod.maxStock,
        isActive: true,
      },
    });

    let baseProductUnitId = "";
    let baseUnitId = "";

    for (const u of prod.units) {
      const unit = await prisma.unit.upsert({
        where: { name: u.unitName },
        update: {},
        create: { name: u.unitName, businessId: apotik.id },
      });
      const pu = await prisma.productUnit.create({
        data: {
          productId: dbProd.id,
          unitId: unit.id,
          conversionFactor: u.conversionFactor,
          isBaseUnit: u.isBaseUnit,
          buyPrice: u.buyPrice,
          sellPrice: u.sellPrice,
        },
      });
      if (u.isBaseUnit || !baseProductUnitId) {
        baseProductUnitId = pu.id;
        baseUnitId = unit.id;
      }
    }

    if (prod.barcode && baseUnitId) {
      const bcExists = await prisma.productBarcode.findUnique({ where: { barcode: prod.barcode } });
      if (!bcExists) {
        await prisma.productBarcode.create({
          data: { productId: dbProd.id, barcode: prod.barcode, unitId: baseUnitId },
        });
      }
    }

    for (const b of prod.batches) {
      await prisma.productBatch.upsert({
        where: { productId_batchNumber: { productId: dbProd.id, batchNumber: b.batchNumber } },
        update: {},
        create: {
          businessId: apotik.id,
          productId: dbProd.id,
          productUnitId: baseProductUnitId,
          batchNumber: b.batchNumber,
          expiredDate: b.expiredDate ? new Date(b.expiredDate) : null,
          quantity: b.quantity,
          buyPrice: b.buyPrice,
        },
      });
    }
  }

  // 7. Customers & Doctors
  console.log("🧑‍⚕️ 7. Inisialisasi Member & Dokter...");
  for (const c of MOCK_CUSTOMERS) {
    await prisma.customer.upsert({
      where: { memberCode: c.memberCode },
      update: {},
      create: {
        businessId: apotik.id,
        name: c.name,
        phone: c.phone,
        memberCode: c.memberCode,
        tier: c.tier as CustomerTier,
        points: c.points,
        isActive: true,
      },
    });
  }

  for (const d of MOCK_DOCTORS) {
    await prisma.doctor.upsert({
      where: { licenseNumber: d.sip },
      update: {},
      create: {
        businessId: apotik.id,
        name: d.name,
        licenseNumber: d.sip,
        address: d.clinic,
        isActive: true,
      },
    });
  }

  // 8. Default Webstore Settings in AppSetting
  console.log("⚙️ 8. Inisialisasi Pengaturan Webstore...");
  await prisma.appSetting.upsert({
    where: { key: "webstore_settings" },
    update: {},
    create: {
      businessId: apotik.id,
      key: "webstore_settings",
      value: JSON.stringify(DEFAULT_WEBSTORE_SETTINGS),
      description: "Konfigurasi Webstore Apotik Tamansari",
    },
  });

  console.log("\n🎉 Seeding database Neon Postgres selesai!");
  if (ownerPass.generated || staffPass.generated || forceReset) {
    console.log("ℹ️  Password awal hanya dibuat/direset jika akun belum ada atau SEED_FORCE_RESET_PASSWORDS=true.");
    console.log(`   Owner (admin@apotiktamansari.com / owner@gigin.com): ${ownerPass.generated ? ownerPass.password : "(dari env SEED_OWNER_PASSWORD)"}`);
    console.log(`   Staff (nurul/kasir/budi/dewi): ${staffPass.generated ? staffPass.password : "(dari env SEED_STAFF_PASSWORD)"}`);
  }
}

main()
  .catch((e) => {
    console.error("❌ Error saat seeding:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
