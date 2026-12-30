# WA Bridge Worker (QR Login — Text-Only, Zero Media Sync)

Worker pendamping ringan berbasis Node.js (`@whiskeysockets/baileys`) agar Anda dapat **login WhatsApp dengan scan QR Code** tanpa membebani Vercel Serverless maupun database Neon Postgres.

> **Mengapa dipisah dari Vercel?**  
> Vercel Serverless Functions tidak menjalankan proses WebSocket permanen (mati setelah request selesai). Worker ini dijalankan terpisah di VPS / Railway / Fly.io / Render / PC kasir toko dengan RAM ~80–120 MB dan **tanpa sinkronisasi media / riwayat chat**.

## Cara Menjalankan

```bash
cd scripts/wa-bridge
npm install
WA_BRIDGE_SECRET="rahasia-panjang-anda" PORT=8787 npm start
```

## Cara Menghubungkan ke Gigin's Business Centre

1. Deploy folder `scripts/wa-bridge` ke layanan Node always-on (mis. Railway / Fly.io / VPS dengan HTTPS reverse proxy).
2. Buka menu **CRM & Integrasi Online → WhatsApp Marketing → Tab Koneksi QR & Pengaturan**.
3. Pilih mode **QR Bridge (Worker Mandiri)**, isi:
   - **URL Bridge**: mis. `https://wa-bridge.domainanda.com`
   - **Bridge Secret**: sama persis dengan `WA_BRIDGE_SECRET`
4. Klik **Simpan Pengaturan**, lalu klik **Tampilkan QR Code Login** dan scan dari WhatsApp di HP (**Perangkat Tertaut → Tautkan Perangkat**).

> Jika worker belum dipasang, seluruh fitur **Struk WA**, **Blast Bertahap (10/15/custom)**, dan **Laporan Harian WA** tetap dapat dipakai melalui mode tautan manual `wa.me` tanpa error.
