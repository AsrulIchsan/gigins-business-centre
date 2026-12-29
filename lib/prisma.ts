import { PrismaClient } from "@prisma/client";

// Normalize database connection URLs across Neon, Vercel Marketplace, and local Postgres
const resolvedPooledUrl =
  process.env.DATABASE_URL ||
  process.env.DATABASE_URL_POOLED ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

const resolvedDirectUrl =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  resolvedPooledUrl;

if (resolvedPooledUrl && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = resolvedPooledUrl;
}
if (resolvedDirectUrl && !process.env.DATABASE_URL_UNPOOLED) {
  process.env.DATABASE_URL_UNPOOLED = resolvedDirectUrl;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * Helper to check if a real remote/local Postgres database URL is configured.
 * Avoids attempting localhost connections in Vercel serverless production.
 */
export function hasConfiguredDatabaseUrl(): boolean {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return false;
  if (process.env.VERCEL && (dbUrl.includes("localhost") || dbUrl.includes("127.0.0.1"))) {
    return false;
  }
  return true;
}

export default prisma;
