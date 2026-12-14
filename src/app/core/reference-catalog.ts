// Catálogo de precios de referencia de benqui-go-api (precios de SEPA / Precios Claros).
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, from, map, mergeMap, of, reduce, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';
import { Page } from './models';
import { storage } from './storage';
import { silent } from './loading';

export interface RefCategory {
  id: string;
  slug: string;
  /** Id equivalente en el demo ("cat-bebidas"). */
  demoId: string;
  name: string;
  color: string;
  icon: string | null;
  order: number | null;
  productCount: number;
}

export interface RefProduct {
  id: string;
  barcode: string;
  name: string;
  brand: { id: string; name: string } | null;
  category: { id: string; slug: string; name: string; color: string; icon: string | null } | null;
  /** "500 ml", "118 g", "6 u". */
  presentation: string | null;
  saleUnit: 'UNIT';
  /** Precio sugerido: el de la provincia pedida si hay datos, si no el nacional. */
  price: number;
  /** Provincia del precio, o null si es el nacional. */
  priceProvince: string | null;
  referencePrice: number;
  minPrice: number;
  maxPrice: number;
  /** Sucursales que lo venden (qué tan masivo es). */
  storeCount: number;
  priceUpdatedAt: string;
}

export interface RefProductDetail extends RefProduct {
  provincePrices: { province: string; name: string; price: number }[];
  history: { date: string; previousPrice: number; price: number }[];
}

export interface Province {
  code: string;
  name: string;
}

export interface RefProductsQuery {
  category?: string | null;
  search?: string;
  page?: number;
  limit?: number;
}

const PROVINCE_KEY = 'benqui-go.ref-province';
const CATALOG_URL = `${environment.apiUrl}/catalog/`;
/** Cruce de tus productos con SEPA: resultados por código de barras (se guardan en la pestaña). */
const MATCH_CACHE_KEY = 'benqui-go.ref-matches';
/** Tope de consultas por código de barras en un cruce (la API limita a 120 consultas por minuto). */
const MAX_MATCH_LOOKUPS = 80;

/** La API devuelve los montos como string ("1500.00"); el front trabaja con number. */
const num = (v: unknown) => (v == null ? 0 : Number(v));

function toProduct(p: any): RefProduct {
  return {
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    brand: p.brand,
    category: p.category,
    presentation: p.presentation,
    saleUnit: 'UNIT',
    price: num(p.price),
    priceProvince: p.priceProvince,
    referencePrice: num(p.referencePrice),
    minPrice: num(p.minPrice),
    maxPrice: num(p.maxPrice),
    storeCount: p.storeCount,
    priceUpdatedAt: p.priceUpdatedAt,
  };
}

/**
 * Catálogo de precios de referencia (SEPA). Solo en los planes con la función `sepa`; usa el token
 * de la sesión (lo agrega el interceptor de auth).
 */
@Injectable({ providedIn: 'root' })
export class ReferenceCatalog {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  /** El plan del negocio incluye los precios de referencia. */
  readonly enabled = computed(() => this.auth.hasFeature('sepa'));

  /** Provincia elegida ("" = precio nacional). Se recuerda en el navegador; si no, la del negocio. */
  readonly province = signal<string>(storage.get<string>(PROVINCE_KEY) ?? this.auth.business()?.province ?? environment.defaultProvince ?? '');
  readonly provinceName = computed(() => this.provinces().find((p) => p.code === this.province())?.name ?? null);
  readonly provinces = signal<Province[]>([]);

  setProvince(code: string): void {
    this.province.set(code);
    storage.set(PROVINCE_KEY, code);
  }

  categories(): Observable<RefCategory[]> {
    return this.http.get<RefCategory[]>(`${CATALOG_URL}categories`);
  }

  loadProvinces(): void {
    if (this.provinces().length) return;
    this.http.get<Province[]>(`${CATALOG_URL}provinces`, { context: silent() }).subscribe({ next: (list) => this.provinces.set(list), error: () => undefined });
  }

  /** `background`: sin overlay de carga (cruces y consultas que no frenan la pantalla). */
  products(q: RefProductsQuery = {}, background = false): Observable<Page<RefProduct>> {
    let params = new HttpParams().set('page', q.page ?? 1).set('limit', q.limit ?? 20);
    if (q.category) params = params.set('category', q.category);
    if (q.search?.trim()) params = params.set('search', q.search.trim());
    if (this.province()) params = params.set('province', this.province());
    return this.http
      .get<Page<any>>(`${CATALOG_URL}products`, { params, context: background ? silent() : undefined })
      .pipe(map((page) => ({ ...page, data: page.data.map(toProduct) })));
  }

  /**
   * Productos de SEPA con estos códigos de barras (para cruzarlos con los tuyos). Consulta de a uno,
   * con un tope y guardando lo ya consultado en la pestaña.
   * TODO(API): reemplazar por una consulta por lote de códigos de barras cuando exista.
   */
  byBarcodes(barcodes: string[]): Observable<RefProduct[]> {
    const cacheKey = `${MATCH_CACHE_KEY}.${this.province() || 'AR'}`;
    const cache = this.readCache(cacheKey);
    const valid = [...new Set(barcodes.map((b) => b.trim()).filter((b) => /^\d{8,14}$/.test(b)))];
    const pending = valid.filter((b) => !(b in cache)).slice(0, MAX_MATCH_LOOKUPS);
    const cached = () => valid.map((b) => cache[b]).filter((p): p is RefProduct => !!p);
    if (!pending.length) return of(cached());
    return from(pending).pipe(
      mergeMap((b) => this.byBarcode(b).pipe(map((p) => [b, p] as const), catchError(() => of([b, undefined] as const))), 4),
      reduce((acc, [b, p]) => {
        if (p !== undefined) acc[b] = p;
        return acc;
      }, cache),
      map((all) => {
        this.writeCache(cacheKey, all);
        return cached();
      }),
    );
  }

  /** Producto por código de barras, o null si no está en el catálogo de referencia. */
  byBarcode(barcode: string): Observable<RefProduct | null> {
    if (!this.enabled() || !/^\d{8,14}$/.test(barcode.trim())) return of(null);
    let params = new HttpParams();
    if (this.province()) params = params.set('province', this.province());
    // Sugerencia mientras se completa el alta: no tapa el formulario.
    return this.http.get<any>(`${CATALOG_URL}products/barcode/${encodeURIComponent(barcode.trim())}`, { params, context: silent() }).pipe(
      map(toProduct),
      catchError((err: HttpErrorResponse) => (err.status === 404 ? of(null) : throwError(() => err))),
    );
  }

  detail(id: string): Observable<RefProductDetail> {
    let params = new HttpParams();
    if (this.province()) params = params.set('province', this.province());
    return this.http.get<any>(`${CATALOG_URL}products/${id}`, { params }).pipe(
      map((p) => ({
        ...toProduct(p),
        provincePrices: (p.provincePrices ?? []).map((x: any) => ({ ...x, price: num(x.price) })),
        history: (p.history ?? []).map((h: any) => ({ date: h.date, previousPrice: num(h.previousPrice), price: num(h.price) })),
      })),
    );
  }

  private readCache(key: string): Record<string, RefProduct | null> {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? '{}');
    } catch {
      return {};
    }
  }

  private writeCache(key: string, value: Record<string, RefProduct | null>): void {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* sin sessionStorage: se vuelve a consultar */
    }
  }
}
