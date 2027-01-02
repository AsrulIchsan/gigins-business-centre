"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import {
  Bot,
  Send,
  Loader2,
  RotateCcw,
  Package,
  Pill,
  ShieldAlert,
  AlertTriangle,
  Info,
  Store,
  User,
  Sparkles,
} from "lucide-react";
import { DRUG_CLASS_CONFIG, type DrugClass } from "@/lib/ai-pharmacist";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface PublicRecommendedProduct {
  name: string;
  price: number;
  stock: number;
  baseUnit: string;
  drugClass: DrugClass;
  requiresPrescription: boolean;
  dosageNote: string;
}

interface PublicAiResponse {
  medicalNote: string;
  contraindications?: string;
  disclaimer: string;
  requiresPrescriptionOverall: boolean;
  recommendedProducts: PublicRecommendedProduct[];
}

interface PublicChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  data?: PublicAiResponse;
  isError?: boolean;
}

interface PublicAiChatProps {
  businessSlug: string;
  businessName: string;
  businessAddress?: string | null;
}

const QUICK_SUGGESTIONS = [
  { label: "Demam & Flu", query: "Saya demam dan hidung tersumbat flu" },
  { label: "Batuk Berdahak", query: "Batuk berdahak dan tenggorokan gatal" },
  { label: "Sakit Kepala", query: "Sakit kepala dan nyeri badan" },
  { label: "Maag / Lambung", query: "Perut perih mual asam lambung kembung" },
  { label: "Alergi & Gatal", query: "Gatal-gatal alergi bentol di kulit" },
  { label: "Vitamin & Imun", query: "Rekomendasi vitamin untuk daya tahan tubuh" },
];

function DrugClassBadge({ drugClass }: { drugClass: DrugClass }) {
  const cfg = DRUG_CLASS_CONFIG[drugClass] ?? DRUG_CLASS_CONFIG.BEBAS;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${cfg.bg} ${cfg.color} ${cfg.border} shrink-0`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function formatTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function PublicAiChat({
  businessSlug,
  businessName,
  businessAddress,
}: PublicAiChatProps) {
  const [messages, setMessages] = useState<PublicChatMessage[]>([
    {
      id: "welcome-msg",
      sender: "assistant",
      text: `Halo Kak! Saya Asisten Obat AI resmi ${businessName} 🌿💊.\n\nCeritakan keluhan atau gejala yang sedang dirasakan, atau pilih topik cepat di bawah. Semua rekomendasi obat langsung merujuk pada stok yang tersedia saat ini di apotek kami.`,
      timestamp: new Date().toISOString(),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const handleSend = async (customQuery?: string) => {
    const query = (customQuery || inputText).trim();
    if (query.length < 2 || isLoading) return;

    const userMsg: PublicChatMessage = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: query,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputText("");
    setIsLoading(true);

    try {
      const historyPayload = nextHistory
        .filter((m) => !m.isError && m.id !== "welcome-msg")
        .slice(-6)
        .map((m) => ({
          role: m.sender,
          content: m.text.slice(0, 400),
        }));

      const res = await fetch(`/api/public/${encodeURIComponent(businessSlug)}/ai-pharmacist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          complaint: query.slice(0, 500),
          history: historyPayload,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            sender: "assistant",
            text:
              json?.message ||
              "Maaf Kak, terjadi kendala saat memproses pertanyaan. Silakan coba lagi sebentar.",
            timestamp: new Date().toISOString(),
            isError: true,
          },
        ]);
        return;
      }

      const aiData = json.data as PublicAiResponse;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: "assistant",
          text: aiData.medicalNote,
          timestamp: new Date().toISOString(),
          data: aiData,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: "assistant",
          text: "Koneksi terputus. Pastikan internet aktif lalu coba kirim ulang.",
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setIsLoading(false);
      setTimeout(() => textareaRef.current?.focus(), 100);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleReset = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: "assistant",
        text: `Obrolan dibersihkan. Silakan tanya keluhan atau obat yang Kakak cari di ${businessName}!`,
        timestamp: new Date().toISOString(),
      },
    ]);
    setInputText("");
    setTimeout(() => textareaRef.current?.focus(), 100);
  };

  return (
    <div className="h-[100dvh] w-full bg-gradient-to-b from-emerald-50/70 via-slate-50 to-slate-100 flex flex-col">
      {/* Header */}
      <header className="bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-700 text-white shadow-md shrink-0">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-10 h-10 rounded-full bg-white p-0.5 flex items-center justify-center shrink-0 shadow-sm ring-2 ring-white/30">
              <img
                src={APOTEK_TAMANSARI_LOGO}
                alt={businessName}
                className="w-full h-full object-contain rounded-full"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-emerald-700" />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-sm sm:text-base leading-tight truncate flex items-center gap-1.5">
                <span>Tanya Asisten Obat</span>
                <Sparkles className="h-3.5 w-3.5 text-amber-200 shrink-0" />
              </h1>
              <p className="text-[11px] text-emerald-100 truncate flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse shrink-0" />
                <span>{businessName} &bull; Merujuk Stok Live</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link href="/store">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 px-2.5 text-[11px] font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20"
                title="Lihat Katalog Webstore"
              >
                <Store className="h-3.5 w-3.5 sm:mr-1" />
                <span className="hidden sm:inline">Katalog</span>
              </Button>
            </Link>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleReset}
              className="h-8 px-2.5 text-[11px] font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20"
              title="Mulai Obrolan Baru"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Messages Container */}
      <main className="flex-1 overflow-y-auto px-3 sm:px-4 py-4">
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.map((msg) => {
            const isUser = msg.sender === "user";
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isUser ? "flex-row-reverse" : "flex-row"}`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 shadow-2xs ${
                    isUser
                      ? "bg-slate-800 text-white"
                      : msg.isError
                      ? "bg-rose-100 text-rose-700"
                      : "bg-emerald-600 text-white"
                  }`}
                >
                  {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
                </div>

                <div
                  className={`max-w-[85%] sm:max-w-[78%] space-y-2 ${isUser ? "items-end" : "items-start"} flex flex-col`}
                >
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap shadow-2xs ${
                      isUser
                        ? "bg-emerald-700 text-white rounded-tr-sm"
                        : msg.isError
                        ? "bg-rose-50 border border-rose-200 text-rose-800 rounded-tl-sm"
                        : "bg-white border border-slate-200/90 text-slate-800 rounded-tl-sm"
                    }`}
                  >
                    {msg.text}
                  </div>

                  {/* Contraindications / Warning Note */}
                  {msg.data?.contraindications && (
                    <div className="w-full flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-xs text-amber-900">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{msg.data.contraindications}</p>
                    </div>
                  )}

                  {/* Verified Live Stock Product Cards */}
                  {msg.data?.recommendedProducts && msg.data.recommendedProducts.length > 0 && (
                    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {msg.data.recommendedProducts.map((product, idx) => (
                        <div
                          key={`${product.name}-${idx}`}
                          className="border border-slate-200 rounded-xl p-3 bg-white shadow-2xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-slate-900 text-xs sm:text-sm leading-snug">
                              {product.name}
                            </p>
                            <DrugClassBadge drugClass={product.drugClass} />
                          </div>

                          <div className="flex items-center justify-between text-xs">
                            <span className="font-extrabold text-emerald-700 text-sm">
                              {formatRupiah(product.price)}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100">
                              <Package className="h-3 w-3 text-emerald-600" />
                              Stok: <b>{product.stock} {product.baseUnit}</b>
                            </span>
                          </div>

                          {product.dosageNote && (
                            <div className="bg-emerald-50/80 border border-emerald-100 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-900 flex items-start gap-1.5">
                              <Pill className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{product.dosageNote}</span>
                            </div>
                          )}

                          {product.requiresPrescription && (
                            <div className="bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 text-[11px] text-rose-800 flex items-start gap-1.5 font-medium">
                              <ShieldAlert className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                              <span>Wajib resep dokter atau konsultasi apoteker.</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Disclaimer */}
                  {msg.data?.disclaimer && (
                    <div className="w-full flex items-start gap-1.5 text-[11px] text-slate-500 px-1">
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
                      <span>{msg.data.disclaimer}</span>
                    </div>
                  )}

                  <span className="text-[10px] text-slate-400 px-1">
                    {formatTime(msg.timestamp)}
                  </span>
                </div>
              </div>
            );
          })}

          {isLoading && (
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Bot className="h-4 w-4" />
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 text-xs text-slate-500 flex items-center gap-2 shadow-2xs">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                <span>Mengecek stok obat {businessName}...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Bottom Input Area */}
      <footer className="bg-white border-t border-slate-200 shrink-0">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 py-2.5 space-y-2">
          {/* Quick Symptom Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_SUGGESTIONS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isLoading}
                onClick={() => handleSend(chip.query)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={500}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Tulis keluhan atau nama obat yang dicari..."
              className="flex-1 resize-none rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 max-h-28"
            />
            <Button
              type="button"
              onClick={() => handleSend()}
              disabled={isLoading || inputText.trim().length < 2}
              className="h-10 w-10 p-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 shadow-xs"
              title="Kirim pertanyaan"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>

          <p className="text-[10px] text-center text-slate-400">
            Informasi AI hanya bersifat edukasi awal &amp; bukan pengganti diagnosis dokter.
            {businessAddress ? ` • ${businessAddress}` : ""}
          </p>
        </div>
      </footer>
    </div>
  );
}
