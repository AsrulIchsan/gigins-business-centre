import { create } from "zustand";

export interface AiCartProductPayload {
  productId: string;
  name: string;
  price: number;
  baseUnit: string;
}

type AddToCartHandler = (product: AiCartProductPayload) => void;

interface AiPharmacistStore {
  isOpen: boolean;
  onAddToCart: AddToCartHandler | null;
  toggle: () => void;
  open: () => void;
  close: () => void;
  setOnAddToCart: (handler: AddToCartHandler | null) => void;
}

export const useAiPharmacistStore = create<AiPharmacistStore>((set) => ({
  isOpen: false,
  onAddToCart: null,
  toggle: () => set((state) => ({ isOpen: !state.isOpen })),
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
  setOnAddToCart: (handler) => set({ onAddToCart: handler }),
}));
