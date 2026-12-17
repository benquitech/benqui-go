import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  AutoDebit,
  Branch,
  CheckoutResult,
  SubscriptionPayment,
  CodeAvailability,
  Invitation,
  InvitationPreview,
  Member,
  Plan,
  Role,
  SubscriptionDetail,
} from './account-models';
import { SKIP_AUTH } from './auth.service';
import { HttpContext } from '@angular/common/http';
import { silent } from './loading';
import { nums } from './http-api';

const PLANS_TTL_MS = 10 * 60_000;
const API = environment.apiUrl;

export interface StaffInput {
  userName: string;
  password: string;
  firstName: string;
  lastName: string;
  roleId: string;
  branchIds?: string[];
}

export interface MemberPatch {
  firstName?: string;
  lastName?: string;
  roleId?: string;
  isActive?: boolean;
  branchIds?: string[];
}

export interface BusinessDetail {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  cuit: string | null;
  phone: string | null;
  address: string | null;
  province: string | null;
}

/** Negocio, sucursales, usuarios, invitaciones y plan (README de la API: "Cuentas, negocios y planes"). */
@Injectable({ providedIn: 'root' })
export class AccountApi {
  private readonly http = inject(HttpClient);

  // ---------- Negocio ----------

  codeAvailability(code: string): Observable<CodeAvailability> {
    return this.http.get<CodeAvailability>(`${API}/businesses/code-availability`, { params: { code }, context: silent() });
  }

  currentBusiness(): Observable<BusinessDetail> {
    return this.http.get<BusinessDetail>(`${API}/businesses/current`);
  }

  updateBusiness(input: Partial<Omit<BusinessDetail, 'id'>>): Observable<BusinessDetail> {
    return this.http.patch<BusinessDetail>(`${API}/businesses/current`, input);
  }

  // ---------- Sucursales ----------

  branches(): Observable<Branch[]> {
    return this.http.get<Branch[]>(`${API}/branches`);
  }

  saveBranch(id: string | null, input: { name: string; address?: string | null; phone?: string | null; isActive?: boolean }): Observable<Branch> {
    return id ? this.http.patch<Branch>(`${API}/branches/${id}`, input) : this.http.post<Branch>(`${API}/branches`, input);
  }

  deleteBranch(id: string): Observable<unknown> {
    return this.http.delete(`${API}/branches/${id}`);
  }

  // ---------- Usuarios ----------

  roles(): Observable<Role[]> {
    return this.http.get<Role[]>(`${API}/roles`);
  }

  members(): Observable<Member[]> {
    return this.http.get<Member[]>(`${API}/users`);
  }

  createStaff(input: StaffInput): Observable<Member> {
    return this.http.post<Member>(`${API}/users`, input);
  }

  updateMember(id: string, input: MemberPatch): Observable<Member> {
    return this.http.patch<Member>(`${API}/users/${id}`, input);
  }

  setStaffPassword(id: string, newPassword: string): Observable<unknown> {
    return this.http.patch(`${API}/users/${id}/password`, { newPassword });
  }

  removeMember(id: string): Observable<unknown> {
    return this.http.delete(`${API}/users/${id}`);
  }

  // ---------- Invitaciones ----------

  invitations(): Observable<Invitation[]> {
    return this.http.get<Invitation[]>(`${API}/invitations`);
  }

  invite(email: string, roleId: string): Observable<Invitation> {
    return this.http.post<Invitation>(`${API}/invitations`, { email, roleId });
  }

  revokeInvitation(id: string): Observable<unknown> {
    return this.http.delete(`${API}/invitations/${id}`);
  }

  /** Datos de la invitación para la página del link (público). */
  invitationPreview(token: string): Observable<InvitationPreview> {
    return this.http.get<InvitationPreview>(`${API}/invitations/preview`, {
      params: new HttpParams().set('token', token),
      context: new HttpContext().set(SKIP_AUTH, true),
    });
  }

  // ---------- Plan ----------

  /** Los planes casi no cambian: se piden una vez cada 10 minutos como mucho. */
  private plansCache: { at: number; plans: Plan[] } | null = null;

  plans(): Observable<Plan[]> {
    const c = this.plansCache;
    if (c && Date.now() - c.at < PLANS_TTL_MS) return of(c.plans);
    return this.http.get(`${API}/plans`, { context: new HttpContext().set(SKIP_AUTH, true) }).pipe(
      map((v) => nums<Plan[]>(v)),
      tap((plans) => (this.plansCache = { at: Date.now(), plans })),
    );
  }

  subscription(): Observable<SubscriptionDetail> {
    return this.http.get(`${API}/subscription`).pipe(map((v) => nums<SubscriptionDetail>(v)));
  }

  // ---------- Cobro de la suscripción (Mercado Pago, solo el Propietario) ----------

  /** Adherirse al débito automático (devuelve checkoutUrl) o, con débito activo, cambiar de plan. */
  checkout(planCode: string, payerEmail: string | null): Observable<CheckoutResult> {
    return this.http
      .post(`${API}/subscription/checkout`, payerEmail ? { planCode, payerEmail } : { planCode })
      .pipe(map((v) => nums<CheckoutResult>(v)));
  }

  /** Al volver de Mercado Pago: consulta el débito (null = nunca se adhirió). */
  syncSubscription(): Observable<AutoDebit | null> {
    return this.http.post(`${API}/subscription/sync`, {}).pipe(map((v) => nums<AutoDebit | null>(v)));
  }

  cancelAutoDebit(): Observable<AutoDebit> {
    return this.http.post(`${API}/subscription/cancel`, {}).pipe(map((v) => nums<AutoDebit>(v)));
  }

  subscriptionPayments(): Observable<SubscriptionPayment[]> {
    return this.http.get(`${API}/subscription/payments`).pipe(map((v) => nums<SubscriptionPayment[]>(v)));
  }
}
