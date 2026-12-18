import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CashApi } from '../../core/api';
import { CashMovementType, CashSession, CashSummary, OpenCashSession, PaymentKind } from '../../core/models';
import { MoneyPipe, parseAmount, round2 } from '../../core/money';
import { AuthService } from '../../core/auth.service';
import { CashStore, CatalogStore } from '../../core/stores';
import { TicketPrinter } from '../../core/ticket';
import { Icon, IconName } from '../../shared/icon';
import { Modal } from '../../shared/modal';
import { ToastService } from '../../shared/toast';
import { BranchSwitcher } from '../../shared/branch-switcher';
import { flagInvalid } from '../../shared/invalid';
import { NumberField } from '../../shared/number-field';
import { WriteGuard } from '../../shared/write-guard';

const MOVEMENT: Record<CashMovementType, { label: string; title: string; icon: IconName; hint: string }> = {
  INCOME: { label: 'Ingreso', title: 'Ingreso de dinero', icon: 'down', hint: 'Ej.: cambio que trajiste de casa' },
  EXPENSE: { label: 'Gasto', title: 'Gasto o pago', icon: 'receipt', hint: 'Ej.: pago al proveedor de bebidas' },
  WITHDRAWAL: { label: 'Retiro', title: 'Retiro de dinero', icon: 'up', hint: 'Ej.: retiro del dueño' },
};

/** Ícono de cada tipo de medio de pago (los mismos que en Cobrar). */
const KIND_ICON: Record<PaymentKind, IconName> = { CASH: 'cash', DEBIT: 'card', CREDIT: 'card', TRANSFER: 'transfer', QR: 'qr', ACCOUNT: 'book' };

/** Caja a cerrar: la propia (id null) o la de otro usuario (dueño o administrador). */
interface CloseTarget {
  id: string | null;
  name: string;
  expected: number;
}

/**
 * Caja por usuario: cada uno abre y cierra la suya en la sucursal, y sus ventas, cobros de fiado
 * en efectivo, ingresos y retiros van a esa caja. El dueño y los administradores además ven las
 * cajas abiertas de los demás y pueden cerrarlas (por ejemplo, un cajero que se fue sin cerrar).
 */
@Component({
  selector: 'app-cash',
  imports: [WriteGuard, NumberField, FormsModule, DatePipe, MoneyPipe, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './cash.scss',
  templateUrl: './cash.html',
})
export class Cash {
  protected readonly branches = inject(BranchSwitcher);

  protected isToday(iso: string): boolean {
    return new Date(iso).toDateString() === new Date().toDateString();
  }

  private readonly api = inject(CashApi);
  protected readonly cash = inject(CashStore);
  private readonly catalog = inject(CatalogStore);
  private readonly printer = inject(TicketPrinter);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  protected readonly MOVEMENT = MOVEMENT;
  protected readonly kindIcon = KIND_ICON;
  /** Parte de cada medio en las ventas del turno (para la barrita). */
  protected share(total: number, all: number): number {
    return all > 0 ? Math.max(2, Math.round((total / all) * 100)) : 0;
  }
  protected readonly movementTypes: CashMovementType[] = ['INCOME', 'EXPENSE', 'WITHDRAWAL'];

  protected readonly isAdmin = this.auth.isAdmin;
  private readonly meId = computed(() => this.auth.user()?.id ?? null);

  protected readonly history = signal<CashSession[]>([]);
  /** Filtro del historial por usuario (dueño o administrador). */
  protected readonly historyUser = signal('');
  /** Usuarios que aparecen en el historial, para el filtro. */
  protected readonly historyUsers = signal<{ id: string; name: string }[]>([]);
  /** Dueño o administrador: cajas abiertas de los demás usuarios de la sucursal. */
  protected readonly othersOpen = signal<OpenCashSession[]>([]);
  protected readonly busy = signal(false);

  protected openingRaw = '';

  // Movimiento
  protected readonly movementType = signal<CashMovementType | null>(null);
  protected movementAmount = '';
  protected movementReason = '';

  // Cierre
  protected readonly closing = signal<CloseTarget | null>(null);
  protected readonly countedRaw = signal('');
  protected closeNotes = '';
  protected readonly closedSummary = signal<CashSummary | null>(null);
  /** Se llegó acá desde "Salir" con la caja abierta: al terminar el cierre se cierra la sesión. */
  protected readonly exitAfterClose = signal(false);

  protected readonly counted = computed(() => parseAmount(this.countedRaw()));
  protected readonly difference = computed(() => {
    const c = this.counted();
    const t = this.closing();
    return c == null || !t ? null : round2(c - t.expected);
  });

  /** Ventas cobradas en efectivo (las anuladas no cuentan). */
  protected readonly cashSales = computed(() => {
    const c = this.cash.current();
    return c ? round2(c.byMethod.filter((m) => m.kind === 'CASH').reduce((t, m) => t + m.total, 0)) : 0;
  });

  constructor() {
    this.cash.refresh();
    this.loadHistory();
    this.loadOthers();
    const sub = this.route.queryParamMap.subscribe((q) => {
      if (q.get('cerrar') !== '1') return;
      this.exitAfterClose.set(q.get('salir') === '1');
      this.router.navigate([], { queryParams: {}, replaceUrl: true });
      // Espera a que la caja esté cargada para abrir el arqueo.
      const wait = setInterval(() => {
        if (!this.cash.loaded()) return;
        clearInterval(wait);
        if (this.cash.isOpen()) this.startClose();
      }, 50);
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  protected cancelClose(): void {
    this.closing.set(null);
    this.exitAfterClose.set(false);
  }

  /** "Listo" del resumen de cierre: si venía de Salir (y cerró la propia), cierra la sesión. */
  protected finishClose(): void {
    const s = this.closedSummary();
    this.closedSummary.set(null);
    if (this.exitAfterClose() && s?.session.openedBy === this.meId()) this.auth.logout();
  }

  private loadHistory(): void {
    const userId = this.historyUser() || undefined;
    this.api.history(userId).subscribe((h) => {
      const closed = h.filter((s) => s.status === 'CLOSED');
      this.history.set(closed);
      if (!userId) {
        const users = new Map<string, string>();
        for (const s of closed) users.set(s.openedBy, s.openedByName);
        this.historyUsers.set([...users].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
      }
    });
  }

  protected filterHistory(userId: string): void {
    this.historyUser.set(userId);
    this.loadHistory();
  }

  /** Solo dueño o administrador (al cajero la API le responde 403). */
  protected loadOthers(): void {
    if (!this.isAdmin()) return;
    this.api.openSessions().subscribe({
      next: (list) => this.othersOpen.set(list.filter((s) => s.openedBy !== this.meId())),
      error: () => this.othersOpen.set([]),
    });
  }

  protected open(): void {
    this.busy.set(true);
    this.api.open(parseAmount(this.openingRaw) ?? 0).subscribe({
      next: (c) => {
        this.busy.set(false);
        this.cash.set(c);
        this.openingRaw = '';
        this.toast.success('Caja abierta. ¡Buenas ventas!');
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
        // "Ya tenés una caja abierta" (por ejemplo, desde otra pestaña): se muestra la que tiene.
        this.cash.refresh();
      },
    });
  }

  protected startMovement(type: CashMovementType): void {
    this.movementAmount = '';
    this.movementReason = '';
    this.movementType.set(type);
  }

  protected saveMovement(): void {
    const type = this.movementType();
    if (!type) return;
    const amount = parseAmount(this.movementAmount);
    if (!amount || amount <= 0) {
      flagInvalid('mov-amount', 'Escribí el monto.', this.toast);
      return;
    }
    if (!this.movementReason.trim()) {
      flagInvalid('mov-reason', 'Escribí el motivo, así después sabés de qué fue.', this.toast);
      return;
    }
    this.busy.set(true);
    this.api.addMovement(type, amount, this.movementReason).subscribe({
      next: (c) => {
        this.busy.set(false);
        this.cash.set(c);
        this.movementType.set(null);
        this.toast.success(`${MOVEMENT[type].label} registrado.`);
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  protected startClose(): void {
    const c = this.cash.current();
    if (!c) return;
    this.countedRaw.set('');
    this.closeNotes = '';
    this.closing.set({ id: null, name: c.session.openedByName, expected: c.expectedCash });
  }

  /** Dueño o administrador: cerrar la caja de otro (contando el efectivo de su cajón). */
  protected startCloseOther(s: OpenCashSession): void {
    this.countedRaw.set('');
    this.closeNotes = '';
    this.exitAfterClose.set(false);
    this.closing.set({ id: s.id, name: s.openedByName, expected: s.expectedCash });
  }

  protected confirmClose(): void {
    const target = this.closing();
    if (!target) return;
    const counted = this.counted();
    if (counted == null || counted < 0) {
      flagInvalid('counted', 'Escribí cuánto efectivo contaste (si no hay nada, poné 0).', this.toast);
      return;
    }
    this.busy.set(true);
    const notes = this.closeNotes.trim() || null;
    const req = target.id ? this.api.closeOther(target.id, counted, notes) : this.api.close(counted, notes);
    req.subscribe({
      next: (summary) => {
        this.busy.set(false);
        this.closing.set(null);
        if (!target.id) this.cash.set(null);
        this.closedSummary.set(summary);
        this.loadHistory();
        this.loadOthers();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
        // Pudo haberla cerrado otro mientras tanto ("La caja ya se cerró").
        this.loadOthers();
      },
    });
  }

  /** Reimprime el cierre de una caja anterior. */
  protected reprint(s: CashSession): void {
    this.api.detail(s.id).subscribe({ next: (d) => this.printClose(d), error: (e) => this.toast.error(e) });
  }

  protected printClose(s: CashSummary): void {
    const settings = this.catalog.settings();
    if (settings) this.printer.printCashClose(s, settings);
  }
}
