import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomersApi } from '../core/api';
import { Customer } from '../core/models';
import { CustomersStore } from '../core/stores';
import { MoneyPipe } from '../core/money';
import { Icon } from './icon';
import { ToastService } from './toast';
import { flagInvalid } from './invalid';
import { PhoneField, phoneError } from './phone-field';

const MAX_RESULTS = 6;

/** Autocomplete para buscar o dar de alta (solo nombre y teléfono) un cliente sin salir de la venta. */
@Component({
  selector: 'app-customer-picker',
  imports: [PhoneField, FormsModule, Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .combo { position: relative; flex: 1; min-width: 0; }
    .combo app-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
    .combo .input { padding-left: 36px; }
    .list {
      display: flex; flex-direction: column; margin-top: 6px; padding: 4px;
      border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow, 0 4px 14px rgb(0 0 0 / 8%));
    }
    .opt {
      display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--radius);
      border: 0; background: none; cursor: pointer; text-align: left; font: inherit; color: inherit;
    }
    .opt.active { background: var(--primary-soft); }
    .opt .name { font-weight: 600; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .opt .phone { color: var(--muted); font-size: 0.8rem; }
    .opt.create { color: var(--primary); font-weight: 600; }
    .list-foot { padding: 6px 10px 4px; font-size: 0.78rem; color: var(--muted); }
    .new {
      margin-top: 10px; padding: 16px; border-radius: 14px;
      border: 1px solid var(--line); background: var(--surface-2);
    }
    .new-head { display: flex; align-items: center; gap: 10px; color: var(--text); }
    .new-head .ic {
      width: 34px; height: 34px; flex-shrink: 0; border-radius: 10px; display: grid; place-items: center;
      background: #ecfeff; color: var(--primary);
    }
    .new-head strong { font-size: 1rem; flex: 1; }
    .new .hint { font-size: 0.85rem; color: var(--text-2); margin: 0; }
    .new .input { background: var(--surface); }
    .new .create-btn { align-self: flex-start; }
    @media (max-width: 520px) { .new .create-btn { align-self: stretch; } }
  `,
  template: `
    @if (!noCustomers()) {
      <div class="row">
        <div class="combo">
          <app-icon name="search" [size]="18" />
          <input
            id="cp-search"
            class="input"
            role="combobox"
            autocomplete="off"
            placeholder="Escribí el nombre o teléfono del cliente"
            aria-label="Buscar cliente"
            aria-controls="cp-list"
            aria-autocomplete="list"
            [attr.aria-expanded]="open()"
            [attr.aria-activedescendant]="open() && results().length ? 'cp-opt-' + active() : null"
            [ngModel]="query()"
            (ngModelChange)="onType($event)"
            (click)="open.set(true)"
            (blur)="open.set(false)"
            (keydown)="onKey($event)"
          />
        </div>
        <!-- mousedown sin foco: si el buscador pierde el foco, la lista se cierra, el modal cambia de alto y el clic no llega al botón -->
        <button type="button" class="btn" [class.btn-primary]="!creating()" (mousedown)="$event.preventDefault()" (click)="toggleCreate()">
          @if (creating()) { Cancelar } @else { <app-icon name="plus" [size]="18" /> Nuevo cliente }
        </button>
      </div>
      @if (open() && !creating()) {
        <div id="cp-list" class="list" role="listbox" aria-label="Clientes">
          @for (c of results(); track c.id; let i = $index) {
            <button
              type="button"
              tabindex="-1"
              class="opt"
              role="option"
              [id]="'cp-opt-' + i"
              [class.active]="active() === i"
              [attr.aria-selected]="active() === i"
              (mousedown)="$event.preventDefault()"
              (mouseenter)="active.set(i)"
              (click)="pick(c)"
            >
              <app-icon name="user" [size]="18" />
              <span class="name">{{ c.name }}</span>
              @if (c.phone) {
                <span class="phone num">{{ c.phone }}</span>
              }
              @if (c.balance > 0) {
                <span class="chip chip-warn num">Debe {{ c.balance | money }}</span>
              }
            </button>
          } @empty {
            <span class="list-foot">No hay clientes con «{{ query().trim() }}».</span>
            <button type="button" tabindex="-1" class="opt create" (mousedown)="$event.preventDefault()" (click)="createFromQuery()">
              <app-icon name="plus" [size]="18" /> Crear «{{ query().trim() }}» como cliente nuevo
            </button>
          }
          @if (more() > 0) {
            <span class="list-foot">Y {{ more() }} más: seguí escribiendo para encontrarlo.</span>
          }
        </div>
      }
    }
    @if (creating()) {
      <!-- div y no form: el picker vive dentro del form del cobro y un form anidado no debe disparar el submit de la venta -->
      <div class="new stack" role="group" aria-labelledby="cp-title">
        <div class="new-head">
          <span class="ic"><app-icon name="user" [size]="18" /></span>
          <strong id="cp-title">Nuevo cliente</strong>
        </div>
        <p class="hint">
          {{ noCustomers() ? 'Todavía no tenés clientes. Cargá a quién le fiás: ' : '' }}se guarda en Clientes y queda elegido para esta venta.
        </p>
        <div class="grid-2">
          <div class="field">
            <label for="cp-name">Nombre *</label>
            <input id="cp-name" class="input" placeholder="Ej.: Juan Pérez" [(ngModel)]="newName" [ngModelOptions]="{ standalone: true }" (keydown.enter)="onCreateEnter($event)" autofocus />
          </div>
          <div class="field">
            <label for="cp-phone">Teléfono (opcional)</label>
            <input appPhone id="cp-phone" class="input" [(ngModel)]="newPhone" [ngModelOptions]="{ standalone: true }" (keydown.enter)="onCreateEnter($event)" />
          </div>
        </div>
        <button class="btn btn-primary create-btn" type="button" [disabled]="saving()" (click)="create()"><app-icon name="check" [size]="18" /> Crear y elegir</button>
      </div>
    }
  `,
})
export class CustomerPicker {
  private readonly api = inject(CustomersApi);
  private readonly toast = inject(ToastService);
  readonly picked = output<Customer>();

  private readonly store = inject(CustomersStore);
  protected readonly query = signal('');
  /** Se filtra sobre el listado que ya trajo Vender: abrir fiado no vuelve a pedir los clientes. */
  private readonly matches = computed(() => [...this.store.search(this.query())].sort((a, b) => a.name.localeCompare(b.name, 'es')));
  protected readonly results = computed(() => this.matches().slice(0, MAX_RESULTS));
  protected readonly more = computed(() => this.matches().length - this.results().length);
  protected readonly open = signal(false);
  protected readonly active = signal(0);
  /** El negocio no tiene ningún cliente: se abre directo el alta. */
  protected readonly noCustomers = computed(() => this.store.loaded() && !this.store.customers().length);
  protected readonly creatingManual = signal(false);
  protected readonly creating = computed(() => this.noCustomers() || this.creatingManual());
  protected readonly saving = signal(false);
  protected newName = '';
  protected newPhone = '';

  constructor() {
    this.store.ensureLoaded();
    // Al elegir fiado, el cursor ya queda en el buscador.
    afterNextRender(() => document.getElementById('cp-search')?.focus());
  }

  protected onType(q: string): void {
    this.query.set(q);
    this.active.set(0);
    this.open.set(true);
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.results().length;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault();
        if (!this.open()) return this.open.set(true);
        if (n) this.active.set((this.active() + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
        return;
      case 'Enter': {
        // Nunca confirmar el cobro desde el buscador.
        e.preventDefault();
        const c = this.results()[this.active()];
        if (this.open() && c) this.pick(c);
        else if (this.open() && this.query().trim()) this.createFromQuery();
        return;
      }
      case 'Escape':
        if (this.open()) {
          e.preventDefault();
          e.stopPropagation(); // que no cierre el modal de cobro
          this.open.set(false);
        }
    }
  }

  protected pick(c: Customer): void {
    this.open.set(false);
    this.picked.emit(c);
  }

  protected toggleCreate(): void {
    this.creatingManual.set(!this.creatingManual());
    this.open.set(false);
    if (this.creating()) this.focusName();
  }

  private focusName(): void {
    setTimeout(() => document.getElementById('cp-name')?.focus());
  }

  protected createFromQuery(): void {
    this.newName = this.query().trim();
    this.open.set(false);
    this.creatingManual.set(true);
    this.focusName();
  }

  /** Enter en el alta crea el cliente y nunca confirma el cobro. */
  protected onCreateEnter(e: Event): void {
    e.preventDefault();
    this.create();
  }

  protected create(): void {
    if (this.saving()) return;
    if (!this.newName.trim()) {
      flagInvalid('cp-name', 'Escribí el nombre del cliente.', this.toast);
      return;
    }
    const phoneMsg = phoneError(this.newPhone);
    if (phoneMsg) return void flagInvalid('cp-phone', phoneMsg, this.toast);
    this.saving.set(true);
    this.api
      .save(null, { name: this.newName, phone: this.newPhone.trim() || null, document: null, address: null, creditLimit: null, notes: null })
      .subscribe({
        next: (c) => {
          this.saving.set(false);
          this.store.upsert(c);
          this.creatingManual.set(false);
          this.newName = this.newPhone = '';
          this.picked.emit(c);
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.error(e);
        },
      });
  }
}
