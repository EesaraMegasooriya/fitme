'use client';

import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';
export interface Toast { id: string; tone: ToastTone; title: string; description?: string; action?: { label: string; onClick: () => void } }
export interface ConfirmOptions { title: string; description?: string; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'default' }

interface UIState {
  toasts: Toast[];
  confirm: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  uploadOpen: boolean;
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  openConfirm: (o: ConfirmOptions) => Promise<boolean>;
  closeConfirm: (ok: boolean) => void;
  setUploadOpen: (open: boolean) => void;
}

let seq = 0;
export const useUI = create<UIState>()((set, get) => ({
  toasts: [],
  confirm: null,
  uploadOpen: false,
  pushToast: (t) => {
    const id = `t${++seq}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(() => get().dismissToast(id), t.tone === 'error' ? 6500 : 4000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  openConfirm: (o) => new Promise<boolean>((resolve) => set({ confirm: { ...o, resolve } })),
  closeConfirm: (ok) => { get().confirm?.resolve(ok); set({ confirm: null }); },
  setUploadOpen: (uploadOpen) => set({ uploadOpen }),
}));

export const toast = {
  success: (title: string, description?: string, action?: Toast['action']) => useUI.getState().pushToast({ tone: 'success', title, description, action }),
  error: (title: string, description?: string) => useUI.getState().pushToast({ tone: 'error', title, description }),
  info: (title: string, description?: string, action?: Toast['action']) => useUI.getState().pushToast({ tone: 'info', title, description, action }),
};

export const confirmDialog = (o: ConfirmOptions) => useUI.getState().openConfirm(o);
