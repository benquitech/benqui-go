// Implementación HTTP de los contratos de core/api.ts contra benqui-go-api (FRONT_SISTEMA.md, sección 4).
// Las pantallas no cambian respecto del demo: solo conocen las clases abstractas.
import { HttpClient, HttpParams } from '@angular/common/http';
import { EnvironmentProviders, Injectable, Provider, inject, makeEnvironmentProviders } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { silent } from './loading';
import { CashApi, CatalogApi, CustomersApi, ReportsApi, SalesApi, SettingsApi } from './api';
import {
  AccountMovement,
  Bootstrap,
  CustomerPaymentResult,
  ProductsDelta,
  SaleResult,
  BulkPriceInput,
  BusinessSettings,
  CashMovementType,
  CashSession,
  CashElsewhere,
  CashStatus,
  CashSummary,
  Category,
  Customer,
  CustomerInput,
  DailyReport,
  OpenCashSession,
  Page,
  PaymentMethod,
  Product,
  ProductInput,
  Sale,
  SaleInput,
  StockMovement,
  ManualStockMovementType,
  StockTransfer,
  StockTransferInput,
} from './models';

const API = environment.apiUrl;

/**
 * Campos que la API devuelve como texto ("1500.00", "0.250") y el front usa como number.
 * Se convierten por nombre (nunca por forma: un código de barras también son dígitos).
 */
const NUMERIC_KEYS = new Set([
  'surchargePercent', 'costPrice', 'salePrice', 'stock', 'minStock', 'initialStock',
  'quantity', 'stockAfter', 'unitCost', 'unitPrice', 'discountAmount', 'subtotal', 'surchargeAmount',
  'receivedAmount', 'changeAmount', 'total', 'amount', 'balance', 'balanceAfter', 'creditLimit',
  'openingAmount', 'expectedCash', 'countedCash', 'difference', 'salesTotal', 'accountPaymentsCash',
  'incomes', 'expenses', 'withdrawals', 'voidRefunds', 'voidedElsewhere', 'averageTicket', 'estimatedProfit',
  'oldSalePrice', 'newSalePrice', 'priceMonthly', 'oldCostPrice', 'newCostPrice', 'missing',
  'fromStock', 'toStock', 'price', 'previousPrice', 'referencePrice', 'minPrice', 'maxPrice', 'priceMonthly',
]);
const NUMBER_RE = /^-?\d+(\.\d+)?$/;

/** Recorre la respuesta y convierte los montos y cantidades a number. */
export function nums<T>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => nums(v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = typeof v === 'string' && NUMERIC_KEYS.has(k) && NUMBER_RE.test(v) ? Number(v) : nums(v);
    }
    return out as T;
  }
  return value as T;
}

const toNums = <T>() => map((v: unknown) => nums<T>(v));

@Injectable()
class HttpSettingsApi extends SettingsApi {
  private readonly http = inject(HttpClient);
  get(): Observable<BusinessSettings> {
    return this.http.get(`${API}/settings`).pipe(toNums<BusinessSettings>());
  }
  update(input: Partial<BusinessSettings>): Observable<BusinessSettings> {
    return this.http.patch(`${API}/settings`, input).pipe(toNums<BusinessSettings>());
  }
  paymentMethods(): Observable<PaymentMethod[]> {
    return this.http.get(`${API}/payment-methods`).pipe(toNums<PaymentMethod[]>());
  }
  updatePaymentMethod(id: string, input: Partial<PaymentMethod>): Observable<PaymentMethod> {
    return this.http.patch(`${API}/payment-methods/${id}`, input).pipe(toNums<PaymentMethod>());
  }
}

@Injectable()
class HttpCatalogApi extends CatalogApi {
  private readonly http = inject(HttpClient);
  categories(): Observable<Category[]> {
    return this.http.get(`${API}/categories`).pipe(toNums<Category[]>());
  }
  saveCategory(id: string | null, input: Omit<Category, 'id'>): Observable<Category> {
    const req = id ? this.http.patch(`${API}/categories/${id}`, input) : this.http.post(`${API}/categories`, input);
    return req.pipe(toNums<Category>());
  }
  deleteCategory(id: string): Observable<void> {
    return this.http.delete(`${API}/categories/${id}`).pipe(map(() => undefined));
  }
  products(): Observable<Product[]> {
    return this.http.get(`${API}/products`).pipe(toNums<Product[]>());
  }
  productsSince(since: string): Observable<ProductsDelta> {
    return this.http.get(`${API}/products`, { params: { updatedSince: since }, context: silent() }).pipe(toNums<ProductsDelta>());
  }
  bootstrap(): Observable<Bootstrap> {
    return this.http.get<any>(`${API}/bootstrap`).pipe(
      map((v) => {
        const b = nums<Bootstrap>({ ...v, cashStatus: undefined });
        const cs = v.cashStatus ?? {};
        return { ...b, cashStatus: { current: cs.current ? nums<CashSummary>(cs.current) : null, openElsewhere: cs.openElsewhere ?? null } };
      }),
    );
  }
  saveProduct(id: string | null, input: ProductInput): Observable<Product> {
    if (id) {
      // initialStock solo vale al crear; el stock después se mueve con ingresos y ajustes.
      const { initialStock: _, ...patch } = input;
      return this.http.patch(`${API}/products/${id}`, patch).pipe(toNums<Product>());
    }
    return this.http.post(`${API}/products`, input).pipe(toNums<Product>());
  }
  deleteProduct(id: string): Observable<void> {
    return this.http.delete(`${API}/products/${id}`).pipe(map(() => undefined));
  }
  bulkPrice(input: BulkPriceInput): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${API}/products/bulk-price`, input);
  }
  updatePrices(changes: { productId: string; salePrice: number }[]): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${API}/products/prices`, { changes });
  }
  moveStock(
    productId: string,
    input: { type: ManualStockMovementType; quantity: number; unitCost?: number | null; notes?: string | null },
  ): Observable<Product> {
    return this.http.post(`${API}/products/${productId}/stock`, input).pipe(toNums<Product>());
  }
  stockHistory(productId: string): Observable<StockMovement[]> {
    return this.http.get(`${API}/products/${productId}/stock-movements`).pipe(toNums<StockMovement[]>());
  }
  createTransfer(input: StockTransferInput): Observable<StockTransfer> {
    return this.http.post(`${API}/stock/transfers`, input).pipe(toNums<StockTransfer>());
  }
  transfers(query: { branchId?: string; page?: number; limit?: number }): Observable<Page<StockTransfer>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v != null && v !== '') params = params.set(k, String(v));
    return this.http.get(`${API}/stock/transfers`, { params }).pipe(toNums<Page<StockTransfer>>());
  }
}

@Injectable()
class HttpCashApi extends CashApi {
  private readonly http = inject(HttpClient);
  current(): Observable<CashSummary | null> {
    return this.http.get(`${API}/cash/current`).pipe(map((v) => (v ? nums<CashSummary>(v) : null)));
  }
  status(): Observable<CashStatus> {
    return this.http.get<{ current: unknown; openElsewhere: CashElsewhere | null }>(`${API}/cash/status`).pipe(
      map((v) => ({ current: v.current ? nums<CashSummary>(v.current) : null, openElsewhere: v.openElsewhere ?? null })),
    );
  }
  open(openingAmount: number): Observable<CashSummary> {
    return this.http.post(`${API}/cash/open`, { openingAmount }).pipe(toNums<CashSummary>());
  }
  addMovement(type: CashMovementType, amount: number, reason: string): Observable<CashSummary> {
    return this.http.post(`${API}/cash/movements`, { type, amount, reason }).pipe(toNums<CashSummary>());
  }
  close(countedCash: number, notes: string | null): Observable<CashSummary> {
    return this.http.post(`${API}/cash/close`, { countedCash, notes }).pipe(toNums<CashSummary>());
  }
  history(userId?: string): Observable<CashSession[]> {
    const params = userId ? new HttpParams().set('userId', userId) : undefined;
    return this.http.get(`${API}/cash/sessions`, { params }).pipe(toNums<CashSession[]>());
  }
  detail(id: string): Observable<CashSummary> {
    return this.http.get(`${API}/cash/sessions/${id}`).pipe(toNums<CashSummary>());
  }
  openSessions(): Observable<OpenCashSession[]> {
    return this.http.get(`${API}/cash/open-sessions`).pipe(toNums<OpenCashSession[]>());
  }
  closeOther(id: string, countedCash: number, notes: string | null): Observable<CashSummary> {
    return this.http.post(`${API}/cash/sessions/${id}/close`, { countedCash, notes }).pipe(toNums<CashSummary>());
  }
}

@Injectable()
class HttpSalesApi extends SalesApi {
  private readonly http = inject(HttpClient);
  create(input: SaleInput): Observable<SaleResult> {
    return this.http.post(`${API}/sales`, input).pipe(toNums<SaleResult>());
  }
  list(query: { from?: string; to?: string; search?: string; page?: number; limit?: number }): Observable<Page<Sale>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    }
    return this.http.get(`${API}/sales`, { params }).pipe(toNums<Page<Sale>>());
  }
  get(id: string): Observable<Sale> {
    return this.http.get(`${API}/sales/${id}`).pipe(toNums<Sale>());
  }
  void(id: string, reason: string): Observable<SaleResult> {
    return this.http.post(`${API}/sales/${id}/void`, { reason }).pipe(toNums<SaleResult>());
  }
}

@Injectable()
class HttpCustomersApi extends CustomersApi {
  private readonly http = inject(HttpClient);
  list(search?: string): Observable<Customer[]> {
    const params = search?.trim() ? new HttpParams().set('search', search.trim()) : undefined;
    return this.http.get(`${API}/customers`, { params }).pipe(toNums<Customer[]>());
  }
  save(id: string | null, input: CustomerInput): Observable<Customer> {
    const req = id ? this.http.patch(`${API}/customers/${id}`, input) : this.http.post(`${API}/customers`, input);
    return req.pipe(toNums<Customer>());
  }
  delete(id: string): Observable<void> {
    return this.http.delete(`${API}/customers/${id}`).pipe(map(() => undefined));
  }
  movements(id: string): Observable<AccountMovement[]> {
    return this.http.get(`${API}/customers/${id}/movements`).pipe(toNums<AccountMovement[]>());
  }
  registerPayment(id: string, input: { amount: number; paymentMethodId: string; notes: string | null }): Observable<CustomerPaymentResult> {
    return this.http.post(`${API}/customers/${id}/payments`, input).pipe(toNums<CustomerPaymentResult>());
  }
}

@Injectable()
class HttpReportsApi extends ReportsApi {
  private readonly http = inject(HttpClient);
  daily(date: string): Observable<DailyReport> {
    return this.http.get(`${API}/reports/daily`, { params: { date } }).pipe(toNums<DailyReport>());
  }
}

export function provideHttpBackend(): EnvironmentProviders {
  const providers: Provider[] = [
    { provide: SettingsApi, useClass: HttpSettingsApi },
    { provide: CatalogApi, useClass: HttpCatalogApi },
    { provide: CashApi, useClass: HttpCashApi },
    { provide: SalesApi, useClass: HttpSalesApi },
    { provide: CustomersApi, useClass: HttpCustomersApi },
    { provide: ReportsApi, useClass: HttpReportsApi },
  ];
  return makeEnvironmentProviders(providers);
}
