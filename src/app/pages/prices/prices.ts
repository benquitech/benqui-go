import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { MoneyPipe, money } from '../../core/money';
import { RefCategory, RefProduct, ReferenceCatalog } from '../../core/reference-catalog';
import { CatalogStore } from '../../core/stores';
import { norm } from '../../core/text';
import { Icon } from '../../shared/icon';
import { ToastService } from '../../shared/toast';
import { PlanUpsell } from '../../shared/plan-upsell';
import { ProductFormModal } from '../products/product-form-modal';
import { RefMatch, UpdatePricesModal, priceDiff } from './update-prices-modal';
import { WriteGuard } from '../../shared/write-guard';
import { ProductThumb } from '../../shared/product-thumb';
import { resizeImage } from '../../shared/image';
import { CategoryIcon } from '../../shared/category-icon';

const PAGE_SIZE = 40;
/** Espera después de la última tecla antes de buscar en SEPA. */
const SEARCH_DELAY_MS = 750;


/**
 * Precios de referencia: lo que cobran los supermercados por cada producto (SEPA / Precios Claros),
 * para comparar con los precios propios o cargar un producto nuevo con un precio sugerido.
 */
@Component({
  selector: 'app-prices',
  imports: [CategoryIcon, WriteGuard, ProductThumb, FormsModule, DatePipe, Icon, MoneyPipe, PlanUpsell, ProductFormModal, UpdatePricesModal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'screen' },
  styles: `
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; }
    .toolbar .searchbox { flex: 1 1 300px; }
    .province { max-width: 240px; padding-right: 10px; }
    .cats { display: flex; flex-wrap: wrap; gap: 6px; }
    .cats .pill app-cat-icon { color: var(--muted); }
    .cats .n { font-weight: 500; color: var(--muted); font-size: 0.8rem; }
    .prod-row { display: flex; align-items: center; gap: 12px; }
    .prod-row app-product-thumb { border-radius: 12px; }
    .prod { display: flex; flex-direction: column; gap: 2px; min-width: 220px; }
    .photo-admin { display: flex; gap: 10px; }
    .link { background: none; border: 0; padding: 0; color: var(--primary); cursor: pointer; font: inherit; font-weight: 600; }
    .prod-name { font-weight: 600; }
    .meta { font-variant-numeric: tabular-nums; }
    .cat-chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; color: var(--text-2); font-size: 0.9rem; }
    .cat-chip app-cat-icon { color: var(--muted); }
    .strong { font-weight: 800; font-size: 1.02rem; }
    .range { white-space: nowrap; }
    .mine { white-space: nowrap; }
    .diff { display: inline-block; margin-left: 6px; padding: 1px 8px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .diff.down { background: var(--success-soft); color: var(--success); }
    .diff.up { background: var(--warn-soft); color: var(--warn); }
    .more { display: flex; justify-content: center; }
    .source { line-height: 1.5; }
    .match { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 18px; padding: 18px 22px; border: 1px solid var(--line); border-radius: 18px; background: #fbfcfd; }
    .match-icon { width: 46px; height: 46px; flex-shrink: 0; border-radius: 14px; display: grid; place-items: center; background: #ecfeff; color: var(--primary); }
    .match .txt { flex: 1 1 320px; display: flex; flex-direction: column; gap: 6px; }
    .match .big { font-size: 1.15rem; font-weight: 800; letter-spacing: -0.01em; }
    .match-top { display: flex; align-items: center; gap: 12px; }
    .match .tags { display: flex; flex-wrap: wrap; gap: 6px; font-size: 0.9rem; color: var(--text-2); }
    .match .tags:has(.tag-btn) { padding-left: 58px; }
    .mine-box { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
    @media (max-width: 720px) {
      .match .tags:has(.tag-btn) { padding-left: 0; }
      .match .btn-cta { width: 100%; }
      /* Tu precio + botón fijo a la derecha: se ve sin desplazar la tabla. */
      th.mine-col, td.mine {
        position: sticky; right: 0; z-index: 1; background: var(--surface);
        box-shadow: -10px 0 12px -12px rgba(15, 23, 42, 0.35);
      }
      /* Solo el título: un estilo general de las tablas lo dejaba transparente. */
      .panel table.table th.mine-col { background: var(--surface); }
    }
    .tag-btn { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 999px; border: 0; font: inherit; font-size: 0.85rem; font-weight: 700; cursor: pointer; }
    .tag-btn.down { background: var(--success-soft); color: var(--success); }
    .tag-btn.up { background: var(--warn-soft); color: var(--warn); }
    .tag-btn:hover { filter: brightness(0.96); }
    .use { white-space: nowrap; }
    .pill.sm { height: 32px; padding: 0 12px; font-size: 0.85rem; }
    .pill:disabled { opacity: 0.5; cursor: default; }
  `,
  template: `
    <div class="page">
      <header class="screen-head">
        <div class="screen-title">
          <h1>Precios de referencia</h1>
          <span class="screen-sub">
            Lo que cobran los supermercados (SEPA) · {{ ref.provinceName() ? ref.provinceName() : 'Promedio nacional' }}
            @if (updatedAt(); as d) {
              · Actualizado el {{ d | date: 'dd/MM' }}
            }
          </span>
        </div>
      </header>

      @if (!ref.enabled()) {
        <app-plan-upsell feature="sepa" />
      } @else {
        @if (matches(); as ms) {
          @if (ms.length) {
            <section class="match" data-tour="prices-match">
              <div class="txt">
                <span class="match-top">
                  <span class="match-icon" aria-hidden="true"><app-icon name="tag" [size]="22" /></span>
                  <span class="big">{{ ms.length }} de tus productos están en SEPA</span>
                </span>
                <span class="tags">
                  @if (cheaperCount()) {
                    <button appWrite type="button" class="tag-btn down" (click)="openUpdate('CHEAPER')">{{ cheaperCount() }} más barato{{ cheaperCount() === 1 ? '' : 's' }}</button>
                  }
                  @if (pricierCount()) {
                    <button appWrite type="button" class="tag-btn up" (click)="openUpdate('PRICIER')">{{ pricierCount() }} más caro{{ pricierCount() === 1 ? '' : 's' }}</button>
                  }
                  @if (!cheaperCount() && !pricierCount()) {
                    Todos tus precios coinciden con la referencia.
                  }
                </span>
              </div>
              @if (auth.isAdmin() && (cheaperCount() || pricierCount())) {
                <button appWrite type="button" class="btn-cta" (click)="openUpdate('DIFF')" data-tour="prices-update">
                  <app-icon name="refresh" [size]="18" /> Actualizar mis precios
                </button>
              }
            </section>
          } @else if (hasProducts()) {
            <section class="match">
              <div class="txt">
                <span class="match-top">
                  <span class="match-icon" aria-hidden="true"><app-icon name="info" [size]="22" /></span>
                  <span class="big">Ninguno de tus productos coincide con SEPA</span>
                </span>
                <span class="tags">Se cruzan por código de barras: cargalo en tus productos, o agregá los que te interesen desde esta lista.</span>
              </div>
            </section>
          }
        }

        <div class="toolbar">
          <label class="searchbox">
            <app-icon name="search" [size]="20" />
            <input
              type="search"
              placeholder="Buscá por nombre, marca o código de barras"
              aria-label="Buscar en precios de referencia"
              autocomplete="off"
              [ngModel]="query()"
              (ngModelChange)="onSearch($event)"
              (keydown.enter)="reload()"
            />
          </label>
          <select class="pill province" data-tour="prices-province" [ngModel]="ref.province()" (ngModelChange)="onProvince($event)" aria-label="Provincia">
            <option value="">Promedio nacional</option>
            @for (p of ref.provinces(); track p.code) {
              <option [value]="p.code">{{ p.name }}</option>
            }
          </select>
          <button type="button" class="pill" [class.on]="onlyMine()" [attr.aria-pressed]="onlyMine()" (click)="onlyMine.set(!onlyMine())">
            <app-icon name="package" [size]="16" /> Solo los que tengo
          </button>
        </div>

        <div class="cats" role="tablist" aria-label="Categorías">
          <button type="button" class="pill" role="tab" [class.on]="!category()" [attr.aria-selected]="!category()" (click)="selectCategory(null)">
            Todas
          </button>
          @for (c of categories(); track c.id) {
            <button type="button" class="pill" role="tab" [class.on]="category() === c.slug" [attr.aria-selected]="category() === c.slug" (click)="selectCategory(c.slug)">
              <app-cat-icon [icon]="c.icon" [size]="16" /> {{ c.name }} <span class="n">{{ c.productCount }}</span>
            </button>
          }
        </div>

        <section class="panel">
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Categoría</th>
                  <th class="right">Precio de referencia</th>
                  <th class="right">Rango en supermercados</th>
                  <th class="right mine-col">Tu precio</th>
                </tr>
              </thead>
              <tbody>
                @for (p of visibleRows(); track p.id; let first = $first) {
                  <tr [attr.data-tour]="first ? 'prices-row' : null">
                    <td>
                      <div class="prod-row">
                        <app-product-thumb [product]="p" [size]="48" [attr.title]="p.imageCredit ? 'Foto: ' + p.imageCredit : null" />
                        <div class="prod">
                          <span class="prod-name">{{ p.name }}</span>
                          <span class="muted small meta">
                            {{ p.brand?.name ?? '' }}{{ p.brand && p.presentation ? ' · ' : '' }}{{ p.presentation ?? '' }} · {{ p.barcode }}
                          </span>
                          @if (superAdmin()) {
                            <span class="photo-admin">
                              <label class="link small">
                                {{ photoBusy() === p.id ? 'Subiendo…' : p.imageUrl ? 'Cambiar foto' : 'Agregar foto' }}
                                <input type="file" accept="image/*" hidden [disabled]="photoBusy() === p.id" (change)="onCatalogPhoto(p, $event)" />
                              </label>
                              @if (p.imageUrl) {
                                <button type="button" class="link small danger-text" [disabled]="photoBusy() === p.id" (click)="setCatalogPhoto(p, null)">Quitar</button>
                              }
                            </span>
                          }
                        </div>
                      </div>
                    </td>
                    <td>
                      @if (p.category; as c) {
                        <span class="cat-chip"><app-cat-icon [icon]="c.icon" [size]="15" /> {{ c.name }}</span>
                      }
                    </td>
                    <td class="right num strong" [title]="p.priceProvince ? 'Mediana en ' + (ref.provinceName() ?? p.priceProvince) : 'Mediana nacional'">
                      {{ p.price | money }}
                    </td>
                    <td class="right num muted range">{{ p.minPrice | money }} – {{ p.maxPrice | money }}</td>
                    <!-- Tu precio y la acción juntos: en el celular esta columna queda fija a la derecha. -->
                    <td class="right mine">
                      <div class="mine-box">
                        @if (mine(p); as own) {
                          <span class="num">
                            {{ own.salePrice | money }}
                            @if (diff(own.salePrice, p.price); as d) {
                              <span class="diff" [class.down]="d < 0" [class.up]="d > 0" [title]="'Contra el precio de referencia'">{{ d > 0 ? '+' : '' }}{{ d }}%</span>
                            }
                          </span>
                          @if (auth.isAdmin() && diff(own.salePrice, p.price)) {
                            <button appWrite type="button" class="pill sm use" (click)="useReference(own.id, own.name, own.salePrice, p.price)" [disabled]="busyId() === own.id" [title]="'Cambiar tu precio a ' + (p.price | money)">
                              <app-icon name="check" [size]="15" /> Usar {{ p.price | money }}
                            </button>
                          }
                        } @else {
                          <span class="muted small">No cargado</span>
                          @if (auth.isAdmin()) {
                            <button appWrite type="button" class="pill sm" (click)="adding.set(p)" title="Cargarlo en tus productos con estos datos">
                              <app-icon name="plus" [size]="15" /> Agregar
                            </button>
                          }
                        }
                      </div>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5">
                      <div class="state-empty">
                        @if (loading()) {
                          Cargando precios…
                        } @else if (failed()) {
                          <app-icon name="alert" [size]="36" [stroke]="1.5" />
                          No se pudieron cargar los precios.
                          <button type="button" class="pill" (click)="reload()"><app-icon name="refresh" [size]="16" /> Reintentar</button>
                        } @else {
                          <app-icon name="search" [size]="36" [stroke]="1.5" />
                          {{ onlyMine() ? 'Ninguno de tus productos coincide con esos filtros.' : 'No hay productos con esos filtros.' }}
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        @if (!onlyMine() && rows().length < total()) {
          <div class="more">
            <button type="button" class="pill" (click)="loadMore()" [disabled]="loading()">Ver más ({{ total() - rows().length }})</button>
          </div>
        }

        <p class="muted small source">
          @if (!loading()) {
            {{ onlyMine() ? visibleRows().length : total() }} producto{{ (onlyMine() ? visibleRows().length : total()) === 1 ? '' : 's' }}.
          }
          Precios de lista informados por supermercados de todo el país
          (mediana{{ ref.provinceName() ? ' en ' + ref.provinceName() : ' nacional' }}; si una provincia no tiene datos se usa la nacional).
          @if (updatedAt(); as d) {
            Actualizado el {{ d | date: 'dd/MM/yyyy' }}.
          }
          Fuente: SEPA – Precios Claros, Ministerio de Producción (CC-BY 4.0).
        </p>
      }
    </div>

    @if (updating(); as show) {
      <app-update-prices-modal [matches]="matches() ?? []" [initialShow]="show" (saved)="afterUpdate()" (cancel)="updating.set(null)" />
    }

    @if (adding(); as p) {
      <app-product-form-modal [reference]="p" [initialBarcode]="p.barcode" (saved)="afterAdd()" (cancel)="adding.set(null)" />
    }
  `,
})
export class Prices implements OnInit {
  protected readonly ref = inject(ReferenceCatalog);
  protected readonly auth = inject(AuthService);
  private readonly catalog = inject(CatalogStore);
  private readonly catalogApi = inject(CatalogApi);
  private readonly toast = inject(ToastService);

  /** Todo el catálogo de referencia (para cruzarlo con los productos propios). null = cargando. */
  private readonly allRefs = signal<RefProduct[] | null>(null);
  /** Productos propios que están en SEPA (mismo código de barras). null = todavía no se sabe. */
  protected readonly matches = computed<RefMatch[] | null>(() => {
    const refs = this.allRefs();
    if (!refs) return null;
    const byBarcode = new Map(refs.map((r) => [r.barcode, r]));
    return this.catalog
      .activeProducts()
      .filter((p) => p.barcode && byBarcode.has(p.barcode) && p.salePrice > 0)
      .map((p) => ({ product: p, ref: byBarcode.get(p.barcode!)! }));
  });
  protected readonly cheaperCount = computed(() => (this.matches() ?? []).filter((m) => priceDiff(m.product.salePrice, m.ref.price) < 0).length);
  protected readonly pricierCount = computed(() => (this.matches() ?? []).filter((m) => priceDiff(m.product.salePrice, m.ref.price) > 0).length);
  /** Negocio sin productos todavía (recién creado): no tiene sentido el aviso de "ninguno coincide". */
  protected readonly hasProducts = computed(() => this.catalog.activeProducts().length > 0);
  protected readonly onlyMine = signal(false);
  /** Grupo con el que se abre el modal de actualización (null = cerrado). */
  protected readonly updating = signal<'DIFF' | 'CHEAPER' | 'PRICIER' | null>(null);
  protected readonly busyId = signal<string | null>(null);

  /** Filas visibles: el catálogo paginado de la API, o solo los productos propios (filtrados acá). */
  protected readonly visibleRows = computed(() => {
    if (!this.onlyMine()) return this.rows();
    const words = norm(this.query()).split(/\s+/).filter(Boolean);
    const cat = this.category();
    return (this.matches() ?? [])
      .map((m) => m.ref)
      .filter((r) => !cat || r.category?.slug === cat)
      .filter((r) => {
        const hay = norm(`${r.name} ${r.brand?.name ?? ''} ${r.barcode}`);
        return words.every((w) => hay.includes(w));
      });
  });

  protected readonly categories = signal<RefCategory[]>([]);
  protected readonly category = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly rows = signal<RefProduct[]>([]);
  /** Administrador de la plataforma: puede cambiar las fotos del catálogo. */
  protected readonly superAdmin = computed(() => !!this.auth.account()?.isSuperAdmin);
  protected readonly photoBusy = signal<string | null>(null);

  protected async onCatalogPhoto(p: RefProduct, e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    try {
      // Máx. 500 KB en la API: a 400 px en JPEG queda muy por debajo.
      this.setCatalogPhoto(p, await resizeImage(file, 400));
    } catch (err) {
      this.toast.error(err);
    }
  }

  protected setCatalogPhoto(p: RefProduct, imageUrl: string | null): void {
    this.photoBusy.set(p.id);
    this.ref.setImage(p.id, imageUrl).subscribe({
      next: (u) => {
        this.photoBusy.set(null);
        this.rows.update((list) => list.map((r) => (r.id === p.id ? { ...r, imageUrl: u.imageUrl, imageCredit: u.imageCredit } : r)));
        this.toast.success(imageUrl ? 'Foto del catálogo actualizada.' : 'Foto del catálogo quitada.');
      },
      error: (err) => {
        this.photoBusy.set(null);
        this.toast.error(err);
      },
    });
  }
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly adding = signal<RefProduct | null>(null);
  protected readonly updatedAt = computed(() =>
    this.rows().reduce<string | null>((max, p) => (!max || p.priceUpdatedAt > max ? p.priceUpdatedAt : max), null),
  );

  private page = 1;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  /** Descarta respuestas viejas si el usuario cambió los filtros mientras cargaba. */
  private requestId = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  ngOnInit(): void {
    if (!this.ref.enabled()) return;
    this.ref.loadProvinces();
    this.ref.categories().subscribe({
      next: (list) => this.categories.set(list),
      error: (err) => this.toast.error(err),
    });
    this.reload();
    this.loadMatches();
  }

  /** Busca en SEPA los códigos de barras de tus productos para saber cuáles están y a qué precio. */
  private loadMatches(): void {
    this.allRefs.set(null);
    const barcodes = this.catalog.activeProducts().map((p) => p.barcode).filter((b): b is string => !!b);
    this.ref.byBarcodes(barcodes).subscribe({
      next: (list) => this.allRefs.set(list),
      error: () => this.allRefs.set([]),
    });
  }

  protected openUpdate(show: 'DIFF' | 'CHEAPER' | 'PRICIER'): void {
    if (!this.auth.isAdmin()) {
      this.onlyMine.set(true);
      return;
    }
    this.updating.set(show);
  }

  protected afterUpdate(): void {
    this.updating.set(null);
    this.catalog.sync();
  }

  /** Cambia el precio de un producto propio al de referencia (un clic, sin redondeo). */
  protected useReference(id: string, name: string, before: number, price: number): void {
    this.busyId.set(id);
    this.catalogApi.updatePrices([{ productId: id, salePrice: price }]).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.success(`${name}: ${money(before)} → ${money(price)}.`);
        this.catalog.sync();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.error(e);
      },
    });
  }

  /** Producto propio con el mismo código de barras (para comparar precios). */
  protected mine(p: RefProduct) {
    return this.catalog.findByCode(p.barcode);
  }

  /** Diferencia % de tu precio contra el de referencia (null si no hay precio propio). */
  protected diff(own: number, refPrice: number): number | null {
    return priceDiff(own, refPrice) || null;
  }

  protected selectCategory(slug: string | null): void {
    this.category.set(slug);
    this.reload();
  }

  /** Busca cuando deja de escribir por medio segundo (o al tocar Enter). */
  protected onSearch(value: string): void {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), SEARCH_DELAY_MS);
  }

  protected onProvince(code: string): void {
    this.ref.setProvince(code);
    this.reload();
    this.loadMatches();
  }

  protected reload(): void {
    clearTimeout(this.searchTimer);
    this.page = 1;
    this.fetch(false);
  }

  protected loadMore(): void {
    this.page++;
    this.fetch(true);
  }

  protected afterAdd(): void {
    this.adding.set(null);
    this.catalog.sync();
  }

  private fetch(append: boolean): void {
    const id = ++this.requestId;
    this.loading.set(true);
    this.failed.set(false);
    if (!append) this.rows.set([]);
    this.ref.products({ category: this.category(), search: this.query(), page: this.page, limit: PAGE_SIZE }).subscribe({
      next: (page) => {
        if (id !== this.requestId) return;
        this.rows.set(append ? [...this.rows(), ...page.data] : page.data);
        this.total.set(page.total);
        this.loading.set(false);
      },
      error: (err) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.failed.set(true);
        this.toast.error(err);
      },
    });
  }
}
