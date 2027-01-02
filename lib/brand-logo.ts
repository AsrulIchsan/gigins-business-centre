/**
 * Official brand logo helper for Apotek Tamansari.
 * Single source of truth across Web UI, Webstore, AI Assistant, Thermal Receipts, and Print Headers.
 */

export const APOTEK_TAMANSARI_LOGO = "/logo-apotek-tamansari.png";

export function isApotekBrand(
  input?:
    | {
        slug?: string | null;
        type?: string | null;
        name?: string | null;
      }
    | string
    | null
): boolean {
  if (!input) return false;
  if (typeof input === "string") {
    const s = input.toLowerCase();
    return s.includes("tamansari") || s.includes("apotik") || s.includes("apotek");
  }
  if (input.type === "PHARMACY") return true;
  const slug = (input.slug || "").toLowerCase();
  const name = (input.name || "").toLowerCase();
  return (
    slug.includes("apotik") ||
    slug.includes("apotek") ||
    slug.includes("tamansari") ||
    name.includes("apotik") ||
    name.includes("apotek") ||
    name.includes("tamansari")
  );
}

export function getBusinessLogoUrl(
  input?:
    | {
        slug?: string | null;
        type?: string | null;
        name?: string | null;
        logoUrl?: string | null;
      }
    | string
    | null
): string | undefined {
  if (input && typeof input === "object" && input.logoUrl) return input.logoUrl;
  return isApotekBrand(input) ? APOTEK_TAMANSARI_LOGO : undefined;
}
