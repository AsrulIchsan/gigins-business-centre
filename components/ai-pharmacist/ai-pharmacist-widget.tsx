"use client";

/**
 * components/ai-pharmacist/ai-pharmacist-widget.tsx
 * Floating Popup Window Chat — Asisten Apoteker Pintar (Google Gemini AI)
 *
 * Fitur:
 * - Tampilan popup window mengambang (non-intrusive, tidak menutup layar POS)
 * - Bebas dari backdrop gelap, kasir tetap leluasa scan barcode & transaksi
 * - Chat percakapan kasual interaktif dengan riwayat obrolan (multi-turn)
 * - Quick suggestion chips (Demam, Batuk, Maag, Alergi, Nyeri)
 * - Kartu obat elegan dengan sisa stok, harga, badge golongan, dan aturan pakai jelas
 * - Tombol "Masukkan ke Keranjang POS" langsung menambahkan item ke transaksi aktif
 * - Tombol minimize / maximize / close / bersihkan riwayat
 */

import React, { useState, useRef, useEffect } from "react";
import {
  Bot,
  X,
  Send,
  Loader2,
  ShoppingCart,
  AlertTriangle,
  CheckCircle2,
  Package,
  ShieldAlert,
  Pill,
  RotateCcw,
  Minus,
  Maximize2,
  Sparkles,
  Info,
  KeyRound,
  User,
  Clock,
  GripVertical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBusinessStore } from "@/lib/business-store";
import {
  DRUG_CLASS_CONFIG,
  type AiPharmacistResponse,
  type AiRecommendedProduct,
  type DrugClass,
  type ChatMessage,
} from "@/lib/ai-pharmacist";
import { formatRupiah } from "@/lib/utils";

// ─── Props ────────────────────────────────────────────────────────────────────

interface AiPharmacistWidgetProps {
  onAddToCart?: (product: {
    productId: string;
    name: string;
    price: number;
    baseUnit: string;
  }) => void;
  page?: "pos" | "dashboard";
}

// ─── Quick Suggestions ────────────────────────────────────────────────────────

const QUICK_SUGGESTIONS = [
  { label: "Demam & Flu", query: "Pasien dewasa demam tinggi dan hidung tersumbat flu" },
  { label: "Batuk Berdahak", query: "Batuk berdahak dan tenggorokan gatal" },
  { label: "Sakit Kepala / Nyeri", query: "Sakit kepala berdenyut dan nyeri otot" },
  { label: "Maag & Asam Lambung", query: "Perut perih melilit mual maag kembung" },
  { label: "Alergi & Gatal", query: "Gatal-gatal bentol alergi biduran" },
];

// ─── Drug Class Badge ─────────────────────────────────────────────────────────

function DrugClassBadge({ drugClass }: { drugClass: DrugClass }) {
  const cfg = DRUG_CLASS_CONFIG[drugClass] ?? DRUG_CLASS_CONFIG.BEBAS;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${cfg.bg} ${cfg.color} ${cfg.border} shadow-2xs shrink-0`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

// ─── Recommended Product Card ─────────────────────────────────────────────────

function RecommendedProductCard({
  product,
  onAddToCart,
}: {
  product: AiRecommendedProduct;
  onAddToCart?: AiPharmacistWidgetProps["onAddToCart"];
}) {
  const [added, setAdded] = useState(false);

  const handleAdd = () => {
    if (!onAddToCart || product.stock <= 0) return;
    onAddToCart({
      productId: product.productId,
      name: product.name,
      price: product.price,
      baseUnit: product.baseUnit,
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 2200);
  };

  return (
    <div className="border border-slate-200/90 rounded-xl p-2.5 bg-white shadow-xs hover:border-emerald-300 transition-all">
      {/* Baris Atas: Nama & Badge Golongan */}
      <div className="flex items-start justify-between gap-1.5 mb-1">
        <p className="font-bold text-slate-800 text-xs leading-snug line-clamp-2">
          {product.name}
        </p>
        <DrugClassBadge drugClass={product.drugClass} />
      </div>

      {/* Baris Harga & Stok */}
      <div className="flex items-center justify-between text-xs mb-2">
        <span className="font-extrabold text-emerald-700 text-xs sm:text-sm">
          {formatRupiah(product.price)}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100">
          <Package size={11} className="text-slate-400" />
          Stok: <b className="text-slate-700">{product.stock} {product.baseUnit}</b>
        </span>
      </div>

      {/* Aturan Pakai & Dosis — Highlighted */}
      {product.dosageNote && (
        <div className="bg-emerald-50/70 border border-emerald-100 rounded-lg px-2.5 py-1.5 mb-2">
          <div className="flex items-start gap-1.5">
            <Pill size={12} className="text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                Aturan Pakai:
              </p>
              <p className="text-xs text-emerald-900 font-medium leading-relaxed">
                {product.dosageNote}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Peringatan Resep Obat Keras */}
      {product.requiresPrescription && (
        <div className="flex items-start gap-1.5 bg-rose-50 border border-rose-200/80 rounded-lg p-2 mb-2">
          <ShieldAlert className="text-rose-600 mt-0.5 shrink-0" size={13} />
          <p className="text-[11px] text-rose-800 font-medium leading-tight">
            Wajib Resep Dokter atau persetujuan Apoteker!
          </p>
        </div>
      )}

      {/* Tombol Add to Cart POS */}
      {onAddToCart && (
        <Button
          size="sm"
          onClick={handleAdd}
          disabled={product.stock <= 0}
          className={`w-full text-xs h-7.5 font-bold transition-all ${
            added
              ? "bg-green-600 hover:bg-green-600 text-white shadow-xs"
              : product.stock <= 0
              ? "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
              : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs hover:shadow"
          }`}
        >
          {added ? (
            <>
              <CheckCircle2 size={13} className="mr-1 text-white animate-scale-in" />
              Masuk Keranjang!
            </>
          ) : product.stock <= 0 ? (
            "Stok Habis"
          ) : (
            <>
              <ShoppingCart size={13} className="mr-1.5" />
              + Masukkan ke Keranjang POS
            </>
          )}
        </Button>
      )}
    </div>
  );
}

// ─── Format Jam Helper ────────────────────────────────────────────────────────

function formatTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function AiPharmacistWidget({
  onAddToCart,
  page = "pos",
}: AiPharmacistWidgetProps) {
  const { activeBusiness } = useBusinessStore();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [needsApiKey, setNeedsApiKey] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const justDraggedRef = useRef(false);

  const storageKey = `gbc_ai_bubble_pos_${page}`;
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const clampPosition = (x: number, y: number, el?: HTMLElement | null) => {
    if (typeof window === "undefined") return { x, y };
    const margin = 8;
    const width = el?.offsetWidth || 190;
    const height = el?.offsetHeight || 48;
    const maxX = Math.max(margin, window.innerWidth - width - margin);
    const maxY = Math.max(margin, window.innerHeight - height - margin);
    return {
      x: Math.min(Math.max(margin, x), maxX),
      y: Math.min(Math.max(margin, y), maxY),
    };
  };

  // Load saved bubble position from localStorage after mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
          setPosition(clampPosition(parsed.x, parsed.y, floatingRef.current));
        }
      }
    } catch {}
  }, [storageKey]);

  // Keep bubble/window inside viewport on resize, orientation change, or open/minimize switch
  useEffect(() => {
    if (!position) return;
    const handleResize = () => {
      setPosition((prev) => (prev ? clampPosition(prev.x, prev.y, floatingRef.current) : prev));
    };
    const raf = window.requestAnimationFrame(handleResize);
    window.addEventListener("resize", handleResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", handleResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isMinimized]);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Ignore drags starting on action buttons inside header/minimized bar
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-no-drag='true']")) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const el = floatingRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    justDraggedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) > 6) {
      state.moved = true;
    }
    if (state.moved) {
      const next = clampPosition(state.originX + dx, state.originY + dy, floatingRef.current);
      setPosition(next);
    }
  };

  const handleDragPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);

    if (state.moved) {
      justDraggedRef.current = true;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      const finalPos = clampPosition(state.originX + dx, state.originY + dy, floatingRef.current);
      setPosition(finalPos);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(finalPos));
      } catch {}
      setTimeout(() => {
        justDraggedRef.current = false;
      }, 150);
    }
  };

  const positionClass = position
    ? ""
    : page === "pos"
    ? "bottom-4 right-4"
    : "bottom-6 right-6";

  const positionStyle: React.CSSProperties = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : {};

  const businessSlug = activeBusiness?.slug || "apotik-tamansari";
  const isPharmacy =
    activeBusiness?.type === "PHARMACY" ||
    businessSlug.includes("apotik") ||
    businessSlug.includes("apotek");

  // Inisialisasi pesan sambutan di awal
  useEffect(() => {
    if (messages.length === 0) {
      setMessages([
        {
          id: "welcome-msg",
          sender: "assistant",
          text: "Halo! Saya Asisten Apoteker Pintar Apotik Tamansari 🌿💊.\n\nAda keluhan atau gejala pasien yang ingin Anda tanyakan? Ketik keluhannya di bawah atau pilih saran cepat, saya akan carikan obat yang tersedia di stok apotek beserta aturan pakainya!",
          timestamp: new Date().toISOString(),
        },
      ]);
    }
  }, []);

  // Auto-scroll ke pesan terbaru
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen && !isMinimized) {
      scrollToBottom();
    }
  }, [messages, isOpen, isMinimized, isLoading]);

  // Focus textarea saat popup dibuka
  useEffect(() => {
    if (isOpen && !isMinimized) {
      setTimeout(() => textareaRef.current?.focus(), 150);
    }
  }, [isOpen, isMinimized]);

  if (!isPharmacy) return null;

  // Handler kirim pesan
  const handleSendMessage = async (customQuery?: string) => {
    const query = (customQuery || inputText).trim();
    if (!query || isLoading) return;

    const userMessageId = `msg-user-${Date.now()}`;
    const newUserMsg: ChatMessage = {
      id: userMessageId,
      sender: "user",
      text: query,
      timestamp: new Date().toISOString(),
    };

    const updatedHistory = [...messages, newUserMsg];
    setMessages(updatedHistory);
    setInputText("");
    setIsLoading(true);
    setNeedsApiKey(false);

    try {
      // Ambil 6 pesan terakhir untuk multi-turn context
      const chatHistoryPayload = updatedHistory
        .filter((m) => !m.isError && m.id !== "welcome-msg")
        .slice(-6)
        .map((m) => ({
          role: m.sender,
          content: m.text,
        }));

      const res = await fetch(`/api/b/${businessSlug}/ai-pharmacist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          complaint: query,
          history: chatHistoryPayload,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.needsApiKey) setNeedsApiKey(true);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: "assistant",
            text: data.message || "Maaf, terjadi gangguan saat menghubungi AI. Coba periksa koneksi atau API key.",
            timestamp: new Date().toISOString(),
            isError: true,
          },
        ]);
        return;
      }

      const aiResponse = data.data as AiPharmacistResponse;
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-ai-${Date.now()}`,
          sender: "assistant",
          text: aiResponse.medicalNote || "Berikut rekomendasi obat yang sesuai:",
          timestamp: new Date().toISOString(),
          data: aiResponse,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: "assistant",
          text: "Koneksi terputus. Pastikan server aktif dan coba beberapa saat lagi.",
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleResetChat = () => {
    if (window.confirm("Bersihkan seluruh riwayat obrolan?")) {
      setMessages([
        {
          id: `welcome-${Date.now()}`,
          sender: "assistant",
          text: "Riwayat obrolan dibersihkan. Ada keluhan pasien baru yang ingin dibantu rekomendasinya?",
          timestamp: new Date().toISOString(),
        },
      ]);
      setNeedsApiKey(false);
      setTimeout(() => textareaRef.current?.focus(), 100);
    }
  };

  return (
    <>
      {/* ── 1. FLOATING LAUNCHER BUTTON (Hanya jika popup tertutup, bisa digeser bebas) ── */}
      {!isOpen && (
        <div
          ref={floatingRef}
          style={positionStyle}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={handleDragPointerUp}
          onPointerCancel={handleDragPointerUp}
          onClick={() => {
            if (justDraggedRef.current) return;
            setIsOpen(true);
            setIsMinimized(false);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setIsOpen(true);
              setIsMinimized(false);
            }
          }}
          className={`fixed z-40 flex items-center gap-2 px-3 py-2.5 rounded-full shadow-xl text-white font-bold text-xs sm:text-sm select-none touch-none ${
            isDragging ? "cursor-grabbing scale-105 opacity-95" : "cursor-grab hover:scale-105 transition-transform duration-150"
          } ${positionClass} bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-600 border border-white/20`}
          title="Klik untuk buka chat • Seret untuk memindahkan posisi"
        >
          <GripVertical size={14} className="text-emerald-200/80 -mr-1 shrink-0" />
          <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <Bot size={15} className="text-white" />
          </div>
          <span className="tracking-wide whitespace-nowrap">Tanya Asisten Obat</span>
          {/* Online green indicator */}
          <span className="w-2.5 h-2.5 bg-emerald-300 rounded-full border border-white animate-pulse shrink-0" />
        </div>
      )}

      {/* ── 2. MINIMIZED FLOATING BAR (Jika jendela diminimalkan, bisa digeser bebas) ── */}
      {isOpen && isMinimized && (
        <div
          ref={floatingRef}
          style={positionStyle}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={handleDragPointerUp}
          onPointerCancel={handleDragPointerUp}
          onClick={() => {
            if (justDraggedRef.current) return;
            setIsMinimized(false);
          }}
          className={`fixed z-40 flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl shadow-xl text-white font-bold text-xs select-none touch-none ${
            isDragging ? "cursor-grabbing opacity-95" : "cursor-grab"
          } ${positionClass} bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 border border-emerald-500/50 w-72 max-w-[calc(100vw-16px)]`}
          title="Klik untuk membuka obrolan • Seret untuk memindahkan"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GripVertical size={14} className="text-emerald-300/70 shrink-0" />
            <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
              <Bot size={14} />
            </div>
            <div className="min-w-0">
              <p className="leading-tight text-white font-bold truncate">Asisten Apoteker AI</p>
              <p className="text-[10px] text-emerald-200 font-normal truncate">Klik buka • Seret pindah</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
            <Maximize2 size={14} className="text-emerald-200 hover:text-white cursor-pointer" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsOpen(false);
              }}
              className="p-1 hover:bg-white/20 rounded-md"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ── 3. FLOATING POPUP CHAT WINDOW (Non-modal, header bisa digeser bebas) ── */}
      {isOpen && !isMinimized && (
        <div
          ref={floatingRef}
          className={`fixed z-40 flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200/90 overflow-hidden ${
            isDragging ? "transition-none" : "animate-in fade-in slide-in-from-bottom-4"
          } ${positionClass} w-[420px] max-w-[calc(100vw-16px)] h-[580px] max-h-[calc(100vh-24px)]`}
          style={{ ...positionStyle, boxShadow: "0 20px 40px -12px rgba(0, 0, 0, 0.25)" }}
        >
          {/* Header Popup Bar (drag handle) */}
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerUp}
            onPointerCancel={handleDragPointerUp}
            className={`flex items-center justify-between px-3 py-2.5 bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800 text-white shrink-0 select-none touch-none ${
              isDragging ? "cursor-grabbing" : "cursor-grab"
            }`}
            title="Seret header ini untuk memindahkan jendela chat"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical size={14} className="text-emerald-200/70 shrink-0" />
              <div className="relative w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0 border border-white/20">
                <Bot size={17} className="text-emerald-100" />
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-emerald-800" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-bold text-xs sm:text-sm text-white truncate leading-tight">
                    Asisten Apoteker Pintar
                  </p>
                  <span className="bg-emerald-500/30 text-emerald-200 text-[9px] px-1.5 py-0.2 rounded-full font-semibold border border-emerald-400/30">
                    AI
                  </span>
                </div>
                <p className="text-[10px] text-emerald-200/90 truncate leading-tight">
                  Apotik Tamansari • Database Stok Aktif
                </p>
              </div>
            </div>

            {/* Window Controls */}
            <div className="flex items-center gap-0.5 shrink-0" data-no-drag="true">
              <button
                type="button"
                onClick={handleResetChat}
                className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center text-emerald-100 hover:text-white transition-colors"
                title="Hapus riwayat obrolan"
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center text-emerald-100 hover:text-white transition-colors"
                title="Perkecil ke pojok bawah"
              >
                <Minus size={15} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center text-emerald-100 hover:text-white transition-colors"
                title="Tutup jendela chat"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Quick Suggestions Chips Bar */}
          <div className="bg-slate-100/90 border-b border-slate-200 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            <span className="text-[10px] font-bold text-slate-500 px-1 shrink-0 flex items-center gap-1">
              <Sparkles size={11} className="text-emerald-600" /> Saran:
            </span>
            {QUICK_SUGGESTIONS.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleSendMessage(s.query)}
                disabled={isLoading}
                className="text-[11px] font-medium bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 px-2 py-0.5 rounded-full border border-slate-200 hover:border-emerald-300 transition-all shrink-0 active:scale-95 shadow-2xs"
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Messages Chat Area */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-gradient-to-b from-slate-50 to-white">
            {messages.map((msg) => {
              const isUser = msg.sender === "user";

              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-1.5 ${isUser ? "justify-end" : "justify-start"}`}
                >
                  {/* Avatar AI */}
                  {!isUser && (
                    <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mb-1 border border-emerald-200">
                      <Bot size={13} />
                    </div>
                  )}

                  {/* Bubble Container */}
                  <div
                    className={`max-w-[88%] text-xs space-y-2 ${
                      isUser
                        ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-2xl rounded-br-xs px-3.5 py-2.5 shadow-xs"
                        : msg.isError
                        ? "bg-red-50 border border-red-200 text-red-800 rounded-2xl rounded-bl-xs p-3 shadow-xs"
                        : "bg-white border border-slate-200 text-slate-800 rounded-2xl rounded-bl-xs p-3 shadow-xs"
                    }`}
                  >
                    {/* User Text */}
                    {isUser ? (
                      <p className="whitespace-pre-wrap leading-relaxed font-medium">
                        {msg.text}
                      </p>
                    ) : (
                      <>
                        {/* Assistant Conversational Note */}
                        <div className="text-slate-800 leading-relaxed whitespace-pre-wrap font-normal">
                          {msg.text}
                        </div>

                        {/* Setup API Key Help jika diperlukan */}
                        {needsApiKey && msg.isError && (
                          <div className="mt-2 p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-[11px] space-y-1">
                            <p className="font-bold flex items-center gap-1">
                              <KeyRound size={12} className="text-amber-700" />
                              Pengaturan Kunci API Gemini:
                            </p>
                            <p>
                              Tambahkan <code>GEMINI_API_KEY</code> di file <code>.env</code> atau pada tab
                              Environment Variables di Vercel Dashboard, lalu lakukan Redeploy.
                            </p>
                          </div>
                        )}

                        {/* Data Hasil Rekomendasi Farmasi */}
                        {msg.data && (
                          <div className="space-y-2 pt-1 border-t border-slate-100">
                            {/* Hal yang Perlu Ditanyakan ke Pasien */}
                            {msg.data.contraindications && (
                              <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-2 text-[11px] text-amber-900 leading-snug">
                                <span className="font-bold flex items-center gap-1 text-amber-800 mb-0.5">
                                  <AlertTriangle size={12} className="text-amber-600 shrink-0" />
                                  Perlu Ditanyakan ke Pasien:
                                </span>
                                {msg.data.contraindications}
                              </div>
                            )}

                            {/* Peringatan Obat Keras Keseluruhan */}
                            {msg.data.requiresPrescriptionOverall && (
                              <div className="bg-rose-50 border border-rose-200 rounded-lg p-2 text-[11px] text-rose-900 font-semibold flex items-start gap-1.5">
                                <ShieldAlert size={14} className="text-rose-600 shrink-0 mt-0.5" />
                                <span>
                                  Perhatian: Rekomendasi mengandung Obat Keras. Wajib dengan Resep Dokter / persetujuan Apoteker!
                                </span>
                              </div>
                            )}

                            {/* Daftar Kartu Obat */}
                            {msg.data.recommendedProducts && msg.data.recommendedProducts.length > 0 ? (
                              <div className="space-y-2 pt-1">
                                <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                                  <Pill size={12} className="text-emerald-600" />
                                  Obat Rekomendasi Apotik ({msg.data.recommendedProducts.length}):
                                </p>
                                {msg.data.recommendedProducts.map((p, idx) => (
                                  <RecommendedProductCard
                                    key={`${p.productId}-${idx}`}
                                    product={p}
                                    onAddToCart={onAddToCart}
                                  />
                                ))}
                              </div>
                            ) : (
                              <div className="text-center py-2 text-slate-500 text-[11px] italic">
                                Belum ada obat dengan stok mencukupi untuk keluhan ini di database apotek.
                              </div>
                            )}

                            {/* Disclaimer Edukasi */}
                            {msg.data.disclaimer && (
                              <p className="text-[10px] text-slate-400 italic pt-1 border-t border-slate-100 leading-tight">
                                ℹ️ {msg.data.disclaimer}
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Timestamp */}
                    <div
                      className={`text-[9px] flex items-center gap-1 pt-0.5 ${
                        isUser ? "text-emerald-100 justify-end" : "text-slate-400 justify-start"
                      }`}
                    >
                      <Clock size={9} />
                      <span>{formatTime(msg.timestamp)}</span>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Typing / Loading Indicator */}
            {isLoading && (
              <div className="flex items-end gap-1.5 justify-start">
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mb-1 border border-emerald-200">
                  <Bot size={13} />
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-xs px-3.5 py-2.5 shadow-xs flex items-center gap-2 text-xs text-slate-600">
                  <Loader2 size={14} className="animate-spin text-emerald-600" />
                  <span className="font-medium animate-pulse">
                    Menganalisis stok obat Apotik Tamansari...
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Chat Input Bar */}
          <div className="p-2.5 bg-white border-t border-slate-200 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-1.5"
            >
              <textarea
                ref={textareaRef}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Tulis keluhan atau tanya obat... (Enter untuk kirim)"
                rows={1}
                disabled={isLoading}
                className="flex-1 text-xs border border-slate-300 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:opacity-50 placeholder:text-slate-400 max-h-20 leading-relaxed bg-slate-50/50 focus:bg-white transition-colors"
                style={{ minHeight: "36px" }}
              />

              <Button
                type="submit"
                size="sm"
                disabled={!inputText.trim() || isLoading}
                className="h-9 w-9 p-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 disabled:opacity-40 transition-all shadow-xs"
                title="Kirim pesan"
              >
                {isLoading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Send size={15} />
                )}
              </Button>
            </form>
            <div className="flex items-center justify-between text-[10px] text-slate-400 px-1 mt-1">
              <span>Shift+Enter untuk baris baru</span>
              <span className="text-emerald-700 font-medium">Auto-stok POS Apotik</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
