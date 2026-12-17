import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { AccountApi } from '../../core/account-api';
import { Branch, FEATURE_LABELS, Plan, canBuyPlan, planComingSoon, PlanFeature, SubscriptionDetail, SubscriptionPayment } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { MoneyPipe } from '../../core/money';
import { DialogService } from '../../shared/dialog';
import { Icon } from '../../shared/icon';
import { flagInvalid } from '../../shared/invalid';
import { Modal } from '../../shared/modal';
import { ToastService } from '../../shared/toast';
import { WriteGuard } from '../../shared/write-guard';
import { PhoneField, phoneError } from '../../shared/phone-field';

const PAYMENT_POLL_MS = 10_000;
const PAYMENT_POLL_MAX_MS = 15 * 60_000;
const STATUS: Record<string, { label: string; chip: string }> = {
  TRIAL: { label: 'Prueba gratis', chip: 'chip-primary' },
  ACTIVE: { label: 'Activa', chip: 'chip-success' },
  PAST_DUE: { label: 'Vencida (días de gracia)', chip: 'chip-warn' },
  EXPIRED: { label: 'Vencida: solo lectura', chip: 'chip-danger' },
};

/** Lo que trae cada plan además de vender, caja, stock, fiado y reportes (que están en todos). */
const ALL_FEATURES: PlanFeature[] = ['sepa', 'arca'];

/** Plan y suscripción del negocio: estado, uso de los límites, planes disponibles y sucursales. */
@Component({
  selector: 'app-plan',
  imports: [PhoneField, WriteGuard, FormsModule, DatePipe, MoneyPipe, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .page { max-width: 1000px; }
    .status { display: flex; flex-wrap: wrap; gap: 16px 32px; align-items: center; }
    .status .big { font-size: 1.4rem; font-weight: 700; }
    .meters { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
    .meter { display: flex; flex-direction: column; gap: 6px; }
    .bar { height: 8px; border-radius: 99px; background: var(--surface-2); border: 1px solid var(--line); overflow: hidden; }
    .bar span { display: block; height: 100%; background: var(--primary); }
    .bar span.full { background: var(--warn); }
    .plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    .plan { display: flex; flex-direction: column; gap: 12px; padding: 20px; border: 2px solid var(--line); }
    .plan.current { border-color: var(--primary); }
    .plan .price { font-size: 1.5rem; font-weight: 700; }
    .plan ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    .plan li { display: flex; gap: 8px; align-items: center; }
    .plan li.no { color: var(--muted); text-decoration: line-through; }
    .ok { color: var(--success); }
    .next-plan { display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 10px 12px; border-radius: var(--radius); background: var(--success-soft, var(--primary-soft)); }
    .next-plan app-icon { color: var(--success); flex: 0 0 auto; margin-top: 2px; }
    .warn-box { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px; border-radius: var(--radius); background: var(--warn-soft); margin: 0; }
    .history summary { cursor: pointer; font-weight: 600; padding: 4px 0; }
    .history .table { margin-top: 8px; }
    .branch-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-top: 1px solid var(--line); }
    .branch-row .grow { display: flex; flex-direction: column; }
    .branch-row.off { opacity: 0.55; }
  `,
  template: `
    <div class="page stack">
      <div class="page-head">
        <div>
          <h1>Plan</h1>
          <p class="small muted">Plan y sucursales de <strong>{{ auth.business()?.name }}</strong>. Cada negocio tiene su propio plan y sus propias sucursales.</p>
        </div>
      </div>

      @if (sub(); as s) {
        <section class="card card-pad stack" data-tour="plan-status">
          <div class="status">
            <div>
              <div class="small muted">{{ s.effectiveStatus === 'TRIAL' ? 'Probando el plan' : 'Tu plan' }}</div>
              <div class="big">{{ s.plan.name }}</div>
            </div>
            <div>
              <div class="small muted">Estado</div>
              <span class="chip" [class]="statusOf(s).chip">{{ statusOf(s).label }}</span>
            </div>
            <div>
              @if (s.effectiveStatus === 'TRIAL') {
                <div class="small muted">La prueba termina</div>
                <strong>{{ s.trialEndsAt | date: 'dd/MM/yyyy' }}</strong> ({{ s.daysLeft }} día{{ s.daysLeft === 1 ? '' : 's' }})
              } @else if (s.currentPeriodEnd) {
                <div class="small muted">{{ s.effectiveStatus === 'ACTIVE' ? 'Próximo vencimiento' : 'Venció el' }}</div>
                <strong>{{ s.currentPeriodEnd | date: 'dd/MM/yyyy' }}</strong>
              }
            </div>
          </div>
          @if (s.effectiveStatus === 'EXPIRED') {
            <p class="danger-text">
              El sistema quedó en <strong>solo lectura</strong>: podés consultar todo, pero no vender ni cargar datos hasta renovar.
            </p>
          } @else if (s.effectiveStatus === 'PAST_DUE') {
            <p class="danger-text">La suscripción venció. Seguís usando todo durante los días de gracia; después queda en solo lectura.</p>
          } @else if (s.effectiveStatus === 'TRIAL') {
            @if (s.autoDebit?.active && s.autoDebit?.plan; as next) {
              <p class="next-plan">
                <app-icon name="check" [size]="18" />
                <span>
                  Ya elegiste el plan <strong>{{ next.name }}</strong>. Seguís con la prueba gratis del plan {{ s.plan.name }} hasta el
                  {{ s.trialEndsAt | date: 'dd/MM/yyyy' }} y ese día empieza el {{ next.name }}, con el primer cobro
                  @if (next.priceMonthly) {
                    de <span class="num">{{ next.priceMonthly | money }}</span>
                  }
                  por Mercado Pago.
                </span>
              </p>
            } @else {
              <p class="muted small">Durante la prueba tenés todo lo del plan {{ s.plan.name }}. Al terminar elegís el plan que más te sirva.</p>
            }
          }
          <div class="meters">
            <div class="meter">
              <span><strong>{{ s.usage.users }}</strong> de {{ s.maxUsers }} usuarios</span>
              <span class="bar"><span [class.full]="s.usage.users >= s.maxUsers" [style.width.%]="pct(s.usage.users, s.maxUsers)"></span></span>
            </div>
            <div class="meter">
              <span><strong>{{ s.usage.branches }}</strong> de {{ s.maxBranches }} sucursal{{ s.maxBranches === 1 ? '' : 'es' }}</span>
              <span class="bar"><span [class.full]="s.usage.branches >= s.maxBranches" [style.width.%]="pct(s.usage.branches, s.maxBranches)"></span></span>
            </div>
          </div>
        </section>
      }

      @if (sub(); as s) {
        <section class="card card-pad stack" aria-labelledby="debit-title" data-tour="plan-debit">
          <div class="row">
            <h2 id="debit-title" class="grow">Débito automático</h2>
            @if (debitChip(s); as c) {
              <span class="chip" [class]="c.chip">{{ c.label }}</span>
            }
          </div>
          @switch (s.autoDebit?.status ?? null) {
            @case ('authorized') {
              <p>
                Mercado Pago cobra solo todos los meses el plan <strong>{{ s.autoDebit?.plan?.name }}</strong>
                @if (s.autoDebit?.plan?.priceMonthly) {
                  (<span class="num">{{ s.autoDebit?.plan?.priceMonthly | money }}</span> por mes)
                }
                @if (s.autoDebit?.nextPaymentAt) {
                  · próximo cobro el <strong>{{ s.autoDebit?.nextPaymentAt | date: 'dd/MM/yyyy' }}</strong>
                }
                @if (s.autoDebit?.payerEmail) {
                  <span class="small muted"> · cuenta {{ s.autoDebit?.payerEmail }}</span>
                }
              </p>
              @if (s.effectiveStatus === 'PAST_DUE' || s.effectiveStatus === 'EXPIRED') {
                <p class="warn-box small">
                  Estamos esperando el cobro de Mercado Pago: puede tardar unos minutos. Esta pantalla se actualiza sola apenas entre el pago.
                  <button type="button" class="btn btn-sm" [disabled]="checkingPayment()" (click)="checkPayment()"><app-icon name="refresh" [size]="16" /> {{ checkingPayment() ? 'Consultando…' : 'Actualizar' }}</button>
                </p>
              }
            }
            @case ('pending') {
              <p class="warn-box small">No se completó la autorización de la tarjeta en Mercado Pago, así que todavía no hay débito automático.</p>
            }
            @case ('paused') {
              <p class="warn-box small">Mercado Pago pausó el débito: no se va a cobrar hasta que lo reactives. Revisá tu medio de pago en Mercado Pago.</p>
            }
            @case ('cancelled') {
              <p class="muted small">
                Diste de baja el débito.
                @if (s.effectiveStatus === 'ACTIVE' && s.currentPeriodEnd) {
                  Tu plan sigue activo hasta el {{ s.currentPeriodEnd | date: 'dd/MM/yyyy' }} y después no se renueva.
                }
              </p>
            }
            @default {
              <p class="muted small">Todavía no lo activaste. Con el débito automático de Mercado Pago autorizás tu tarjeta una vez y se cobra sola todos los meses.</p>
            }
          }
          @if (lastRejected()) {
            <p class="danger-text small">No se pudo cobrar el último mes: revisá tu medio de pago en Mercado Pago.</p>
          }
          @if (auth.isOwner()) {
            <div class="row" style="flex-wrap: wrap">
              @if (s.autoDebit?.active) {
                <button type="button" class="btn" (click)="goPay(null)">Cambiar de plan</button>
                <button type="button" class="btn btn-ghost danger-text" [disabled]="busy()" (click)="cancelDebit(s)">Dar de baja el débito</button>
              } @else {
                <button type="button" class="btn btn-primary" (click)="goPay(s.autoDebit?.plan?.code ?? null)">
                  <app-icon name="lock" [size]="18" /> {{ s.autoDebit?.status === 'pending' ? 'Reintentar el pago' : 'Pagar con Mercado Pago' }}
                </button>
              }
            </div>
          } @else {
            <p class="small muted">Solo el dueño del negocio puede pagar la suscripción.</p>
          }

          @if (payments().length) {
            <details class="history">
              <summary>Historial de cobros ({{ payments().length }})</summary>
              <div class="table-wrap"><table class="table">
                <thead>
                  <tr><th>Fecha</th><th>Plan</th><th class="right">Monto</th><th>Estado</th></tr>
                </thead>
                <tbody>
                  @for (pm of payments(); track pm.id) {
                    <tr>
                      <td>{{ (pm.paidAt ?? pm.createdAt) | date: 'dd/MM/yyyy' }}</td>
                      <td>{{ pm.planName ?? '—' }}</td>
                      <td class="right num">{{ pm.amount | money }}</td>
                      <td><span class="chip" [class]="paymentChip(pm.status).chip">{{ paymentChip(pm.status).label }}</span></td>
                    </tr>
                  }
                </tbody>
              </table></div>
            </details>
          }
        </section>
      }

      <section class="stack" data-tour="plan-list">
        <h2>Planes</h2>
        <div class="plans">
          @for (p of plans(); track p.id) {
            <div class="card plan" [class.current]="p.code === sub()?.plan?.code">
              <div>
                <h3>{{ p.name }}</h3>
                @if (p.description) {
                  <p class="small muted">{{ p.description }}</p>
                }
              </div>
              <div class="price">
                @if (p.priceMonthly != null) {
                  {{ p.priceMonthly | money }} <span class="small muted">/ mes</span>
                } @else {
                  <span class="muted small">Precio a confirmar</span>
                }
              </div>
              <ul>
                <li><app-icon name="check" [size]="16" class="ok" /> Vender, caja, stock, fiado y reportes</li>
                <li><app-icon name="users" [size]="16" class="ok" /> Hasta {{ p.maxUsers }} usuarios</li>
                <li><app-icon name="boxes" [size]="16" class="ok" /> {{ p.maxBranches }} sucursal{{ p.maxBranches === 1 ? '' : 'es' }}</li>
                @for (f of allFeatures; track f) {
                  <li [class.no]="!p.features.includes(f)">
                    <app-icon [name]="p.features.includes(f) ? 'check' : 'x'" [size]="16" [class.ok]="p.features.includes(f)" /> {{ featureLabel(f) }}
                    @if (f === 'arca' && p.features.includes(f)) {
                      <span class="chip">Próximamente</span>
                    }
                  </li>
                }
              </ul>
              @if (isDebitPlan(p) || (p.code === sub()?.plan?.code && sub()?.effectiveStatus === 'ACTIVE' && !sub()?.autoDebit?.active)) {
                <button type="button" class="btn" disabled>Tu plan actual</button>
              } @else if (auth.isOwner()) {
                @if (comingSoon(p)) {
                  <button type="button" class="btn" disabled>Próximamente</button>
                } @else {
                  <button type="button" class="btn btn-primary" [disabled]="!canBuy(p)" (click)="goPay(p.code)">
                    {{ sub()?.autoDebit?.active ? 'Cambiar a ' + p.name : p.code === sub()?.plan?.code ? 'Pagar este plan' : 'Elegir ' + p.name }}
                  </button>
                }
              }
            </div>
          }
        </div>
        @if (!auth.isOwner()) {
          <p class="small muted">Solo el dueño del negocio puede cambiar el plan o pagar la suscripción.</p>
        }
      </section>

      <section class="card" data-tour="plan-branches">
        <div class="card-pad row">
          <div class="grow">
            <h2>Sucursales</h2>
            <p class="small muted">El stock, la caja y las ventas son de cada sucursal. Los productos, precios y clientes son del negocio entero.</p>
            @if (sub() && !multiBranch()) {
              @if (branchPlan(); as bp) {
                <p class="small muted">
                  Tu plan incluye 1 local.
                  {{ comingSoon(bp) ? 'Más sucursales: próximamente con el plan ' + bp.name + '.' : 'Para sumar sucursales, pasate a ' + bp.name + '.' }}
                </p>
              } @else {
                <p class="small muted">Tu plan incluye 1 local.</p>
              }
            }
          </div>
          <!-- Plan de una sola sucursal (Básico, Estándar): sin botón, solo la aclaración. -->
          @if (multiBranch()) {
            <button appWrite type="button" class="btn" (click)="editBranch(null)"><app-icon name="plus" [size]="18" /> Nueva sucursal</button>
          }
        </div>
        @for (b of branches(); track b.id) {
          <div class="branch-row" [class.off]="!b.isActive">
            <app-icon name="boxes" [size]="20" />
            <div class="grow">
              <strong>{{ b.name }}</strong>
              <span class="small muted">
                {{ b.isMain ? 'Principal' : b.isActive ? 'Abierta' : 'Cerrada' }}{{ b.address ? ' · ' + b.address : '' }}
              </span>
            </div>
            <button appWrite type="button" class="btn btn-ghost btn-icon btn-sm" (click)="editBranch(b)" title="Editar"><app-icon name="edit" [size]="16" /></button>
            @if (!b.isMain) {
              <button appWrite type="button" class="btn btn-ghost btn-icon btn-sm" (click)="deleteBranch(b)" title="Borrar"><app-icon name="trash" [size]="16" /></button>
            }
          </div>
        }
      </section>
    </div>

    @if (branchForm(); as f) {
      <app-modal [title]="f.id ? 'Editar sucursal' : 'Nueva sucursal'" [width]="480" (closed)="branchForm.set(null)">
        <form id="branch-form" class="stack" (ngSubmit)="saveBranch()">
          <div class="field">
            <label for="br-name">Nombre</label>
            <input id="br-name" name="name" class="input" [(ngModel)]="f.name" placeholder="Sucursal centro" autofocus />
          </div>
          <div class="field">
            <label for="br-addr">Dirección</label>
            <input id="br-addr" name="address" class="input" [(ngModel)]="f.address" />
          </div>
          <div class="field">
            <label for="br-phone">Teléfono</label>
            <input appPhone id="br-phone" name="phone" class="input" [(ngModel)]="f.phone" />
          </div>
          @if (f.id && !f.isMain) {
            <label class="check">
              <input type="checkbox" name="active" [(ngModel)]="f.isActive" />
              <span>Abierta (una sucursal cerrada no cuenta para el límite del plan)</span>
            </label>
          }
        </form>
        <div modal-footer>
          <button type="button" class="btn" (click)="branchForm.set(null)">Cancelar</button>
          <button appWrite type="submit" form="branch-form" class="btn btn-primary">Guardar</button>
        </div>
      </app-modal>
    }
  `,
})
export class PlanPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(AccountApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);

  protected readonly sub = signal<SubscriptionDetail | null>(null);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly branchForm = signal<{ id: string | null; name: string; address: string; phone: string; isActive: boolean; isMain: boolean } | null>(null);
  protected readonly allFeatures = ALL_FEATURES;
  /** El plan permite más de una sucursal. */
  protected readonly multiBranch = computed(() => (this.sub()?.maxBranches ?? 1) > 1);
  /** El plan con varias sucursales a sugerir: el más barato que se pueda contratar, si no, el más barato. */
  protected readonly branchPlan = computed(() => {
    const multi = [...this.plans()].filter((p) => p.maxBranches > 1).sort((a, b) => (a.priceMonthly ?? Infinity) - (b.priceMonthly ?? Infinity));
    return multi.find((p) => canBuyPlan(p)) ?? multi[0] ?? null;
  });
  protected readonly canAddBranch = computed(() => {
    const s = this.sub();
    return !s || s.usage.branches < s.maxBranches;
  });

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly payments = signal<SubscriptionPayment[]>([]);
  protected readonly busy = signal(false);
  protected readonly lastRejected = computed(() => this.payments()[0]?.status === 'rejected');
  protected readonly checkingPayment = signal(false);
  private paymentTimer: ReturnType<typeof setInterval> | null = null;
  private paymentPollStarted = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPaymentPoll());
  }

  ngOnInit(): void {
    // Vuelta de Mercado Pago: una sola URL para ok y error. Hoy vuelve con /plan?preapproval_id=…;
    // ?pago=mp queda por compatibilidad.
    const q = this.route.snapshot.queryParamMap;
    if (q.has('preapproval_id') || q.get('pago') === 'mp') {
      this.router.navigate([], { queryParams: {}, replaceUrl: true });
      this.afterMercadoPago();
    } else {
      this.load();
    }
  }

  protected load(): void {
    forkJoin({ sub: this.api.subscription(), plans: this.api.plans(), branches: this.api.branches() }).subscribe({
      next: (r) => {
        this.sub.set(r.sub);
        // Si el estado cambió (por ejemplo, entró el cobro), se relee el contexto para que todo el sistema lo vea.
        if (r.sub.effectiveStatus !== this.auth.subscription()?.effectiveStatus) this.auth.reloadContext().subscribe({ error: () => undefined });
        this.plans.set(r.plans);
        this.branches.set(r.branches);
        this.syncPending(r.sub);
        this.watchPayment(r.sub);
      },
      error: (e) => this.toast.error(e),
    });
    if (this.auth.isAdmin()) this.api.subscriptionPayments().subscribe({ next: (p) => this.payments.set(p), error: () => undefined });
  }

  /** Débito autorizado pero la suscripción sigue vencida: falta que entre el cobro. */
  private awaitingCharge(s: SubscriptionDetail | null): boolean {
    return s?.autoDebit?.status === 'authorized' && (s.effectiveStatus === 'PAST_DUE' || s.effectiveStatus === 'EXPIRED');
  }

  /**
   * Mientras se espera el cobro, consulta sola cada 10 s (hasta 15 min). Cuando entra el pago
   * relee el contexto (se apaga el solo lectura en todo el sistema) y avisa.
   */
  private watchPayment(s: SubscriptionDetail): void {
    if (this.awaitingCharge(s)) {
      if (this.paymentTimer) return;
      this.paymentPollStarted = Date.now();
      this.paymentTimer = setInterval(() => {
        if (Date.now() - this.paymentPollStarted > PAYMENT_POLL_MAX_MS) return this.stopPaymentPoll();
        this.checkPayment(true);
      }, PAYMENT_POLL_MS);
    } else if (this.paymentTimer) {
      this.stopPaymentPoll();
      if (s.effectiveStatus === 'ACTIVE') this.onPaid(s);
    }
  }

  private stopPaymentPoll(): void {
    if (this.paymentTimer) clearInterval(this.paymentTimer);
    this.paymentTimer = null;
  }

  /** Pide a Mercado Pago los cobros (el dueño) y relee el plan. silent: la consulta automática. */
  protected checkPayment(silent = false): void {
    if (this.checkingPayment()) return;
    this.checkingPayment.set(true);
    const reread = (): void => {
      this.checkingPayment.set(false);
      const was = this.sub();
      this.api.subscription().subscribe({
        next: (s) => {
          this.sub.set(s);
          if (this.awaitingCharge(was) && !this.awaitingCharge(s) && s.effectiveStatus === 'ACTIVE') {
            this.stopPaymentPoll();
            this.onPaid(s);
          } else if (!silent) {
            this.toast.info('Mercado Pago todavía no hizo el cobro. Te avisamos acá apenas entre.', 5000);
          }
        },
        error: (e) => !silent && this.toast.error(e),
      });
    };
    if (this.auth.isOwner()) this.api.syncSubscription().subscribe({ next: reread, error: reread });
    else reread();
  }

  private paidNotified = false;

  private async onPaid(s: SubscriptionDetail): Promise<void> {
    this.auth.reloadContext().subscribe({ error: () => undefined });
    this.load();
    if (this.paidNotified) return;
    this.paidNotified = true;
    const r = await this.dialog.open({
      tone: 'success',
      title: '¡Pago recibido!',
      message: `Mercado Pago cobró el plan ${s.plan?.name ?? ''}. Ya podés seguir trabajando normalmente.`,
      actions: [
        { label: 'Ir a vender', value: 'pos', kind: 'primary' },
        { label: 'Quedarme acá', value: 'stay' },
      ],
    });
    if (r === 'pos') this.router.navigateByUrl('/vender');
  }

  private pendingSynced = false;

  /**
   * Débito sin autorizar: puede que el dueño autorizó en Mercado Pago y cerró la pestaña sin volver.
   * Se consulta una vez en silencio y, si cambió, se recarga.
   */
  private syncPending(s: SubscriptionDetail): void {
    if (this.pendingSynced || !this.auth.isOwner() || s.autoDebit?.status !== 'pending') return;
    this.pendingSynced = true;
    this.api.syncSubscription().subscribe({
      next: (d) => {
        if (!d || d.status === 'pending') return;
        this.load();
        this.auth.reloadContext().subscribe({ error: () => undefined });
        if (d.status === 'authorized') this.toast.success('¡Listo! Tu débito automático de Mercado Pago quedó activo.', 6000);
      },
      error: () => undefined,
    });
  }

  private afterMercadoPago(): void {
    this.pendingSynced = true; // la vuelta ya sincroniza
    if (!this.auth.isOwner()) return this.load();
    this.api.syncSubscription().subscribe({
      next: async (d) => {
        this.load();
        this.auth.reloadContext().subscribe({ error: () => undefined });
        if (d?.status === 'authorized') {
          await this.dialog.open({
            tone: 'success',
            title: '¡Listo! Débito automático activo',
            message: `Mercado Pago va a cobrar solo todos los meses el plan ${d.plan?.name ?? ''}${d.nextPaymentAt ? `, desde el ${new Date(d.nextPaymentAt).toLocaleDateString('es-AR')}` : ''}.\n\nSi el cobro es hoy, puede tardar unos minutos en verse acá.`,
            actions: [{ label: 'Entendido', value: 'ok', kind: 'primary' }],
          });
        } else {
          const r = await this.dialog.open({
            tone: 'warning',
            title: 'No se completó la autorización',
            message: 'Mercado Pago no confirmó tu tarjeta, así que todavía no hay débito automático. Podés intentarlo de nuevo.',
            actions: [
              { label: 'Reintentar', value: 'retry', kind: 'primary' },
              { label: 'Después', value: 'later' },
            ],
          });
          if (r === 'retry') this.goPay(d?.plan?.code ?? null);
        }
      },
      error: (e) => {
        this.load();
        this.toast.error(e);
      },
    });
  }

  protected statusOf(s: SubscriptionDetail) {
    return STATUS[s.effectiveStatus] ?? STATUS['ACTIVE'];
  }

  protected featureLabel(f: PlanFeature): string {
    return FEATURE_LABELS[f];
  }

  protected pct(used: number, max: number): number {
    return Math.min(100, (100 * used) / (max || 1));
  }

  protected comingSoon(p: Plan): boolean {
    return planComingSoon(p);
  }

  protected canBuy(p: Plan): boolean {
    return canBuyPlan(p);
  }

  protected isDebitPlan(p: Plan): boolean {
    const d = this.sub()?.autoDebit;
    return !!d?.active && d.plan?.code === p.code;
  }

  protected goPay(planCode: string | null): void {
    this.router.navigate(['/plan/pagar'], { queryParams: planCode ? { plan: planCode } : {} });
  }

  protected debitChip(s: SubscriptionDetail): { label: string; chip: string } {
    switch (s.autoDebit?.status) {
      case 'authorized':
        return { label: 'Activo', chip: 'chip-success' };
      case 'pending':
        return { label: 'Sin autorizar', chip: 'chip-warn' };
      case 'paused':
        return { label: 'Pausado', chip: 'chip-warn' };
      case 'cancelled':
        return { label: 'Dado de baja', chip: '' };
      default:
        return { label: 'No activado', chip: '' };
    }
  }

  protected paymentChip(status: string): { label: string; chip: string } {
    if (status === 'approved') return { label: 'Cobrado', chip: 'chip-success' };
    if (status === 'rejected') return { label: 'Rechazado', chip: 'chip-danger' };
    if (status === 'pending' || status === 'in_process') return { label: 'Procesando', chip: 'chip-warn' };
    return { label: status, chip: '' };
  }

  protected async cancelDebit(s: SubscriptionDetail): Promise<void> {
    const until = s.effectiveStatus === 'TRIAL' ? s.trialEndsAt : s.currentPeriodEnd;
    const untilText = until ? new Date(until).toLocaleDateString('es-AR') : null;
    const ok = await this.dialog.confirm({
      title: '¿Dar de baja el débito automático?',
      message: untilText
        ? `Tu ${s.effectiveStatus === 'TRIAL' ? 'prueba' : 'plan'} sigue activo hasta el ${untilText} y después no se renueva: el sistema queda en solo lectura hasta que vuelvas a pagar.`
        : 'Mercado Pago deja de cobrar y el plan no se renueva.',
      confirmText: 'Dar de baja',
      tone: 'danger',
    });
    if (!ok) return;
    this.busy.set(true);
    this.api.cancelAutoDebit().subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success(untilText ? `Débito dado de baja. Tu plan sigue activo hasta el ${untilText} y después no se renueva.` : 'Débito dado de baja.', 7000);
        this.load();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  protected editBranch(b: Branch | null): void {
    if (!b && !this.canAddBranch()) {
      const s = this.sub()!;
      this.toast.warning(`Tu plan ${s.plan.name} permite ${s.maxBranches} sucursal${s.maxBranches === 1 ? '' : 'es'}. Para sumar otra, pasate a un plan con más sucursales.`, 7000);
      return;
    }
    this.branchForm.set({ id: b?.id ?? null, name: b?.name ?? '', address: b?.address ?? '', phone: b?.phone ?? '', isActive: b?.isActive ?? true, isMain: b?.isMain ?? false });
  }

  protected saveBranch(): void {
    const f = this.branchForm();
    if (!f) return;
    if (!f.name.trim()) return void flagInvalid('br-name', 'Escribí el nombre de la sucursal.', this.toast);
    const phoneMsg = phoneError(f.phone);
    if (phoneMsg) return void flagInvalid('br-phone', phoneMsg, this.toast);
    const input: { name: string; address: string | null; phone: string | null; isActive?: boolean } = {
      name: f.name.trim(),
      address: f.address.trim() || null,
      phone: f.phone.trim() || null,
    };
    if (f.id && !f.isMain) input.isActive = f.isActive;
    this.api.saveBranch(f.id, input).subscribe({
      next: () => {
        this.branchForm.set(null);
        this.toast.success(f.id ? 'Sucursal actualizada.' : 'Sucursal creada.');
        this.afterBranchChange();
      },
      error: (e) => this.toast.error(e),
    });
  }

  protected async deleteBranch(b: Branch): Promise<void> {
    const ok = await this.dialog.confirm({
      title: `¿Borrar la sucursal ${b.name}?`,
      message: 'Si ya tuvo ventas o caja, conviene cerrarla en lugar de borrarla.',
      confirmText: 'Borrar',
      tone: 'danger',
    });
    if (!ok) return;
    this.api.deleteBranch(b.id).subscribe({
      next: () => {
        this.toast.success('Sucursal borrada.');
        this.afterBranchChange();
      },
      error: (e) => this.toast.error(e),
    });
  }

  /** La lista de sucursales de la sesión (selector del menú) sale de /auth/me. */
  private afterBranchChange(): void {
    this.load();
    this.auth.reloadContext().subscribe({ error: () => undefined });
  }
}
