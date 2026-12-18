import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AccountApi } from '../../core/account-api';
import { FEATURE_LABELS, Plan, SubscriptionDetail, canBuyPlan } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { MoneyPipe, money } from '../../core/money';
import { Icon } from '../../shared/icon';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { DialogService } from '../../shared/dialog';

/** Mientras espera la autorización: consulta a Mercado Pago cada tantos segundos, hasta un máximo. */
const POLL_MS = 5000;
const POLL_MAX_MS = 15 * 60_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Pagar la suscripción (solo el dueño): elegir el plan y adherirse al débito automático de Mercado Pago.
 * Con el débito ya activo, elegir otro plan solo cambia el monto (no vuelve a pedir la tarjeta).
 */
@Component({
  selector: 'app-plan-checkout',
  imports: [FormsModule, DatePipe, MoneyPipe, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'screen' },
  styles: `
    .page { max-width: 820px; }
    .card { border-radius: 18px; box-shadow: none; }
    h1 { font-size: 1.75rem; font-weight: 800; letter-spacing: -0.03em; }
    .back { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; text-decoration: none; }
    .step { display: flex; align-items: center; gap: 10px; margin: 0; }
    .step .n {
      display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%;
      background: var(--navy-950); color: var(--cyan); font-size: 0.85rem; font-weight: 800; flex: 0 0 auto;
    }
    .plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
    .opt {
      display: flex; flex-direction: column; gap: 6px; padding: 14px; text-align: left; font: inherit; color: inherit;
      border: 1px solid var(--line); border-radius: 16px; background: var(--surface); cursor: pointer;
    }
    .opt:hover:not(:disabled) { border-color: var(--line-strong); }
    .opt.selected { border-color: var(--cyan); background: #ecfeff; box-shadow: inset 0 0 0 1px var(--cyan); }
    .opt:disabled { opacity: 0.55; cursor: not-allowed; }
    .opt .name { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 700; font-size: 1.05rem; }
    .opt .price { font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; }
    .opt ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; font-size: 0.82rem; color: var(--text-2); }
    .summary { display: flex; flex-direction: column; gap: 8px; }
    .summary .line { display: flex; justify-content: space-between; gap: 12px; }
    .summary .total { font-size: 1.3rem; font-weight: 800; border-top: 1px dashed var(--line-strong); padding-top: 10px; }
    .warn-box { padding: 12px 14px; border-radius: 14px; background: var(--warn-soft); }
    .pay { align-self: flex-start; }
    .mp { font-weight: 700; }
    .use-own { align-self: flex-start; }
    .waiting { border-color: var(--cyan); box-shadow: inset 0 0 0 1px var(--cyan); }
    .btn-primary { background: var(--cyan); border-color: var(--cyan); color: var(--navy-950); font-weight: 800; border-radius: 12px; min-height: 48px; }
    .btn-primary:hover:not(:disabled) { background: var(--cyan); border-color: var(--cyan); filter: brightness(0.95); }
    .spinner {
      width: 22px; height: 22px; border-radius: 50%; flex: 0 0 auto;
      border: 3px solid #cffafe; border-top-color: var(--cyan); animation: spin 0.9s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `,
  template: `
    <div class="page stack">
      <a routerLink="/plan" class="back">← Volver a Plan</a>
      <div class="page-head"><h1>{{ changing() ? 'Cambiar de plan' : 'Pagar la suscripción' }}</h1></div>

      @if (waiting()) {
        <section class="card card-pad stack waiting" aria-live="polite">
          <h2 class="step"><span class="spinner" aria-hidden="true"></span> Terminá en Mercado Pago</h2>
          <p>
            Abrimos Mercado Pago en otra pestaña. Entrá con tu cuenta, autorizá la tarjeta y confirmá.
            <strong>Esta pantalla se actualiza sola</strong> cuando Mercado Pago lo confirme.
          </p>
          <p class="small muted">¿No se abrió o la cerraste? Abrila de nuevo con el botón de abajo.</p>
          <div class="row" style="flex-wrap: wrap">
            <button type="button" class="btn btn-primary" (click)="reopen()"><app-icon name="lock" [size]="18" /> Abrir Mercado Pago</button>
            <button type="button" class="btn" [disabled]="checking()" (click)="checkNow(true)"><app-icon name="refresh" [size]="18" /> Ya autoricé</button>
            <button type="button" class="btn btn-ghost" (click)="stopWaiting()">Cancelar</button>
          </div>
        </section>
      } @else if (sub(); as s) {
        @if (changing()) {
          <p class="muted">
            Ya tenés el débito automático del plan <strong>{{ s.autoDebit?.plan?.name }}</strong>. Si elegís otro plan, se cambia el monto en el mismo
            débito: no hace falta volver a cargar la tarjeta.
          </p>
        } @else {
          <p class="muted">
            Pagás con <span class="mp">Mercado Pago</span> con débito automático: autorizás tu tarjeta una vez y se cobra sola todos los meses. Podés darlo de
            baja cuando quieras.
          </p>
        }

        <section class="card card-pad stack">
          <h2 class="step"><span class="n">1</span> Elegí el plan</h2>
          <div class="plans" role="radiogroup" aria-label="Plan">
            @for (p of plans(); track p.id) {
              <button
                type="button"
                class="opt"
                role="radio"
                [attr.aria-checked]="selected()?.code === p.code"
                [class.selected]="selected()?.code === p.code"
                [disabled]="!canBuy(p)"
                (click)="selectedCode.set(p.code)"
              >
                <span class="name">
                  {{ p.name }}
                  @if (!canBuy(p) && p.priceMonthly) {
                    <span class="chip">Próximamente</span>
                  } @else if (p.code === s.autoDebit?.plan?.code && s.autoDebit?.active) {
                    <span class="chip chip-success">Tu débito</span>
                  } @else if (p.code === s.plan.code) {
                    <span class="chip">{{ s.effectiveStatus === 'TRIAL' ? 'En prueba' : 'Actual' }}</span>
                  }
                </span>
                <span class="price">
                  @if (p.priceMonthly) {
                    {{ p.priceMonthly | money }} <span class="small muted">/ mes</span>
                  } @else {
                    <span class="small muted">Precio a confirmar</span>
                  }
                </span>
                <ul>
                  <li>Hasta {{ p.maxUsers }} usuarios · {{ p.maxBranches }} sucursal{{ p.maxBranches === 1 ? '' : 'es' }}</li>
                  @for (f of p.features; track f) {
                    <li>{{ featureLabel(f) }}</li>
                  }
                </ul>
              </button>
            }
          </div>
          @if (overLimit(); as o) {
            <p class="warn-box small">{{ o }}</p>
          }
        </section>

        @if (selected(); as p) {
          @if (changing()) {
            <section class="card card-pad stack">
              <h2 class="step"><span class="n">2</span> Confirmá el cambio</h2>
              @if (p.code === s.autoDebit?.plan?.code) {
                <p class="muted">Ese ya es el plan de tu débito automático.</p>
              } @else {
                <div class="summary">
                  <div class="line"><span>Plan nuevo</span><strong>{{ p.name }}</strong></div>
                  <div class="line total"><span>Pagás por mes</span><span class="num">{{ p.priceMonthly | money }}</span></div>
                </div>
                <p class="small muted">
                  El monto nuevo se cobra desde el próximo débito{{ s.autoDebit?.nextPaymentAt ? ' (' + (s.autoDebit?.nextPaymentAt | date: 'dd/MM/yyyy') + ')' : '' }}.
                  @if (s.effectiveStatus === 'ACTIVE') {
                    El plan cambia ya.
                  }
                </p>
              }
              <button type="button" class="btn btn-primary btn-lg pay" [disabled]="busy() || !!overLimit() || p.code === s.autoDebit?.plan?.code" (click)="pay()">
                <app-icon name="check" [size]="18" /> Cambiar al plan {{ p.name }}
              </button>
            </section>
          } @else {
            <section class="card card-pad stack">
              <h2 class="step"><span class="n">2</span> Tu cuenta de Mercado Pago</h2>
              <div class="field">
                <label for="mp-email">El email de tu cuenta de Mercado Pago</label>
                <input id="mp-email" class="input" type="email" inputmode="email" autocomplete="off" [(ngModel)]="payerEmail" placeholder="El email con el que entrás a Mercado Pago" />
                @if (ownEmail && payerEmail.trim().toLowerCase() !== ownEmail) {
                  <button type="button" class="btn btn-sm use-own" (click)="payerEmail = ownEmail">Usar {{ ownEmail }}</button>
                }
                <span class="hint">Tiene que ser el mismo con el que entrás a Mercado Pago: si no coincide, Mercado Pago rechaza el cobro.</span>
              </div>
            </section>

            <section class="card card-pad stack">
              <h2 class="step"><span class="n">3</span> Confirmá y pagá</h2>
              <div class="summary">
                <div class="line"><span>Plan</span><strong>{{ p.name }}</strong></div>
                <div class="line"><span>Forma de pago</span><span>Débito automático mensual</span></div>
                <div class="line"><span>Primer cobro</span><strong>{{ firstChargeText() }}</strong></div>
                <div class="line total"><span>Por mes</span><span class="num">{{ p.priceMonthly | money }}</span></div>
              </div>
              @if (firstCharge()) {
                <p class="small muted">No te cobramos nada ahora: el primer cobro es cuando {{ s.effectiveStatus === 'TRIAL' ? 'termina tu prueba gratis' : 'terminan los días que ya pagaste' }}.</p>
              }
              <button type="button" class="btn btn-primary btn-lg pay" [disabled]="busy() || !!overLimit()" (click)="pay()">
                <app-icon name="lock" [size]="18" /> Pagar con Mercado Pago
              </button>
              <p class="small muted">Se abre Mercado Pago en otra pestaña para autorizar tu tarjeta; esta pantalla se actualiza sola cuando termines. Si lo das de baja, lo pagado sigue vigente hasta que termina.</p>
            </section>
          }
        }
      }
    </div>
  `,
})
export class PlanCheckout {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(AccountApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(DialogService);

  /** Esperando que autorice en la pestaña de Mercado Pago. */
  protected readonly waiting = signal(false);
  protected readonly checking = signal(false);
  private checkoutUrl: string | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollStarted = 0;
  private readonly onFocus = () => this.checkNow(false);

  protected readonly sub = signal<SubscriptionDetail | null>(null);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly selectedCode = signal<string | null>(inject(ActivatedRoute).snapshot.queryParamMap.get('plan'));
  protected readonly busy = signal(false);
  /**
   * Va vacío a propósito: el email de Mercado Pago puede no ser el de Benqui (y en modo de prueba tiene
   * que ser el del comprador de prueba). El dueño lo escribe o toca "Usar mi email".
   */
  protected payerEmail = '';
  protected readonly ownEmail = (this.auth.session()?.user.email ?? '').toLowerCase();

  /** Ya tiene débito automático: elegir otro plan es un cambio de monto. */
  protected readonly changing = computed(() => !!this.sub()?.autoDebit?.active);
  protected readonly selected = computed(() => this.plans().find((p) => p.code === this.selectedCode() && canBuyPlan(p)) ?? null);

  /** Bajar de plan: los usuarios y sucursales activos tienen que entrar en el plan nuevo. */
  protected readonly overLimit = computed(() => {
    const s = this.sub();
    const p = this.selected();
    if (!s || !p) return null;
    const over: string[] = [];
    if (s.usage.users > p.maxUsers) over.push(`${s.usage.users} usuarios (permite ${p.maxUsers})`);
    if (s.usage.branches > p.maxBranches) over.push(`${s.usage.branches} sucursales abiertas (permite ${p.maxBranches})`);
    return over.length ? `Para pasarte al plan ${p.name} primero tenés que bajar a lo que permite: hoy tenés ${over.join(' y ')}. Podés hacerlo en Equipo y en Plan.` : null;
  });

  /** Si está en prueba o le quedan días pagos, el primer cobro es cuando terminan. */
  protected readonly firstCharge = computed(() => {
    const s = this.sub();
    if (!s) return null;
    const until = s.effectiveStatus === 'TRIAL' ? s.trialEndsAt : s.effectiveStatus === 'ACTIVE' ? s.currentPeriodEnd : null;
    return until && new Date(until).getTime() > Date.now() + 3_600_000 ? new Date(until) : null;
  });
  protected readonly firstChargeText = computed(() => {
    const d = this.firstCharge();
    return d ? d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Hoy, al autorizar';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopWaiting());
    forkJoin({ sub: this.api.subscription(), plans: this.api.plans() }).subscribe({
      next: (r) => {
        this.sub.set(r.sub);
        this.plans.set(r.plans.filter((p) => p.isActive));
        if (!this.selected()) {
          const preferred = r.sub.autoDebit?.active ? null : r.sub.plan.code;
          const fallback = r.plans.find((p) => p.code === preferred && canBuyPlan(p)) ?? r.plans.find((p) => canBuyPlan(p));
          this.selectedCode.set(fallback?.code ?? null);
        }
        if (r.sub.autoDebit?.payerEmail) this.payerEmail = r.sub.autoDebit.payerEmail;
      },
      error: (e) => this.toast.error(e),
    });
  }

  protected canBuy(p: Plan): boolean {
    return canBuyPlan(p);
  }

  protected featureLabel(f: string): string {
    return FEATURE_LABELS[f as keyof typeof FEATURE_LABELS] ?? f;
  }

  protected pay(): void {
    const p = this.selected();
    if (!p || this.busy()) return;
    const email = this.payerEmail.trim().toLowerCase();
    if (!this.changing() && !EMAIL_RE.test(email)) {
      flagInvalid('mp-email', 'Escribí el email de tu cuenta de Mercado Pago.', this.toast);
      return;
    }
    // La pestaña se abre en el clic (si se abre después de la respuesta, el navegador la bloquea).
    const tab = this.changing() ? null : window.open('', '_blank');
    if (tab) {
      tab.opener = null;
      tab.document.title = 'Mercado Pago';
      tab.document.body.innerHTML = '<p style="font-family:system-ui,sans-serif;padding:24px">Abriendo Mercado Pago…</p>';
    }
    this.busy.set(true);
    this.api.checkout(p.code, this.changing() ? null : email).subscribe({
      next: (r) => {
        if (r.checkoutUrl) {
          this.busy.set(false);
          this.checkoutUrl = r.checkoutUrl;
          if (tab && !tab.closed) {
            tab.location.href = r.checkoutUrl;
            this.startWaiting();
          } else {
            // Ventanas emergentes bloqueadas: va en esta misma pestaña y vuelve a /plan?preapproval_id=…
            window.location.href = r.checkoutUrl;
          }
          return;
        }
        this.busy.set(false);
        this.toast.success(`Listo: cambiaste al plan ${r.plan.name}. Desde el próximo cobro pagás ${money(r.plan.priceMonthly)} por mes.`, 7000);
        this.auth.reloadContext().subscribe({ error: () => undefined });
        this.router.navigateByUrl('/plan');
      },
      error: (e) => {
        tab?.close();
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  protected reopen(): void {
    if (this.checkoutUrl) window.open(this.checkoutUrl, '_blank', 'noopener');
  }

  private startWaiting(): void {
    this.stopWaiting();
    this.waiting.set(true);
    this.pollStarted = Date.now();
    this.pollTimer = setInterval(() => {
      if (Date.now() - this.pollStarted > POLL_MAX_MS) return this.stopPolling();
      this.checkNow(false);
    }, POLL_MS);
    // Al volver a esta pestaña desde Mercado Pago, consulta enseguida.
    window.addEventListener('focus', this.onFocus);
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  protected stopWaiting(): void {
    this.stopPolling();
    window.removeEventListener('focus', this.onFocus);
    this.waiting.set(false);
  }

  /** Consulta el débito en Mercado Pago (POST /subscription/sync). manual: el dueño tocó "Ya autoricé". */
  protected checkNow(manual: boolean): void {
    if (!this.waiting() || this.checking()) return;
    this.checking.set(true);
    this.api.syncSubscription().subscribe({
      next: async (d) => {
        this.checking.set(false);
        if (d?.status === 'authorized') {
          this.stopWaiting();
          this.auth.reloadContext().subscribe({ error: () => undefined });
          // Vencida: la tarjeta quedó autorizada pero el sistema se habilita recién cuando entra el primer cobro.
          const st = this.sub()?.effectiveStatus;
          const awaiting = st === 'EXPIRED' || st === 'PAST_DUE';
          await this.dialog.open({
            tone: 'success',
            title: '¡Listo! Débito automático activo',
            message: awaiting
              ? `Mercado Pago va a cobrar el plan ${d.plan?.name ?? ''} en unos minutos. Apenas entre el pago se habilita todo de nuevo: en tu plan te avisamos solo.\n\nYa podés cerrar la pestaña de Mercado Pago.`
              : `Mercado Pago va a cobrar solo todos los meses el plan ${d.plan?.name ?? ''}${d.nextPaymentAt ? `, desde el ${new Date(d.nextPaymentAt).toLocaleDateString('es-AR')}` : ''}.\n\nYa podés cerrar la pestaña de Mercado Pago.`,
            actions: [{ label: 'Ver mi plan', value: 'ok', kind: 'primary' }],
          });
          this.router.navigateByUrl('/plan');
        } else if (manual) {
          this.toast.info('Mercado Pago todavía no lo confirmó. Terminá la autorización en su pestaña y volvé a intentar.', 6000);
        }
      },
      error: (e) => {
        this.checking.set(false);
        if (manual) this.toast.error(e);
      },
    });
  }
}
