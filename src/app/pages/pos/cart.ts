import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../core/auth.service';
import { Product, SaleUnit } from '../../core/models';
import { round2, round3 } from '../../core/money';

export interface CartLine {
  key: number;
  productId: string | null;
  name: string;
  saleUnit: SaleUnit;
  unitPrice: number;
  quantity: number;
  /** Precio tipeado en la venta (Varios, SUBE, recargas): se envía como unitPrice. */
  customPrice: boolean;
}

/** Dónde se guarda la venta en curso: sessionStorage (por pestaña) sobrevive a una recarga de la página. */
const STORAGE_KEY = 'benqui.cart';

interface StoredCart {
  /** Usuario y negocio dueños de la venta: si no coinciden, no se recupera. */
  owner: string;
  seq: number;
  lines: CartLine[];
  discount: number;
  lastKey: number | null;
}

/**
 * Venta en curso. Vive en un servicio para no perderla al cambiar de pantalla y se guarda en
 * sessionStorage para no perderla si la página se recarga (F5, Chrome descarta la pestaña, etc.).
 */
@Injectable({ providedIn: 'root' })
export class Cart {
  private seq = 0;
  readonly lines = signal<CartLine[]>([]);
  readonly discount = signal(0);
  /** Última línea tocada (se resalta y es la que cambia con +/−). */
  readonly lastKey = signal<number | null>(null);

  readonly count = computed(() => this.lines().reduce((t, l) => t + (l.saleUnit === 'KG' ? 1 : l.quantity), 0));
  readonly subtotal = computed(() => round2(this.lines().reduce((t, l) => t + lineTotal(l), 0)));
  readonly total = computed(() => round2(Math.max(0, this.subtotal() - this.discount())));
  readonly isEmpty = computed(() => this.lines().length === 0);

  constructor() {
    const auth = inject(AuthService);
    // Texto (no el objeto usuario): renovar el token crea un usuario nuevo, pero no cambia de dueño.
    const owner = computed(() => {
      const u = auth.user();
      const b = auth.business();
      return u && b ? `${u.id}:${b.id}` : null;
    });
    // La venta en curso es de quien la cargó: al cambiar de usuario o negocio se vacía.
    // Al entrar (o recargar) se recupera la que estaba guardada si es del mismo usuario y negocio.
    effect(() => {
      const o = owner();
      untracked(() => {
        const saved = o ? readStored() : null;
        if (saved?.owner === o) this.restore(saved);
        else this.clear();
        // Sin sesión (salió): la venta guardada no queda para el próximo que entre en esta pestaña.
        if (!o) removeStored();
      });
    });
    effect(() => {
      const o = owner();
      const lines = this.lines();
      const discount = this.discount();
      const lastKey = this.lastKey();
      if (!o) return;
      try {
        if (!lines.length) removeStored();
        else sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ owner: o, seq: this.seq, lines, discount, lastKey } satisfies StoredCart));
      } catch {
        // Sin almacenamiento (modo privado lleno, etc.): la venta sigue en memoria.
      }
    });
  }

  add(p: Product, quantity = 1, price?: number): void {
    const custom = price != null;
    const existing = !custom && p.saleUnit === 'UNIT' ? this.lines().find((l) => l.productId === p.id && !l.customPrice) : undefined;
    if (existing) {
      this.setQty(existing.key, existing.quantity + quantity);
      return;
    }
    this.push({ productId: p.id, name: p.name, saleUnit: p.saleUnit, unitPrice: price ?? p.salePrice, quantity: round3(quantity), customPrice: custom });
  }

  addMisc(description: string, price: number, quantity = 1): void {
    this.push({ productId: null, name: description || 'Varios', saleUnit: 'UNIT', unitPrice: price, quantity, customPrice: true });
  }

  setQty(key: number, quantity: number): void {
    if (quantity <= 0) return this.remove(key);
    this.lines.update((ls) => ls.map((l) => (l.key === key ? { ...l, quantity: round3(quantity) } : l)));
    this.lastKey.set(key);
  }

  remove(key: number): void {
    this.lines.update((ls) => ls.filter((l) => l.key !== key));
    if (this.lastKey() === key) this.lastKey.set(this.lines().at(-1)?.key ?? null);
    if (this.isEmpty()) this.discount.set(0);
  }

  clear(): void {
    this.lines.set([]);
    this.discount.set(0);
    this.lastKey.set(null);
  }

  private restore(c: StoredCart): void {
    this.seq = Math.max(c.seq, ...c.lines.map((l) => l.key));
    this.lines.set(c.lines);
    this.discount.set(c.discount);
    this.lastKey.set(c.lastKey);
  }

  private push(l: Omit<CartLine, 'key'>): void {
    const key = ++this.seq;
    this.lines.update((ls) => [...ls, { ...l, key }]);
    this.lastKey.set(key);
  }
}

function readStored(): StoredCart | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as StoredCart | null;
    return c && typeof c.owner === 'string' && Array.isArray(c.lines) ? c : null;
  } catch {
    return null;
  }
}

function removeStored(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Sin almacenamiento: nada que borrar.
  }
}

export const lineTotal = (l: CartLine) => round2(l.quantity * l.unitPrice);
