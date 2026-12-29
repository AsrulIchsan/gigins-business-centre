/**
 * API /api/store/auth
 * Customer registration & login backed strictly by Neon Postgres (Prisma Customer) + bcryptjs.
 * Fixes auth bypass: NEVER returns success without valid password verification!
 */

import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  action: z.literal("REGISTER"),
  name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter.").max(150),
  phone: z.string().trim().min(8, "Nomor HP / WhatsApp tidak valid.").max(30),
  address: z.string().trim().min(5, "Alamat pengiriman wajib diisi lengkap.").max(500),
  email: z.string().trim().email("Format email tidak valid.").max(200).optional().or(z.literal("")),
  password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(200),
});

const loginSchema = z.object({
  action: z.literal("LOGIN"),
  phoneOrEmail: z.string().trim().min(1, "Nomor HP, email, atau kode member wajib diisi.").max(200),
  password: z.string().min(1, "Kata sandi wajib diisi.").max(200),
});

function toSafeCustomer(c: any) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone || "",
    address: c.address || "",
    email: c.email || undefined,
    memberCode: c.memberCode || "",
    points: c.points ?? 0,
    tier: c.tier || "REGULAR",
    createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
  };
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { success: false, message: "Format permintaan tidak valid." },
        { status: 400 }
      );
    }

    if (rawBody.action === "REGISTER") {
      const parsed = registerSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, message: parsed.error.issues[0]?.message || "Data pendaftaran tidak valid." },
          { status: 400 }
        );
      }

      const { name, phone, address, email, password } = parsed.data;
      const business = await prisma.business.findFirst({ where: { type: "PHARMACY" } });
      if (!business) {
        return NextResponse.json(
          { success: false, message: "Sistem apotek belum diinisialisasi." },
          { status: 500 }
        );
      }

      const cleanPhone = phone.replace(/[^0-9]/g, "");
      const existingByPhone = await prisma.customer.findFirst({
        where: {
          businessId: business.id,
          OR: [
            { phone },
            { phone: cleanPhone },
            ...(email ? [{ email: email.toLowerCase() }] : []),
          ],
        },
      });

      if (existingByPhone) {
        return NextResponse.json(
          {
            success: false,
            message: "Nomor HP atau email sudah terdaftar. Silakan masuk menggunakan akun Anda.",
          },
          { status: 409 }
        );
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const memberCode = `MBR-TAMAN-${Date.now().toString().slice(-4)}${randomSuffix.toString().slice(-2)}`;

      const created = await prisma.customer.create({
        data: {
          businessId: business.id,
          name,
          phone,
          address,
          email: email ? email.toLowerCase() : null,
          passwordHash,
          memberCode,
          points: 50,
          tier: "REGULAR",
          isActive: true,
        },
      });

      return NextResponse.json({
        success: true,
        message: "Pendaftaran berhasil! Akun Member Apotik Tamansari aktif (+50 poin bonus).",
        customer: toSafeCustomer(created),
      });
    }

    if (rawBody.action === "LOGIN") {
      const parsed = loginSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, message: parsed.error.issues[0]?.message || "Kredensial tidak lengkap." },
          { status: 400 }
        );
      }

      const { phoneOrEmail, password } = parsed.data;
      const cleanInput = phoneOrEmail.toLowerCase();
      const found = await prisma.customer.findFirst({
        where: {
          isActive: true,
          OR: [
            { phone: phoneOrEmail },
            { email: cleanInput },
            { memberCode: phoneOrEmail.toUpperCase() },
          ],
        },
      });

      if (!found || !found.passwordHash) {
        return NextResponse.json(
          { success: false, message: "Nomor HP/email atau kata sandi salah." },
          { status: 401 }
        );
      }

      const valid = await bcrypt.compare(password, found.passwordHash);
      if (!valid) {
        return NextResponse.json(
          { success: false, message: "Nomor HP/email atau kata sandi salah." },
          { status: 401 }
        );
      }

      return NextResponse.json({
        success: true,
        message: `Selamat datang kembali, ${found.name}!`,
        customer: toSafeCustomer(found),
      });
    }

    return NextResponse.json(
      { success: false, message: "Aksi tidak dikenali." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("[Store Auth Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memproses autentikasi pelanggan." },
      { status: 500 }
    );
  }
}
