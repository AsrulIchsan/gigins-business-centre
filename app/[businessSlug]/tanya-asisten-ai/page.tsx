import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import PublicAiChat from "@/components/ai-pharmacist/public-ai-chat";

export const dynamic = "force-dynamic";

interface PageProps {
  params: { businessSlug: string };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const business = await prisma.business
    .findUnique({
      where: { slug: params.businessSlug },
      select: { name: true, type: true, isActive: true },
    })
    .catch(() => null);

  if (!business || !business.isActive || business.type !== "PHARMACY") {
    return { title: "Tanya Asisten Obat" };
  }

  return {
    title: `Tanya Asisten Obat — ${business.name}`,
    description: `Konsultasi informasi obat gratis berbasis AI yang merujuk stok live di ${business.name}.`,
  };
}

export default async function PublicAiPharmacistPage({ params }: PageProps) {
  const slug = (params.businessSlug || "").trim().toLowerCase();
  const business = await prisma.business
    .findUnique({
      where: { slug },
      select: { name: true, slug: true, type: true, isActive: true, address: true },
    })
    .catch(() => null);

  if (!business || !business.isActive || business.type !== "PHARMACY") {
    notFound();
  }

  return (
    <PublicAiChat
      businessSlug={business.slug}
      businessName={business.name}
      businessAddress={business.address}
    />
  );
}
