import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { CashApi, CatalogApi, CustomersApi } from './api';
import { BusinessSettings, CashElsewhere, CashStatus, CashSummary, Category, Customer, PaymentMethod, Product, SaleEffects } from './models';
import { norm } from './text';


/**
 * Catálogo en memoria: productos, categorías, medios de pago y configuración.
 * Se carga una vez al entrar (GET /bootstrap, que trae también la caja) y después se actualiza solo
 * con lo que cambió: el stock que devuelve cada venta y GET /products?updatedSince= (`sync`).
 */
@Injectable({ providedIn: 'root' })
export class CatalogStore {
  private readonly catalog = inject(CatalogApi);
  private readonly cash = inject(CashStore);
  /** serverTime de la última consulta de productos: desde ahí pide los cambios. */
  private since: string | null = null;
  private syncing = false;
  private lastSync = 0;

  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly paymentMethods = signal<PaymentMethod[]>([]);
  readonly settings = signal<BusinessSettings | null>(null);
  readonly loaded = signal(false);

  readonly activeProducts = computed(() => this.products().filter((p) => p.isActive));
  /** Los que se venden en la sucursal actual (un producto puede no venderse en alguna sucursal). */
  readonly sellableProducts = computed(() => this.activeProducts().filter((p) => p.availableHere !== false));
  readonly activeCategories = computed(() => this.categories().filter((c) => c.isActive));
  readonly activePaymentMethods = computed(() => this.paymentMethods().filter((m) => m.isActive));
  readonly categoryById = computed(() => new Map(this.categories().map((c) => [c.id, c])));
  readonly lowStock = computed(() => this.sellableProducts().filter((p) => p.trackStock && p.minStock != null && p.stock <= p.minStock));

  /** Índices para el lector de código de barras y el código corto. */
  private readonly byBarcode = computed(() => new Map(this.activeProducts().filter((p) => p.barcode).map((p) => [p.barcode!, p])));
  private readonly byCode = computed(() => new Map(this.activeProducts().filter((p) => p.code).map((p) => [p.code!.toUpperCase(), p])));

  /** Todo de una vez (GET /bootstrap): productos, categorías, medios de pago, configuración y caja. */
  load(): Observable<void> {
    return this.catalog.bootstrap().pipe(
      tap((r) => {
        this.products.set(r.products);
        this.categories.set(r.categories);
        this.paymentMethods.set(r.paymentMethods);
        this.settings.set(r.settings);
        this.cash.applyStatus(r.cashStatus);
        this.since = r.serverTime;
        this.lastSync = Date.now();
        this.loaded.set(true);
      }),
      map(() => undefined),
    );
  }

  /**
   * Trae solo los productos que cambiaron desde la última consulta (también el stock que movieron
   * otras cajas) y los mezcla. Reemplaza volver a pedir el catálogo entero después de cada cambio.
   */
  sync(): void {
    if (this.syncing) return;
    if (!this.since) {
      this.catalog.products().subscribe((p) => this.products.set(p));
      return;
    }
    this.syncing = true;
    this.catalog.productsSince(this.since).subscribe({
      next: (d) => {
        this.syncing = false;
        this.since = d.serverTime;
        this.lastSync = Date.now();
        if (!d.products.length && !d.deletedIds.length) return;
        const changed = new Map(d.products.map((p) => [p.id, p]));
        const gone = new Set(d.deletedIds);
        this.products.update((all) => {
          const kept = all.filter((p) => !gone.has(p.id)).map((p) => changed.get(p.id) ?? p);
          const known = new Set(all.map((p) => p.id));
          return [...kept, ...d.products.filter((p) => !known.has(p.id) && !gone.has(p.id))];
        });
      },
      error: () => (this.syncing = false),
    });
  }

  /** Sincroniza si pasó un rato desde la última vez (al volver a la pestaña). */
  syncIfStale(ms = 60_000): void {
    if (this.loaded() && Date.now() - this.lastSync > ms) this.sync();
  }

  /** Stock nuevo que devolvió una venta o anulación. */
  applyStock(list: { productId: string; stock: number }[] | undefined): void {
    if (!list?.length) return;
    const next = new Map(list.map((s) => [s.productId, s.stock]));
    this.products.update((all) => all.map((p) => (next.has(p.id) ? { ...p, stock: next.get(p.id)! } : p)));
  }

  /** Alta o edición de un producto con la respuesta de la API. */
  upsertProduct(p: Product): void {
    this.products.update((all) => (all.some((x) => x.id === p.id) ? all.map((x) => (x.id === p.id ? p : x)) : [...all, p]));
  }

  upsertCategory(c: Category): void {
    this.categories.update((all) =>
      (all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? c : x)) : [...all, c]).sort((a, b) => a.order - b.order),
    );
  }

  /** Categoría borrada: sus productos quedan sin categoría (igual que en la API). */
  removeCategory(id: string): void {
    this.categories.update((all) => all.filter((c) => c.id !== id));
    this.products.update((all) => all.map((p) => (p.categoryId === id ? { ...p, categoryId: null } : p)));
  }

  /** Aplica lo que devolvió una venta o anulación: stock, caja y deuda del cliente. */
  applySale(e: SaleEffects, customers?: CustomersStore): void {
    this.applyStock(e.stock);
    if (e.cash !== undefined) this.cash.set(e.cash);
    if (e.customer && customers) customers.setBalance(e.customer.id, e.customer.balance);
  }

  /** Coincidencia exacta por código de barras o código corto (lo que manda el lector o se tipea). */
  findByCode(raw: string): Product | null {
    const s = raw.trim();
    if (!s) return null;
    return this.byBarcode().get(s) ?? this.byCode().get(s.toUpperCase()) ?? null;
  }

  /** Búsqueda para vender (solo los que se venden acá) por nombre (todas las palabras, sin acentos), código o código de barras parcial. */
  search(raw: string, limit = 60): Product[] {
    const words = norm(raw.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return this.sellableProducts()
      .filter((p) => {
        const hay = norm(`${p.name} ${p.code ?? ''} ${p.barcode ?? ''}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, limit);
  }

  category(id: string | null | undefined): Category | undefined {
    return id ? this.categoryById().get(id) : undefined;
  }
}

/**
 * Clientes en memoria: se cargan al entrar a Vender y los reusan el modal de pago (fiado) y la pantalla Clientes.
 * Se actualiza al crear/editar/borrar un cliente y después de cada movimiento que cambia lo que debe.
 */
@Injectable({ providedIn: 'root' })
export class CustomersStore {
  private readonly api = inject(CustomersApi);

  readonly customers = signal<Customer[]>([]);
  readonly loaded = signal(false);

  load(): Observable<Customer[]> {
    return this.api.list().pipe(
      tap((r) => {
        this.customers.set(r);
        this.loaded.set(true);
      }),
    );
  }

  /** Recarga en segundo plano (saldos que cambian por ventas fiadas, pagos o anulaciones). */
  refresh(): void {
    this.load().subscribe({ error: () => undefined });
  }

  /** Carga solo si todavía no se trajo. */
  ensureLoaded(): void {
    if (!this.loaded()) this.refresh();
  }

  /** Alta o edición: actualiza el listado sin volver a pedirlo. */
  upsert(c: Customer): void {
    this.customers.update((all) => (all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? c : x)) : [...all, c]));
  }

  remove(id: string): void {
    this.customers.update((all) => all.filter((x) => x.id !== id));
  }

  /** Deuda nueva que devolvió una venta, anulación o cobro. */
  setBalance(id: string, balance: number): void {
    this.customers.update((all) => all.map((x) => (x.id === id ? { ...x, balance } : x)));
  }

  /** Por nombre o documento (todas las palabras, sin acentos) o por teléfono (3+ dígitos). */
  search(raw: string): Customer[] {
    const words = norm(raw.trim()).split(/\s+/).filter(Boolean);
    const digits = raw.replace(/\D/g, '');
    if (!words.length) return this.customers();
    return this.customers().filter((c) => {
      const hay = norm(`${c.name} ${c.document ?? ''}`);
      return words.every((w) => hay.includes(w)) || (digits.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(digits));
    });
  }
}

/** Estado de la caja abierta (null = cerrada). */
@Injectable({ providedIn: 'root' })
export class CashStore {
  private readonly api = inject(CashApi);
  readonly current = signal<CashSummary | null>(null);
  /** Una caja por persona en todo el negocio: si está abierta en otra sucursal, acá no se puede operar. */
  readonly openElsewhere = signal<CashElsewhere | null>(null);
  readonly loaded = signal(false);
  readonly isOpen = computed(() => !!this.current());

  refresh(): void {
    this.api.status().subscribe((s) => this.applyStatus(s));
  }

  applyStatus(s: CashStatus): void {
    this.current.set(s.current);
    this.openElsewhere.set(s.current ? null : s.openElsewhere);
    this.loaded.set(true);
  }

  set(c: CashSummary | null): void {
    this.current.set(c);
    if (c) this.openElsewhere.set(null);
    this.loaded.set(true);
  }
}
