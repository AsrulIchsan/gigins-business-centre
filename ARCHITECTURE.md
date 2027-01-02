# ARCHITECTURE.md — Gigin's Business Centre (Multi-Business ERP & POS)

> **Versi Dokumen:** 2.1.0  
> **Tanggal:** 2 Januari 2027  
> **Status:** Living Document — disinkronkan dengan kondisi produksi aktual (`gigins-business-centre`)

---

## Daftar Isi

1. [Project Overview](#1-project-overview)
2. [Tech Stack Detail](#2-tech-stack-detail)
3. [System Architecture](#3-system-architecture)
4. [Directory Structure](#4-directory-structure)
5. [Database Design Overview](#5-database-design-overview)
6. [Module Breakdown (30 Fitur)](#6-module-breakdown-30-fitur)
7. [FIFO & Batch Logic](#7-fifo--batch-logic)
8. [Konsinyasi Logic](#8-konsinyasi-logic)
9. [Accounting Engine](#9-accounting-engine)
10. [Multi-Payment Logic](#10-multi-payment-logic)
11. [Mobile-First Strategy](#11-mobile-first-strategy)
12. [Shift Management](#12-shift-management)
13. [Online Sales Integration](#13-online-sales-integration)
14. [WhatsApp Integration](#14-whatsapp-integration)
15. [Security & RBAC](#15-security--rbac)
16. [Performance Considerations](#16-performance-considerations)
17. [Deployment Architecture](#17-deployment-architecture)

---

## 1. Project Overview

### 1.1 Deskripsi Sistem

**Gigin's Business Centre** adalah platform ERP, POS, dan Webstore **multi-bisnis** berbasis web yang menggunakan satu codebase dan satu database **Neon Postgres** dengan isolasi data ketat per unit bisnis (`businessId` / `slug`):

| Unit Bisnis | Slug | Tipe (`BusinessType`) | Catatan Utama |
|---|---|---|---|
| **APOTEK TAMANSARI** | `apotik-tamansari` | `PHARMACY` | POS, FIFO batch/expired, PBF, Pesanan (SP PBF PDF A4), Webstore publik (`/store`), Tanya Asisten Obat AI (staf & publik) |
| **Happy Kids** | `toko-mainan-pasar-lelea` | `RETAIL_TOYS` | POS, produk `Coin` (1 Coin Rp 1.500 / Paket 4 Coin Rp 5.000), 12 varian `ICE CREAM / AICE`, Master Data tanpa kolom Expired, Stok Menipis & Terlaris riil *(sebelumnya bernama Toko Mainan Pasar Lelea)* |
| **Toko Plastik** | `toko-plastik` | `RETAIL_PLASTIC` | POS, Master Data tanpa kolom Expired, Stok, Laporan Owner |

#### Identitas Resmi APOTEK TAMANSARI

| Field | Nilai Resmi |
|---|---|
| **Nama Usaha** | `APOTEK TAMANSARI` (slug sistem: `apotik-tamansari`) |
| **No. Telp / WA** | `083121415683` (`wa.me/6283121415683`) |
| **SIA** | `17062501117540004` |
| **Apoteker Penanggung Jawab (APJ)** | `apt. SATRIO, S.Farm` |
| **Nomor SIPA** | `503/0262/SIPA/BIDANG PERIZINAN/2026` |
| **Nomor STRA** | `TO000001131968847` |
| **Hari & Jam Praktik APJ** | Senin s/d Jumat, Pukul 16.00–21.00 WIB |
| **Alamat Lengkap** | Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia. |
| **Tanda Tangan APJ (SPB)** | Disimpan privat di Neon Postgres `AppSetting` (`pbf_sp_signature:apotik-tamansari`, **tidak** disimpan di `public/` maupun Git), otomatis di-render pada PDF A4 Surat Pesanan PBF |
| **Logo Resmi** | Aset publik `/logo-apotek-tamansari.png` (`512×512`), PWA `/icon-192.png`, `/icon-512.png`, `/apple-touch-icon.png`, `/favicon.ico` (multi-size 16–64px), helper `lib/brand-logo.ts`, serta salinan JPEG kompak di Neon `AppSetting` (`pbf_sp_logo:apotik-tamansari`) untuk Kop PDF A4 SPB. Terpasang di seluruh lini: Header, Sidebar, Dashboard, Login, Hub, Access Control, Audit Logs, Webstore, Asisten Obat AI, Struk Thermal 58/80mm & Preview, Print Laporan, serta Kop PDF SPB |

### 1.2 Target Pengguna & Hierarki Peran

| Peran | Cakupan | Ringkasan Akses |
|---|---|---|
| **DEVELOPER** | Konsol lisensi (`/login-dev`, `/dev`) + lintas seluruh bisnis | Peran terisolasi di atas `OWNER` (tidak muncul di RBAC maupun audit log bisnis); mengelola aktivasi/toggle langganan, harga promo 30/365 hari, QRIS, persetujuan bukti transfer & generate token CSPRNG |
| **OWNER** | Lintas seluruh bisnis (`/hub`) | Akses penuh: kelola akun, PBF & tagihan jatuh tempo H-7, Pesanan (SP PBF), Laporan, Laba Rugi (HPP FIFO riil + Beban Operasional), Neraca Keuangan riil, Pengaturan Webstore, WA Marketing/Laporan Harian, Token & Langganan (`/hub/subscription`), dan **Paksa Refresh / Cabut Semua Sesi** |
| **MANAGER / MANAJER** | Terisolasi per bisnis yang ditugaskan | Operasional cabang, Master Data, kelola foto produk Webstore cabang; **tanpa akses** `/hub`, `/dev`, PBF, Laporan, Akuntansi, Laba Rugi, Neraca Keuangan, dan manajemen user |
| **KASIR** | Terisolasi per bisnis yang ditugaskan | Transaksi POS (edit/callback invoice & hapus riwayat transaksi), **Master Data penuh** (nama, lokasi rak, harga jual, HPP, stok & batch); **khusus Kasir Apotik** juga mendapat akses **Pesanan (SP PBF)** (`/inventory/pesanan`); **tanpa akses** `/hub`, `/dev`, PBF & Tagihan, Laporan, Akuntansi, Laba Rugi, dan Neraca Keuangan |
| **Publik (Tanpa Login)** | Kanal publik terbatas | Webstore `/store` (hanya harga ecer & stok > 0), chat AI apotek `/[businessSlug]/tanya-asisten-ai` (`PHARMACY`-only), dan download PDF A4 SP via token acak CSPRNG `/api/public/sp/[shareToken]` |

### 1.3 Design Philosophy

- **Adaptive Web Design (Single UI, Fluid Scale)**: Tidak memisahkan menu HP vs Desktop — menggunakan `font-size: clamp(15px, 0.65vw + 9.5px, 19.2px)` (menggantikan CSS `zoom`), `100dvh`, `viewport-fit=cover`, `.safe-bottom`, dan grid/tabel responsif lintas HP–tablet–desktop (~120% nyaman di monitor lebar tanpa memotong modal atau POS)
- **Single Source of Truth**: Seluruh katalog, batch, transaksi POS, beban operasional, SP PBF, konfigurasi WA, dan langganan tersimpan di **Neon Postgres** (cache legacy transaksi POS `localStorage` telah dihapus)
- **Audit-Ready & Zero Fake Data**: Mutasi stok/batch menghasilkan `StockCard` dan `ActivityLog`; tanggal expired tidak diisi otomatis dengan placeholder (`2027-12-31` sudah dihapus dan dikosongkan ke `NULL`); kolom `Expired` disembunyikan untuk unit non-apotek (`Happy Kids` & `Toko Plastik`)
- **FIFO / FEFO Strict**: Pengurangan stok selalu memprioritaskan batch dengan `expiredDate` terdekat (`NULLS LAST`)
- **Double-Entry & Real COGS Accounting**: Laba Rugi menggunakan HPP FIFO riil + `OperatingExpense` harian/bulanan pro-rata; Neraca Keuangan membaca saldo riil `ProductBatch`, `Purchase`, `Sale`, dan `OperatingExpense`
- **Riwayat Pesanan Fokus Kanal Aktif**: Kanal `KlikDokter` dan `Marketplace` telah dihapus — hanya menampilkan `Kasir POS (Offline)` dan `Webstore Apotik`
- **Safe Zero-Mismatch Deploy**: `VersionWatcher` mendeteksi deploy baru otomatis tanpa memotong transaksi POS yang sedang berjalan, ditambah `IdleAutoRefresh` 30 menit dan kontrol `global_session_epoch`

---

## 2. Tech Stack Detail

### 2.1 Core Framework

| Teknologi | Versi Aktual | Fungsi |
|---|---|---|
| **Next.js** | **14.2.35** (App Router) | Full-stack framework — routing, RSC, API routes, patched `CVE-2025-29927` |
| **TypeScript** | 5.4.x | Type safety di seluruh codebase |
| **React** | 18.3.x | UI rendering library |
| **Node.js** | 20.x+ (Vercel runtime) | Runtime environment |

*(Catatan: Upgrade mayor ke Next.js 16 / Zod 4 direkomendasikan sebagai jadwal pemeliharaan terpisah dengan uji regresi penuh.)*

### 2.2 Styling & UI

| Teknologi | Versi | Fungsi |
|---|---|---|
| **Tailwind CSS** | 3.4.x | Utility-first CSS framework |
| **Shadcn UI** | latest | Komponen UI berbasis Radix UI + Tailwind |
| **Radix UI** | latest | Headless accessible components |
| **Lucide React** | 0.400.x | Icon library |
| **Recharts** | 2.12.x | Chart & grafik untuk dashboard analitik |
| **Framer Motion** | 11.x | Animasi UI |

### 2.3 Database & ORM

| Teknologi | Versi Aktual | Fungsi |
|---|---|---|
| **Neon Postgres** | Serverless PostgreSQL (`ap-southeast-1` / `sin1` Singapore) | Primary database produksi persisten (`gigins-business-centre-db`, Store ID `store_3CrIVefGM84g4huU`, terhubung via Vercel Marketplace ke `production`, `preview`, `development`) |
| **Prisma ORM** | **5.22.0** | Type-safe database client & schema push (`DATABASE_URL` pooled + `DATABASE_URL_UNPOOLED` `directUrl`) |
| **Redis / BullMQ** | *Rencana (opsional)* | Belum diaktifkan pada deployment saat ini |

### 2.4 Authentication & Security

| Teknologi | Versi Aktual | Fungsi |
|---|---|---|
| **Custom JWT + HTTP-Only Cookie** | `jose` 6.2.17 (`HS256`) | Sesi `session_token` (`HttpOnly`, `Secure`, `SameSite=Lax`, expired 7 hari) menggunakan `NEXTAUTH_SECRET` wajib (fail-closed, tanpa fallback hardcoded) |
| **bcryptjs** | 3.0.3 (cost 12) | Password hashing untuk akun internal (`User`) dan pelanggan Webstore (`Customer.passwordHash`) |
| **zod** | **3.25.76** | Validasi skema ketat di seluruh API route |
| **Google Gemini (`@google/genai`)** | 3.6.1 | Asisten Apoteker Pintar staf (`/api/b/[businessSlug]/ai-pharmacist`) & publik (`/api/public/[businessSlug]/ai-pharmacist`), model utama **`gemini-3.5-flash-lite`** dengan fallback **`gemini-3.8-flash`** (model lama `2.5-flash`/`2.0-flash` sudah deprecated) |
| **Session Control & Auto-Update** | Internal (`lib/session-control.ts`, `lib/version-sync.ts`) | `global_session_epoch` & `force_reload_nonce` di `AppSetting`, `IdleAutoRefresh` 30 menit, dan `VersionWatcher` (polling `/api/version` tiap 60 detik + tunda reload saat POS sibuk) |

### 2.5 State Management & Data Fetching

| Teknologi | Versi | Fungsi |
|---|---|---|
| **TanStack Query** | 5.x | Server state management, caching, invalidation |
| **Zustand** | 4.5.x | Client state (cart POS, shift state, UI state) |
| **React Hook Form** | 7.x | Form management + validation |

### 2.6 PDF, Print & Barcode

| Teknologi | Versi | Fungsi |
|---|---|---|
| **React-PDF / @react-pdf/renderer** | 3.4.x | Generate PDF (faktur, laporan, struk) |
| **jsPDF** | 2.5.x | PDF generation alternatif untuk laporan sederhana |
| **ZXing JS** | 0.21.x | Barcode/QR decode dari kamera |
| **QuaggaJS** | 0.12.x | Barcode scanning alternatif |
| **JsBarcode** | 3.11.x | Generate barcode gambar untuk label obat |

### 2.7 WhatsApp & Komunikasi

| Teknologi | Versi | Fungsi |
|---|---|---|
| **Fonnte API** | v2 | Pengiriman pesan WhatsApp (struk, promo, reminder) |
| **WA Business API** | Cloud API | Alternatif enterprise WA integration |
| **Nodemailer** | 6.9.x | Pengiriman email (backup notifikasi) |

### 2.8 Utilities

| Teknologi | Versi | Fungsi |
|---|---|---|
| **date-fns** | 3.6.x | Manipulasi tanggal (expired date, shift, laporan) |
| **numeral.js** | 2.0.x | Format angka dan mata uang Rupiah |
| **xlsx / SheetJS** | 0.20.x | Export data ke Excel |
| **Papa Parse** | 5.4.x | Import/export CSV |
| **sharp** | 0.33.x | Optimasi gambar produk |

---

## 3. System Architecture

### 3.1 High-Level Architecture

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        WEB["Web Browser\n(Desktop)"]
        MOBILE["Mobile Browser\n(PWA / Android/iOS)"]
        SCANNER["Barcode Scanner\n(Camera / USB)"]
    end

    subgraph NextJS["Next.js 14.2.35 App — Vercel (gigins-business-centre)"]
        direction TB
        APPROUTER["App Router\n(RSC + Client Components)"]
        MIDDLEWARE["middleware.ts\n(Edge JWT Verify, Subdomain Isolation, Security Headers)"]
        APIROUTES["API Routes (/api/*)\n(JWT session_token + RBAC + Zod)"]
    end

    subgraph DataLayer["Data Layer — Persisten"]
        PRISMA["Prisma ORM 5.22.0\n(Pooled + Unpooled directUrl)"]
        NEON["Neon Postgres\n(ap-southeast-1 / sin1 Singapore)\ngigins-business-centre-db"]
    end

    subgraph Integrations["External Integrations"]
        GEMINI["Google Gemini API\n(Asisten Apoteker AI)"]
        WEBSTORE["Webstore Publik (/store)\nstore.apotiktamansari.com"]
        WEBHOOK["Webhook Channel Eksternal\n(x-webhook-secret)"]
    end

    WEB --> MIDDLEWARE
    MOBILE --> MIDDLEWARE
    SCANNER --> MIDDLEWARE
    WEBSTORE --> MIDDLEWARE
    MIDDLEWARE --> APPROUTER
    APPROUTER --> APIROUTES
    WEBHOOK --> APIROUTES
    APIROUTES --> PRISMA
    PRISMA --> NEON
    APIROUTES --> GEMINI
```

> **Catatan Deployment Aktual (30 Desember 2026):**  
> - Proyek Vercel aktif: **`gigins-business-centre`** (`https://gigins-business-centre.vercel.app`, region fungsi **`sin1` Singapore** via `vercel.json`).  
> - Database produksi: **Neon Postgres** (`gigins-business-centre-db`, `ap-southeast-1` Singapore), satu-satunya sumber kebenaran data operasional.  
> - Penyimpanan file JSON lokal (`data/*.json`), `lib/audit-storage.ts`, fallback `/tmp`, serta cache transaksi POS `localStorage["gigins_recent_pos_sales"]` **telah dihapus seluruhnya**.  
> - Aset PWA publik `/manifest.json` dan `/favicon.ico` dikecualikan dari redirect middleware.

### 3.2 App Router & API Endpoint Structure (Aktual)

```text
app/
├── login/ & login-dev/                 # Autentikasi staf & login terisolasi khusus DEVELOPER
├── dev/                                # Konsol Developer: toggle langganan, harga 30/365 hr, QRIS, approval bukti transfer, generate token CSPRNG
├── hub/                                # Portal Owner lintas bisnis, Audit Logs, Access Control, Token & Langganan (/hub/subscription), Paksa Refresh Semua Sesi
├── b/[businessSlug]/                   # Wrapper rute multi-bisnis (validasi akses & epoch sesi server-side)
├── [businessSlug]/tanya-asisten-ai/    # Chat AI apotek publik (PHARMACY-only, tanpa login)
├── store/                              # Webstore publik (katalog live Neon + foto biner lazy-load)
├── pos/                                # POS add-item model, navigasi keyboard ↑↓/Enter/Esc, edit callback invoice
├── master/obat/                        # MASTER DATA (DAN PBF untuk OWNER): harga Rp/HPP/margin, lokasi rak inline, batch/tgl beli/expired (non-apotek tanpa expired), sort
├── inventory/pbf/                      # PBF & tagihan + kompresi foto invoice <1MB + alert H-7 (OWNER only)
├── inventory/pesanan/                  # Pesanan / SPB PBF sederhana (semua produk default, filter opsional stok rendah, item manual, Strip→Box, PDF A4 + WA link; OWNER & Kasir Apotik)
├── inventory/kartu-stok/ & opname/     # Kartu stok & stok opname
├── crm/whatsapp/                       # WA Marketing: QR Bridge (scripts/wa-bridge/ text-only), blast bertahap aman (maks 25/batch), log WaLog, notif Owner otomatis
├── laporan/ & akuntansi/               # Laporan + tombol Kirim Laporan WA harian, Laba Rugi riil, Beban Operasional, Neraca riil (OWNER only; stok-alert terbuka)
├── settings/webstore/                  # Pengaturan Webstore + tab Foto Produk (upload/kamera <1MB + filter foto)
└── api/
    ├── auth/login, login-dev, logout, me # JWT HttpOnly cookie + GET /api/auth/logout cookie-clearing redirect
    ├── admin/users                     # OWNER only CRUD akun (DEVELOPER disembunyikan)
    ├── admin/sessions/revoke-all       # OWNER only bump global_session_epoch & force_reload_nonce
    ├── dev/subscription & payment-proofs # STRICT DEVELOPER-only (403 untuk OWNER/staff)
    ├── subscription/status, redeem, proofs, proof-image/[id] # Status, redeem atomik, upload bukti opsional (<1MB), paket 30 hr (Rp 499k) & 365 hr (Rp 4.999k)
    ├── version                         # Public no-store: build version, sessionEpoch, forceReloadNonce
    ├── hub/summary                     # OWNER summary lintas unit bisnis (DEVELOPER tidak dihitung)
    ├── products                        # Auth + isolasi bisnis; GET single SQL json_agg; POST/PUT + batch CRUD & location
    ├── pos/checkout & pos/sales        # Transaksi atomik FIFO + jurnal + callback edit + hapus riwayat + notif WA Owner non-blocking
    ├── inventory/pbf                   # OWNER only CRUD tagihan PBF + foto terkompresi + alert H-7
    ├── inventory/pesanan               # OWNER / DEVELOPER / Kasir Apotik CRUD SP PBF (disimpan di AppSetting `pbf_sp:<token>`)
    ├── public/sp/[shareToken]          # Public CSPRNG 192-bit token: stream PDF A4 real (jsPDF + jspdf-autotable) + Logo Kop (`pbf_sp_logo:<slug>`) + TTD APJ privat (`pbf_sp_signature:<slug>`)
    ├── laporan/fast-moving             # Agregasi riil SaleItem × conversionFactor + stok & rekomendasi restock (tanpa HPP/margin)
    ├── wa/config, session, customers, send, blast, logs, daily-report # Gateway jujur BRIDGE/FONNTE/MANUAL + laporan harian WA
    ├── expenses                        # OWNER only CRUD OperatingExpense (DAILY/MONTHLY)
    ├── balance-sheet                   # OWNER only Neraca riil + opening balance AppSetting
    ├── online-orders                   # Auth staf untuk proses/ubah status; tracking publik tervalidasi order+HP; notif WA Owner
    ├── audit-logs                      # OWNER/MANAGER scoped read (DEVELOPER tidak tercatat); auth POST
    ├── store/products                  # Public katalog ritel (tanpa HPP/supplier/dataUrl; hanya stok > 0)
    ├── store/product-image/[productId] # Public binary image streaming (max-age=86400)
    ├── store/product-photos            # OWNER/MANAGER cabang: list/filter/upload (<1MB)/hapus ProductImage
    ├── store/settings & store/auth     # Settings (GET publik, POST OWNER/MANAGER Apotik) & customer bcrypt auth
    ├── b/[businessSlug]/ai-pharmacist  # Auth staf + isolasi bisnis apotek (Gemini 3.5 Flash-Lite / 3.8 Flash)
    ├── public/[businessSlug]/ai-pharmacist # Publik PHARMACY-only, rate-limit 15 req/min/IP, strip productId/HPP/supplier
    └── webhooks/online-order           # Verifikasi x-webhook-secret fail-closed (timingSafeEqual)
```

### 3.3 Request Flow & Middleware

```mermaid
sequenceDiagram
    participant Client
    participant Middleware
    participant NextAuth
    participant APIRoute
    participant Prisma
    participant PostgreSQL

    Client->>Middleware: HTTP Request
    Middleware->>NextAuth: Verifikasi Session Token
    NextAuth-->>Middleware: Session Valid / Invalid
    alt Session Invalid
        Middleware-->>Client: 401 Redirect ke /login
    else Session Valid
        Middleware->>Middleware: Cek RBAC Permission
        alt Permission Denied
            Middleware-->>Client: 403 Forbidden
        else Permission OK
            Middleware->>APIRoute: Forward Request
            APIRoute->>APIRoute: Zod Schema Validation
            APIRoute->>Prisma: DB Query (transaction)
            Prisma->>PostgreSQL: SQL Query
            PostgreSQL-->>Prisma: Result
            Prisma-->>APIRoute: Typed Response
            APIRoute-->>Client: JSON Response
        end
    end
```

---

## 4. Directory Structure

```
apotik-tamansari/
├── .env.local                        # Environment variables (tidak di-commit)
├── .env.example                      # Template environment variables
├── next.config.ts                    # Next.js config (PWA, image domains)
├── tailwind.config.ts                # Tailwind config + custom theme
├── tsconfig.json                     # TypeScript config
├── prisma/
│   ├── schema.prisma                 # Definisi seluruh model database
│   ├── migrations/                   # File migrasi otomatis Prisma
│   └── seed.ts                       # Seed data awal (CoA, roles, admin)
│
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── (auth)/
│   │   │   ├── login/
│   │   │   │   ├── page.tsx
│   │   │   │   └── _components/
│   │   │   │       └── LoginForm.tsx
│   │   │   └── forgot-password/
│   │   │       └── page.tsx
│   │   │
│   │   ├── (dashboard)/
│   │   │   ├── layout.tsx            # Sidebar + TopNav layout
│   │   │   ├── page.tsx              # Dashboard overview
│   │   │   │
│   │   │   ├── master/
│   │   │   │   ├── obat/
│   │   │   │   │   ├── page.tsx      # Daftar master obat
│   │   │   │   │   ├── [id]/
│   │   │   │   │   │   └── page.tsx  # Detail/edit obat
│   │   │   │   │   └── _components/
│   │   │   │   │       ├── ObatForm.tsx
│   │   │   │   │       ├── SatuanBertingkatForm.tsx
│   │   │   │   │       └── BarcodeLabel.tsx
│   │   │   │   ├── harga/
│   │   │   │   │   ├── page.tsx      # Pengaturan margin & harga jual
│   │   │   │   │   └── _components/
│   │   │   │   │       └── HargaForm.tsx
│   │   │   │   ├── batch/
│   │   │   │   │   ├── page.tsx      # Manajemen batch & expired date
│   │   │   │   │   └── _components/
│   │   │   │   │       └── BatchTable.tsx
│   │   │   │   ├── konsinyasi/
│   │   │   │   │   ├── page.tsx
│   │   │   │   │   └── _components/
│   │   │   │   │       └── KonsinyasiForm.tsx
│   │   │   │   ├── kartu-stok/
│   │   │   │   │   ├── page.tsx
│   │   │   │   │   └── [obatId]/
│   │   │   │   │       └── page.tsx
│   │   │   │   └── opname/
│   │   │   │       ├── page.tsx      # Stok opname (desktop)
│   │   │   │       └── _components/
│   │   │   │           └── OpnameTable.tsx
│   │   │   │
│   │   │   ├── pembelian/
│   │   │   │   ├── po/
│   │   │   │   │   ├── page.tsx      # Daftar PO ke PBF
│   │   │   │   │   ├── buat/
│   │   │   │   │   │   └── page.tsx
│   │   │   │   │   └── [id]/
│   │   │   │   │       └── page.tsx
│   │   │   │   ├── faktur/
│   │   │   │   │   ├── page.tsx      # Daftar & input faktur pembelian
│   │   │   │   │   ├── baru/
│   │   │   │   │   │   └── page.tsx
│   │   │   │   │   └── [id]/
│   │   │   │   │       └── page.tsx
│   │   │   │   └── retur/
│   │   │   │       ├── page.tsx
│   │   │   │       └── [id]/
│   │   │   │           └── page.tsx
│   │   │   │
│   │   │   ├── penjualan/
│   │   │   │   ├── pos/
│   │   │   │   │   ├── page.tsx      # Kasir desktop (full POS)
│   │   │   │   │   └── _components/
│   │   │   │   │       ├── CartPanel.tsx
│   │   │   │   │       ├── ProductSearch.tsx
│   │   │   │   │       ├── ResepForm.tsx
│   │   │   │   │       ├── RacikanForm.tsx
│   │   │   │   │       └── PaymentModal.tsx
│   │   │   │   ├── transaksi/
│   │   │   │   │   ├── page.tsx      # Riwayat transaksi penjualan
│   │   │   │   │   └── [id]/
│   │   │   │   │       └── page.tsx
│   │   │   │   ├── retur/
│   │   │   │   │   ├── page.tsx
│   │   │   │   │   └── [id]/
│   │   │   │   │       └── page.tsx
│   │   │   │   └── hutang-piutang/
│   │   │   │       ├── page.tsx
│   │   │   │       └── _components/
│   │   │   │           ├── HutangPBFTable.tsx
│   │   │   │           └── PiutangPelangganTable.tsx
│   │   │   │
│   │   │   ├── crm/
│   │   │   │   ├── member/
│   │   │   │   │   ├── page.tsx
│   │   │   │   │   └── [id]/
│   │   │   │   │       └── page.tsx
│   │   │   │   ├── whatsapp/
│   │   │   │   │   ├── page.tsx      # Template & log WA
│   │   │   │   │   └── _components/
│   │   │   │   │       ├── TemplateEditor.tsx
│   │   │   │   │       └── LogTable.tsx
│   │   │   │   └── online/
│   │   │   │       ├── page.tsx      # Order online masuk
│   │   │   │       └── [id]/
│   │   │   │           └── page.tsx
│   │   │   │
│   │   │   └── laporan/
│   │   │       ├── shift/
│   │   │       │   └── page.tsx
│   │   │       ├── stok/
│   │   │       │   └── page.tsx
│   │   │       ├── analitik/
│   │   │       │   └── page.tsx
│   │   │       └── akuntansi/
│   │   │           ├── jurnal/
│   │   │           │   └── page.tsx
│   │   │           ├── buku-besar/
│   │   │           │   └── page.tsx
│   │   │           ├── laba-rugi/
│   │   │           │   └── page.tsx
│   │   │           └── neraca/
│   │   │               └── page.tsx
│   │   │
│   │   ├── (mobile)/
│   │   │   ├── layout.tsx            # Layout mobile (bottom nav)
│   │   │   ├── kasir/
│   │   │   │   ├── page.tsx          # POS mobile ringkas
│   │   │   │   └── _components/
│   │   │   │       ├── MobileCart.tsx
│   │   │   │       └── CameraScanner.tsx
│   │   │   ├── input-pembelian/
│   │   │   │   └── page.tsx
│   │   │   └── opname/
│   │   │       └── page.tsx
│   │   │
│   │   └── api/
│   │       └── v1/
│   │           ├── auth/
│   │           │   └── [...nextauth]/
│   │           │       └── route.ts
│   │           ├── master/
│   │           │   ├── obat/
│   │           │   │   ├── route.ts        # GET list, POST create
│   │           │   │   └── [id]/
│   │           │   │       └── route.ts    # GET, PUT, DELETE
│   │           │   ├── harga/
│   │           │   │   └── route.ts
│   │           │   ├── batch/
│   │           │   │   └── route.ts
│   │           │   ├── konsinyasi/
│   │           │   │   └── route.ts
│   │           │   ├── kartu-stok/
│   │           │   │   └── [obatId]/
│   │           │   │       └── route.ts
│   │           │   └── opname/
│   │           │       └── route.ts
│   │           ├── pembelian/
│   │           │   ├── po/
│   │           │   │   └── route.ts
│   │           │   ├── faktur/
│   │           │   │   └── route.ts
│   │           │   └── retur/
│   │           │       └── route.ts
│   │           ├── penjualan/
│   │           │   ├── transaksi/
│   │           │   │   └── route.ts
│   │           │   ├── retur/
│   │           │   │   └── route.ts
│   │           │   └── hutang-piutang/
│   │           │       └── route.ts
│   │           ├── crm/
│   │           │   ├── member/
│   │           │   │   └── route.ts
│   │           │   ├── whatsapp/
│   │           │   │   └── route.ts
│   │           │   └── online-order/
│   │           │       └── route.ts
│   │           ├── laporan/
│   │           │   ├── shift/
│   │           │   │   └── route.ts
│   │           │   ├── stok/
│   │           │   │   └── route.ts
│   │           │   ├── analitik/
│   │           │   │   └── route.ts
│   │           │   └── akuntansi/
│   │           │       └── route.ts
│   │           └── webhooks/
│   │               ├── vmedimart/
│   │               │   └── route.ts
│   │               └── klikdokter/
│   │                   └── route.ts
│   │
│   ├── components/
│   │   ├── ui/                       # Komponen Shadcn UI (auto-generated)
│   │   ├── layout/
│   │   │   ├── Sidebar.tsx
│   │   │   ├── TopNav.tsx
│   │   │   ├── MobileBottomNav.tsx
│   │   │   └── BreadCrumb.tsx
│   │   ├── common/
│   │   │   ├── DataTable.tsx         # Generic TanStack Table wrapper
│   │   │   ├── SearchInput.tsx
│   │   │   ├── DateRangePicker.tsx
│   │   │   ├── CurrencyInput.tsx
│   │   │   ├── PrintButton.tsx
│   │   │   └── ExportButton.tsx
│   │   └── print/
│   │       ├── StrukPenjualan.tsx
│   │       ├── FakturPembelian.tsx
│   │       └── LaporanPDF.tsx
│   │
│   ├── lib/
│   │   ├── prisma.ts                 # Prisma client singleton
│   │   ├── auth.ts                   # NextAuth config
│   │   ├── redis.ts                  # Redis client
│   │   ├── bullmq.ts                 # Queue definitions
│   │   ├── validations/              # Zod schemas per domain
│   │   │   ├── obat.schema.ts
│   │   │   ├── transaksi.schema.ts
│   │   │   └── akuntansi.schema.ts
│   │   └── utils/
│   │       ├── fifo.ts               # FIFO deduction algorithm
│   │       ├── akuntansi.ts          # Auto journal entry generator
│   │       ├── harga.ts              # Kalkulasi HPP, margin, harga jual
│   │       ├── shift.ts              # Shift open/close utilities
│   │       ├── formatter.ts          # Rupiah, tanggal, nomor formatter
│   │       └── whatsapp.ts           # WA message builder & sender
│   │
│   ├── hooks/
│   │   ├── useCart.ts                # Zustand cart store
│   │   ├── useShift.ts               # Active shift state
│   │   ├── useScanner.ts             # Barcode scanner hook
│   │   ├── useObat.ts                # TanStack Query hooks untuk obat
│   │   └── useAkuntansi.ts
│   │
│   ├── stores/
│   │   ├── cartStore.ts              # Zustand: POS cart items
│   │   ├── shiftStore.ts             # Zustand: shift aktif
│   │   └── offlineStore.ts           # Zustand + IndexedDB: offline queue
│   │
│   ├── types/
│   │   ├── index.ts                  # Re-export semua types
│   │   ├── obat.types.ts
│   │   ├── transaksi.types.ts
│   │   ├── akuntansi.types.ts
│   │   └── api.types.ts
│   │
│   ├── middleware.ts                  # Next.js middleware (auth + RBAC)
│   │
│   └── workers/                      # BullMQ worker processes
│       ├── whatsapp.worker.ts
│       ├── laporan.worker.ts
│       └── sync-online.worker.ts
│
├── public/
│   ├── manifest.json                 # PWA manifest
│   ├── sw.js                         # Service worker (offline)
│   └── icons/
│
└── docs/
    ├── ARCHITECTURE.md               # File ini
    ├── API.md                        # Dokumentasi API endpoints
    └── ERD.md                        # Entity Relationship Diagram lengkap
```

---

## 5. Database Design Overview

### 5.1 Kelompok Entity Utama

```mermaid
erDiagram
    OBAT ||--o{ SATUAN_OBAT : "punya satuan bertingkat"
    OBAT ||--o{ BATCH : "punya batch"
    OBAT ||--o{ KARTU_STOK : "punya riwayat mutasi"
    OBAT ||--o{ HARGA_LOG : "punya log perubahan harga"
    OBAT ||--o{ KONSINYASI : "bisa berstatus konsinyasi"

    BATCH ||--o{ DETAIL_PEMBELIAN : "diisi dari faktur pembelian"
    BATCH ||--o{ DETAIL_PENJUALAN : "digunakan di penjualan (FIFO)"
    BATCH ||--o{ DETAIL_RETUR_BELI : "bisa diretur ke PBF"

    PEMBELIAN ||--o{ DETAIL_PEMBELIAN : "berisi item pembelian"
    PEMBELIAN }o--|| SUPPLIER : "dari supplier/PBF"
    PEMBELIAN }o--o| PO : "realisasi dari PO"

    PENJUALAN ||--o{ DETAIL_PENJUALAN : "berisi item penjualan"
    PENJUALAN ||--o{ PEMBAYARAN : "punya satu atau lebih pembayaran"
    PENJUALAN }o--o| MEMBER : "bisa punya member"
    PENJUALAN }o--|| SHIFT : "dalam satu shift kasir"

    JURNAL ||--o{ DETAIL_JURNAL : "punya debit-kredit entries"
    JURNAL }o--|| COA : "menggunakan chart of accounts"

    USER ||--o{ SHIFT : "buka/tutup shift"
    USER }o--|| ROLE : "punya role RBAC"
```

### 5.2 Deskripsi Kelompok Entity

| Kelompok | Tabel Utama | Deskripsi |
|---|---|---|
| **Multi-Business & Auth** | `Business`, `User`, `UserBusinessAccess`, `LoginHistory`, `ActivityLog`, `AuditLog` | Isolasi tenant per `businessId`, RBAC per bisnis, audit login & aktivitas |
| **Master Produk** | `Product`, `ProductCategory`, `Unit`, `ProductUnit`, `ProductBarcode`, `Supplier` | Hierarki satuan ketat sesuai DB, kolom **`Product.location`** (lokasi rak obat/produk, nullable) |
| **Foto Produk Webstore** | `ProductImage` | Tabel 1-to-1 terpisah (`productId` PK FK cascade, `dataUrl` `<1MB`, `sizeBytes`, `updatedAt`) agar tabel `Product` tetap ringan |
| **Batch & Stok** | `ProductBatch`, `StockCard`, `StockOpname`, `StockOpnameItem` | **`purchaseDate DateTime?`**, **`expiredDate DateTime?`** (nullable, FEFO `NULLS LAST`), mutasi `StockCard` atomik |
| **Harga & Margin** | `PriceHistory` | Riwayat perubahan harga jual dari Master Data |
| **Pembelian & PBF** | `PurchaseOrder`, `Purchase`, `PurchaseItem`, `PurchaseReturn`, `PurchasePayment` | Faktur PBF, jatuh tempo H-7, foto invoice terkompresi `<1MB` |
| **Penjualan & POS** | `Sale`, `SaleItem`, `SalePayment`, `SaleReturn`, `Shift` | Transaksi atomik FIFO, HPP riil di `SaleItem.costPrice`, edit/callback invoice |
| **Online & CRM** | `OnlineOrder`, `OnlineOrderItem`, `Customer`, `MemberTier`, `Doctor`, `Promo` | Order webstore & eksternal, autentikasi customer bcrypt |
| **Akuntansi & Beban Riil** | `ChartOfAccount`, `JournalEntry`, `JournalEntryLine`, `OperatingExpense` | Jurnal ganda otomatis & beban operasional **`DAILY`/`MONTHLY`** (`GAJI`, `UTILITAS`, `PENYUSUTAN`, `SEWA`, `LAINNYA`) |
| **Konfigurasi Global** | `AppSetting` | `webstore_settings`, `balance_sheet_opening:<slug>`, `global_session_epoch`, `force_reload_nonce` |

---

## 6. Module Breakdown (30 Fitur)

### DOMAIN 1: Master Data & Stok

---

#### Fitur 1.1 — Menu Master Obat

| Atribut | Detail |
|---|---|
| **Path** | `/master/obat` |
| **Key Components** | `ObatForm`, `SatuanBertingkatForm`, `BarcodeLabel`, `KategoriSelect` |
| **DB Tables** | `Obat`, `SatuanObat`, `Kategori`, `Golongan` |
| **API Routes** | `GET/POST /api/v1/master/obat`, `GET/PUT/DELETE /api/v1/master/obat/[id]` |

**Deskripsi:** Modul ini mengelola data master seluruh obat dan produk farmasi. Setiap produk memiliki:
- **Satuan Bertingkat**: Hierarki konversi (mis. 1 Box = 10 Strip; 1 Strip = 10 Tablet). Konversi digunakan saat menerima faktur pembelian per Box tetapi menjual per Tablet.
- **Kategori & Golongan**: Obat Keras (K), Obat Bebas Terbatas (OBT), Narkotika (N), Psikotropika (P), Suplemen, dll.
- **Barcode**: Mendukung multiple barcode per produk (barcode Box, barcode Strip, barcode Tablet).

```prisma
model Obat {
  id              String       @id @default(cuid())
  kode            String       @unique
  nama            String
  namaGenerik     String?
  kategoriId      String
  golongan        Golongan     // enum: BEBAS, BEBAS_TERBATAS, KERAS, NARKOTIKA, PSIKOTROPIKA
  barcodes        String[]
  deskripsi       String?
  isKonsinyasi    Boolean      @default(false)
  isAktif         Boolean      @default(true)
  stokMinimum     Int          @default(0)
  satuan          SatuanObat[]
  batch           Batch[]
  kartuStok       KartuStok[]
  hargaLog        HargaLog[]
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt
}

model SatuanObat {
  id          String  @id @default(cuid())
  obatId      String
  nama        String  // "Box", "Strip", "Tablet"
  level       Int     // 1=Box (terbesar), 2=Strip, 3=Tablet (terkecil)
  konversi    Int     // 1 unit level ini = konversi unit level berikutnya
  barcode     String?
  hargaJual   Decimal
  obat        Obat    @relation(fields: [obatId], references: [id])
}
```

---

#### Fitur 1.2 — Pengaturan Margin & Ubah Harga Jual

| Atribut | Detail |
|---|---|
| **Path** | `/master/harga` |
| **Key Components** | `HargaForm`, `MarginCalculator`, `HargaLogTable` |
| **DB Tables** | `HargaLog`, `MarginSetting`, `SatuanObat` |
| **API Routes** | `GET/PUT /api/v1/master/harga`, `GET /api/v1/master/harga/log/[obatId]` |

**Kalkulasi Harga Jual:**

```
Harga Jual = HPP × (1 + Margin%)
HPP (per tablet) = Harga Beli Terakhir ÷ Total Unit Terkecil dalam Kemasan
```

Log perubahan menyimpan: harga lama, harga baru, margin yang digunakan, user yang mengubah, dan timestamp.

---

#### Fitur 1.3 — Pengaturan FIFO (Batch & Expired Date)

| Atribut | Detail |
|---|---|
| **Path** | `/master/batch` |
| **Key Components** | `BatchTable`, `BatchDetail`, `ExpiredAlert` |
| **DB Tables** | `Batch`, `KartuStok` |
| **API Routes** | `GET /api/v1/master/batch`, `GET /api/v1/master/batch/[obatId]` |

Lihat [Bagian 7](#7-fifo--batch-logic) untuk algoritma FIFO lengkap.

```prisma
model Batch {
  id              String   @id @default(cuid())
  obatId          String
  noBatch         String
  expiredDate     DateTime
  hargaBeli       Decimal  // harga beli per unit terkecil di batch ini
  stokMasuk       Int      // jumlah unit terkecil saat batch dibuat
  stokSisa        Int      // sisa stok unit terkecil (dikurangi tiap penjualan)
  pembelianId     String?
  obat            Obat     @relation(fields: [obatId], references: [id])
  @@unique([obatId, noBatch])
  @@index([obatId, expiredDate]) // Index untuk FIFO query
}
```

---

#### Fitur 1.4 — Sistem Konsinyasi

| Atribut | Detail |
|---|---|
| **Path** | `/master/konsinyasi` |
| **Key Components** | `KonsinyasiForm`, `KonsinyasiTable`, `TagihanKonsinyasi` |
| **DB Tables** | `Konsinyasi`, `KonsinyasiLog`, `Supplier` |
| **API Routes** | `GET/POST /api/v1/master/konsinyasi`, `POST /api/v1/master/konsinyasi/[id]/tagihan` |

Lihat [Bagian 8](#8-konsinyasi-logic) untuk logika konsinyasi lengkap.

---

#### Fitur 1.5 — Kartu Stok Otomatis

| Atribut | Detail |
|---|---|
| **Path** | `/master/kartu-stok`, `/master/kartu-stok/[obatId]` |
| **Key Components** | `KartuStokTable`, `MutasiFilter`, `SaldoChart` |
| **DB Tables** | `KartuStok` |
| **API Routes** | `GET /api/v1/master/kartu-stok/[obatId]` |

```prisma
model KartuStok {
  id            String         @id @default(cuid())
  obatId        String
  batchId       String?
  tanggal       DateTime
  jenis         JenisMutasi    // MASUK, KELUAR, RETUR_MASUK, RETUR_KELUAR, OPNAME
  referensiId   String?        // ID Pembelian / Penjualan / Opname
  referensiTipe String?        // "PEMBELIAN", "PENJUALAN", "OPNAME"
  jumlahMasuk   Int            @default(0)
  jumlahKeluar  Int            @default(0)
  saldoAkhir    Int            // dihitung otomatis
  keterangan    String?
  userId        String
  obat          Obat           @relation(fields: [obatId], references: [id])
}
```

Kartu stok ditulis otomatis melalui **Prisma Middleware** setiap kali ada operasi yang mengubah stok — tidak ada cara untuk mengubah stok tanpa mencatat kartu stok.

---

#### Fitur 1.6 — Stok Opname Mobile

| Atribut | Detail |
|---|---|
| **Path** | `/master/opname` (desktop), `/(mobile)/opname` (mobile) |
| **Key Components** | `OpnameTable`, `OpnameMobileInput`, `SelisihReport` |
| **DB Tables** | `StokOpname`, `DetailOpname`, `KartuStok` |
| **API Routes** | `POST /api/v1/master/opname`, `PUT /api/v1/master/opname/[id]/finalisasi` |

Alur:
1. Buat sesi opname baru → sistem mengambil stok sistem saat ini sebagai referensi
2. User input stok fisik per produk (mobile-friendly, barcode scan)
3. Sistem kalkulasi selisih (fisik − sistem)
4. Finalisasi opname → jurnal penyesuaian stok otomatis dibuat + KartuStok dicatat

---

### DOMAIN 2: Transaksi Pembelian & PBF

---

#### Fitur 2.1 — Belanja ke PBF Online (Purchase Order)

| Atribut | Detail |
|---|---|
| **Path** | `/pembelian/po` |
| **Key Components** | `POForm`, `POList`, `POStatus`, `POPrintable` |
| **DB Tables** | `PurchaseOrder`, `DetailPO`, `Supplier` |
| **API Routes** | `GET/POST /api/v1/pembelian/po`, `PUT /api/v1/pembelian/po/[id]/kirim` |

```prisma
model PurchaseOrder {
  id          String    @id @default(cuid())
  noPO        String    @unique // auto-generated: PO-YYYYMMDD-XXXX
  supplierId  String
  tanggal     DateTime
  status      POStatus  // DRAFT, TERKIRIM, SEBAGIAN_DITERIMA, SELESAI, BATAL
  catatan     String?
  items       DetailPO[]
  pembelian   Pembelian[]
  supplier    Supplier  @relation(fields: [supplierId], references: [id])
}
```

---

#### Fitur 2.2 — Transaksi Pembelian & Input Mobile

| Atribut | Detail |
|---|---|
| **Path** | `/pembelian/faktur` (desktop), `/(mobile)/input-pembelian` (mobile) |
| **Key Components** | `FakturForm`, `DetailFakturItem`, `BatchInputRow`, `MobileFakturInput` |
| **DB Tables** | `Pembelian`, `DetailPembelian`, `Batch`, `KartuStok`, `HutangPBF` |
| **API Routes** | `POST /api/v1/pembelian/faktur`, `GET /api/v1/pembelian/faktur/[id]` |

Saat faktur disimpan, sistem secara atomik (Prisma `$transaction`):
1. Membuat/mengupdate record `Batch` (noBatch, ED, harga beli)
2. Menambah `stokSisa` ke batch terkait
3. Mencatat `KartuStok` dengan jenis `MASUK`
4. Update `HargaLog` jika harga beli berubah
5. Membuat `HutangPBF` jika pembayaran belum lunas
6. Generate `Jurnal` akuntansi otomatis

---

#### Fitur 2.3 — Retur Pembelian

| Atribut | Detail |
|---|---|
| **Path** | `/pembelian/retur` |
| **Key Components** | `ReturPembelianForm`, `BatchSelector`, `ReturPreview` |
| **DB Tables** | `ReturPembelian`, `DetailReturPembelian`, `Batch`, `KartuStok`, `HutangPBF` |
| **API Routes** | `POST /api/v1/pembelian/retur`, `GET /api/v1/pembelian/retur/[id]` |

Saat retur pembelian:
1. Pilih faktur asal dan batch yang diretur
2. Kurangi `stokSisa` pada batch terkait
3. Catat `KartuStok` jenis `RETUR_KELUAR`
4. Kurangi/hapus `HutangPBF` atau catat `PiutangRetur` ke supplier
5. Generate jurnal koreksi akuntansi

---

### DOMAIN 3: Transaksi Penjualan & POS

---

#### Fitur 3.1 — Penjualan Umum, Resep, dan Racikan

| Atribut | Detail |
|---|---|
| **Path** | `/penjualan/pos` |
| **Key Components** | `CartPanel`, `ProductSearch`, `ResepForm`, `RacikanForm`, `PaymentModal` |
| **DB Tables** | `Penjualan`, `DetailPenjualan`, `DetailRacikan`, `Batch`, `KartuStok` |
| **API Routes** | `POST /api/v1/penjualan/transaksi` |

**Jenis Penjualan:**

| Jenis | Deskripsi |
|---|---|
| **Umum** | Penjualan OTC biasa tanpa resep |
| **Resep** | Input nomor resep dokter, nama dokter, nama pasien |
| **Racikan** | Bahan baku racikan dengan proporsi (mis. 50% Obat A + 30% Obat B + 20% Obat C), biaya jasa racik, biaya embalase |

**Racikan — Pecah Satuan:**
Racikan memungkinkan penggunaan sebagian tablet (mis. ½ tablet). Sistem menyimpan pecahan dalam format desimal dan mengurangi stok batch secara proporsional.

---

#### Fitur 3.2 — Input Transaksi Penjualan Mobile

| Atribut | Detail |
|---|---|
| **Path** | `/(mobile)/kasir` |
| **Key Components** | `MobileCart`, `CameraScanner`, `QuickProductGrid`, `SimplifiedPayment` |
| **DB Tables** | Sama dengan Fitur 3.1 |
| **API Routes** | `POST /api/v1/penjualan/transaksi` (endpoint sama) |

Fitur khusus mobile:
- **Camera Barcode Scan**: Menggunakan ZXing untuk scan barcode produk via kamera HP
- **Simplified UI**: Hanya tampilkan produk favorit dan search — tidak ada form resep/racikan kompleks
- **Offline Queue**: Transaksi disimpan ke IndexedDB jika offline, dikirim saat online kembali

---

#### Fitur 3.3 — Retur Penjualan

| Atribut | Detail |
|---|---|
| **Path** | `/penjualan/retur` |
| **Key Components** | `ReturPenjualanForm`, `TransaksiSearch`, `ReturPreview` |
| **DB Tables** | `ReturPenjualan`, `DetailReturPenjualan`, `Batch`, `KartuStok`, `Jurnal` |
| **API Routes** | `POST /api/v1/penjualan/retur` |

Saat retur penjualan:
1. Cari transaksi asal berdasarkan nomor transaksi
2. Pilih item yang diretur
3. Kembalikan stok ke batch asal (jika obat masih layak) atau catat sebagai kehilangan
4. Kembalikan uang atau catat sebagai kredit pelanggan
5. Generate jurnal koreksi (membalik entry penjualan asli)

---

#### Fitur 3.4 — Multi Payment & Hutang/Piutang

| Atribut | Detail |
|---|---|
| **Path** | `/penjualan/hutang-piutang` (dan modal dalam POS) |
| **Key Components** | `PaymentModal`, `SplitPaymentForm`, `HutangPBFTable`, `PiutangPelangganTable` |
| **DB Tables** | `Pembayaran`, `HutangPBF`, `PiutangPelanggan`, `JatuhTempo` |
| **API Routes** | `POST /api/v1/penjualan/transaksi`, `GET/POST /api/v1/penjualan/hutang-piutang` |

Lihat [Bagian 10](#10-multi-payment-logic) untuk logika lengkap.

---

### DOMAIN 4: CRM, Marketing & Integrasi Online

---

#### Fitur 4.1 — Promo Member

| Atribut | Detail |
|---|---|
| **Path** | `/crm/member` |
| **Key Components** | `MemberForm`, `TierBadge`, `PromoRuleEditor`, `MemberCard` |
| **DB Tables** | `Member`, `TierMember`, `Promo`, `PromoRule`, `HistoriPoint` |
| **API Routes** | `GET/POST /api/v1/crm/member`, `GET /api/v1/crm/member/[id]/histori` |

```prisma
model Member {
  id          String      @id @default(cuid())
  noMember    String      @unique
  nama        String
  telepon     String      @unique
  email       String?
  tierId      String
  totalPoint  Int         @default(0)
  totalBeli   Decimal     @default(0)
  tanggalGabung DateTime  @default(now())
  tier        TierMember  @relation(fields: [tierId], references: [id])
  penjualan   Penjualan[]
}

model TierMember {
  id              String    @id @default(cuid())
  nama            String    // "Regular", "Silver", "Gold", "Platinum"
  minPembelian    Decimal   // minimum total pembelian untuk naik ke tier ini
  persenDiskon    Decimal   // diskon otomatis untuk tier ini
  deskripsi       String?
}
```

---

#### Fitur 4.2 — WhatsApp Marketing

| Atribut | Detail |
|---|---|
| **Path** | `/crm/whatsapp` |
| **Key Components** | `TemplateEditor`, `TemplatePreview`, `BulkSendForm`, `WALogTable` |
| **DB Tables** | `WATemplate`, `WALog`, `WABroadcast` |
| **API Routes** | `GET/POST /api/v1/crm/whatsapp/template`, `POST /api/v1/crm/whatsapp/kirim` |

Lihat [Bagian 14](#14-whatsapp-integration) untuk logika lengkap.

---

#### Fitur 4.3 — Penjualan Online (Integrasi Kanal Eksternal)

| Atribut | Detail |
|---|---|
| **Path** | `/crm/online` |
| **Key Components** | `OnlineOrderList`, `OrderDetailPanel`, `SyncStatus`, `KanalConfig` |
| **DB Tables** | `OnlineOrder`, `KanalOnline`, `SyncLog` |
| **API Routes** | `GET /api/v1/crm/online-order`, `POST /api/v1/webhooks/vmedimart`, `POST /api/v1/webhooks/klikdokter` |

Lihat [Bagian 13](#13-online-sales-integration) untuk arsitektur integrasi lengkap.

---

### DOMAIN 5: Laporan Operasional, Analitik & Akuntansi

---

#### Fitur 5.1 — Laporan Pergantian Shift

| Atribut | Detail |
|---|---|
| **Path** | `/laporan/shift` |
| **Key Components** | `ShiftSummaryCard`, `KasByMetodeBayar`, `SelisihKasAlert` |
| **DB Tables** | `Shift`, `ShiftKas`, `Pembayaran` |
| **API Routes** | `GET /api/v1/laporan/shift/[shiftId]` |

Lihat [Bagian 12](#12-shift-management) untuk workflow shift lengkap.

---

#### Fitur 5.2 — Laporan Stok & Peringatan

| Atribut | Detail |
|---|---|
| **Path** | `/laporan/stok` |
| **Key Components** | `ExpiredTable`, `StokMinimumAlert`, `FastMovingChart` |
| **DB Tables** | `Batch`, `Obat`, `KartuStok` |
| **API Routes** | `GET /api/v1/laporan/stok/expired`, `GET /api/v1/laporan/stok/minimum`, `GET /api/v1/laporan/stok/fast-moving` |

```typescript
// Query obat expired dalam N hari ke depan
const expiredObat = await prisma.batch.findMany({
  where: {
    stokSisa: { gt: 0 },
    expiredDate: {
      lte: addDays(new Date(), hariKedepan), // H-30, H-90, H-180
    },
  },
  include: { obat: true },
  orderBy: { expiredDate: 'asc' },
});
```

---

#### Fitur 5.3 — Laporan Analitik Cerdas

| Atribut | Detail |
|---|---|
| **Path** | `/laporan/analitik` |
| **Key Components** | `ForecastChart`, `HargaKompetitorTable`, `DiskonProfitAnalysis` |
| **DB Tables** | `DetailPenjualan`, `HargaLog`, `Promo` |
| **API Routes** | `GET /api/v1/laporan/analitik/forecast`, `GET /api/v1/laporan/analitik/harga`, `GET /api/v1/laporan/analitik/diskon` |

**Smart Forecasting:**

```
Rata-rata Penjualan Harian = Total Terjual (90 hari) ÷ 90
Prediksi Stok Habis = Stok Saat Ini ÷ Rata-rata Penjualan Harian
Rekomendasi Restock = (Lead Time PBF × Rata-rata Harian) + Safety Stock
```

---

#### Fitur 5.4 — Akuntansi Otomatis

| Atribut | Detail |
|---|---|
| **Path** | `/laporan/akuntansi/jurnal`, `/laporan/akuntansi/buku-besar`, `/laporan/akuntansi/laba-rugi`, `/laporan/akuntansi/neraca` |
| **Key Components** | `JurnalTable`, `BukuBesarLedger`, `LabaRugiReport`, `NeracaReport`, `RasioKeuangan` |
| **DB Tables** | `CoA`, `Jurnal`, `DetailJurnal` |
| **API Routes** | `GET /api/v1/laporan/akuntansi/jurnal`, `GET /api/v1/laporan/akuntansi/buku-besar`, `GET /api/v1/laporan/akuntansi/laba-rugi`, `GET /api/v1/laporan/akuntansi/neraca` |

Lihat [Bagian 9](#9-accounting-engine) untuk mesin akuntansi lengkap.

---

## 7. FIFO & Batch Logic

### 7.1 Prinsip FIFO

**FIFO (First In, First Out)** berarti batch dengan **expired date paling awal** (paling cepat kedaluwarsa) harus **dikeluarkan terlebih dahulu**. Dalam farmasi, ini memastikan obat yang hampir expired terjual lebih dulu sebelum stok yang masih jauh expired date-nya.

### 7.2 Algoritma Deduction FIFO

```typescript
// lib/utils/fifo.ts

interface FIFODeductionResult {
  batchDeductions: Array<{
    batchId: string;
    noBatch: string;
    expiredDate: Date;
    jumlahDikurangi: number;
  }>;
  totalDikurangi: number;
  cukup: boolean;
}

async function deductStokFIFO(
  tx: PrismaTransactionClient,
  obatId: string,
  jumlahDibutuhkan: number, // dalam unit terkecil (tablet/pcs)
): Promise<FIFODeductionResult> {
  // 1. Ambil semua batch yang masih ada stok, diurutkan expired date ASC
  const batches = await tx.batch.findMany({
    where: {
      obatId,
      stokSisa: { gt: 0 },
      expiredDate: { gt: new Date() }, // skip expired
    },
    orderBy: { expiredDate: 'asc' }, // FIFO: expired paling dekat duluan
  });

  if (batches.length === 0) {
    return { batchDeductions: [], totalDikurangi: 0, cukup: false };
  }

  const deductions: FIFODeductionResult['batchDeductions'] = [];
  let sisaKebutuhan = jumlahDibutuhkan;

  for (const batch of batches) {
    if (sisaKebutuhan <= 0) break;

    const diambilDariBatch = Math.min(batch.stokSisa, sisaKebutuhan);
    
    // 2. Update stokSisa batch
    await tx.batch.update({
      where: { id: batch.id },
      data: { stokSisa: { decrement: diambilDariBatch } },
    });

    deductions.push({
      batchId: batch.id,
      noBatch: batch.noBatch,
      expiredDate: batch.expiredDate,
      jumlahDikurangi: diambilDariBatch,
    });

    sisaKebutuhan -= diambilDariBatch;
  }

  return {
    batchDeductions: deductions,
    totalDikurangi: jumlahDibutuhkan - sisaKebutuhan,
    cukup: sisaKebutuhan === 0,
  };
}
```

### 7.3 Integrasi dengan Penjualan

```typescript
// Dalam API route POST /api/v1/penjualan/transaksi
await prisma.$transaction(async (tx) => {
  for (const item of cartItems) {
    const jumlahUnitTerkecil = item.jumlah * item.konversiKeUnitTerkecil;

    const result = await deductStokFIFO(tx, item.obatId, jumlahUnitTerkecil);

    if (!result.cukup) {
      throw new Error(`Stok ${item.namaObat} tidak mencukupi`);
    }

    // Simpan detail penjualan per batch (traceability)
    for (const deduction of result.batchDeductions) {
      await tx.detailPenjualan.create({
        data: {
          penjualanId,
          obatId: item.obatId,
          batchId: deduction.batchId,
          noBatch: deduction.noBatch,
          expiredDate: deduction.expiredDate,
          jumlah: deduction.jumlahDikurangi,
          hargaJual: item.hargaJual,
          diskon: item.diskon,
        },
      });

      // Catat KartuStok otomatis
      await catatKartuStok(tx, {
        obatId: item.obatId,
        batchId: deduction.batchId,
        jenis: 'KELUAR',
        referensiId: penjualanId,
        referensiTipe: 'PENJUALAN',
        jumlahKeluar: deduction.jumlahDikurangi,
      });
    }
  }
});
```

### 7.4 Diagram Alur FIFO

```mermaid
flowchart TD
    A["Request Penjualan\nObat X: 25 Tablet"] --> B["Query Batch ORDER BY expiredDate ASC"]
    B --> C{"Batch 1: ED Jan 2025\nStok Sisa: 10 tablet"}
    C --> D["Ambil 10 tablet dari Batch 1\nSisa kebutuhan: 15"]
    D --> E{"Batch 2: ED Maret 2025\nStok Sisa: 20 tablet"}
    E --> F["Ambil 15 tablet dari Batch 2\nSisa kebutuhan: 0"]
    F --> G["Update stokSisa Batch 1 → 0\nUpdate stokSisa Batch 2 → 5"]
    G --> H["Buat 2 record DetailPenjualan\n(Batch 1: 10 tab, Batch 2: 15 tab)"]
    H --> I["Catat KartuStok\n2 entri KELUAR"]
    I --> J["Selesai ✓"]
```

### 7.5 Proteksi Konsistensi

- Seluruh operasi FIFO berjalan dalam **satu Prisma `$transaction`** — jika salah satu langkah gagal, semua di-rollback
- Stok minimum check dilakukan **sebelum** deduction — jika stok tidak cukup, transaksi dibatalkan dengan pesan error yang jelas
- **Optimistic Locking**: Menggunakan `@@index([obatId, expiredDate])` untuk performa query FIFO

---

## 8. Konsinyasi Logic

### 8.1 Konsep Konsinyasi

Obat konsinyasi adalah produk yang **dititipkan supplier** ke apotek. Apotek hanya membayar untuk produk yang **sudah terjual** — produk yang tidak terjual dikembalikan tanpa biaya.

### 8.2 Data Model

```prisma
model Konsinyasi {
  id              String    @id @default(cuid())
  obatId          String    @unique
  supplierId      String
  persenBagiHasil Decimal   // % yang menjadi hak apotek dari penjualan
  hargaTitip      Decimal   // harga per unit yang akan ditagih supplier
  tanggalMulai    DateTime
  tanggalSelesai  DateTime?
  status          KonsinyasiStatus // AKTIF, SELESAI, DIBATALKAN
  log             KonsinyasiLog[]
  obat            Obat      @relation(fields: [obatId], references: [id])
  supplier        Supplier  @relation(fields: [supplierId], references: [id])
}

model KonsinyasiLog {
  id            String    @id @default(cuid())
  konsinyasiId  String
  penjualanId   String?
  tanggal       DateTime
  jenis         String    // TERJUAL, RETUR_KE_SUPPLIER, TAGIHAN_DIBUAT
  jumlah        Int
  nilaiTagihan  Decimal   // = jumlah × hargaTitip
  nilaiBagiHasil Decimal  // = nilaiTagihan × (1 - persenBagiHasil/100)
  konsinyasi    Konsinyasi @relation(fields: [konsinyasiId], references: [id])
}
```

### 8.3 Alur Konsinyasi

```mermaid
flowchart TD
    A["Supplier mengirim obat titipan"] --> B["Buat record Konsinyasi\n+ tandai obat isKonsinyasi=true"]
    B --> C["Stok masuk via Penerimaan Barang Konsinyasi\n(bukan faktur biasa — tidak ada hutang PBF)"]
    C --> D{"Produk terjual\ndi kasir?"}
    D -->|Ya| E["DetailPenjualan dicatat normal\n+ trigger KonsinyasiLog jenis TERJUAL"]
    E --> F["Hitung: nilaiTagihan = jumlah × hargaTitip\nBagiHasil apotek = nilaiTagihan × persenBagiHasil%"]
    D -->|Tidak terjual| G["Akhir periode konsinyasi\nBuat Retur Konsinyasi ke Supplier"]
    F --> H["Periode tagihan (mis. bulanan)\nGenerate Tagihan Konsinyasi PDF"]
    H --> I["Bayar tagihan ke supplier\nCatat pelunasan HutangKonsinyasi"]
    G --> J["Kurangi stok\nTidak ada tagihan untuk obat diretur"]
```

### 8.4 Generasi Tagihan Konsinyasi

```typescript
// Fungsi generate tagihan konsinyasi untuk periode tertentu
async function generateTagihanKonsinyasi(
  konsinyasiId: string,
  periodeAwal: Date,
  periodeAkhir: Date
) {
  const logs = await prisma.konsinyasiLog.findMany({
    where: {
      konsinyasiId,
      jenis: 'TERJUAL',
      tanggal: { gte: periodeAwal, lte: periodeAkhir },
    },
  });

  const totalTerjual = logs.reduce((sum, l) => sum + l.jumlah, 0);
  const totalTagihan = logs.reduce((sum, l) => sum + Number(l.nilaiTagihan), 0);
  const totalBagiHasilApotek = logs.reduce((sum, l) => sum + Number(l.nilaiBagiHasil), 0);

  return {
    totalTerjual,
    totalTagihan,
    totalBagiHasilApotek,
    yangHarusDibayar: totalTagihan - totalBagiHasilApotek,
  };
}
```

---

## 9. Accounting Engine

### 9.1 Chart of Accounts (CoA) Default

| Kode | Nama Akun | Tipe | Kategori |
|---|---|---|---|
| `1-1000` | Kas | DEBIT | Aset Lancar |
| `1-1001` | Kas QRIS | DEBIT | Aset Lancar |
| `1-1002` | Kas Kartu Debit | DEBIT | Aset Lancar |
| `1-1003` | Kas Kartu Kredit | DEBIT | Aset Lancar |
| `1-1100` | Piutang Pelanggan | DEBIT | Aset Lancar |
| `1-1200` | Persediaan Obat | DEBIT | Aset Lancar |
| `1-1201` | Persediaan Konsinyasi | DEBIT | Aset Lancar |
| `2-1000` | Hutang PBF | KREDIT | Kewajiban |
| `2-1100` | Hutang Konsinyasi | KREDIT | Kewajiban |
| `4-1000` | Pendapatan Penjualan | KREDIT | Pendapatan |
| `4-1001` | Pendapatan Jasa Racik | KREDIT | Pendapatan |
| `4-1002` | Diskon Penjualan | DEBIT | Kontra Pendapatan |
| `5-1000` | HPP (Harga Pokok Penjualan) | DEBIT | Beban |
| `5-1001` | Beban Retur Pembelian | DEBIT | Beban |

### 9.2 Mapping Transaksi → Jurnal Otomatis

#### 9.2.1 Penjualan Tunai

| Debit | Kredit | Nominal |
|---|---|---|
| Kas (1-1000) | Pendapatan Penjualan (4-1000) | Total Penjualan |
| HPP (5-1000) | Persediaan Obat (1-1200) | Nilai HPP |
| Diskon Penjualan (4-1002) | Kas (1-1000) | Nominal Diskon |

#### 9.2.2 Penjualan Kredit (Piutang)

| Debit | Kredit | Nominal |
|---|---|---|
| Piutang Pelanggan (1-1100) | Pendapatan Penjualan (4-1000) | Total Penjualan |
| HPP (5-1000) | Persediaan Obat (1-1200) | Nilai HPP |

#### 9.2.3 Pembelian Obat — Hutang ke PBF

| Debit | Kredit | Nominal |
|---|---|---|
| Persediaan Obat (1-1200) | Hutang PBF (2-1000) | Total Pembelian |

#### 9.2.4 Retur Penjualan

| Debit | Kredit | Nominal |
|---|---|---|
| Pendapatan Penjualan (4-1000) | Kas (1-1000) | Nilai Retur |
| Persediaan Obat (1-1200) | HPP (5-1000) | Nilai HPP Retur |

#### 9.2.5 Stok Opname — Penyesuaian Negatif

| Debit | Kredit | Nominal |
|---|---|---|
| Beban Penyesuaian Stok (5-1002) | Persediaan Obat (1-1200) | Selisih × HPP |

### 9.3 Implementasi Journal Generator

```typescript
// lib/utils/akuntansi.ts

type JurnalEntry = {
  coaId: string;
  posisi: 'DEBIT' | 'KREDIT';
  nominal: Decimal;
  keterangan?: string;
};

async function generateJurnalPenjualan(
  tx: PrismaTransactionClient,
  penjualan: PenjualanWithRelations,
) {
  const entries: JurnalEntry[] = [];

  for (const pembayaran of penjualan.pembayaran) {
    const coaKas = getCoAByMetodeBayar(pembayaran.metode);
    entries.push({ coaId: coaKas, posisi: 'DEBIT', nominal: pembayaran.jumlah });
  }

  entries.push({
    coaId: COA_PENDAPATAN_PENJUALAN,
    posisi: 'KREDIT',
    nominal: penjualan.subtotal,
  });

  if (penjualan.totalDiskon > 0) {
    entries.push({ coaId: COA_DISKON_PENJUALAN, posisi: 'DEBIT', nominal: penjualan.totalDiskon });
    entries.push({ coaId: getCoAByMetodeBayar(penjualan.metodeBayarUtama), posisi: 'KREDIT', nominal: penjualan.totalDiskon });
  }

  // Jurnal HPP
  entries.push({ coaId: COA_HPP, posisi: 'DEBIT', nominal: penjualan.totalHPP });
  entries.push({ coaId: COA_PERSEDIAAN, posisi: 'KREDIT', nominal: penjualan.totalHPP });

  await tx.jurnal.create({
    data: {
      tanggal: penjualan.tanggal,
      keterangan: `Penjualan #${penjualan.noTransaksi}`,
      referensiId: penjualan.id,
      referensiTipe: 'PENJUALAN',
      detail: { create: entries },
    },
  });
}
```

### 9.4 Laporan Keuangan

| Laporan | Deskripsi | Periode |
|---|---|---|
| **Jurnal Umum** | Semua entri jurnal ganda berurutan | Harian / Rentang |
| **Buku Besar** | Mutasi per akun CoA + saldo berjalan | Bulanan / Rentang |
| **Laba/Rugi** | Pendapatan − HPP − Beban = Laba Bersih | Bulanan / Tahunan |
| **Neraca** | Aset = Kewajiban + Ekuitas | Snapshot tanggal tertentu |
| **Rasio Keuangan** | Gross Margin, Net Margin, Current Ratio, Inventory Turnover | Bulanan |

---

## 10. Multi-Payment Logic

### 10.1 Metode Pembayaran yang Didukung

| Metode | Kode | CoA |
|---|---|---|
| Tunai | `CASH` | `1-1000` Kas |
| Kartu Debit | `DEBIT_CARD` | `1-1002` Kas Kartu Debit |
| Kartu Kredit | `CREDIT_CARD` | `1-1003` Kas Kartu Kredit |
| QRIS | `QRIS` | `1-1001` Kas QRIS |
| Kredit Pelanggan | `CREDIT` | `1-1100` Piutang Pelanggan |

### 10.2 Split Payment

Split payment memungkinkan satu transaksi dibayar dengan **beberapa metode** sekaligus.

```typescript
// Contoh: Total Rp 150.000 dibayar:
// - Rp 100.000 Tunai
// - Rp 50.000 QRIS

const pembayaran = [
  { metode: 'CASH', jumlah: 100_000 },
  { metode: 'QRIS', jumlah: 50_000 },
];

// Validasi:
const totalBayar = pembayaran.reduce((s, p) => s + p.jumlah, 0);
if (totalBayar < totalTransaksi) {
  // Ada sisa → tanya apakah kredit (piutang) atau batalkan
}
if (totalBayar > totalTransaksi) {
  // Kembalian = totalBayar - totalTransaksi
}
```

### 10.3 Manajemen Hutang ke PBF

```mermaid
flowchart LR
    A["Faktur Pembelian Diterima"] --> B["Buat HutangPBF\nstatus: BELUM_LUNAS\njatuh_tempo: +30 hari"]
    B --> C{"Jatuh Tempo\nTercapai?"}
    C -->|Ya| D["Alert: Hutang Jatuh Tempo\nKirim notif WA ke pemilik"]
    C -->|Bayar Sebagian| E["Update HutangPBF\nsisaHutang dikurangi\nstatus: SEBAGIAN"]
    C -->|Bayar Lunas| F["Update HutangPBF status: LUNAS\nGenerate Jurnal Pelunasan"]
```

### 10.4 Manajemen Piutang Pelanggan

```prisma
model PiutangPelanggan {
  id            String    @id @default(cuid())
  penjualanId   String    @unique
  pelangganId   String?
  memberId      String?
  jumlahPiutang Decimal
  sisaPiutang   Decimal
  jatuhTempo    DateTime
  status        PiutangStatus // BELUM_LUNAS, SEBAGIAN, LUNAS
  pembayaran    PembayaranPiutang[]
}
```

---

## 11. Mobile-First Strategy

### 11.1 Modul dengan Dedicated Mobile View

| Modul | Desktop Path | Mobile Path | Perbedaan Mobile |
|---|---|---|---|
| **Kasir POS** | `/penjualan/pos` | `/(mobile)/kasir` | UI ringkas, bottom sheet cart, kamera scan |
| **Input Pembelian** | `/pembelian/faktur/baru` | `/(mobile)/input-pembelian` | Form satu per satu, barcode scan item |
| **Stok Opname** | `/master/opname` | `/(mobile)/opname` | Scan barcode untuk cari produk, input angka besar |

### 11.2 Barcode Scanning Implementation

```typescript
// hooks/useScanner.ts
import { BrowserMultiFormatReader } from '@zxing/library';

export function useScanner(onDetected: (code: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerRef = useRef<BrowserMultiFormatReader>();

  useEffect(() => {
    readerRef.current = new BrowserMultiFormatReader();
    
    readerRef.current.decodeFromVideoDevice(
      null, // null = default camera
      videoRef.current!,
      (result, error) => {
        if (result) {
          onDetected(result.getText());
          // Cooldown: 1.5 detik sebelum scan berikutnya (hindari double scan)
        }
      }
    );

    return () => {
      readerRef.current?.reset();
    };
  }, [onDetected]);

  return { videoRef };
}
```

### 11.3 PWA & Offline Support

```typescript
// next.config.ts — menggunakan next-pwa
import withPWA from 'next-pwa';

export default withPWA({
  dest: 'public',
  runtimeCaching: [
    {
      urlPattern: /^\/api\/v1\/master\/obat/,
      handler: 'StaleWhileRevalidate', // Cache daftar obat
      options: { cacheName: 'obat-cache', expiration: { maxAgeSeconds: 3600 } },
    },
  ],
});
```

**Offline Queue (IndexedDB via Zustand persist):**

```typescript
// stores/offlineStore.ts
interface OfflineTransaction {
  id: string;
  payload: CreateTransaksiDTO;
  createdAt: Date;
  retryCount: number;
}

const useOfflineStore = create(
  persist<{ queue: OfflineTransaction[]; enqueue: (t: OfflineTransaction) => void }>(
    (set) => ({
      queue: [],
      enqueue: (t) => set((s) => ({ queue: [...s.queue, t] })),
    }),
    { name: 'offline-queue', storage: createJSONStorage(() => indexedDBStorage) }
  )
);
```

### 11.4 Responsive Layout Strategy

- **Desktop (≥1024px)**: Sidebar + konten utama; tabel penuh dengan semua kolom
- **Tablet (768–1023px)**: Sidebar tersembunyi (drawer), tabel kolom dikurangi
- **Mobile (<768px)**: Bottom navigation; POS menggunakan layout vertikal — search di atas, cart di bawah sebagai bottom sheet

---

## 12. Shift Management

### 12.1 Workflow Shift

```mermaid
stateDiagram-v2
    [*] --> BUKA_SHIFT: Kasir login & mulai shift
    BUKA_SHIFT --> SHIFT_AKTIF: Input Kas Awal
    SHIFT_AKTIF --> SHIFT_AKTIF: Transaksi berlangsung
    SHIFT_AKTIF --> TUTUP_SHIFT: Kasir minta tutup shift
    TUTUP_SHIFT --> REKONSILIASI: Input Kas Akhir Fisik
    REKONSILIASI --> SHIFT_SELESAI: Selisih dihitung & disetujui
    REKONSILIASI --> REKONSILIASI: Ada selisih → perlu approval
    SHIFT_SELESAI --> [*]
```

### 12.2 Data Model Shift

```prisma
model Shift {
  id            String      @id @default(cuid())
  userId        String      // kasir yang membuka shift
  kasirNama     String
  waktuBuka     DateTime    @default(now())
  waktuTutup    DateTime?
  kasAwal       Decimal     // uang di laci saat buka shift
  kasAkhirFisik Decimal?    // uang fisik saat tutup shift (input manual)
  kasAkhirSistem Decimal?   // kalkulasi otomatis dari transaksi
  selisih       Decimal?    // kasAkhirFisik - kasAkhirSistem
  status        ShiftStatus // AKTIF, SELESAI, TERKUNCI
  catatan       String?
  penjualan     Penjualan[]
  user          User        @relation(fields: [userId], references: [id])
}
```

### 12.3 Rekonsiliasi Kas

```typescript
// Kalkulasi kasAkhirSistem saat tutup shift
async function hitungKasAkhirSistem(shiftId: string) {
  const penjualan = await prisma.penjualan.findMany({
    where: { shiftId },
    include: { pembayaran: true },
  });

  const totalPerMetode = penjualan.reduce((acc, p) => {
    p.pembayaran.forEach((bay) => {
      acc[bay.metode] = (acc[bay.metode] || 0) + Number(bay.jumlah);
    });
    return acc;
  }, {} as Record<string, number>);

  const kasAkhirSistem =
    shift.kasAwal +
    (totalPerMetode['CASH'] || 0) -
    totalReturTunai;

  return { totalPerMetode, kasAkhirSistem };
}
```

### 12.4 Laporan Shift

Laporan shift mencakup:
- Kas awal
- Total transaksi per metode bayar (Tunai, Kartu, QRIS)
- Total retur
- Kas akhir sistem (otomatis)
- Kas akhir fisik (input kasir)
- **Selisih** (perbedaan antara fisik dan sistem)
- Daftar semua transaksi dalam shift

---

## 13. Online Sales Integration

### 13.1 Arsitektur Integrasi

```mermaid
flowchart TD
    subgraph Eksternal["Platform Eksternal"]
        VM["Katalog Online Internal\nWebhook"]
        KD["KlikDokter\nWebhook"]
        WS["Webstore\nApotik Tamansari\n(Next.js storefront)"]
    end

    subgraph Sistem["Apotik Tamansari Core"]
        WH_VM["POST /api/v1/webhooks/webstore-internal"]
        WH_KD["POST /api/v1/webhooks/klikdokter"]
        WH_WS["Internal API Call"]
        
        PARSER["Order Parser\n(Normalisasi format berbeda)"]
        VALIDATOR["Stok Validator\n(Cek ketersediaan)"]
        QUEUE["BullMQ Queue\n(Async Processing)"]
        ORDER_PROC["Order Processor\n(Buat transaksi)"]
        
        WH_VM --> PARSER
        WH_KD --> PARSER
        WH_WS --> PARSER
        PARSER --> VALIDATOR
        VALIDATOR --> QUEUE
        QUEUE --> ORDER_PROC
        ORDER_PROC --> NOTIF["Notifikasi WA\nke Apoteker"]
    end

    VM --> WH_VM
    KD --> WH_KD
    WS --> WH_WS
```

### 13.2 Webhook Handler

```typescript
// app/api/v1/webhooks/webstore-internal/route.ts
export async function POST(request: Request) {
  // 1. Verifikasi signature HMAC dari Webstore Internal
  const signature = request.headers.get('x-webstore-signature');
  const isValid = verifyWebhookSignature(await request.text(), signature!);
  if (!isValid) return new Response('Unauthorized', { status: 401 });

  const rawOrder = await request.json();

  // 2. Normalisasi order ke format internal
  const normalizedOrder = normalizeInternalOrder(rawOrder);

  // 3. Simpan sebagai OnlineOrder dengan status PENDING
  const onlineOrder = await prisma.onlineOrder.create({
    data: {
      kanal: 'WEBSTORE_INTERNAL',
      externalId: rawOrder.order_id,
      payload: rawOrder,
      status: 'PENDING',
      normalizedData: normalizedOrder,
    },
  });

  // 4. Push ke queue untuk diproses async
  await onlineOrderQueue.add('process-order', { onlineOrderId: onlineOrder.id });

  return Response.json({ received: true, id: onlineOrder.id });
}
```

### 13.3 Status Order Online

| Status | Deskripsi |
|---|---|
| `PENDING` | Order masuk, belum diproses |
| `DIVERIFIKASI` | Stok tersedia, apoteker menyetujui |
| `DIPROSES` | Obat sedang disiapkan / racikan |
| `SIAP_KIRIM` | Obat siap — menunggu kurir |
| `SELESAI` | Transaksi selesai, stok sudah dipotong |
| `DIBATALKAN` | Order dibatalkan (stok habis / pelanggan batal) |

---

## 14. WhatsApp Integration

### 14.1 Arsitektur WA

```mermaid
flowchart LR
    TRIGGER["Event Trigger\n(Penjualan, Promo, Reminder)"]
    BUILDER["Message Builder\n(Template + Data)"]
    QUEUE["BullMQ WA Queue"]
    WORKER["WA Worker"]
    FONNTE["Fonnte API\n(WhatsApp Gateway)"]
    LOG["WALog\n(Database)"]

    TRIGGER --> BUILDER
    BUILDER --> QUEUE
    QUEUE --> WORKER
    WORKER --> FONNTE
    FONNTE --> LOG
    FONNTE --> PELANGGAN["Pelanggan\n(WhatsApp)"]
```

### 14.2 Template Sistem

```typescript
// Tipe-tipe template WA
type WATemplateType =
  | 'STRUK_DIGITAL'        // Struk setelah transaksi
  | 'PROMO_MEMBER'         // Broadcast promo ke member
  | 'REMINDER_TEBUS'       // Reminder tebus resep
  | 'HUTANG_JATUH_TEMPO'   // Notif hutang PBF hampir jatuh tempo
  | 'STOK_MINIMUM'         // Notif stok di bawah minimum
  | 'EXPIRED_ALERT';       // Notif obat akan expired

// Contoh template struk digital dengan variable substitution
const templateStrukDigital = `
Halo {{nama_pelanggan}} 👋

Terima kasih telah berbelanja di *Apotik Tamansari* 🏥

📋 *Struk Digital*
No. Transaksi: {{no_transaksi}}
Tanggal: {{tanggal}}

{{daftar_item}}

─────────────────
Subtotal: Rp {{subtotal}}
Diskon: Rp {{diskon}}
*Total: Rp {{total}}*
─────────────────
Pembayaran: {{metode_bayar}}

Semoga lekas sembuh & sehat selalu! 🌿
`;
```

### 14.3 WA Worker Implementation

```typescript
// workers/whatsapp.worker.ts
export const waWorker = new Worker('wa-queue', async (job) => {
  const { templateType, targetPhone, variables } = job.data;

  const template = await prisma.wATemplate.findFirst({
    where: { tipe: templateType, isAktif: true },
  });

  const message = substituteVariables(template!.isi, variables);

  try {
    const response = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: process.env.FONNTE_TOKEN!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ target: targetPhone, message }),
    });

    const result = await response.json();

    await prisma.wALog.create({
      data: {
        targetPhone,
        templateType,
        status: result.status ? 'TERKIRIM' : 'GAGAL',
        response: result,
      },
    });
  } catch (error) {
    await prisma.wALog.create({
      data: { targetPhone, templateType, status: 'GAGAL', errorMessage: String(error) },
    });
    throw error; // BullMQ akan retry otomatis
  }
}, { connection: redisConnection, concurrency: 5 });
```

---

## 15. Security & RBAC

### 15.1 Role Definitions

| Role | Deskripsi |
|---|---|
| `ADMIN` | Pemilik apotek — akses penuh ke semua modul |
| `APOTEKER` | Verifikasi resep, approval retur, akses laporan |
| `TTK` | Teknisi Teknis Kefarmasian / Kasir — POS, pembelian, opname |
| `MANAJER` | Laporan, analitik, dashboard — read-only untuk operasional |

### 15.2 Permission Matrix (Aktual — Desember 2026)

| Modul / Endpoint | OWNER | MANAGER | KASIR | Publik |
|---|---|---|---|---|
| Portal `/hub`, `/api/hub/summary` | ✅ | ❌ (`307`) | ❌ (`307`) | ❌ (`307`) |
| Kelola Akun (`/api/admin/users`) | ✅ | ❌ (`403`) | ❌ (`403`) | ❌ (`401`) |
| Paksa Refresh Semua Sesi (`/api/admin/sessions/revoke-all`) | ✅ | ❌ (`403`) | ❌ (`403`) | ❌ (`401`) |
| PBF & Pembelian (`/inventory/pbf`, `/pembelian/*`, `/api/inventory/pbf`) | ✅ | ❌ (`307`/`403`) | ❌ (`307`/`403`) | ❌ (`307`/`401`) |
| Laporan, Laba Rugi, Neraca Keuangan, Akuntansi (`/laporan`, `/akuntansi/*`, `/api/expenses`, `/api/balance-sheet`) | ✅ | ❌ (`307`/`403`) | ❌ (`307`/`403`) | ❌ (`307`/`401`) |
| Stok Alert operasional (`/laporan/stok-alert`) | ✅ | ✅ | ✅ | ❌ (`307`) |
| Master Data — Lihat & Edit (nama, lokasi rak, harga jual, HPP, stok, batch) | ✅ | ✅ (cabang) | ✅ (cabang) | ❌ (`401`) |
| POS Kasir, Edit Callback Invoice, Hapus Riwayat Transaksi | ✅ | ✅ (cabang) | ✅ (cabang) | ❌ (`401`) |
| Nilai HPP / COGS di `/api/pos/sales` | ✅ | ❌ (dimasking) | ❌ (dimasking) | ❌ (`401`) |
| Pengaturan Webstore (`/api/store/settings` POST) & Foto Produk (`/api/store/product-photos`) | ✅ | ✅ (cabang) | ❌ (`403`) | ❌ (`401`) |
| Katalog Webstore (`/store`, `/api/store/products`, `/api/store/product-image/[id]`) | ✅ | ✅ | ✅ | ✅ (ritel only) |
| AI Pharmacist Staf (`/api/b/[slug]/ai-pharmacist`) & Menu Header | ✅ | ✅ (apotek) | ✅ (apotek) | ❌ (`401`) |
| AI Pharmacist Publik (`/[slug]/tanya-asisten-ai`, `/api/public/[slug]/ai-pharmacist`) | ✅ | ✅ | ✅ | ✅ (`PHARMACY`-only, stok > 0) |

### 15.3 Implementasi RBAC di Middleware

```typescript
// src/middleware.ts
import { getToken } from 'next-auth/jwt';
import { ROUTE_PERMISSIONS } from './lib/rbac';

export async function middleware(request: NextRequest) {
  const token = await getToken({ req: request });

  // Redirect ke login jika belum auth
  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const userRole = token.role as string;
  const path = request.nextUrl.pathname;

  // Cek permission berdasarkan route
  const requiredPermission = ROUTE_PERMISSIONS[path];
  if (requiredPermission && !hasPermission(userRole, requiredPermission)) {
    return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/(dashboard)/:path*', '/api/v1/:path*'],
};
```

### 15.4 Security Measures & Status Hardening (Aktual — 30 Desember 2026)

| Measure | Implementasi Aktual |
|---|---|
| **HTTPS & Security Headers** | Enforced di Vercel + `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()` |
| **Fail-Closed JWT Secret** | `NEXTAUTH_SECRET` wajib (min. 16 karakter) diset sebagai `sensitive` di Vercel; tanpa hardcoded fallback di `lib/auth.ts`, `middleware.ts`, maupun route AI Pharmacist |
| **Verifikasi Sesi & Global Epoch** | Cookie `HttpOnly` `session_token` (`HS256`, 7 hari) diverifikasi via `getSessionFromRequest(request)`. Setiap token membawa `sessionEpoch`; jika `< global_session_epoch` di `AppSetting`, sesi otomatis ditolak (`401`). Layout Node (`/hub`, `/b/[slug]`) mengarahkan sesi dicabut ke `GET /api/auth/logout` untuk membersihkan cookie, dan `middleware.ts` membandingkan epoch via `/api/version` di `/login` guna mencegah `ERR_TOO_MANY_REDIRECTS` |
| **Auto-Refresh & Deploy Sync** | `IdleAutoRefresh` me-reload sesi idle 30 menit (sinkron antar tab via `gbc_last_activity_ts`). `VersionWatcher` memantau `/api/version` tiap 60 detik, menunggu transaksi POS selesai (`cart.length > 0 \|\| isProcessing \|\| isReceiptOpen \|\| editingSale`), serta menangani `ChunkLoadError` 1x (cooldown 30 detik) |
| **Zero Plaintext Passwords** | Hash bcrypt cost 12 di Neon Postgres (`User` & `Customer.passwordHash`). `DAFTAR_AKUN.md` masuk `.gitignore` dan tidak pernah di-commit |
| **Isolasi Data Publik & Anti-Leak** | `/api/store/products`, `/api/store/product-image/[productId]`, dan `/api/public/[businessSlug]/ai-pharmacist` tidak pernah mengembalikan `buyPrice`, HPP, margin, supplier, atau `dataUrl` inline. Endpoint AI publik hanya melayani `BusinessType.PHARMACY`, hanya stok `> 0`, stripping `productId`, dan rate-limit `15 req/min/IP` |
| **Upload Media Tervalidasi** | Kompresi browser `< 1 MB` (`lib/image-compress.ts`) untuk foto invoice PBF & foto produk Webstore. Server (`POST /api/store/product-photos`) memvalidasi ulang MIME (`jpeg/jpg/png/webp`), base64 regex, dan batas biner `< 1 MB` |
| **Batch CRUD & Audit Trail Aman** | `PUT /api/products` mencocokkan batch berdasarkan `id`, menangani pertukaran nomor batch tanpa bentrok unique constraint, menolak duplikat (`400`), menghapus permanen batch tanpa referensi, dan melakukan **soft-zero** pada batch yang sudah dirujuk faktur/transaksi agar histori audit tetap utuh (`StockCard` + `ActivityLog`) |
| **Input Validation & SQL Injection** | Zod (`3.25.76`) di seluruh API route + query Prisma berparameter (tidak ada raw SQL string interpolation) |
| **XSS & Middleware Bypass** | `escapeHtml()` di `lib/thermal-printer.ts`; Next.js `14.2.35` (menutup `CVE-2025-29927`) |
| **Single Source of Truth** | Cache ghost `localStorage["gigins_recent_pos_sales"]` dihapus; seluruh tampilan riwayat bersumber langsung dari Neon Postgres |

---

## 16. Performance Considerations

### 16.1 Database Indexing Strategy

```prisma
model Batch {
  @@index([obatId, expiredDate])      // FIFO query
  @@index([obatId, stokSisa])         // Stok minimum check
}

model KartuStok {
  @@index([obatId, tanggal])          // Kartu stok filter per obat & periode
  @@index([referensiId])              // Lookup by transaksi
}

model Penjualan {
  @@index([shiftId])                  // Laporan shift
  @@index([tanggal])                  // Laporan harian/bulanan
  @@index([memberId])                 // Riwayat pembelian member
}

model DetailJurnal {
  @@index([coaId, tanggal])           // Buku besar per akun
}

model OnlineOrder {
  @@index([kanal, status])            // Filter order per kanal
  @@index([externalId])               // Dedup check
}
```

### 16.2 Pagination Strategy

Semua endpoint list menggunakan **cursor-based pagination** untuk performa konsisten:

```typescript
// Cursor-based pagination (lebih efisien dari OFFSET untuk dataset besar)
const obatList = await prisma.obat.findMany({
  take: pageSize + 1, // ambil satu extra untuk cek apakah ada halaman berikutnya
  cursor: cursor ? { id: cursor } : undefined,
  orderBy: { nama: 'asc' },
  where: filters,
});

const hasNextPage = obatList.length > pageSize;
const data = hasNextPage ? obatList.slice(0, -1) : obatList;
const nextCursor = hasNextPage ? data[data.length - 1].id : null;
```

### 16.3 Caching Strategy

| Data | Cache | TTL |
|---|---|---|
| Daftar master obat | Redis + TanStack Query | 1 jam (invalidate saat edit) |
| Chart of Accounts | Redis | 24 jam |
| Laporan analitik | Redis | 15 menit |
| Harga obat | TanStack Query | 30 menit |
| Session user | NextAuth JWT | 8 jam |

```typescript
// Contoh Redis caching di API route
const cacheKey = `obat-list:${JSON.stringify(filters)}`;
const cached = await redis.get(cacheKey);

if (cached) return Response.json(JSON.parse(cached));

const data = await prisma.obat.findMany({ where: filters });
await redis.setex(cacheKey, 3600, JSON.stringify(data)); // TTL 1 jam

return Response.json(data);
```

### 16.4 Query Optimization (Aktual)

- **Regional Colocation**: Vercel Functions dipin ke `sin1` (`vercel.json`) berdekatan dengan Neon Postgres `ap-southeast-1` (Singapore)
- **Single-Query Catalog Aggregation**: `GET /api/products` menggabungkan `ProductUnit`, `ProductBatch`, `ProductBarcode`, kategori, dan supplier via `LATERAL` + `json_agg` dalam satu round-trip SQL
- **Split Media Table & Binary Streaming**: Foto produk Webstore disimpan di tabel terpisah `ProductImage` dan disajikan sebagai binary `image/jpeg` di `/api/store/product-image/[productId]` (`Cache-Control: public, max-age=86400`, `?v=<updatedAtMs>`) agar respons JSON `/api/store/products` tetap berukuran KB (tidak melampaui batas payload Vercel 4.5 MB)
- **Lazy Loading & Pagination Klien**: Grid `/store` memakai `<img loading="lazy">` + batch tampilan 36 item; Master Data menampilkan 100 baris bertahap setelah filter & sort global di memori; Foto Produk menampilkan 40 kartu bertahap
- **Select hanya kolom yang dibutuhkan**: Gunakan Prisma `select` bukan `include` penuh untuk endpoint list/ringkasan

---

## 17. Deployment Architecture

### 17.1 Actual Production Deployment Stack

```mermaid
flowchart TD
    subgraph Internet
        USER["Pengguna Staf\n(Desktop / Mobile Browser)"]
        CUST["Pelanggan Publik\n(/store & /tanya-asisten-ai)"]
        CDN["Vercel Edge Network\n(CDN + SSL + middleware.ts)"]
    end

    subgraph Vercel["Vercel Platform — Region sin1 (Singapore)"]
        NEXT["Next.js 14.2.35 App Router\n(RSC + Route Handlers)"]
        IMG["/api/store/product-image/[id]\n(Binary Stream + HTTP Cache)"]
        VER["/api/version\n(Build ID + Session Epoch)"]
    end

    subgraph Data["Managed Data — ap-southeast-1 (Singapore)"]
        NEON["Neon Postgres (neondb)\ngigins-business-centre-db\n(Pooled + directUrl)"]
    end

    subgraph AI["External AI"]
        GEMINI["Google Gemini API\n(gemini-3.5-flash-lite / 3.8-flash)"]
    end

    USER --> CDN
    CUST --> CDN
    CDN --> NEXT
    CDN --> IMG
    CDN --> VER
    NEXT --> NEON
    IMG --> NEON
    VER --> NEON
    NEXT --> GEMINI
```

### 17.2 Environment Variables (Aktual — Vercel `gigins-business-centre`)

```bash
# Database — Neon Postgres (auto-injected oleh integrasi Vercel Marketplace `gigins-business-centre-db`, region sin1)
DATABASE_URL="postgresql://user:pass@ep-***-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://user:pass@ep-***.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"  # Dipakai Prisma directUrl
POSTGRES_PRISMA_URL="..."
POSTGRES_URL="..."
POSTGRES_URL_NON_POOLING="..."

# Auth & Webhook (diset sebagai `sensitive` di Vercel: production & preview)
NEXTAUTH_SECRET="<csprng-secret-min-32-bytes>"
ONLINE_ORDER_WEBHOOK_SECRET="<csprng-webhook-secret>"

# AI Pharmacist (disarankan bertipe `sensitive` di Vercel)
GEMINI_API_KEY="<google-gemini-api-key>"

# Seed Awal (hanya digunakan saat menjalankan `npx jiti prisma/seed.ts` secara manual)
# SEED_OWNER_PASSWORD="..."
# SEED_STAFF_PASSWORD="..."
# SEED_FORCE_RESET_PASSWORDS="false"
```

### 17.3 CI/CD Pipeline

```yaml
# .github/workflows/deploy.yml (GitHub Actions)
name: Deploy to Vercel

on:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install
      - run: pnpm run typecheck
      - run: pnpm run lint
      - run: pnpm run test

  migrate:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm prisma migrate deploy
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}

  deploy:
    needs: migrate
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: amondnet/vercel-action@v25
        with:
          vercel-token: ${{ secrets.VERCEL_TOKEN }}
          vercel-org-id: ${{ secrets.VERCEL_ORG_ID }}
          vercel-project-id: ${{ secrets.VERCEL_PROJECT_ID }}
          vercel-args: '--prod'
```

### 17.4 Monitoring & Observability

| Tool | Fungsi |
|---|---|
| **Vercel Deployments & Runtime Logs** | Monitoring status build, error runtime serverless, dan fungsi |
| **Neon Console (`gigins-business-centre-db`)** | Monitoring compute CU-hours, storage, branches, dan query PostgreSQL |
| **Audit Trail (`/hub/audit-logs`)** | Riwayat login (`LoginHistory`) & aktivitas pegawai (`ActivityLog`) langsung dari Neon Postgres |

### 17.5 Backup Strategy

| Data | Frekuensi | Metode |
|---|---|---|
| **Neon Postgres (`neondb`)** | Berkelanjutan (otomatis) | Neon History / Branching / Point-in-Time Restore (data tidak hilang saat redeploy web) |
| **Pengaturan Webstore, QRIS, Saldo Awal Neraca & Session Epoch** | Otomatis di DB | Disimpan di tabel `AppSetting` (`webstore_settings`, `balance_sheet_opening:<slug>`, `global_session_epoch`, `force_reload_nonce`) |
| **Foto Produk Webstore & Beban Operasional** | Otomatis di DB | Tabel `ProductImage` (terkompresi `<1MB`) & `OperatingExpense` di Neon Postgres |
| **Skema & Seed** | Versioned di Git | `prisma/schema.prisma` & `prisma/seed.ts` (idempotent, tanpa password hardcoded) |

---

## Appendix A — Nomor Dokumen Otomatis

Setiap transaksi mendapat nomor unik otomatis:

| Jenis | Format | Contoh |
|---|---|---|
| Penjualan | `JL-YYYYMMDD-XXXX` | `JL-20261114-0001` |
| Pembelian | `PB-YYYYMMDD-XXXX` | `PB-20261114-0001` |
| Purchase Order | `PO-YYYYMMDD-XXXX` | `PO-20261114-0001` |
| Retur Penjualan | `RP-YYYYMMDD-XXXX` | `RP-20261114-0001` |
| Retur Pembelian | `RB-YYYYMMDD-XXXX` | `RB-20261114-0001` |
| Stok Opname | `OP-YYYYMMDD-XXXX` | `OP-20261114-0001` |
| Jurnal Akuntansi | `JU-YYYYMMDD-XXXX` | `JU-20261114-0001` |

```typescript
async function generateNomor(prefix: string, tx: PrismaTransactionClient) {
  const today = format(new Date(), 'yyyyMMdd');
  const counter = await tx.counter.upsert({
    where: { key: `${prefix}-${today}` },
    update: { value: { increment: 1 } },
    create: { key: `${prefix}-${today}`, value: 1 },
  });
  return `${prefix}-${today}-${String(counter.value).padStart(4, '0')}`;
}
```

---

## Appendix B — Glossary

| Istilah | Definisi |
|---|---|
| **PBF** | Pedagang Besar Farmasi — distributor obat resmi |
| **FIFO** | First In, First Out — metode pengurangan stok batch tertua/paling dekat expired |
| **Konsinyasi** | Sistem titip-jual; apotek membayar supplier hanya untuk yang terjual |
| **Racikan** | Obat yang diracik/dicampur sesuai resep dokter dengan proporsi tertentu |
| **Embalase** | Biaya kemasan/wadah untuk obat racikan |
| **HPP** | Harga Pokok Penjualan — biaya perolehan barang yang terjual |
| **CoA** | Chart of Accounts — daftar akun buku besar standar akuntansi |
| **TTK** | Tenaga Teknis Kefarmasian — asisten apoteker / kasir apotek |
| **QRIS** | Quick Response Code Indonesian Standard — sistem pembayaran QR unified |
| **PWA** | Progressive Web App — web app yang bisa diinstall dan berjalan offline |
| **BullMQ** | Message queue berbasis Redis untuk background job di Node.js |
| **RSC** | React Server Components — komponen React yang dirender di server |

---

*Dokumen ini dikelola oleh tim pengembang Apotik Tamansari. Untuk pertanyaan arsitektur, hubungi lead developer.*

---

**Apotik Tamansari** © 2026 — All Rights Reserved
