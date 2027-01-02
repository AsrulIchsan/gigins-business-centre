"use client";

import React from "react";
import { useParams, useRouter } from "next/navigation";
import { BUSINESS_UNITS, useBusinessStore } from "@/lib/business-store";
import PosOrderHistory, { UnifiedOrder } from "@/components/pos/pos-order-history";

export default function BusinessOnlineOrdersPage() {
  const params = useParams();
  const router = useRouter();
  const { activeBusiness } = useBusinessStore();
  const businessSlug = (params?.businessSlug as string) || activeBusiness?.slug || "apotik-tamansari";
  const matchedBusiness =
    BUSINESS_UNITS.find((b) => b.slug === businessSlug) || activeBusiness;

  const handleLoadOrderToPOS = (order: UnifiedOrder) => {
    const base = `/b/${businessSlug}/pos`;
    if (order.sourceType === "POS") {
      router.push(`${base}?editSale=${encodeURIComponent(order.orderNumber)}`);
    } else {
      router.push(`${base}?fromOnlineOrder=${encodeURIComponent(order.orderNumber)}`);
    }
  };

  return (
    <div className="space-y-4">
      <PosOrderHistory
        businessSlug={businessSlug}
        businessName={matchedBusiness?.name || "Apotik Tamansari"}
        businessAddress={matchedBusiness?.address || ""}
        businessPhone={matchedBusiness?.phone || ""}
        onLoadOrderToPOS={handleLoadOrderToPOS}
        onSwitchToCashier={() => router.push(`/b/${businessSlug}/pos`)}
      />
    </div>
  );
}
