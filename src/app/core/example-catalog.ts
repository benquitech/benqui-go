import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, finalize, map, of, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { LoadingService } from './loading';
import { BusinessType, SaleUnit } from './models';
import { CatalogStore } from './stores';

const API = environment.apiUrl;

/** Producto del catálogo de ejemplo (vista previa). */
export interface ExampleProduct {
  name: string;
  category: string;
  barcode: string | null;
  code: string | null;
  saleUnit: SaleUnit;
  salePrice: number;
  /** SEPA: nombre y precio de referencia del día (provincia del negocio). OWN: precio orientativo. */
  source: 'SEPA' | 'OWN';
  notes: string | null;
  /** Foto del catálogo (solo los de SEPA, cuando hay) y su crédito. */
  imageUrl: string | null;
  imageCredit: string | null;
}

/** GET /products/examples: qué se cargaría para el rubro del negocio (o el `type` pedido). */
export interface ExamplesPreview {
  businessType: BusinessType;
  /** false en el rubro "Otro" sin `type`: hay que elegir uno de `types`. */
  available: boolean;
  description: string | null;
  count: number;
  categories: string[];
  products: ExampleProduct[];
  types: { type: BusinessType; description: string }[];
}

export interface ExamplesImportResult {
  businessType: BusinessType;
  created: number;
  /** Ya existían (mismo código de barras o código corto). */
  skipped: number;
  categoriesCreated: number;
}

/**
 * Catálogo de ejemplo por rubro (kiosco, drugstore, almacén, farmacia), servido por la API.
 * Se ofrece al crear un negocio para arrancar con productos: todos quedan como favoritos.
 */
@Injectable({ providedIn: 'root' })
export class ExampleCatalog {
  private readonly http = inject(HttpClient);
  private readonly store = inject(CatalogStore);
  private readonly loading = inject(LoadingService);

  preview(type?: BusinessType): Observable<ExamplesPreview> {
    const params = type ? new HttpParams().set('type', type) : undefined;
    return this.http.get<ExamplesPreview>(`${API}/products/examples`, { params }).pipe(
      map((p) => ({ ...p, products: (p.products ?? []).map((x) => ({ ...x, salePrice: Number(x.salePrice) })) })),
    );
  }

  /** Carga el catálogo (un solo pedido; repetirlo no duplica) y recarga categorías y productos. */
  import(type?: BusinessType): Observable<ExamplesImportResult> {
    this.loading.progress.set('Cargando productos de ejemplo…');
    return this.http.post<ExamplesImportResult>(`${API}/products/examples`, type ? { type } : {}).pipe(
      switchMap((res) => this.store.load().pipe(map(() => res), catchError(() => of(res)))),
      finalize(() => this.loading.progress.set(null)),
    );
  }
}
