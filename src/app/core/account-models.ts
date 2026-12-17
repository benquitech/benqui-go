// Cuentas, negocios, sucursales y planes (benqui-go-api: README "Cuentas, negocios y planes" y FRONT_SISTEMA.md).
import { RoleName } from './models';

/** Funciones que se prenden según el plan (tabla plans.features de la API). */
export type PlanFeature = 'sepa' | 'arca';

export const FEATURE_LABELS: Record<PlanFeature, string> = {
  sepa: 'Precios de referencia (SEPA)',
  arca: 'Factura electrónica ARCA',
};

/** TRIAL / ACTIVE: funciona. PAST_DUE: vencida pero dentro de los 5 días de gracia. EXPIRED: solo lectura. */
export type EffectiveStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED';

export interface SubscriptionInfo {
  status: 'TRIAL' | 'ACTIVE' | 'CANCELED';
  effectiveStatus: EffectiveStatus;
  plan: { code: string; name: string };
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  daysLeft: number;
  /** Vacío si venció. */
  features: PlanFeature[];
  maxUsers: number;
  maxBranches: number;
  /** Resumen del débito automático de Mercado Pago (viene en /auth/me). */
  autoDebit?: { active: boolean; status: 'pending' | 'authorized' | 'paused' | 'cancelled' | null } | null;
}

export interface BranchRef {
  id: string;
  name: string;
  isMain: boolean;
}

export interface AccountUser {
  id: string;
  login: string;
  email: string | null;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
  hasPassword: boolean;
  hasGoogle: boolean;
  /** Empleado sin email: no puede crear negocios ni estar en otros. */
  isStaff: boolean;
}

export interface BusinessRef {
  id: string;
  code: string;
  name: string;
  role: RoleName;
  isOwner: boolean;
}

export interface CurrentBusiness extends BusinessRef {
  province: string | null;
  permissions: string[];
  subscription: SubscriptionInfo | null;
  /** Sucursales donde puede trabajar (la primera es la que usa la API si no se manda X-Branch-Id). */
  branches: BranchRef[];
}

/** Lo que devuelven login, google, verify-email, switch-business, crear negocio y aceptar invitación. */
export interface AuthContext {
  user: AccountUser;
  businesses: BusinessRef[];
  business: CurrentBusiness | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export type AuthSession = AuthContext & AuthTokens;

/** Todavía no se puede contratar (la API manda available: false, por ejemplo Premium sin terminar). */
export function planComingSoon(p: Pick<Plan, 'available'>): boolean {
  return p.available === false;
}

/** Se puede pagar: tiene precio y la API lo marca disponible. */
export function canBuyPlan(p: Pick<Plan, 'priceMonthly' | 'available'>): boolean {
  return !!p.priceMonthly && !planComingSoon(p);
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** null = precio sin definir. */
  priceMonthly: number | null;
  maxUsers: number;
  maxBranches: number;
  features: PlanFeature[];
  isActive: boolean;
  /** false = se ve pero todavía no se puede contratar ("Próximamente"). */
  available?: boolean;
}

export interface SubscriptionDetail extends Omit<SubscriptionInfo, 'plan'> {
  plan: Plan;
  usage: { users: number; branches: number };
  autoDebit?: AutoDebit;
}

/**
 * Débito automático de Mercado Pago. status: null = nunca se adhirió; pending = no terminó de autorizar
 * la tarjeta; authorized = cobra solo todos los meses; paused / cancelled.
 */
export interface AutoDebit {
  active: boolean;
  status: 'pending' | 'authorized' | 'paused' | 'cancelled' | null;
  plan: { code: string; name: string; priceMonthly: number | null } | null;
  payerEmail: string | null;
  nextPaymentAt: string | null;
}

export interface CheckoutResult {
  /** Con débito ya activo (cambio de plan) viene null: no hay que ir a Mercado Pago. */
  checkoutUrl: string | null;
  planChanged: boolean;
  plan: { code: string; name: string; priceMonthly: number };
  /** En prueba o con días pagos: cuándo es el primer cobro. */
  firstChargeAt?: string | null;
}

export interface SubscriptionPayment {
  id: string;
  amount: number;
  status: string;
  statusDetail: string | null;
  planName: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isMain: boolean;
  isActive: boolean;
}

export interface Role {
  id: string;
  name: RoleName;
  description: string | null;
  permissions: { name: string; description: string }[];
}

export interface Member {
  id: string;
  /** staff = empleado sin email (usuario@negocio). */
  type: 'staff' | 'email';
  login: string;
  email: string | null;
  userName: string | null;
  firstName: string;
  lastName: string;
  role: { id: string; name: RoleName };
  isOwner: boolean;
  isActive: boolean;
  isLocked: boolean;
  /** Vacío = todas las sucursales. */
  branchIds: string[];
  createdAt: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: { id: string; name: RoleName };
  expiresAt: string;
  createdAt: string;
}

export interface InvitationPreview {
  business: { name: string; code: string };
  role: RoleName;
  email: string;
  expiresAt: string;
  /** Ya tiene cuenta: entra y acepta. Si no, se registra con el token. */
  hasAccount: boolean;
}

export interface CodeAvailability {
  code: string;
  available: boolean;
  reason?: string;
  suggestions: string[];
}

export const PROVINCES: { code: string; name: string }[] = [
  { code: 'AR-C', name: 'Ciudad Autónoma de Buenos Aires' },
  { code: 'AR-B', name: 'Buenos Aires' },
  { code: 'AR-K', name: 'Catamarca' },
  { code: 'AR-H', name: 'Chaco' },
  { code: 'AR-U', name: 'Chubut' },
  { code: 'AR-X', name: 'Córdoba' },
  { code: 'AR-W', name: 'Corrientes' },
  { code: 'AR-E', name: 'Entre Ríos' },
  { code: 'AR-P', name: 'Formosa' },
  { code: 'AR-Y', name: 'Jujuy' },
  { code: 'AR-L', name: 'La Pampa' },
  { code: 'AR-F', name: 'La Rioja' },
  { code: 'AR-M', name: 'Mendoza' },
  { code: 'AR-N', name: 'Misiones' },
  { code: 'AR-Q', name: 'Neuquén' },
  { code: 'AR-R', name: 'Río Negro' },
  { code: 'AR-A', name: 'Salta' },
  { code: 'AR-J', name: 'San Juan' },
  { code: 'AR-D', name: 'San Luis' },
  { code: 'AR-Z', name: 'Santa Cruz' },
  { code: 'AR-S', name: 'Santa Fe' },
  { code: 'AR-G', name: 'Santiago del Estero' },
  { code: 'AR-V', name: 'Tierra del Fuego' },
  { code: 'AR-T', name: 'Tucumán' },
];

/** Mismas reglas que la API (common/utils/identity.ts y StrongPassword). */
export const BUSINESS_CODE_RE = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
export const STAFF_USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

/** Primer problema de la contraseña según las reglas de la API, o null si está bien. */
export function passwordProblem(p: string): string | null {
  if (p.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
  if (!/\p{Lu}/u.test(p)) return 'La contraseña debe tener al menos una mayúscula';
  if (!/\p{Ll}/u.test(p)) return 'La contraseña debe tener al menos una minúscula';
  if (!/\d/.test(p)) return 'La contraseña debe tener al menos un número';
  if (!/[^\p{L}\p{N}\s]/u.test(p)) return 'La contraseña debe tener al menos un carácter especial (por ejemplo ! @ # $ %)';
  return null;
}

/** Sugiere un código de negocio a partir del nombre ("Kiosco Ana" → "kioscoana"). */
export function slugifyCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 30);
}
