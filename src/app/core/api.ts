import { Observable } from 'rxjs';
import {
  Bootstrap,
  CustomerPaymentResult,
  ProductsDelta,
  SaleResult,
  AccountMovement,
  BulkPriceInput,
  BusinessSettings,
  CashMovementType,
  CashSession,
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

/**
 * Contratos de la capa de datos. Las pantallas solo conocen estas clases abstractas;
 * app.config elige la implementación: HTTP contra benqui-go-api (core/http-api.ts).
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export abstract class SettingsApi {
  abstract get(): Observable<BusinessSettings>;
  abstract update(input: Partial<BusinessSettings>): Observable<BusinessSettings>;
  abstract paymentMethods(): Observable<PaymentMethod[]>;
  abstract updatePaymentMethod(id: string, input: Partial<PaymentMethod>): Observable<PaymentMethod>;
}

export abstract class CatalogApi {
  abstract categories(): Observable<Category[]>;
  abstract saveCategory(id: string | null, input: Omit<Category, 'id'>): Observable<Category>;
  abstract deleteCategory(id: string): Observable<void>;
  /** Catálogo completo: en un negocio chico son cientos de productos, el front lo cachea para buscar al instante. */
  abstract products(): Observable<Product[]>;
  /** Solo los productos creados, modificados o borrados desde `since` (el serverTime anterior). */
  abstract productsSince(since: string): Observable<ProductsDelta>;
  /** Productos, categorías, medios de pago, configuración y caja en una sola consulta. */
  abstract bootstrap(): Observable<Bootstrap>;
  abstract saveProduct(id: string | null, input: ProductInput): Observable<Product>;
  abstract deleteProduct(id: string): Observable<void>;
  abstract bulkPrice(input: BulkPriceInput): Observable<{ updated: number }>;
  /** Precios de venta puntuales (ej.: tomados de los precios de referencia de SEPA). */
  abstract updatePrices(changes: { productId: string; salePrice: number }[]): Observable<{ updated: number }>;
  abstract moveStock(
    productId: string,
    input: { type: ManualStockMovementType; quantity: number; unitCost?: number | null; notes?: string | null },
  ): Observable<Product>;
  abstract stockHistory(productId: string): Observable<StockMovement[]>;
  /** Pasa stock de una sucursal a otra (todo o nada). Solo dueño y administradores. */
  abstract createTransfer(input: StockTransferInput): Observable<StockTransfer>;
  /** Transferencias que tocan las sucursales del usuario, de la más reciente a la más vieja. */
  abstract transfers(query: { branchId?: string; page?: number; limit?: number }): Observable<Page<StockTransfer>>;
}

/** Caja por usuario: cada uno abre, mueve y cierra la suya en la sucursal. */
export abstract class CashApi {
  /** Resumen de la caja abierta del usuario, o null si no tiene una. */
  abstract current(): Observable<CashSummary | null>;
  /** Caja de esta sucursal y, si la tiene abierta en otra, cuál. */
  abstract status(): Observable<CashStatus>;
  abstract open(openingAmount: number): Observable<CashSummary>;
  abstract addMovement(type: CashMovementType, amount: number, reason: string): Observable<CashSummary>;
  abstract close(countedCash: number, notes: string | null): Observable<CashSummary>;
  /** Cajas anteriores: el cajero ve las suyas; dueño y administrador, todas (o las de `userId`). */
  abstract history(userId?: string): Observable<CashSession[]>;
  /** Resumen de una caja (abierta o cerrada), para ver el detalle o reimprimir el cierre. */
  abstract detail(id: string): Observable<CashSummary>;
  /** Dueño o administrador: cajas abiertas de la sucursal (incluida la propia). */
  abstract openSessions(): Observable<OpenCashSession[]>;
  /** Dueño o administrador: cierra la caja de otro usuario. */
  abstract closeOther(id: string, countedCash: number, notes: string | null): Observable<CashSummary>;
}

export abstract class SalesApi {
  abstract create(input: SaleInput): Observable<SaleResult>;
  abstract list(query: { from?: string; to?: string; search?: string; page?: number; limit?: number }): Observable<Page<Sale>>;
  abstract get(id: string): Observable<Sale>;
  abstract void(id: string, reason: string): Observable<SaleResult>;
}

export abstract class CustomersApi {
  abstract list(search?: string): Observable<Customer[]>;
  abstract save(id: string | null, input: CustomerInput): Observable<Customer>;
  abstract delete(id: string): Observable<void>;
  abstract movements(id: string): Observable<AccountMovement[]>;
  abstract registerPayment(id: string, input: { amount: number; paymentMethodId: string; notes: string | null }): Observable<CustomerPaymentResult>;
}

export abstract class ReportsApi {
  /** date: 'YYYY-MM-DD' (hora local). */
  abstract daily(date: string): Observable<DailyReport>;
}
