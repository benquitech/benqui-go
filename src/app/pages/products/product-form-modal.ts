import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api';
import { Product, ProductInput, SaleUnit } from '../../core/models';
import { money, parseAmount, round2 } from '../../core/money';
import { RefProduct, ReferenceCatalog } from '../../core/reference-catalog';
import { norm } from '../../core/text';
import { CatalogStore } from '../../core/stores';
import { AuthService } from '../../core/auth.service';
import { Icon } from '../../shared/icon';
import { Modal } from '../../shared/modal';
import { ProductThumb } from '../../shared/product-thumb';
import { DialogService } from '../../shared/dialog';
import { ToastService } from '../../shared/toast';
import { flagInvalid } from '../../shared/invalid';
import { NumberField } from '../../shared/number-field';
import { WriteGuard } from '../../shared/write-guard';
import { resizeImage } from '../../shared/image';

const fmt = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

@Component({
  selector: 'app-product-form-modal',
  host: { '(document:keydown.escape)': 'zoom.set(false)' },
  imports: [WriteGuard, NumberField, FormsModule, Modal, Icon, ProductThumb],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .photo { display: flex; align-items: center; gap: 14px; }
    .zoom-btn { padding: 0; border: 0; background: none; border-radius: 18%; cursor: zoom-in; line-height: 0; }
    .zoom-btn:focus-visible { outline: 3px solid color-mix(in srgb, var(--primary) 45%, transparent); outline-offset: 2px; }
    .lightbox {
      position: fixed; inset: 0; z-index: 2000; display: grid; place-items: center; padding: 24px;
      background: rgba(15, 23, 42, 0.75); cursor: zoom-out;
    }
    .lightbox figure { margin: 0; display: grid; gap: 8px; justify-items: center; }
    .lightbox img {
      max-width: min(90vw, 640px); max-height: 80vh; object-fit: contain;
      background: #fff; border-radius: 16px; padding: 16px; box-shadow: 0 20px 50px -12px rgba(0, 0, 0, 0.5);
    }
    .lightbox figcaption { color: #e2e8f0; font-size: 0.85rem; }
    .lightbox .close {
      position: absolute; top: 16px; right: 16px; width: 40px; height: 40px; border-radius: 999px; border: 0;
      background: rgba(255, 255, 255, 0.15); color: #fff; display: grid; place-items: center; cursor: pointer;
    }
    .photo-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .file { position: relative; overflow: hidden; }
    .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .checks { display: flex; flex-wrap: wrap; gap: 10px 18px; }
    /* Celular: los campos cortos de a dos (códigos, costo y margen, stocks); categoría y precio a lo ancho. */
    @media (max-width: 640px) {
      .pf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .pf-grid .wide { grid-column: 1 / -1; }
      .pf-grid .hint { font-size: 0.72rem; }
    }
    .branches { display: flex; flex-wrap: wrap; gap: 8px; }
    .branch {
      position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px;
      border: 1px solid var(--line); background: var(--surface-2); color: var(--muted); font-weight: 600; cursor: pointer;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .branch.on {
      border-color: color-mix(in srgb, var(--primary) 45%, transparent);
      background: color-mix(in srgb, var(--primary) 10%, white); color: var(--primary);
    }
    .branch input { position: absolute; opacity: 0; pointer-events: none; }
    .branch:has(input:focus-visible) { outline: 2px solid var(--primary); outline-offset: 2px; }
    .branch.invalid, .branch:has(input.invalid) { border-color: var(--danger); }
    .margin { display: flex; align-items: center; gap: 6px; }
    .margin input { max-width: 90px; }
    .ref {
      display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px;
      border-radius: 14px; border: 1px solid color-mix(in srgb, var(--cyan) 45%, transparent); background: #ecfeff;
    }
    .ref-icon { width: 36px; height: 36px; flex-shrink: 0; border-radius: 10px; display: grid; place-items: center; background: var(--surface); color: var(--primary); }
    .searching { display: inline-flex; align-items: center; gap: 6px; }
    .star { color: #f59e0b; vertical-align: -3px; }
    .photo { padding: 14px; border-radius: 16px; background: #fbfcfd; border: 1px solid var(--line); }
    .ref .txt { flex: 1 1 260px; display: flex; flex-direction: column; gap: 2px; }
  `,
  template: `
    <app-modal [title]="product() ? 'Editar producto' : 'Nuevo producto'" [width]="640" (closed)="cancel.emit()">
      <form id="prod-form" class="stack" (ngSubmit)="save()">
        @if (searching()) {
          <div class="searching small muted" role="status"><app-icon name="search" [size]="15" /> Buscando el código en los precios de SEPA…</div>
        }
        @if (suggestion(); as r) {
          <div class="ref" role="status">
            <span class="ref-icon" aria-hidden="true"><app-icon name="tag" [size]="18" /></span>
            <div class="txt">
              <strong>{{ r.name }}</strong>
              <span class="small muted">
                Precio de referencia {{ refPrice(r) }}{{ r.priceProvince ? ' en ' + (refCatalog.provinceName() ?? r.priceProvince) : ' (nacional)' }}
                · en supermercados de {{ refMoney(r.minPrice) }} a {{ refMoney(r.maxPrice) }}
              </span>
            </div>
            @if (!applied()) {
              <button type="button" class="btn btn-sm btn-primary" (click)="applyReference(r)">Usar estos datos</button>
            } @else {
              <span class="small muted">Datos cargados: revisá el precio.</span>
            }
          </div>
        }
        <div class="photo">
          @if (imageUrl()) {
            <button type="button" class="zoom-btn" (click)="zoom.set(true)" title="Ver la foto en grande" aria-label="Ver la foto en grande">
              <app-product-thumb [product]="{ imageUrl: imageUrl() }" [size]="140" />
            </button>
          } @else {
            <app-product-thumb [product]="{ imageUrl: null }" [size]="140" />
          }
          <div class="stack" style="gap: 6px">
            <div class="photo-actions">
              <span class="btn btn-sm file">
                <app-icon name="camera" [size]="16" /> {{ imageUrl() ? 'Cambiar foto' : 'Agregar foto' }}
                <input type="file" accept="image/*" capture="environment" (change)="onFile($event)" aria-label="Foto del producto" />
              </span>
              @if (imageUrl()) {
                <button type="button" class="btn btn-sm btn-danger" (click)="imageUrl.set(null); imageCredit.set(null)"><app-icon name="trash" [size]="16" /> Quitar</button>
              }
            </div>
            @if (imageUrl() && imageCredit()) {
              <span class="hint muted small">Foto: {{ imageCredit() }}</span>
            } @else {
              <span class="hint muted small">Podés sacarla con el celular o subir una imagen.</span>
            }
          </div>
        </div>

        <div class="field">
          <label for="pf-name">Nombre *</label>
          <input id="pf-name" name="name" class="input" [(ngModel)]="name" placeholder="Ej: Coca-Cola 500 ml" autofocus autocomplete="off" />
        </div>

        <div class="grid-3 pf-grid">
          <div class="field wide">
            <label for="pf-cat">Categoría</label>
            <select id="pf-cat" name="cat" class="input" [(ngModel)]="categoryId">
              <option [ngValue]="null">Sin categoría</option>
              @for (c of catalog.categories(); track c.id) {
                <option [ngValue]="c.id">{{ c.name }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="pf-barcode">Código de barras</label>
            <input appNumber plain id="pf-barcode" name="barcode" class="input" [(ngModel)]="barcode" placeholder="Escaneá acá" autocomplete="off" (keydown.enter)="$event.preventDefault(); lookupReference()" (blur)="lookupReference()" />
          </div>
          <div class="field">
            <label for="pf-code">Código corto</label>
            <input id="pf-code" name="code" class="input" [(ngModel)]="code" placeholder="Ej: 12" maxlength="10" autocomplete="off" />
          </div>
        </div>

        <div class="field">
          <span class="label">Se vende por</span>
          <div class="segmented">
            <button type="button" [class.active]="saleUnit() === 'UNIT'" (click)="saleUnit.set('UNIT')">Unidad</button>
            <button type="button" [class.active]="saleUnit() === 'KG'" (click)="saleUnit.set('KG')">Kilo</button>
          </div>
        </div>

        <div class="grid-3 pf-grid">
          <div class="field">
            <label for="pf-cost">Costo{{ saleUnit() === 'KG' ? ' por kg' : '' }}</label>
            <input appNumber id="pf-cost" name="cost" class="input input-money" inputmode="decimal" [ngModel]="costRaw" (ngModelChange)="onCost($event)" placeholder="$ 0" autocomplete="off" />
          </div>
          <div class="field">
            <label for="pf-margin">Margen %</label>
            <input appNumber="1" allowNegative id="pf-margin" name="margin" class="input input-money" inputmode="decimal" [ngModel]="marginRaw" (ngModelChange)="onMargin($event)" placeholder="—" autocomplete="off" />
            <span class="hint">Tipealo y calcula el precio</span>
          </div>
          <div class="field wide">
            <label for="pf-price">Precio de venta{{ saleUnit() === 'KG' ? ' por kg' : '' }} *</label>
            <input appNumber id="pf-price" name="price" class="input input-money" inputmode="decimal" [ngModel]="priceRaw" (ngModelChange)="onPrice($event)" placeholder="$ 0" autocomplete="off" />
            <span class="hint">0 = precio libre (se tipea al vender)</span>
          </div>
        </div>

        <label class="check"><input type="checkbox" name="track" [(ngModel)]="trackStock" /> Controla stock</label>
        @if (trackStock) {
          <div class="grid-2 pf-grid">
            @if (!product()) {
              <div class="field">
                <label for="pf-stock">Stock inicial</label>
                <input [appNumber]="saleUnit() === 'KG' ? 3 : 0" id="pf-stock" name="stock" class="input input-money" inputmode="decimal" [(ngModel)]="initialStockRaw" placeholder="0" autocomplete="off" />
              </div>
            }
            <div class="field">
              <label for="pf-min">Stock mínimo (aviso)</label>
              <input [appNumber]="saleUnit() === 'KG' ? 3 : 0" id="pf-min" name="min" class="input input-money" inputmode="decimal" [(ngModel)]="minStockRaw" placeholder="Sin aviso" autocomplete="off" />
            </div>
          </div>
        }

        <div class="checks">
          <label class="check"><input type="checkbox" name="fav" [(ngModel)]="isFavorite" /> <app-icon name="star" [size]="16" class="star" /> Favorito (aparece primero al vender)</label>
          <label class="check"><input type="checkbox" name="active" [(ngModel)]="isActive" /> Activo</label>
        </div>

        @if (auth.branches().length > 1) {
          <div class="field">
            <span class="label" id="pf-branches">Sucursales donde se vende</span>
            <div class="branches" role="group" aria-labelledby="pf-branches">
              @for (b of auth.branches(); track b.id) {
                <label class="branch" [class.on]="!unavailable().has(b.id)">
                  <input type="checkbox" [id]="'br-' + b.id" [name]="'br-' + b.id" [ngModel]="!unavailable().has(b.id)" (ngModelChange)="setAvailable(b.id, $event)" />
                  <app-icon [name]="unavailable().has(b.id) ? 'x' : 'check'" [size]="14" [stroke]="2.5" />
                  {{ b.name }}
                </label>
              }
            </div>
            <span class="hint">Donde no se vende, no aparece en Vender.</span>
          </div>
        }

        <div class="field">
          <label for="pf-notes">Notas</label>
          <textarea id="pf-notes" name="notes" class="input" rows="2" [(ngModel)]="notes"></textarea>
        </div>
      </form>
      <div modal-footer>
        @if (product()) {
          <button appWrite type="button" class="btn btn-danger" style="margin-right: auto" (click)="remove()" [disabled]="busy()"><app-icon name="trash" [size]="16" /> Borrar</button>
        }
        <button type="button" class="btn" (click)="cancel.emit()">Cancelar</button>
        <button appWrite type="submit" form="prod-form" class="btn btn-primary" [disabled]="busy()">Guardar</button>
      </div>
    </app-modal>

    @if (zoom() && imageUrl(); as src) {
      <div class="lightbox" role="dialog" aria-label="Foto del producto" (click)="zoom.set(false)">
        <button type="button" class="close" (click)="zoom.set(false)" aria-label="Cerrar"><app-icon name="x" [size]="22" /></button>
        <figure (click)="$event.stopPropagation()">
          <img [src]="src" [alt]="name || 'Foto del producto'" />
          @if (imageCredit()) {
            <figcaption>Foto: {{ imageCredit() }}</figcaption>
          }
        </figure>
      </div>
    }
  `,
})
export class ProductFormModal implements OnInit {
  protected readonly catalog = inject(CatalogStore);
  private readonly api = inject(CatalogApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  protected readonly refCatalog = inject(ReferenceCatalog);
  protected readonly auth = inject(AuthService);

  readonly product = input<Product | null>(null);
  /** Código escaneado que no existía: precarga el alta. */
  readonly initialBarcode = input<string | null>(null);
  /** Producto del catálogo de precios de referencia (pantalla Precios → Agregar): precarga el alta. */
  readonly reference = input<RefProduct | null>(null);
  readonly saved = output<void>();
  readonly cancel = output<void>();

  protected readonly busy = signal(false);
  protected readonly imageUrl = signal<string | null>(null);
  /** "Open Food Facts" / "Open Beauty Facts" si la foto viene del catálogo (licencia CC BY-SA). */
  protected readonly imageCredit = signal<string | null>(null);
  /** Foto ampliada (al tocarla). */
  protected readonly zoom = signal(false);
  protected readonly saleUnit = signal<SaleUnit>('UNIT');
  /** Sucursales donde no se vende (las que el usuario ve, más las que no ve, que se conservan). */
  protected readonly unavailable = signal<Set<string>>(new Set());
  /** Sugerencia del catálogo de precios de referencia para el código de barras (solo en altas). */
  protected readonly suggestion = signal<RefProduct | null>(null);
  protected readonly applied = signal(false);
  /** Consultando el código de barras en SEPA (no bloquea el formulario). */
  protected readonly searching = signal(false);
  private lookedUp = '';
  private lookup?: Subscription;
  protected name = '';
  protected categoryId: string | null = null;
  protected barcode = '';
  protected code = '';
  protected costRaw = '';
  protected priceRaw = '';
  protected marginRaw = '';
  protected trackStock = true;
  protected initialStockRaw = '';
  protected minStockRaw = '';
  /** Los productos nuevos arrancan como favoritos (aparecen primero al vender); se puede destildar. */
  protected isFavorite = true;
  protected isActive = true;
  protected notes = '';

  ngOnInit(): void {
    const p = this.product();
    if (!p) {
      this.barcode = this.initialBarcode() ?? '';
      // Para mostrar "en Salta" en vez de "en AR-A" en la sugerencia.
      if (this.refCatalog.enabled()) this.refCatalog.loadProvinces();
      const ref = this.reference();
      if (ref) {
        this.lookedUp = ref.barcode;
        this.suggestion.set(ref);
        this.applyReference(ref);
      } else {
        this.lookupReference();
      }
      return;
    }
    this.name = p.name;
    this.categoryId = p.categoryId;
    this.barcode = p.barcode ?? '';
    this.code = p.code ?? '';
    this.costRaw = fmt(p.costPrice);
    this.priceRaw = fmt(p.salePrice);
    this.trackStock = p.trackStock;
    this.minStockRaw = fmt(p.minStock);
    this.isFavorite = p.isFavorite;
    this.isActive = p.isActive;
    this.notes = p.notes ?? '';
    this.imageUrl.set(p.imageUrl);
    this.imageCredit.set(p.imageCredit ?? null);
    this.saleUnit.set(p.saleUnit);
    this.unavailable.set(new Set(p.unavailableBranchIds ?? []));
    this.refreshMargin();
  }

  protected setAvailable(branchId: string, available: boolean): void {
    this.unavailable.update((s) => {
      const next = new Set(s);
      if (available) next.delete(branchId);
      else next.add(branchId);
      return next;
    });
  }

  /** Busca el código de barras en el catálogo de precios de referencia (solo al dar de alta). */
  protected lookupReference(): void {
    const code = this.barcode.trim();
    if (this.product() || !this.refCatalog.enabled() || code === this.lookedUp) return;
    this.lookedUp = code;
    this.lookup?.unsubscribe();
    this.searching.set(false);
    this.suggestion.set(null);
    this.applied.set(false);
    if (!/^\d{8,14}$/.test(code)) return;
    // Si falla la consulta no se muestra nada: el alta sigue como siempre.
    this.searching.set(true);
    this.lookup = this.refCatalog.byBarcode(code).subscribe({
      next: (r) => {
        this.searching.set(false);
        this.suggestion.set(r);
      },
      error: () => this.searching.set(false),
    });
  }

  /** Completa nombre, categoría y precio de venta con el producto de referencia (el costo queda como está). */
  protected applyReference(r: RefProduct): void {
    this.name = r.name;
    const local = r.category
      ? this.catalog.categories().find((c) => c.id === `cat-${r.category!.slug}` || norm(c.name) === norm(r.category!.name))
      : undefined;
    if (local) this.categoryId = local.id;
    this.saleUnit.set('UNIT');
    // La foto del catálogo, si no le puso una propia: se manda la misma URL (la API copia el crédito).
    if (r.imageUrl && !this.imageUrl()) {
      this.imageUrl.set(r.imageUrl);
      this.imageCredit.set(r.imageCredit);
    }
    this.priceRaw = fmt(Math.round(r.price));
    this.refreshMargin();
    this.applied.set(true);
  }

  protected refPrice(r: RefProduct): string {
    return money(r.price);
  }
  protected refMoney(n: number): string {
    return money(n);
  }

  /** Margen sobre el costo: (precio − costo) / costo. */
  private refreshMargin(): void {
    const cost = parseAmount(this.costRaw);
    const price = parseAmount(this.priceRaw);
    this.marginRaw = cost && price ? fmt(Math.round(((price - cost) / cost) * 1000) / 10) : '';
  }

  protected onCost(v: string): void {
    this.costRaw = v;
    this.refreshMargin();
  }
  protected onPrice(v: string): void {
    this.priceRaw = v;
    this.refreshMargin();
  }
  protected onMargin(v: string): void {
    this.marginRaw = v;
    const cost = parseAmount(this.costRaw);
    const m = parseAmount(v);
    if (cost && m != null) this.priceRaw = fmt(Math.round(cost * (1 + m / 100)));
  }

  protected async onFile(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    try {
      this.imageUrl.set(await resizeImage(file, 400));
      this.imageCredit.set(null);
    } catch (err) {
      this.toast.error(err);
    }
  }

  protected save(): void {
    const price = parseAmount(this.priceRaw) ?? 0;
    if (!this.name.trim()) {
      flagInvalid('pf-name', 'Escribí el nombre del producto.', this.toast);
      return;
    }
    if (price < 0) {
      flagInvalid('pf-price', 'El precio no puede ser negativo.', this.toast);
      return;
    }
    const input: ProductInput = {
      name: this.name,
      categoryId: this.categoryId,
      barcode: this.barcode.trim() || null,
      code: this.code.trim() || null,
      imageUrl: this.imageUrl(),
      saleUnit: this.saleUnit(),
      costPrice: parseAmount(this.costRaw) != null ? round2(parseAmount(this.costRaw)!) : null,
      salePrice: round2(price),
      trackStock: this.trackStock,
      minStock: this.trackStock ? parseAmount(this.minStockRaw) : null,
      isFavorite: this.isFavorite,
      isActive: this.isActive,
      notes: this.notes.trim() || null,
      initialStock: !this.product() && this.trackStock ? (parseAmount(this.initialStockRaw) ?? 0) : undefined,
    };
    // Con una sola sucursal no se manda: la disponibilidad no cambia.
    if (this.auth.branches().length > 1) {
      const ids = [...this.unavailable()];
      if (this.auth.branches().every((b) => ids.includes(b.id))) {
        flagInvalid(`br-${this.auth.branches()[0].id}`, 'Tildá al menos una sucursal donde se vende.', this.toast);
        return;
      }
      input.unavailableBranchIds = ids;
    }
    this.busy.set(true);
    this.api.saveProduct(this.product()?.id ?? null, input).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success(this.product() ? 'Producto actualizado.' : 'Producto creado.');
        this.saved.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(err);
      },
    });
  }

  protected async remove(): Promise<void> {
    const p = this.product();
    if (!p) return;
    const ok = await this.dialog.confirm({
      title: `¿Borrar "${p.name}"?`,
      message: 'Deja de aparecer para vender. Las ventas pasadas no se modifican.',
      confirmText: 'Borrar',
      tone: 'danger',
    });
    if (!ok) return;
    this.busy.set(true);
    this.api.deleteProduct(p.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success('Producto borrado.');
        this.saved.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(err);
      },
    });
  }
}
