/**
 * API /api/store/product-image/[productId]
 * Public binary image streaming endpoint for Webstore product photos.
 * Decodes JPEG/PNG/WebP dataUrl from ProductImage table and serves with HTTP caching.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export async function GET(
  _request: NextRequest,
  context: { params: { productId: string } }
) {
  try {
    const productId = (context.params?.productId || "").trim();
    if (!productId || productId.length > 120) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const img = await prisma.productImage.findFirst({
      where: {
        productId,
        product: { isActive: true },
      },
      select: { dataUrl: true, updatedAt: true },
    });

    if (!img?.dataUrl) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const match = DATA_URL_RE.exec(img.dataUrl);
    if (!match) {
      return new NextResponse("Invalid Image", { status: 500 });
    }

    const mime = match[1] === "image/jpg" ? "image/jpeg" : match[1];
    const buffer = Buffer.from(match[2], "base64");

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(buffer.length),
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: any) {
    console.error("[Product Image GET Error]", error?.message || error);
    return new NextResponse("Server Error", { status: 500 });
  }
}
