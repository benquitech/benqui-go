import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { Product, StockTransfer } from '../../core/models';
import { QtyPipe, parseAmount, round3 } from '../../core/money';
import { CatalogStore } from '../../core/stores';
import { norm } from '../../core/text';
import { Icon } from '../../shared/icon';
import { Modal } from '../../shared/modal';
import { NumberField } from '../../shared/number-field';
import { ProductThumb } from '../../shared/product-thumb';
import { ToastService } from '../../shared/toast';
import { flagInvalid } from '../../shared/invalid';
import { WriteGuard } from '../../shared/write-guard';

/** Límite de la API por transferencia. */
const MAX_ITEMS = 200;
const PAGE_SIZE = 20;

interface Line {
  product: Product;
  qtyRaw: string;
}

/**
 * Transferir stock entre sucursales (solo dueño y administradores, con más de una sucursal).
 * Resta en el origen y suma en el destino en una sola operación: si algo falla no se aplica nada.
 * Solo productos que controlan stock.
 */
@Component({
  selector: 'app-transfer-modal',
  imports: [WriteGuard, NumberField, FormsModule, DatePipe, Modal, Icon, ProductThumb, QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .route { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: end; }
    .swap { margin-bottom: 2px; }
    .search { position: relative; }
    .results {
      position: absolute; z-index: 5; left: 0; right: 0; top: calc(100% + 4px); max-height: 280px; overflow-y: auto;
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg); padding: 4px;
    }
    .result {
      display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px;
      background: none; font: inherit; text-align: left; cursor: pointer;
    }
    .result:hover, .result.active { background: var(--surface-2); }
    .result .grow { flex: 1; min-width: 0; }
    .lines { border: 1px solid var(--line); border-radius: var(--radius); max-height: 300px; overflow-y: auto; }
    .line { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-bottom: 1px solid var(--line); }
    .line:last-child { border-bottom: 0; }
    .line .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .line input { width: 110px; }
    .ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .short { color: var(--danger); }
    .tr { border: 1px solid var(--line); border-radius: var(--radius); }
    .tr + .tr { margin-top: 8px; }
    .tr-head {
      display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 0; background: none;
      font: inherit; text-align: left; cursor: pointer; border-radius: var(--radius);
    }
    .tr-head:hover { background: var(--surface-2); }
    .tr-head .grow { flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .tr-items { padding: 0 12px 10px; }
    .tr-items li { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
    ul { list-style: none; margin: 0; padding: 0; }
  `,
  template: `
    <app-modal title="Transferir stock" [width]="680" (closed)="closed.emit()">
      <div class="stack">
        <div class="segmented">
          <button type="button" [class.active]="tab() === 'new'" (click)="tab.set('new')">Nueva transferencia</button>
          <button type="button" [class.active]="tab() === 'history'" (click)="showHistory()">Historial</button>
        </div>

        @if (tab() === 'new') {
          <div class="route">
            <div class="field">
              <label for="tr-from">Desde</label>
              <select id="tr-from" class="input" [ngModel]="fromId()" (ngModelChange)="setFrom($event)">
                @for (b of auth.branches(); track b.id) {
                  <option [ngValue]="b.id">{{ b.name }}</option>
                }
              </select>
            </div>
            <button type="button" class="btn btn-sm swap" (click)="swap()" title="Invertir origen y destino" aria-label="Invertir origen y destino">⇄</button>
            <div class="field">
              <label for="tr-to">Hacia</label>
              <select id="tr-to" class="input" [ngModel]="toId()" (ngModelChange)="setTo($event)">
                @for (b of auth.branches(); track b.id) {
                  <option [ngValue]="b.id" [disabled]="b.id === fromId()">{{ b.name }}</option>
                }
              </select>
            </div>
          </div>

          <div class="field search">
            <label for="tr-search">Productos</label>
            <input
              id="tr-search"
              class="input"
              type="search"
              placeholder="Buscá por nombre o escaneá el código"
              autocomplete="off"
              [ngModel]="query()"
              (ngModelChange)="query.set($event); cursor.set(0)"
              (keydown.enter)="$event.preventDefault(); onEnter()"
              (keydown.arrowdown)="$event.preventDefault(); move(1)"
              (keydown.arrowup)="$event.preventDefault(); move(-1)"
              (keydown.escape)="$event.stopPropagation(); query.set('')"
            />
            @if (query().trim()) {
              <div class="results" role="listbox">
                @for (p of matches(); track p.id; let i = $index) {
                  <button type="button" class="result" role="option" [class.active]="i === cursor()" (click)="add(p)">
                    <app-product-thumb [product]="p" [size]="32" />
                    <span class="grow ellipsis">{{ p.name }}</span>
                    @if (fromIsHere()) {
                      <span class="small muted">Hay {{ p.stock | qty: p.saleUnit }}</span>
                    }
                  </button>
                } @empty {
                  <div class="small muted" style="padding: 8px">No hay productos con control de stock que coincidan.</div>
                }
              </div>
            }
            <span class="hint">Solo productos que controlan stock.</span>
          </div>

          @if (lines().length) {
            <div class="lines">
              @for (l of lines(); track l.product.id) {
                <div class="line">
                  <app-product-thumb [product]="l.product" [size]="36" />
                  <div class="grow">
                    <span class="ellipsis">{{ l.product.name }}</span>
                    @if (fromIsHere()) {
                      <span class="small muted" [class.short]="isShort(l)">Hay {{ l.product.stock | qty: l.product.saleUnit }} en {{ fromName() }}</span>
                    }
                  </div>
                  <input
                    [appNumber]="l.product.saleUnit === 'KG' ? 3 : 0"
                    [id]="'tr-q-' + l.product.id"
                    class="input input-money"
                    inputmode="decimal"
                    [attr.aria-label]="'Cantidad de ' + l.product.name"
                    [placeholder]="l.product.saleUnit === 'KG' ? 'kg' : 'Cant.'"
                    [ngModel]="l.qtyRaw"
                    (ngModelChange)="setQty(l, $event)"
                    autocomplete="off"
                  />
                  <button type="button" class="btn btn-sm btn-ghost" (click)="remove(l)" title="Quitar" [attr.aria-label]="'Quitar ' + l.product.name"><app-icon name="x" [size]="16" /></button>
                </div>
              }
            </div>
          } @else {
            <p class="muted small">Agregá los productos que querés pasar de {{ fromName() }} a {{ toName() }}.</p>
          }

          <div class="field">
            <label for="tr-notes">Nota (opcional)</label>
            <input id="tr-notes" class="input" maxlength="255" [(ngModel)]="notes" placeholder="Ej: Reposición del sábado" autocomplete="off" />
          </div>
        } @else {
          @for (t of history(); track t.id) {
            <div class="tr">
              <button type="button" class="tr-head" (click)="toggle(t.id)" [attr.aria-expanded]="open() === t.id">
                <strong>#{{ t.number }}</strong>
                <span class="grow">
                  <span>{{ t.fromBranchName }} → {{ t.toBranchName }}</span>
                  <span class="small muted">{{ t.createdAt | date: 'dd/MM/yyyy HH:mm' }} · {{ t.createdByName }} · {{ t.items.length }} producto{{ t.items.length === 1 ? '' : 's' }}</span>
                </span>
                <app-icon [name]="open() === t.id ? 'up' : 'down'" [size]="16" />
              </button>
              @if (open() === t.id) {
                <div class="tr-items">
                  <ul>
                    @for (i of t.items; track i.productId) {
                      <li><span>{{ i.name }}</span><strong class="num">{{ i.quantity }}</strong></li>
                    }
                  </ul>
                  @if (t.notes) {
                    <p class="small muted">Nota: {{ t.notes }}</p>
                  }
                </div>
              }
            </div>
          } @empty {
            @if (!loadingHistory()) {
              <p class="muted">Todavía no hay transferencias.</p>
            }
          }
          @if (history().length < historyTotal()) {
            <button type="button" class="btn btn-sm" (click)="loadHistory(historyPage() + 1)" [disabled]="loadingHistory()">Ver más</button>
          }
        }
      </div>
      <div modal-footer>
        <button type="button" class="btn" (click)="closed.emit()">{{ tab() === 'new' ? 'Cancelar' : 'Cerrar' }}</button>
        @if (tab() === 'new') {
          <button appWrite type="button" class="btn btn-primary" (click)="save()" [disabled]="busy() || !lines().length">
            Transferir{{ lines().length ? ' ' + lines().length + ' producto' + (lines().length === 1 ? '' : 's') : '' }}
          </button>
        }
      </div>
    </app-modal>
  `,
})
export class TransferModal {
  protected readonly auth = inject(AuthService);
  private readonly catalog = inject(CatalogStore);
  private readonly api = inject(CatalogApi);
  private readonly toast = inject(ToastService);

  readonly closed = output<void>();

  protected readonly tab = signal<'new' | 'history'>('new');
  protected readonly busy = signal(false);

  // ---------- Nueva ----------

  protected readonly fromId = signal(this.auth.branch()?.id ?? this.auth.branches()[0]?.id ?? '');
  protected readonly toId = signal(this.auth.branches().find((b) => b.id !== this.fromId())?.id ?? '');
  protected readonly fromName = computed(() => this.branchName(this.fromId()));
  protected readonly toName = computed(() => this.branchName(this.toId()));
  /** El stock que conoce el front es el de la sucursal actual: solo se muestra si el origen es esta. */
  protected readonly fromIsHere = computed(() => this.fromId() === this.auth.branch()?.id);

  protected readonly query = signal('');
  protected readonly cursor = signal(0);
  protected readonly lines = signal<Line[]>([]);
  protected notes = '';

  private readonly transferable = computed(() => this.catalog.activeProducts().filter((p) => p.trackStock));
  protected readonly matches = computed(() => {
    const words = norm(this.query().trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return this.transferable()
      .filter((p) => words.every((w) => norm(`${p.name} ${p.code ?? ''} ${p.barcode ?? ''}`).includes(w)))
      .slice(0, 8);
  });

  private branchName(id: string): string {
    return this.auth.branches().find((b) => b.id === id)?.name ?? '';
  }

  protected setFrom(id: string): void {
    this.fromId.set(id);
    if (this.toId() === id) this.toId.set(this.auth.branches().find((b) => b.id !== id)?.id ?? '');
  }

  protected setTo(id: string): void {
    this.toId.set(id);
    if (this.fromId() === id) this.fromId.set(this.auth.branches().find((b) => b.id !== id)?.id ?? '');
  }

  protected swap(): void {
    const from = this.fromId();
    this.fromId.set(this.toId());
    this.toId.set(from);
  }

  protected move(delta: number): void {
    const n = this.matches().length;
    if (n) this.cursor.set((this.cursor() + delta + n) % n);
  }

  /** Enter: código exacto (lector) o la opción marcada de la lista. */
  protected onEnter(): void {
    const q = this.query().trim();
    if (!q) return;
    const exact = this.catalog.findByCode(q);
    if (exact) {
      if (!exact.trackStock) {
        this.toast.warning(`${exact.name} no controla stock: no se puede transferir.`);
        this.query.set('');
        return;
      }
      this.add(exact);
      return;
    }
    const p = this.matches()[this.cursor()];
    if (p) this.add(p);
    else this.toast.warning(`No encontramos "${q}" entre los productos con control de stock.`);
  }

  protected add(p: Product): void {
    this.query.set('');
    this.cursor.set(0);
    const existing = this.lines().find((l) => l.product.id === p.id);
    if (!existing) {
      if (this.lines().length >= MAX_ITEMS) {
        this.toast.warning(`Se pueden pasar hasta ${MAX_ITEMS} productos por transferencia.`);
        return;
      }
      this.lines.update((ls) => [...ls, { product: p, qtyRaw: p.saleUnit === 'KG' ? '' : '1' }]);
    }
    // Foco en la cantidad para escribirla directo.
    setTimeout(() => {
      const el = document.getElementById(`tr-q-${p.id}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    });
  }

  protected setQty(l: Line, raw: string): void {
    this.lines.update((ls) => ls.map((x) => (x === l ? { ...x, qtyRaw: raw } : x)));
  }

  protected remove(l: Line): void {
    this.lines.update((ls) => ls.filter((x) => x !== l));
  }

  protected isShort(l: Line): boolean {
    const q = parseAmount(l.qtyRaw);
    return q != null && q > l.product.stock;
  }

  protected save(): void {
    if (!this.fromId() || !this.toId() || this.fromId() === this.toId()) {
      flagInvalid('tr-to', 'Elegí dos sucursales distintas.', this.toast);
      return;
    }
    const items: { productId: string; quantity: number }[] = [];
    for (const l of this.lines()) {
      const q = parseAmount(l.qtyRaw);
      if (q == null || q <= 0) {
        flagInvalid(`tr-q-${l.product.id}`, `Escribí cuánto pasás de ${l.product.name}.`, this.toast);
        return;
      }
      if (l.product.saleUnit === 'UNIT' && !Number.isInteger(q)) {
        flagInvalid(`tr-q-${l.product.id}`, `${l.product.name} va por unidad: la cantidad tiene que ser entera.`, this.toast);
        return;
      }
      items.push({ productId: l.product.id, quantity: round3(q) });
    }
    this.busy.set(true);
    this.api.createTransfer({ fromBranchId: this.fromId(), toBranchId: this.toId(), items, notes: this.notes.trim() || null }).subscribe({
      next: (t) => {
        this.busy.set(false);
        // El catálogo tiene el stock de la sucursal actual: se actualiza si es el origen o el destino.
        const here = this.auth.branch()?.id;
        const key = here === t.fromBranchId ? 'fromStock' : here === t.toBranchId ? 'toStock' : null;
        if (key) this.catalog.applyStock(t.items.filter((i) => i[key] != null).map((i) => ({ productId: i.productId, stock: i[key]! })));
        this.toast.success(`Transferencia #${t.number}: ${t.items.length} producto${t.items.length === 1 ? '' : 's'} de ${t.fromBranchName} a ${t.toBranchName}.`);
        this.lines.set([]);
        this.notes = '';
        this.showHistory();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  // ---------- Historial ----------

  protected readonly history = signal<StockTransfer[]>([]);
  protected readonly historyTotal = signal(0);
  protected readonly historyPage = signal(1);
  protected readonly loadingHistory = signal(false);
  protected readonly open = signal<string | null>(null);

  protected showHistory(): void {
    this.tab.set('history');
    this.loadHistory(1);
  }

  protected loadHistory(page: number): void {
    this.loadingHistory.set(true);
    this.api.transfers({ page, limit: PAGE_SIZE }).subscribe({
      next: (r) => {
        this.loadingHistory.set(false);
        this.history.update((h) => (page === 1 ? r.data : [...h, ...r.data]));
        this.historyTotal.set(r.total);
        this.historyPage.set(page);
      },
      error: (e) => {
        this.loadingHistory.set(false);
        this.toast.error(e);
      },
    });
  }

  protected toggle(id: string): void {
    this.open.set(this.open() === id ? null : id);
  }
}
