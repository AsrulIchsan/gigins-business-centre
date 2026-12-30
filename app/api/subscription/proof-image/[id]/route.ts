/**
 * API /api/subscription/proof-image/[id]
 * Authenticated private binary endpoint for payment transfer proof images.
 * Accessible ONLY to DEVELOPER or the OWNER who submitted it.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isDeveloperRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

const DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export async function GET(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const id = (context.params?.id || "").trim();
    if (!id || id.length > 120) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const proof = await prisma.subscriptionPaymentProof.findUnique({
      where: { id },
      select: { submittedById: true, proofDataUrl: true },
    });
    if (!proof?.proofDataUrl) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const isDev = isDeveloperRole(session.user.platformRole);
    const isSubmitter =
      session.user.platformRole === "OWNER" && proof.submittedById === session.user.id;
    if (!isDev && !isSubmitter) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    const match = DATA_URL_RE.exec(proof.proofDataUrl);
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
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err: any) {
    console.error("[Proof Image GET Error]", err?.message || err);
    return new NextResponse("Server Error", { status: 500 });
  }
}
