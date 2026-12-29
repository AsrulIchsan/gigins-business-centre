"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import {
  StoreProduct,
  StoreCustomer,
  StoreCartItem,
  CustomerVitalRegistration,
} from "./store-data";

interface StoreContextType {
  customer: StoreCustomer | null;
  isLoggedIn: boolean;
  cart: StoreCartItem[];
  cartCount: number;
  cartTotal: number;
  addToCart: (product: StoreProduct, qty?: number) => void;
  removeFromCart: (productId: string) => void;
  updateCartQty: (productId: string, qty: number) => void;
  clearCart: () => void;
  registerCustomer: (
    data: CustomerVitalRegistration
  ) => Promise<{ success: boolean; customer?: StoreCustomer; message: string }>;
  loginCustomer: (
    phoneOrEmail: string,
    password?: string
  ) => Promise<{ success: boolean; customer?: StoreCustomer; message: string }>;
  logoutCustomer: () => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

const CUSTOMER_STORAGE_KEY = "apotik_tamansari_customer";
const CART_STORAGE_KEY = "apotik_tamansari_cart";

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [customer, setCustomer] = useState<StoreCustomer | null>(null);
  const [cart, setCart] = useState<StoreCartItem[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);

  useEffect(() => {
    try {
      const savedCustomer = localStorage.getItem(CUSTOMER_STORAGE_KEY);
      if (savedCustomer) {
        setCustomer(JSON.parse(savedCustomer));
      }

      const savedCart = localStorage.getItem(CART_STORAGE_KEY);
      if (savedCart) {
        setCart(JSON.parse(savedCart));
      }
    } catch (err) {
      console.error("Failed to load store storage:", err);
    } finally {
      setIsInitialized(true);
    }
  }, []);

  useEffect(() => {
    if (!isInitialized) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch (err) {
      console.error("Failed to save cart:", err);
    }
  }, [cart, isInitialized]);

  const addToCart = (product: StoreProduct, qty = 1) => {
    setCart((prev) => {
      const existingIndex = prev.findIndex((item) => item.product.id === product.id);
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + qty,
        };
        return updated;
      }
      return [...prev, { product, quantity: qty }];
    });
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const updateCartQty = (productId: string, qty: number) => {
    if (qty <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, quantity: qty } : item
      )
    );
  };

  const clearCart = () => {
    setCart([]);
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0
  );

  // Customer registration persisted in Neon Postgres via /api/store/auth
  const registerCustomer = async (data: CustomerVitalRegistration) => {
    try {
      if (!data.name?.trim()) {
        return { success: false, message: "Nama lengkap wajib diisi." };
      }
      if (!data.phone?.trim()) {
        return { success: false, message: "Nomor HP / WhatsApp wajib diisi." };
      }
      if (!data.address?.trim()) {
        return { success: false, message: "Alamat pengiriman wajib diisi." };
      }
      if (!data.password || data.password.length < 6) {
        return { success: false, message: "Kata sandi wajib diisi minimal 6 karakter." };
      }

      const res = await fetch("/api/store/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REGISTER",
          name: data.name.trim(),
          phone: data.phone.trim(),
          address: data.address.trim(),
          email: data.email?.trim() || "",
          password: data.password,
        }),
      });
      const result = await res.json();

      if (!res.ok || !result.success || !result.customer) {
        return {
          success: false,
          message: result.message || "Gagal mendaftar akun.",
        };
      }

      const savedCustomer: StoreCustomer = result.customer;
      localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(savedCustomer));
      setCustomer(savedCustomer);

      return {
        success: true,
        customer: savedCustomer,
        message: result.message,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || "Gagal terhubung ke server saat pendaftaran.",
      };
    }
  };

  // Customer login strictly verified by Neon Postgres + bcrypt via /api/store/auth
  const loginCustomer = async (phoneOrEmail: string, password?: string) => {
    try {
      if (!phoneOrEmail?.trim()) {
        return { success: false, message: "Masukkan No. HP atau Email Anda." };
      }
      if (!password) {
        return { success: false, message: "Kata sandi wajib diisi." };
      }

      const res = await fetch("/api/store/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "LOGIN",
          phoneOrEmail: phoneOrEmail.trim(),
          password,
        }),
      });
      const result = await res.json();

      if (!res.ok || !result.success || !result.customer) {
        return {
          success: false,
          message: result.message || "Nomor HP/email atau kata sandi salah.",
        };
      }

      const loggedInCustomer: StoreCustomer = result.customer;
      setCustomer(loggedInCustomer);
      localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(loggedInCustomer));

      return {
        success: true,
        customer: loggedInCustomer,
        message: result.message,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || "Gagal terhubung ke server saat masuk.",
      };
    }
  };

  const logoutCustomer = () => {
    setCustomer(null);
    try {
      localStorage.removeItem(CUSTOMER_STORAGE_KEY);
    } catch {}
  };

  return (
    <StoreContext.Provider
      value={{
        customer,
        isLoggedIn: !!customer,
        cart,
        cartCount,
        cartTotal,
        addToCart,
        removeFromCart,
        updateCartQty,
        clearCart,
        registerCustomer,
        loginCustomer,
        logoutCustomer,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error("useStore must be used within a StoreProvider");
  }
  return context;
}
