import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { CashApi, SalesApi } from '../../core/api';
import { Product, Sale } from '../../core/models';
import { MoneyPipe, QtyPipe, parseAmount } from '../../core/money';
import { CashStore, CatalogStore, CustomersStore } from '../../core/stores';
import { TicketPrinter } from '../../core/ticket';
import { Icon } from '../../shared/icon';
import { Modal } from '../../shared/modal';
import { ProductThumb } from '../../shared/product-thumb';
import { DialogService } from '../../shared/dialog';
import { TourService } from '../../shared/tour';
import { ToastService } from '../../shared/toast';
import { Cart, lineTotal } from './cart';
import { PaymentModal, PaymentResult } from './payment-modal';
import { VariableItemModal, VariableItemResult } from './variable-item-modal';
import { NumberField } from '../../shared/number-field';
import { BranchSwitcher } from '../../shared/branch-switcher';
import { AuthService } from '../../core/auth.service';
import { RouterLink } from '@angular/router';
import { CategoryIcon } from '../../shared/category-icon';

const FAVORITES = '__fav';
const ALL = '__all';

@Component({
  selector: 'app-pos',
  imports: [CategoryIcon, RouterLink, NumberField, FormsModule, DatePipe, Icon, Modal, ProductThumb, MoneyPipe, QtyPipe, PaymentModal, VariableItemModal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pos.html',
  styleUrl: './pos.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class Pos {
  protected readonly catalog = inject(CatalogStore);
  protected readonly cash = inject(CashStore);
  protected readonly cart = inject(Cart);
  private readonly salesApi = inject(SalesApi);
  private readonly cashApi = inject(CashApi);
  private readonly printer = inject(TicketPrinter);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  private readonly tour = inject(TourService);
  private readonly customers = inject(CustomersStore);
  protected readonly branches = inject(BranchSwitcher);
  protected readonly auth = inject(AuthService);

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('search');
  /** Pestañas de categorías: sin barra de desplazamiento, con flechas cuando no entran. */
  private readonly tabsEl = viewChild<ElementRef<HTMLElement>>('tabs');
  protected readonly tabsLeft = signal(false);
  protected readonly tabsRight = signal(false);
  protected readonly lineTotal = lineTotal;
  protected readonly FAVORITES = FAVORITES;
  protected readonly ALL = ALL;

  protected readonly query = signal('');
  protected readonly tab = signal<string>(FAVORITES);
  /** Producto que necesita peso o precio antes de agregarse (null + open = "Varios"). */
  protected readonly variable = signal<{ product: Product | null } | null>(null);
  protected readonly paying = signal(false);
  protected readonly busy = signal(false);
  protected readonly lastSale = signal<Sale | null>(null);
  protected readonly discountOpen = signal(false);
  protected readonly editQty = signal<number | null>(null);
  /** Unidad de la línea cuya cantidad se está editando (por kilo admite 3 decimales). */
  protected readonly editingUnit = computed(() => this.cart.lines().find((l) => l.key === this.editQty())?.saleUnit ?? 'UNIT');
  /** Resalta la tarjeta "Abrir caja" cuando se intenta vender con la caja cerrada. */
  protected readonly flashCash = signal(false);
  /** Modal para abrir la caja (se abre desde el aviso de arriba o al intentar vender con la caja cerrada). */
  protected readonly cashOpening = signal(false);
  /** Pantalla táctil (celular o tablet): no se enfoca solo el buscador. */
  private readonly touch = window.matchMedia('(pointer: coarse)').matches;
  /** Pantalla de celular (misma medida que el CSS): ahí el aviso de caja va en la franja de abajo. */
  private readonly mobileQuery = window.matchMedia('(max-width: 720px)');
  protected readonly mobile = signal(this.mobileQuery.matches);
  protected openingRaw = '';
  protected discountRaw = '';
  protected qtyRaw = '';

  protected readonly cashRequired = computed(() => !!this.catalog.settings()?.requireCashSession && this.cash.loaded() && !this.cash.isOpen());
  /** Su caja está abierta en otra sucursal: acá no puede vender (aunque la caja no sea obligatoria). */
  protected readonly cashElsewhere = this.cash.openElsewhere;
  /** Suscripción vencida: el sistema queda en solo lectura, no se puede vender. */
  protected readonly expired = this.auth.isExpired;
  protected readonly cashBlocked = computed(() => this.expired() || !!this.cashElsewhere() || this.cashRequired());
  protected readonly modalOpen = computed(() => !!this.variable() || this.paying() || !!this.lastSale() || this.discountOpen() || this.editQty() != null || this.cashOpening());

  /** Cuánto de cada producto ya está en la venta: se muestra en su tarjeta. */
  protected readonly inCart = computed(() => {
    const m = new Map<string, number>();
    for (const l of this.cart.lines()) if (l.productId) m.set(l.productId, (m.get(l.productId) ?? 0) + l.quantity);
    return m;
  });

  protected readonly visible = computed(() => {
    const q = this.query().trim();
    if (q) return this.catalog.search(q.replace(/^\d+\s*\*\s*/, ''));
    const t = this.tab();
    const all = this.catalog.sellableProducts();
    if (t === FAVORITES) return all.filter((p) => p.isFavorite);
    if (t === ALL) return [...all].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return all.filter((p) => p.categoryId === t).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  constructor() {
    // Los clientes se traen una vez al entrar: el modal de fiado los reusa sin volver a pedirlos.
    this.customers.refresh();
    afterNextRender(() => this.focusSearch());
    // Al agregar o cambiar un producto, la lista de la venta baja hasta él (en el celular la lista es corta).
    effect(() => {
      if (this.cart.lastKey() == null) return;
      setTimeout(() => document.querySelector('app-pos .line.last')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    });
    // Las pestañas se recrean al buscar y volver: se observa cada vez su tamaño para mostrar u ocultar las flechas.
    const observer = new ResizeObserver(() => this.updateTabArrows());
    effect(() => {
      observer.disconnect();
      const el = this.tabsEl()?.nativeElement;
      this.catalog.activeCategories();
      if (!el) return;
      observer.observe(el);
      queueMicrotask(() => this.updateTabArrows());
    });
    const onMedia = (e: MediaQueryListEvent) => this.mobile.set(e.matches);
    this.mobileQuery.addEventListener('change', onMedia);
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      this.mobileQuery.removeEventListener('change', onMedia);
    });
  }

  // ---------- Pestañas de categorías ----------

  protected updateTabArrows(): void {
    const el = this.tabsEl()?.nativeElement;
    if (!el) return;
    this.tabsLeft.set(el.scrollLeft > 2);
    this.tabsRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }

  protected scrollTabs(dir: 1 | -1): void {
    const el = this.tabsEl()?.nativeElement;
    el?.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' });
  }

  /** Rueda del mouse (vertical) sobre las pestañas: las desplaza de costado. */
  protected onTabsWheel(e: WheelEvent): void {
    const el = this.tabsEl()?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
  }

  // ---------- Buscador / lector ----------

  /**
   * Enter en el buscador. Acepta código de barras, código corto o nombre,
   * y un multiplicador adelante: "3*12" agrega 3 del producto de código 12.
   */
  protected onEnter(): void {
    const raw = this.query().trim();
    if (raw && !this.ensureCashOpen()) {
      this.query.set('');
      return;
    }
    if (!raw) {
      if (!this.cart.isEmpty()) this.checkout();
      return;
    }
    const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*\*\s*(.+)$/);
    const times = m ? (parseAmount(m[1]) ?? 1) : 1;
    const term = m ? m[2] : raw;
    const exact = this.catalog.findByCode(term);
    if (exact?.availableHere === false) {
      this.toast.warning(`${exact.name} no se vende en esta sucursal.`);
      this.query.set('');
      return;
    }
    const found = exact ?? (this.visible().length === 1 ? this.visible()[0] : null);
    if (found) {
      this.pick(found, times);
      this.query.set('');
    } else if (!this.visible().length) {
      this.toast.error(`No encontramos "${term}". Revisá el código o buscá por nombre.`);
      this.query.set('');
    }
  }

  protected pick(p: Product, times = 1): void {
    if (!this.ensureCashOpen()) return;
    if (p.saleUnit === 'KG' || !(p.salePrice > 0)) {
      this.variable.set({ product: p });
      return;
    }
    this.cart.add(p, times);
    this.focusSearch();
  }

  protected openMisc(): void {
    if (this.ensureCashOpen()) this.variable.set({ product: null });
  }

  /**
   * Con la caja cerrada no se puede vender: avisa qué hacer y resalta la tarjeta para abrirla,
   * en vez de agregar productos a una venta que después no se va a poder cobrar.
   */
  protected isToday(iso: string): boolean {
    return new Date(iso).toDateString() === new Date().toDateString();
  }

  private ensureCashOpen(): boolean {
    if (!this.cashBlocked()) return true;
    const other = this.cashElsewhere();
    if (this.expired())
      this.toast.warning(this.auth.isOwner() ? 'Tu suscripción venció: no se puede vender hasta que pagues el plan.' : 'La suscripción del negocio venció: no se puede vender. Avisale al dueño del negocio.');
    else if (other) this.toast.warning(`Tu caja está abierta en ${other.branchName}. Cambiá a esa sucursal o cerrala para vender acá.`);
    else if (this.mobile()) {
      // Celular: solo falta abrir la caja, se pide el cambio inicial directamente.
      this.cashOpening.set(true);
      return false;
    } else this.toast.warning('No tenés la caja abierta. Escribí con cuánto cambio arrancás y tocá "Abrir caja" para empezar a vender.');
    this.flashCash.set(false);
    setTimeout(() => {
      this.flashCash.set(true);
      document.querySelector<HTMLInputElement>('[data-tour=cash-open] input')?.focus();
    });
    setTimeout(() => this.flashCash.set(false), 1600);
    return false;
  }

  protected onVariable(r: VariableItemResult): void {
    const p = this.variable()?.product;
    if (p) this.cart.add(p, r.quantity, p.saleUnit === 'KG' ? undefined : r.price);
    else this.cart.addMisc(r.description ?? 'Varios', r.price ?? 0);
    this.closeModals();
  }

  // ---------- Carrito ----------

  /** Botón − de la tarjeta: uno menos de la última línea de ese producto (por kilo, la quita). */
  protected decrease(p: Product): void {
    const l = [...this.cart.lines()].reverse().find((x) => x.productId === p.id);
    if (!l) return;
    if (l.saleUnit === 'KG') this.cart.remove(l.key);
    else this.cart.setQty(l.key, l.quantity - 1);
    this.focusSearch();
  }

  protected step(key: number, delta: number): void {
    const l = this.cart.lines().find((x) => x.key === key);
    if (l) this.cart.setQty(key, l.quantity + delta);
  }

  protected openQty(key: number): void {
    const l = this.cart.lines().find((x) => x.key === key);
    if (!l) return;
    this.qtyRaw = String(l.quantity).replace('.', ',');
    this.editQty.set(key);
  }

  protected saveQty(): void {
    const v = parseAmount(this.qtyRaw);
    const key = this.editQty();
    if (key != null && v != null && v >= 0) this.cart.setQty(key, v);
    this.closeModals();
  }

  protected openDiscount(): void {
    this.discountRaw = this.cart.discount() ? String(this.cart.discount()) : '';
    this.discountOpen.set(true);
  }

  /** Acepta importe ("500") o porcentaje ("10%"). */
  protected saveDiscount(): void {
    const raw = this.discountRaw.trim();
    const pct = raw.endsWith('%');
    const v = parseAmount(raw.replace('%', '')) ?? 0;
    const amount = pct ? Math.round((this.cart.subtotal() * v) / 100) : v;
    if (amount < 0 || amount > this.cart.subtotal()) {
      this.toast.error('El descuento no puede superar el subtotal.');
      return;
    }
    this.cart.discount.set(amount);
    this.closeModals();
  }

  protected async cancelSale(): Promise<void> {
    if (this.cart.isEmpty()) return;
    const ok = await this.dialog.confirm({
      title: '¿Cancelar la venta?',
      message: 'Se quitan todos los productos de la venta en curso.',
      confirmText: 'Sí, cancelar venta',
      cancelText: 'Seguir vendiendo',
      tone: 'danger',
    });
    if (ok) this.cart.clear();
    this.focusSearch();
  }

  // ---------- Cobro ----------

  protected checkout(): void {
    if (this.cart.isEmpty() || this.modalOpen()) return;
    if (this.cashBlocked()) {
      this.ensureCashOpen();
      return;
    }
    this.paying.set(true);
  }

  protected confirmPayment(r: PaymentResult): void {
    this.busy.set(true);
    this.salesApi
      .create({
        customerId: r.customerId,
        discountAmount: this.cart.discount(),
        notes: null,
        items: this.cart.lines().map((l) => ({
          productId: l.productId,
          description: l.productId ? undefined : l.name,
          quantity: l.quantity,
          unitPrice: l.customPrice ? l.unitPrice : undefined,
        })),
        payments: r.payments,
      })
      .subscribe({
        next: (sale) => {
          this.busy.set(false);
          this.paying.set(false);
          this.cart.clear();
          // Venta nueva desde cero: sin la búsqueda anterior, con la grilla completa.
          this.query.set('');
          this.lastSale.set(sale);
          // La respuesta trae el stock nuevo, la caja y la deuda del cliente: no se vuelve a pedir nada.
          this.catalog.applySale(sale, this.customers);
          this.catalog.settings.update((s) => (s ? { ...s, nextSaleNumber: sale.number + 1 } : s));
          if (this.catalog.settings()?.printTicket === 'ALWAYS') this.print(sale);
        },
        error: (e) => {
          this.busy.set(false);
          this.toast.error(e);
        },
      });
  }

  protected print(sale: Sale): void {
    const s = this.catalog.settings();
    if (s) this.printer.printSale(sale, s);
  }

  protected newSale(): void {
    this.lastSale.set(null);
    this.focusSearch();
  }

  protected openCash(): void {
    if (this.busy()) return;
    const amount = parseAmount(this.openingRaw) ?? 0;
    this.busy.set(true);
    this.cashApi.open(amount).subscribe({
      next: (c) => {
        this.busy.set(false);
        this.cash.set(c);
        this.openingRaw = '';
        this.cashOpening.set(false);
        this.toast.success('Caja abierta. ¡Buenas ventas!');
        this.focusSearch();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  // ---------- Teclado ----------

  protected onKey(e: KeyboardEvent): void {
    // Con un diálogo o la guía abiertos, el teclado es de ellos.
    if (this.dialog.isOpen() || this.tour.active()) return;
    if (this.lastSale() && e.key === 'Enter') {
      e.preventDefault();
      this.newSale();
      return;
    }
    if (this.modalOpen()) return;
    switch (e.key) {
      case 'F2':
        e.preventDefault();
        this.checkout();
        break;
      case 'F3':
        e.preventDefault();
        this.openMisc();
        break;
      case 'F4':
        e.preventDefault();
        this.focusSearch(true);
        break;
      case 'F8':
        e.preventDefault();
        this.cancelSale();
        break;
      case 'Escape':
        this.query.set('');
        this.focusSearch(true);
        break;
      default:
        // Cualquier tecla imprimible fuera de un campo va al buscador (el lector "tipea" ahí).
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
          this.focusSearch(true);
        }
    }
  }

  protected closeModals(): void {
    this.variable.set(null);
    this.paying.set(false);
    this.discountOpen.set(false);
    this.editQty.set(null);
    this.cashOpening.set(false);
    this.focusSearch();
  }

  /**
   * Deja el cursor en el buscador (para el lector y el teclado). En pantallas táctiles no, salvo que
   * venga del teclado (force): ahí enfocar el buscador abre el teclado del celular a cada toque.
   */
  private focusSearch(force = false): void {
    if (!force && this.touch) return;
    setTimeout(() => this.searchInput()?.nativeElement.focus());
  }
}
