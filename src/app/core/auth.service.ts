import { HttpClient, HttpContext, HttpContextToken, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, map, shareReplay, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthContext, AuthSession, BranchRef, PlanFeature } from './account-models';
import { RoleName, User } from './models';
import { storage } from './storage';
import { googleSignedOut } from '../shared/google-button';

const SESSION_KEY = 'benqui-go.session';
/** Último negocio elegido: se manda en el login para entrar directo. */
const LAST_BUSINESS_KEY = 'benqui-go.last-business';
/** Sucursal elegida en cada negocio ({ businessId: branchId }). */
const BRANCH_KEY = 'benqui-go.branch';

/** Pedidos que no llevan el token de la sesión ni pasan por la renovación (login, registro, refresh). */
export const SKIP_AUTH = new HttpContextToken<boolean>(() => false);
const noAuth = (ctx = new HttpContext()) => ctx.set(SKIP_AUTH, true);

const API = environment.apiUrl;

/**
 * Sesión guardada, solo si tiene el formato de la API. La demo usaba la misma clave en el mismo
 * origen (localhost:4200) con otro formato (usuario "Ana", sin tokens): esa se descarta.
 */
function loadSession(): AuthSession | null {
  const s = storage.get<Partial<AuthSession>>(SESSION_KEY);
  const valid =
    !!s && typeof s.accessToken === 'string' && typeof s.refreshToken === 'string' && typeof s.user?.id === 'string' && Array.isArray(s.businesses);
  if (s && !valid) storage.remove(SESSION_KEY);
  return valid ? (s as AuthSession) : null;
}

export interface RegisterInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  invitationToken?: string;
}

/** Sesión de la API: tokens + usuario, sus negocios y el negocio elegido (rol, plan, sucursales). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly session = signal<AuthSession | null>(loadSession());

  readonly account = computed(() => this.session()?.user ?? null);
  readonly businesses = computed(() => this.session()?.businesses ?? []);
  readonly business = computed(() => this.session()?.business ?? null);

  /** Usuario con su rol en el negocio elegido. null si no hay sesión o falta elegir negocio. */
  readonly user = computed<User | null>(() => {
    const s = this.session();
    if (!s?.business) return null;
    return { id: s.user.id, login: s.user.login, firstName: s.user.firstName, lastName: s.user.lastName, role: s.business.role };
  });
  readonly role = computed<RoleName | null>(() => this.business()?.role ?? null);
  /** Dueño o Administrador: todo lo del negocio salvo la suscripción (solo el dueño). */
  readonly isAdmin = computed(() => this.role() === 'Propietario' || this.role() === 'Administrador');
  readonly isOwner = computed(() => this.role() === 'Propietario');
  readonly displayName = computed(() => {
    const u = this.account();
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  });

  // ---------- Plan ----------

  readonly subscription = computed(() => this.business()?.subscription ?? null);
  /** Suscripción vencida (pasados los días de gracia): solo lectura. */
  readonly isExpired = computed(() => this.subscription()?.effectiveStatus === 'EXPIRED');
  hasFeature(f: PlanFeature): boolean {
    return !!this.subscription()?.features.includes(f);
  }
  can(permission: string): boolean {
    return !!this.business()?.permissions.includes(permission);
  }

  // ---------- Sucursal ----------

  private readonly branchPref = signal<Record<string, string>>(storage.get(BRANCH_KEY) ?? {});
  readonly branches = computed<BranchRef[]>(() => this.business()?.branches ?? []);
  /** Sucursal en la que se trabaja: la elegida, o la primera habilitada (la que usa la API por defecto). */
  readonly branch = computed<BranchRef | null>(() => {
    const b = this.business();
    if (!b) return null;
    return b.branches.find((x) => x.id === this.branchPref()[b.id]) ?? b.branches[0] ?? null;
  });

  setBranch(id: string): void {
    const b = this.business();
    if (!b) return;
    const next = { ...this.branchPref(), [b.id]: id };
    this.branchPref.set(next);
    storage.set(BRANCH_KEY, next);
  }

  /** Vuelve a la sucursal por defecto (la API respondió BRANCH_NOT_ALLOWED). */
  resetBranch(): void {
    const b = this.business();
    if (!b) return;
    const { [b.id]: _, ...rest } = this.branchPref();
    this.branchPref.set(rest);
    storage.set(BRANCH_KEY, rest);
  }

  // ---------- Entrar ----------

  /** `login`: email, o "usuario@negocio" para los empleados sin email. */
  login(login: string, password: string): Observable<AuthSession> {
    return this.http
      .post<AuthSession>(`${API}/auth/login`, { login: login.trim(), password, businessId: this.lastBusinessId() }, { context: noAuth() })
      .pipe(tap((s) => this.apply(s)));
  }

  /** "Entrar con Google": el ID token que devuelve Google Identity Services. */
  google(idToken: string): Observable<AuthSession> {
    return this.http
      .post<AuthSession>(`${API}/auth/google`, { idToken, businessId: this.lastBusinessId() }, { context: noAuth() })
      .pipe(tap((s) => this.apply(s)));
  }

  /** Con invitación entra directo (devuelve la sesión); si no, manda el mail de verificación. */
  register(input: RegisterInput): Observable<{ requiresVerification: true; email: string } | AuthSession> {
    return this.http.post<{ requiresVerification: true; email: string } | AuthSession>(`${API}/auth/register`, input, { context: noAuth() }).pipe(
      tap((r) => {
        if ('accessToken' in r) this.apply(r);
      }),
    );
  }

  verifyEmail(token: string): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${API}/auth/verify-email`, { token }, { context: noAuth() }).pipe(tap((s) => this.apply(s)));
  }

  resendVerification(email: string): Observable<unknown> {
    return this.http.post(`${API}/auth/resend-verification`, { email }, { context: noAuth() });
  }

  forgotPassword(email: string): Observable<unknown> {
    return this.http.post(`${API}/auth/forgot-password`, { email }, { context: noAuth() });
  }

  resetPassword(token: string, newPassword: string): Observable<unknown> {
    return this.http.post(`${API}/auth/reset-password`, { token, newPassword }, { context: noAuth() });
  }

  // ---------- Negocios ----------

  switchBusiness(businessId: string): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${API}/auth/switch-business`, { businessId }).pipe(tap((s) => this.apply(s)));
  }

  /** Crea el negocio (14 días de prueba) y deja la sesión ubicada en él. */
  createBusiness(input: { name: string; code: string; businessType?: string; province?: string }): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${API}/businesses`, input).pipe(tap((s) => this.apply(s)));
  }

  acceptInvitation(token: string): Observable<AuthSession> {
    return this.http.post<AuthSession>(`${API}/invitations/accept`, { token }).pipe(tap((s) => this.apply(s)));
  }

  /** Vuelve a leer el usuario, el negocio, el plan y las sucursales (después de cambiarlos). */
  reloadContext(): Observable<AuthContext> {
    return this.http.get<AuthContext>(`${API}/auth/me`).pipe(
      tap((ctx) => {
        const s = this.session();
        if (s) this.store({ ...s, ...ctx });
      }),
    );
  }

  changePassword(currentPassword: string | undefined, newPassword: string): Observable<unknown> {
    return this.http.post(`${API}/auth/change-password`, { currentPassword, newPassword });
  }

  // ---------- Tokens ----------

  private refreshing$: Observable<string> | null = null;

  /**
   * Renueva los tokens con el refresh token. Una sola renovación a la vez: si llegan varios 401
   * juntos esperan la misma (dos refresh seguidos con el mismo token cierran la sesión en la API).
   */
  refreshTokens(): Observable<string> {
    if (!this.refreshing$) {
      const refreshToken = this.session()?.refreshToken ?? '';
      this.refreshing$ = this.http
        .post<AuthSession>(`${API}/auth/refresh`, null, {
          context: noAuth(),
          headers: new HttpHeaders({ Authorization: `Bearer ${refreshToken}` }),
        })
        .pipe(
          tap((s) => this.apply(s)),
          map((s) => s.accessToken),
          finalize(() => (this.refreshing$ = null)),
          shareReplay(1),
        );
    }
    return this.refreshing$;
  }

  // ---------- Salir ----------

  /** Cierra la sesión en la API (sin esperar la respuesta) y vuelve al login. */
  logout(): void {
    // Que Google no vuelva a entrar solo con la misma cuenta al llegar al login.
    googleSignedOut();
    const token = this.session()?.accessToken;
    if (token) {
      this.http
        .post(`${API}/auth/logout`, null, { context: noAuth(), headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) })
        .subscribe({ error: () => undefined });
    }
    this.clear();
  }

  /** Borra la sesión local (la API ya no la acepta) y vuelve al login. */
  clear(redirect = true): void {
    storage.remove(SESSION_KEY);
    this.session.set(null);
    if (redirect) this.router.navigateByUrl('/login');
  }

  /** Adónde ir después de entrar: al negocio, a elegir uno o a crear el primero. */
  homeUrl(): string {
    const s = this.session();
    if (!s) return '/login';
    if (s.business) return '/vender';
    return '/negocios';
  }

  private apply(s: AuthSession): void {
    this.store(s);
    if (s.business) storage.set(LAST_BUSINESS_KEY, s.business.id);
  }

  private store(s: AuthSession): void {
    storage.set(SESSION_KEY, s);
    this.session.set(s);
  }

  private lastBusinessId(): string | undefined {
    return storage.get<string>(LAST_BUSINESS_KEY) ?? undefined;
  }
}
