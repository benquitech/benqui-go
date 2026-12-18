// Modelos del front. Los nombres de campos son los de benqui-go-api en camelCase
// (ver benqui-go-api/DISENO_TABLAS.md). Los montos son number en el front; la capa HTTP
// convertirá los Decimal (string) que devuelve la API.

export type RoleName = 'Propietario' | 'Administrador' | 'Cajero';

/** Usuario de la sesión, con el rol que tiene en el negocio elegido (lo que usan las pantallas). */
export interface User {
  id: string;
  /** Email, o "usuario@negocio" para los empleados sin email. */
  login: string;
  firstName: string;
  lastName: string;
  role: RoleName;
}

export type BusinessType = 'KIOSK' | 'DRUGSTORE' | 'PHARMACY' | 'GROCERY' | 'OTHER';

/** icon: clave de los íconos de línea de las categorías (shared/category-icon.ts), no se muestra el emoji. */
export const BUSINESS_TYPES: { value: BusinessType; label: string; icon: string }[] = [
  { value: 'KIOSK', label: 'Kiosco', icon: '🍬' },
  { value: 'DRUGSTORE', label: 'Drugstore', icon: '💄' },
  { value: 'PHARMACY', label: 'Farmacia', icon: '💊' },
  { value: 'GROCERY', label: 'Almacén', icon: '🛒' },
  { value: 'OTHER', label: 'Otro', icon: '📦' },
];

export interface BusinessSettings {
  name: string;
  businessType: BusinessType;
  cuit: string | null;
  address: string | null;
  phone: string | null;
  ticketFooter: string | null;
  ticketWidth: 58 | 80;
  printTicket: 'ALWAYS' | 'ASK' | 'NEVER';
  allowNegativeStock: boolean;
  requireCashSession: boolean;
  nextSaleNumber: number;
}

export type PaymentKind = 'CASH' | 'DEBIT' | 'CREDIT' | 'TRANSFER' | 'QR' | 'ACCOUNT';

export interface PaymentMethod {
  id: string;
  name: string;
  kind: PaymentKind;
  surchargePercent: number;
  order: number;
  isActive: boolean;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  /** Emoji que identifica la categoría (y a sus productos sin foto). */
  icon: string;
  order: number;
  isActive: boolean;
}

export type SaleUnit = 'UNIT' | 'KG';

export interface Product {
  id: string;
  barcode: string | null;
  code: string | null;
  name: string;
  categoryId: string | null;
  imageUrl: string | null;
  /** "Open Food Facts" / "Open Beauty Facts" si la foto viene del catálogo: se muestra "Foto: …". */
  imageCredit?: string | null;
  saleUnit: SaleUnit;
  costPrice: number | null;
  salePrice: number;
  trackStock: boolean;
  stock: number;
  minStock: number | null;
  isFavorite: boolean;
  isActive: boolean;
  notes: string | null;
  updatedAt: string;
  /** false = no se vende en la sucursal actual (no aparece en Vender). Sin el campo: se vende. */
  availableHere?: boolean;
  /** Sucursales donde no se vende. */
  unavailableBranchIds?: string[];
}

export type ProductInput = Omit<Product, 'id' | 'stock' | 'updatedAt' | 'availableHere' | 'unavailableBranchIds'> & {
  initialStock?: number;
  /** Lista completa de sucursales donde no se vende ([] = en todas). Sin el campo, no cambia. */
  unavailableBranchIds?: string[];
};

export interface BulkPriceInput {
  percent: number;
  categoryId: string | null;
  applyTo: 'SALE' | 'COST' | 'BOTH';
  rounding: 'NONE' | 'TEN' | 'FIFTY' | 'HUNDRED';
}

export type StockMovementType = 'PURCHASE' | 'SALE' | 'SALE_VOID' | 'ADJUSTMENT' | 'LOSS' | 'TRANSFER_OUT' | 'TRANSFER_IN';
/** Movimientos que se cargan a mano desde la pantalla de stock. */
export type ManualStockMovementType = 'PURCHASE' | 'ADJUSTMENT' | 'LOSS';

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  stockAfter: number;
  unitCost: number | null;
  saleId: string | null;
  transferId?: string | null;
  notes: string | null;
  createdAt: string;
}

/** Transferencia de stock entre sucursales (solo dueño y administradores). */
export interface StockTransferInput {
  fromBranchId: string;
  toBranchId: string;
  items: { productId: string; quantity: number }[];
  notes?: string | null;
}

export interface StockTransferItem {
  productId: string;
  name: string;
  quantity: number;
  /** Stock nuevo en cada sucursal (solo en la respuesta de crearla y en el detalle). */
  fromStock?: number;
  toStock?: number;
}

export interface StockTransfer {
  id: string;
  number: number;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  items: StockTransferItem[];
}

/** Caja (turno) de un usuario en una sucursal. Cada usuario abre y cierra la suya. */
export interface CashSession {
  id: string;
  branchId?: string;
  openedBy: string;
  openedByName: string;
  openedAt: string;
  openingAmount: number;
  closedAt: string | null;
  /** Quién la cerró: el mismo usuario, o el dueño/administrador si la cerró por él. */
  closedBy?: string | null;
  closedByName: string | null;
  expectedCash: number | null;
  countedCash: number | null;
  difference: number | null;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
}

export type CashMovementType = 'INCOME' | 'EXPENSE' | 'WITHDRAWAL';

export interface CashMovement {
  id: string;
  cashSessionId: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  createdAt: string;
}

/** Resumen de la caja abierta (o del cierre). */
export interface CashSummary {
  session: CashSession;
  salesCount: number;
  salesTotal: number;
  byMethod: { name: string; kind: PaymentKind; total: number }[];
  accountPaymentsCash: number;
  incomes: number;
  expenses: number;
  withdrawals: number;
  /** Efectivo devuelto desde esta caja al anular ventas de otra caja. */
  voidRefunds: number;
  /** Ventas en efectivo de esta caja que otro anuló desde la suya (el efectivo quedó acá). */
  voidedElsewhere: number;
  expectedCash: number;
  movements: CashMovement[];
}

/** Caja abierta de la sucursal, vista por el dueño o un administrador. */
/** Caja del usuario abierta en otra sucursal (GET /cash/status y error CASH_OPEN_ELSEWHERE). */
export interface CashElsewhere {
  sessionId: string;
  branchId: string;
  branchName: string;
  openedAt: string;
}

export interface CashStatus {
  /** Resumen de la caja en esta sucursal (null = no la tiene abierta acá). */
  current: CashSummary | null;
  /** La caja del usuario está abierta en otra sucursal: acá no puede operar. */
  openElsewhere: CashElsewhere | null;
}

export interface OpenCashSession extends CashSession {
  expectedCash: number;
  salesCount: number;
  salesTotal: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  document: string | null;
  address: string | null;
  creditLimit: number | null;
  balance: number;
  notes: string | null;
}

export type CustomerInput = Omit<Customer, 'id' | 'balance'>;

export interface AccountMovement {
  id: string;
  customerId: string;
  type: 'CHARGE' | 'PAYMENT' | 'ADJUSTMENT';
  amount: number;
  balanceAfter: number;
  saleId: string | null;
  saleNumber: number | null;
  paymentMethodId: string | null;
  paymentMethodName: string | null;
  cashSessionId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface SaleItem {
  id: string;
  productId: string | null;
  description: string;
  quantity: number;
  saleUnit: SaleUnit;
  unitPrice: number;
  unitCost: number | null;
  discountAmount: number;
  subtotal: number;
}

export interface SalePayment {
  id: string;
  paymentMethodId: string;
  methodName: string;
  kind: PaymentKind;
  amount: number;
  surchargeAmount: number;
  receivedAmount: number | null;
  changeAmount: number | null;
}

export interface Sale {
  id: string;
  number: number;
  cashSessionId: string | null;
  userId: string;
  userName: string;
  customerId: string | null;
  customerName: string | null;
  subtotal: number;
  discountAmount: number;
  surchargeAmount: number;
  total: number;
  status: 'COMPLETED' | 'VOIDED';
  voidedAt: string | null;
  voidReason: string | null;
  notes: string | null;
  createdAt: string;
  items: SaleItem[];
  payments: SalePayment[];
  branchId?: string | null;
}

export interface SaleInput {
  customerId: string | null;
  discountAmount: number;
  notes: string | null;
  items: { productId: string | null; description?: string; quantity: number; unitPrice?: number }[];
  payments: { paymentMethodId: string; amount: number; receivedAmount?: number | null }[];
}

export interface Page<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export interface DailyReport {
  date: string;
  salesCount: number;
  total: number;
  averageTicket: number;
  estimatedProfit: number;
  byMethod: { name: string; total: number }[];
  byCategory: { name: string; color: string; total: number }[];
  byHour: { hour: number; total: number }[];
  /** Ventas de cada usuario (del mayor al menor). */
  byUser?: { userId: string; name: string; salesCount: number; total: number }[];
  topProducts: { description: string; quantity: number; total: number }[];
}

// ---------- Menos consultas (FRONT_SISTEMA.md, "Menos consultas") ----------

/** Lo que cambió con una venta o anulación, para no volver a pedir productos, caja ni clientes. */
export interface SaleEffects {
  /** Stock nuevo de los productos de la venta que llevan stock (en la sucursal de la venta). */
  stock?: { productId: string; stock: number }[];
  /** La caja del usuario después de la operación (igual que GET /cash/current). */
  cash?: CashSummary | null;
  /** Deuda nueva del cliente, si la venta tiene cliente. */
  customer?: { id: string; balance: number } | null;
}
export type SaleResult = Sale & SaleEffects;

/** POST /customers/:id/payments: el cliente y la caja después del cobro. */
export type CustomerPaymentResult = Customer & { cash?: CashSummary | null };

/** GET /products?updatedSince=: lo que cambió desde la última consulta. */
export interface ProductsDelta {
  products: Product[];
  deletedIds: string[];
  serverTime: string;
}

/** GET /bootstrap: todo lo que hace falta al entrar, en una sola consulta. */
export interface Bootstrap {
  products: Product[];
  categories: Category[];
  paymentMethods: PaymentMethod[];
  settings: BusinessSettings;
  cashStatus: CashStatus;
  serverTime: string;
}
