import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { storage } from '../core/storage';
import { BranchSwitcher } from '../shared/branch-switcher';
import { AccountApi } from '../core/account-api';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { CashApi } from '../core/api';
import { ExampleCatalog } from '../core/example-catalog';
import { BusinessType } from '../core/models';
import { AuthService } from '../core/auth.service';
import { BusinessRef, PlanFeature, passwordProblem } from '../core/account-models';
import { CashStore, CatalogStore } from '../core/stores';
import { Icon, IconName } from '../shared/icon';
import { PasswordToggle } from '../shared/password-toggle';
import { Logo } from '../shared/logo';
import { Modal } from '../shared/modal';
import { DialogAction, DialogService } from '../shared/dialog';
import { ToastService } from '../shared/toast';
import { flagInvalid } from '../shared/invalid';
import { Tour, TourService } from '../shared/tour';
import { Cart } from '../pages/pos/cart';
import { money } from '../core/money';
import { TOURS, TOUR_READY } from '../shared/tours';
import { PwaService } from '../core/pwa';

/** Rubro en minúscula para los textos ("productos de almacén"). */
const RUBRO: Partial<Record<BusinessType, string>> = { KIOSK: 'kiosco', DRUGSTORE: 'drugstore', GROCERY: 'almacén', PHARMACY: 'farmacia' };
const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase('es-AR') + s.slice(1);
const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase('es-AR') + s.slice(1);

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Solo Propietario y Administrador. */
  admin?: boolean;
  /** Función del plan: si no la tiene, el ítem aparece con candado y la pantalla explica cómo sumarla. */
  feature?: PlanFeature;
}

const NAV: NavItem[] = [
  { path: '/vender', label: 'Vender', icon: 'cart' },
  { path: '/caja', label: 'Caja', icon: 'cash' },
  { path: '/ventas', label: 'Ventas', icon: 'receipt' },
  { path: '/productos', label: 'Productos', icon: 'package' },
  { path: '/precios', label: 'Precios', icon: 'tag', feature: 'sepa' },
  { path: '/clientes', label: 'Fiado', icon: 'book' },
  { path: '/reportes', label: 'Reportes', icon: 'chart', admin: true },
  { path: '/equipo', label: 'Equipo', icon: 'users', admin: true },
  { path: '/configuracion', label: 'Ajustes', icon: 'settings', admin: true },
];

/** Días de prueba restantes a partir de los cuales se avisa arriba. */
/** Días antes del fin de la prueba en que aparece el aviso; desde TRIAL_URGENT_DAYS ya no se puede ocultar. */
const TRIAL_WARNING_DAYS = 7;
const TRIAL_URGENT_DAYS = 3;
const BANNER_HIDDEN_KEY = 'benqui-go.trial-banner-hidden';
const LAST_DAY_KEY = 'benqui-go.trial-last-day';

function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** "hoy", "mañana" o "el 18/12 (en 5 días)". */
function trialEndText(endsAt: string | null, daysLeft: number): string {
  if (!endsAt) return `en ${daysLeft} días`;
  const end = new Date(endsAt);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (todayKey(end) === todayKey()) return 'hoy';
  if (todayKey(end) === todayKey(tomorrow)) return 'mañana';
  const date = end.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  return `el ${date} (en ${daysLeft} día${daysLeft === 1 ? '' : 's'})`;
}

@Component({
  selector: 'app-shell',
  imports: [FormsModule, RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo, Modal, Tour, PasswordToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './shell.scss',
  template: `
    <nav class="rail" aria-label="Menú principal">
      <a routerLink="/vender" class="brand" aria-label="Benqui Go"><app-logo [size]="40" [compact]="true" /></a>
      @if (auth.branches().length > 1 && auth.branch(); as b) {
        <!-- Con varias sucursales: siempre a la vista en cuál se está trabajando (caja, stock y ventas son de ella). -->
        <button type="button" class="branch-chip" (click)="branchMenuOpen.set(!branchMenuOpen())" [title]="'Estás en ' + b.name + '. Tocá para cambiar de sucursal.'" aria-haspopup="menu" [attr.aria-expanded]="branchMenuOpen()">
          <app-icon name="store" [size]="16" />
          <span class="branch-name">{{ b.name }}</span>
        </button>
      }
      <div class="items-wrap">
      <div #navItems class="items" data-tour="nav">
        @for (item of nav(); track item.path; let i = $index) {
          <a [routerLink]="item.path" routerLinkActive="active" class="item" [class.extra]="i >= mobileMain" [title]="item.feature && !auth.hasFeature(item.feature) ? 'No incluido en tu plan' : item.label">
            <span class="icon-wrap">
              <app-icon [name]="item.icon" [size]="22" />
              @if (item.path === '/caja' && cash.loaded()) {
                <span class="dot" aria-hidden="true" [class.open]="cash.isOpen()" [title]="cash.isOpen() ? 'Caja abierta' : 'Caja cerrada'"></span>
              }
              @if (item.path === '/productos' && catalog.lowStock().length) {
                <span class="badge" aria-hidden="true" title="Productos con stock bajo">{{ catalog.lowStock().length }}</span>
              }
              @if (item.feature && !auth.hasFeature(item.feature)) {
                <span class="lock" aria-label="No incluido en tu plan"><app-icon name="lock" [size]="10" [stroke]="2.5" /></span>
              }
            </span>
            <span class="label">{{ item.label }}</span>
          </a>
        }
        <!-- Celular: las primeras opciones quedan fijas y el resto se abre con "Más". -->
        <button type="button" class="item more-btn" [class.active]="extraActive()" (click)="moreOpen.set(true)" aria-haspopup="menu" [attr.aria-expanded]="moreOpen()">
          <span class="icon-wrap"><app-icon name="grid" [size]="22" /></span>
          <span class="label">Más</span>
        </button>
      </div>
      </div>
      <div class="bottom">
        <button type="button" class="avatar" (click)="menuOpen.set(true)" [title]="auth.displayName() + ' · ' + auth.role()">{{ initials() }}</button>
        @if (hasTour()) {
          <button type="button" class="item small" (click)="startTour(true)" title="Ver la guía de esta pantalla">
            <app-icon name="help" [size]="18" /><span class="label">Ayuda</span>
          </button>
        }
        <button type="button" class="item small" (click)="menuOpen.set(true)" title="Cuenta, negocio y salir" [attr.data-tour]="auth.isAdmin() ? 'account' : null">
          <app-icon name="user" [size]="18" /><span class="label">Cuenta</span>
        </button>
      </div>
    </nav>

    @if (branchMenuOpen()) {
      <div class="menu-backdrop" (click)="branchMenuOpen.set(false)"></div>
      <div class="menu branch-menu" role="menu" (keydown.escape)="branchMenuOpen.set(false)">
        <div class="group">Estás en la sucursal</div>
        @for (b of auth.branches(); track b.id) {
          <button type="button" class="mi" [class.current]="b.id === auth.branch()?.id" (click)="branchMenuOpen.set(false); changeBranch(b.id)">
            <app-icon [name]="b.id === auth.branch()?.id ? 'check' : 'store'" [size]="18" /> {{ b.name }}
          </button>
        }
      </div>
    }

    @if (moreOpen()) {
      <div class="menu-backdrop" (click)="moreOpen.set(false)"></div>
      <div class="menu more-menu" role="menu" (keydown.escape)="moreOpen.set(false)">
        <div class="more-grid">
          @for (item of extraNav(); track item.path) {
            <a [routerLink]="item.path" routerLinkActive="active" class="more-item" (click)="moreOpen.set(false)">
              <span class="mi-icon">
                <app-icon [name]="item.icon" [size]="22" />
                @if (item.feature && !auth.hasFeature(item.feature)) {
                  <span class="lock" aria-label="No incluido en tu plan"><app-icon name="lock" [size]="10" [stroke]="2.5" /></span>
                }
              </span>
              <span>{{ item.label }}</span>
            </a>
          }
          @if (hasTour()) {
            <button type="button" class="more-item" (click)="moreOpen.set(false); startTour(true)">
              <span class="mi-icon"><app-icon name="help" [size]="22" /></span>
              <span>Ayuda</span>
            </button>
          }
          @if (pwa.canInstall()) {
            <button type="button" class="more-item" (click)="moreOpen.set(false); pwa.install()">
              <span class="mi-icon"><app-icon name="download" [size]="22" /></span>
              <span>Instalar app</span>
            </button>
          }
          <button type="button" class="more-item" (click)="moreOpen.set(false); menuOpen.set(true)">
            <span class="mi-icon"><app-icon name="user" [size]="22" /></span>
            <span>Cuenta</span>
          </button>
        </div>
      </div>
    }

    @if (menuOpen()) {
      <div class="menu-backdrop" (click)="menuOpen.set(false)"></div>
      <div class="menu" role="menu" (keydown.escape)="menuOpen.set(false)">
        <div class="who">
          <strong>{{ auth.displayName() }}</strong>
          <span class="small muted">{{ auth.account()?.login }}</span>
          <span class="small">{{ auth.business()?.name }} · {{ auth.isOwner() ? 'Dueño' : auth.role() }}</span>
        </div>

        @if (auth.isAdmin()) {
          <a class="mi" routerLink="/plan" (click)="menuOpen.set(false)">
            <app-icon name="star" [size]="18" />
            <span class="grow">
              <span>Plan {{ auth.subscription()?.plan?.name }}</span>
              @if (subscriptionNote(); as note) {
                <span class="small muted">{{ note }}</span>
              }
            </span>
          </a>
        }

        @if (auth.branches().length > 1) {
          <div class="group">Sucursal</div>
          @for (b of auth.branches(); track b.id) {
            <button type="button" class="mi" [class.current]="b.id === auth.branch()?.id" (click)="changeBranch(b.id)">
              <app-icon [name]="b.id === auth.branch()?.id ? 'check' : 'store'" [size]="18" /> {{ b.name }}
            </button>
          }
        }

        @if (auth.businesses().length > 1 || !auth.account()?.isStaff) {
          <div class="group">Negocios</div>
          @for (b of auth.businesses(); track b.id) {
            <button type="button" class="mi" [class.current]="b.id === auth.business()?.id" (click)="changeBusiness(b)">
              <app-icon [name]="b.id === auth.business()?.id ? 'check' : 'chevron'" [size]="18" />
              <span class="grow"><span>{{ b.name }}</span><span class="small muted">{{ b.role }}</span></span>
            </button>
          }
          @if (!auth.account()?.isStaff) {
            <a class="mi" routerLink="/negocios/nuevo" (click)="menuOpen.set(false)"><app-icon name="plus" [size]="18" /> Crear otro negocio</a>
          }
        }

        <hr />
        @if (pwa.canInstall()) {
          <button type="button" class="mi" (click)="menuOpen.set(false); pwa.install()"><app-icon name="download" [size]="18" /> Instalar app</button>
        }
        <button type="button" class="mi" (click)="openPassword()"><app-icon name="lock" [size]="18" /> {{ auth.account()?.hasPassword ? 'Cambiar contraseña' : 'Crear contraseña' }}</button>
        <button type="button" class="mi" (click)="logout()"><app-icon name="logout" [size]="18" /> Salir</button>
      </div>
    }

    <main class="content">
      @if (banner(); as b) {
        <div class="topbar">
          <div class="notice" [class]="b.tone" role="status">
            <app-icon [name]="b.tone === 'info' ? 'clock' : 'alert'" [size]="18" />
            <span>{{ b.text }}</span>
            @if (b.cta) {
              <a [routerLink]="b.ctaUrl ?? '/plan/pagar'" class="cta">{{ b.cta }}</a>
            }
            @if (b.dismissible) {
              <button type="button" class="notice-close" (click)="hideBanner()" title="Ocultar hasta mañana" aria-label="Ocultar el aviso hasta mañana">
                <app-icon name="x" [size]="16" />
              </button>
            }
          </div>
        </div>
      }
      @if (catalog.loaded()) {
        <router-outlet />
      } @else if (loadError()) {
        <div class="page">
          <div class="card">
            <div class="empty">
              <app-icon name="alert" [size]="36" [stroke]="1.5" />
              No se pudieron cargar los datos del negocio.
              <div><button type="button" class="btn btn-sm" (click)="load()"><app-icon name="refresh" [size]="16" /> Reintentar</button></div>
            </div>
          </div>
        </div>
      }
    </main>
    <app-tour />

    @if (passwordForm(); as f) {
      <app-modal [title]="auth.account()?.hasPassword ? 'Cambiar contraseña' : 'Crear contraseña'" [width]="440" (closed)="passwordForm.set(null)">
        <form id="pw-form" class="stack" (ngSubmit)="savePassword()">
          @if (auth.account()?.hasPassword) {
            <div class="field">
              <label for="pw-current">Contraseña actual</label>
              <input id="pw-current" name="current" class="input" type="password" [(ngModel)]="f.current" autocomplete="current-password" autofocus />
            </div>
          }
          <div class="field">
            <label for="pw-new">Contraseña nueva</label>
            <input id="pw-new" name="new" class="input" type="password" [(ngModel)]="f.next" autocomplete="new-password" />
            <span class="small muted">Al menos 8 caracteres, con mayúscula, minúscula, número y símbolo.</span>
          </div>
          <div class="field">
            <label for="pw-repeat">Repetila</label>
            <input id="pw-repeat" name="repeat" class="input" type="password" [(ngModel)]="f.repeat" autocomplete="new-password" />
          </div>
          <p class="small muted">Se cierra la sesión en tus otros dispositivos.</p>
        </form>
        <div modal-footer>
          <button type="button" class="btn" (click)="passwordForm.set(null)">Cancelar</button>
          <button type="submit" form="pw-form" class="btn btn-primary">Guardar</button>
        </div>
      </app-modal>
    }
  `,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly pwa = inject(PwaService);
  protected readonly catalog = inject(CatalogStore);
  protected readonly cash = inject(CashStore);
  private readonly cashApi = inject(CashApi);
  private readonly example = inject(ExampleCatalog);
  private readonly toast = inject(ToastService);

  protected readonly nav = computed(() => NAV.filter((n) => !n.admin || this.auth.isAdmin()));
  protected readonly initials = computed(() => {
    const u = this.auth.account();
    return u ? ((u.firstName[0] ?? '') + (u.lastName[0] ?? '')).toUpperCase() : '';
  });
  protected readonly menuOpen = signal(false);
  /** Celular: cuántas opciones quedan fijas en la barra de abajo; el resto va en "Más". */
  protected readonly mobileMain = 4;
  protected readonly moreOpen = signal(false);
  protected readonly extraNav = computed(() => this.nav().slice(this.mobileMain));
  /** La pantalla actual está dentro de "Más": se marca el botón. */
  protected readonly extraActive = computed(() => this.extraNav().some((i) => i.path === '/' + this.section()));

  /** Celular: el menú de abajo se desliza de costado. */
  private readonly navItems = viewChild<ElementRef<HTMLElement>>('navItems');

  /** Lleva a la vista la opción de la pantalla actual (si quedó escondida a un costado). */
  private revealActiveNav(): void {
    const el = this.navItems()?.nativeElement;
    const active = el?.querySelector<HTMLElement>('.item.active');
    if (!el || !active || el.scrollWidth <= el.clientWidth) return;
    const left = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  }
  protected readonly branchMenuOpen = signal(false);
  protected readonly loadError = signal(false);
  protected readonly passwordForm = signal<{ current: string; next: string; repeat: string } | null>(null);

  /**
   * Aviso de la suscripción, fijo arriba. Lo ven todos (un empleado puede ser el que le avise al dueño),
   * pero el botón para pagar solo el dueño.
   * - Prueba, 7 a 4 días: informativo, se puede ocultar hasta el otro día.
   * - Prueba, 3 días o menos: advertencia, sin ocultar.
   * - Vencida en gracia / vencida (solo lectura).
   */
  private readonly bannerHiddenOn = signal(this.hiddenBannerDate());
  /** Débito automático de Mercado Pago ya autorizado (viene en GET /subscription, no en la sesión). */
  private readonly autoDebitActive = signal(false);
  /** Hasta saber si tiene débito no se muestra el aviso de prueba (evita que aparezca y desaparezca). */
  private readonly autoDebitChecked = signal(false);
  private readonly accountApi = inject(AccountApi);
  protected readonly banner = computed<{ tone: 'info' | 'warn' | 'danger'; text: string; cta?: string; ctaUrl?: string; dismissible?: boolean } | null>(() => {
    const s = this.auth.subscription();
    if (!s) return null;
    const owner = this.auth.isOwner();
    const tellOwner = ' Avisale al dueño del negocio.';
    switch (s.effectiveStatus) {
      case 'EXPIRED':
        return owner
          ? { tone: 'danger', text: 'Tu suscripción venció: el sistema quedó en solo lectura. Pagá tu plan para volver a vender y cargar datos.', cta: 'Pagar ahora' }
          : { tone: 'danger', text: 'La suscripción venció: el sistema quedó en solo lectura, no se puede vender.' + tellOwner };
      case 'PAST_DUE':
        if (owner && this.autoDebitActive())
          return { tone: 'warn', text: 'La suscripción venció y Mercado Pago todavía no pudo cobrar. Revisá tu medio de pago en Mercado Pago.', cta: 'Ver plan', ctaUrl: '/plan' };
        return owner
          ? { tone: 'warn', text: 'Tu suscripción venció. Seguís usando todo por unos días; después queda en solo lectura.', cta: 'Pagar ahora' }
          : { tone: 'warn', text: 'La suscripción venció. En unos días el sistema queda en solo lectura.' + tellOwner };
      case 'TRIAL': {
        // Ya se adhirió al débito automático: el primer cobro es cuando termina la prueba, no hay nada que avisar.
        if (s.daysLeft > TRIAL_WARNING_DAYS || !this.autoDebitChecked() || this.autoDebitActive()) return null;
        const urgent = s.daysLeft <= TRIAL_URGENT_DAYS;
        if (!urgent && this.bannerHiddenOn() === todayKey()) return null;
        const when = trialEndText(s.trialEndsAt, s.daysLeft);
        return owner
          ? { tone: urgent ? 'warn' : 'info', text: `Tu prueba gratis termina ${when}. Elegí tu plan para seguir sin cortes.`, cta: 'Elegir plan', dismissible: !urgent }
          : { tone: urgent ? 'warn' : 'info', text: `La prueba gratis del sistema termina ${when}.` + tellOwner, dismissible: !urgent };
      }
      default:
        return null;
    }
  });

  protected hideBanner(): void {
    const id = this.auth.business()?.id;
    if (!id) return;
    const all = storage.get<Record<string, string>>(BANNER_HIDDEN_KEY) ?? {};
    storage.set(BANNER_HIDDEN_KEY, { ...all, [id]: todayKey() });
    this.bannerHiddenOn.set(todayKey());
  }

  private hiddenBannerDate(): string | null {
    const id = this.auth.business()?.id;
    return id ? (storage.get<Record<string, string>>(BANNER_HIDDEN_KEY)?.[id] ?? null) : null;
  }

  private autoDebitLoaded: Promise<void> = Promise.resolve();

  /**
   * ¿Ya tiene débito automático? Viene en la sesión (/auth/me). Con una sesión guardada de antes de
   * ese campo, y solo si hay algo que avisar, se consulta GET /subscription.
   */
  private async loadAutoDebit(): Promise<void> {
    const s = this.auth.subscription();
    if (s?.autoDebit !== undefined) {
      this.autoDebitActive.set(!!s.autoDebit?.active);
    } else if (s && s.effectiveStatus !== 'ACTIVE' && !(s.effectiveStatus === 'TRIAL' && s.daysLeft > TRIAL_WARNING_DAYS)) {
      const d = await firstValueFrom(this.accountApi.subscription()).catch(() => null);
      this.autoDebitActive.set(!!d?.autoDebit?.active);
    }
    this.autoDebitChecked.set(true);
  }

  /** Último día de prueba: al dueño se le avisa una vez con un modal (además del aviso de arriba). */
  private async checkTrialLastDay(): Promise<void> {
    await this.autoDebitLoaded;
    const s = this.auth.subscription();
    const id = this.auth.business()?.id;
    if (!s || !id || !this.auth.isOwner() || s.effectiveStatus !== 'TRIAL' || s.daysLeft > 1 || this.autoDebitActive()) return;
    const seen = storage.get<Record<string, string>>(LAST_DAY_KEY) ?? {};
    if (seen[id] === todayKey()) return;
    storage.set(LAST_DAY_KEY, { ...seen, [id]: todayKey() });
    const r = await this.dialog.open({
      tone: 'warning',
      title: `Tu prueba gratis termina ${trialEndText(s.trialEndsAt, s.daysLeft)}`,
      message: 'Después el sistema queda en solo lectura: vas a poder consultar todo, pero no vender ni cargar datos.\n\nElegí tu plan para seguir sin cortes. Tus productos, ventas y clientes quedan como están.',
      actions: [
        { label: 'Elegir plan', value: 'plan', kind: 'primary' },
        { label: 'Más tarde', value: 'later' },
      ],
    });
    if (r === 'plan') this.router.navigateByUrl('/plan/pagar');
  }

  protected readonly subscriptionNote = computed(() => {
    const s = this.auth.subscription();
    if (!s) return null;
    if (s.effectiveStatus === 'TRIAL') return `Prueba: ${s.daysLeft} día${s.daysLeft === 1 ? '' : 's'}`;
    if (s.effectiveStatus === 'EXPIRED') return 'Vencida';
    if (s.effectiveStatus === 'PAST_DUE') return 'Vencida (gracia)';
    return null;
  });

  private readonly router = inject(Router);
  private readonly tours = inject(TourService);
  /** Primer segmento de la URL: clave de la guía de la pantalla actual. */
  private readonly section = signal(this.sectionOf(this.router.url));
  protected readonly hasTour = computed(() => !!TOURS[this.section()]);

  constructor() {
    this.load();
    // Rol, plan, sucursales y débito automático al día (pudieron cambiar desde otro dispositivo).
    this.autoDebitLoaded = firstValueFrom(this.auth.reloadContext())
      .catch(() => null)
      .then(() => this.loadAutoDebit());
    const sub = this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.tours.end();
      this.menuOpen.set(false);
      this.branchMenuOpen.set(false);
      this.moreOpen.set(false);
      this.section.set(this.sectionOf(e.urlAfterRedirects));
      this.startTour(false);
      // Después de que routerLinkActive marque la opción.
      setTimeout(() => this.revealActiveNav());
    });
    afterNextRender(() => this.revealActiveNav());
    // Al volver a la pestaña: trae solo los productos que cambiaron (stock vendido por otras cajas, precios).
    const onVisible = () => document.visibilityState === 'visible' && this.catalog.syncIfStale();
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    });
    // Primera pantalla: espera a que el catálogo y la caja estén cargados.
    let checked = false;
    effect(() => {
      if (!this.catalog.loaded() || !this.cash.loaded() || checked) return;
      checked = true;
      untracked(() => this.checkStaleCash().then(() => this.checkTrialLastDay()).then(() => this.startTour(false)));
    });
  }

  protected load(): void {
    this.loadError.set(false);
    // GET /bootstrap: catálogo, configuración y caja en una sola consulta.
    this.catalog.load().subscribe({ error: () => this.loadError.set(true) });
  }

  /**
   * Al entrar (dueño o administrador): si quedaron cajas de otros usuarios abiertas desde un día
   * anterior, avisa para que las revise. Las del día son turnos en curso: no molesta.
   */
  private async checkStaleCash(): Promise<void> {
    if (!this.auth.isAdmin() || this.auth.isExpired()) return;
    const me = this.auth.user()?.id;
    const today = new Date().toDateString();
    const list = await firstValueFrom(this.cashApi.openSessions()).catch(() => []);
    const stale = list.filter((s) => s.openedBy !== me && new Date(s.openedAt).toDateString() !== today);
    if (!stale.length) return;
    const names = stale.map((s) => `• ${s.openedByName}, desde el ${new Date(s.openedAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} (${money(s.expectedCash)} esperado)`);
    const r = await this.dialog.open({
      tone: 'warning',
      title: stale.length === 1 ? 'Quedó una caja abierta' : `Quedaron ${stale.length} cajas abiertas`,
      message: `${names.join('\n')}\n\nSi esa persona se fue sin cerrar, cerrala vos contando el efectivo de su cajón.`,
      actions: [
        { label: 'Ver en Caja', value: 'go', kind: 'primary', icon: 'cash' },
        { label: 'Después', value: 'later' },
      ],
    });
    if (r === 'go') this.router.navigateByUrl('/caja');
  }

  /** La guía se muestra sola la primera vez en cada pantalla; con force (botón Ayuda), siempre. */
  protected startTour(force: boolean): void {
    const key = this.section();
    // Negocio recién creado (/vender?bienvenida=1): primero se ofrece el catálogo de ejemplo.
    if (!force && key === 'vender' && this.router.url.includes('bienvenida=1')) {
      if (!this.welcomeShown) {
        this.welcomeShown = true;
        void this.showWelcome();
      }
      return;
    }
    const steps = TOURS[key];
    if (!steps || (!force && (this.tours.seen(key) || this.tours.active() || this.dialog.isOpen()))) return;
    // Deja que la pantalla termine de dibujarse antes de buscar los elementos a señalar.
    // Pantallas que cargan datos de la API: espera a que aparezca su contenido (hasta 8 s).
    const ready = TOUR_READY[key];
    const started = Date.now();
    const attempt = () => {
      if (this.section() !== key || (!force && this.tours.active())) return;
      if (ready && !document.querySelector(ready) && Date.now() - started < 8000) {
        setTimeout(attempt, 250);
        return;
      }
      this.tours.start(key, steps, force);
    };
    setTimeout(attempt, 450);
  }

  private welcomeShown = false;

  /**
   * Negocio nuevo: ofrece cargar el catálogo de ejemplo de su rubro (GET/POST /products/examples),
   * todo como favoritos. En el rubro "Otro" se elige cuál. Solo se cierra con sus botones; después
   * sigue la guía de Vender.
   */
  private async showWelcome(): Promise<void> {
    const preview = await firstValueFrom(this.example.preview()).catch(() => null);
    let type: BusinessType | undefined;
    if (preview?.available) {
      const r = await this.dialog.open({
        tone: 'info',
        title: '¿Cargamos productos de ejemplo?',
        message:
          `Cargamos ${preview.count} productos de ${RUBRO[preview.businessType] ?? 'ejemplo'}` +
          (preview.description ? `: ${lowerFirst(preview.description)}` : '.') +
          (preview.categories.length ? `\n\nCategorías: ${preview.categories.join(', ')}.` : '') +
          '\n\nQuedan como favoritos para vender al toque. Los precios son sugeridos: revisalos y cambialos cuando quieras.',
        dismissible: false,
        actions: [
          { label: 'Importar el catálogo', value: 'import', kind: 'primary', icon: 'download' },
          { label: 'Después lo hago', value: 'later' },
        ],
      });
      if (r === 'import') type = preview.businessType;
    } else if (preview?.types.length) {
      // Rubro "Otro": que elija el catálogo que más se parece a su negocio.
      const r = await this.dialog.open({
        tone: 'info',
        title: '¿Cargamos productos de ejemplo?',
        message:
          'Elegí el catálogo que más se parece a tu negocio. Los productos quedan como favoritos y los precios son sugeridos.\n\n' +
          preview.types.map((t) => `• ${capitalize(RUBRO[t.type] ?? t.type)}: ${lowerFirst(t.description)}`).join('\n'),
        dismissible: false,
        actions: [
          ...preview.types.map((t) => ({ label: capitalize(RUBRO[t.type] ?? t.type), value: t.type })),
          { label: 'Después lo hago', value: 'later', kind: 'ghost' as const },
        ],
      });
      if (r && r !== 'later') type = r as BusinessType;
    }
    if (type) {
      const res = await firstValueFrom(this.example.import(preview?.available ? undefined : type)).catch((e) => {
        this.toast.error(e);
        return null;
      });
      if (res?.created) {
        this.toast.success(`¡Listo! Cargamos ${res.created} productos de ejemplo. Revisá los precios marcados como "de ejemplo" en Productos.`, 8000);
      } else if (res) {
        this.toast.info('Ya tenías esos productos: no se cargó nada nuevo.', 8000);
      }
    }
    // Sin el ?bienvenida=1: al navegar arranca la guía de Vender.
    await this.router.navigateByUrl('/vender', { replaceUrl: true });
  }

  private sectionOf(url: string): string {
    const [, first, second] = url.split(/[?#]/)[0].split('/');
    // /plan/pagar no es la pantalla Plan: no usa su guía.
    if (first === 'plan' && second) return `plan-${second}`;
    return first || 'vender';
  }

  private readonly dialog = inject(DialogService);
  private readonly cart = inject(Cart);

  private readonly branchSwitcher = inject(BranchSwitcher);

  private confirmLeaveCart(): Promise<boolean> {
    return this.branchSwitcher.confirmLeaveCart();
  }

  protected async changeBranch(id: string): Promise<void> {
    this.menuOpen.set(false);
    await this.branchSwitcher.go(id);
  }

  protected async changeBusiness(b: BusinessRef): Promise<void> {
    this.menuOpen.set(false);
    if (b.id === this.auth.business()?.id || !(await this.confirmLeaveCart())) return;
    this.auth.switchBusiness(b.id).subscribe({
      next: () => this.router.navigateByUrl('/vender').then(() => location.reload()),
      error: (e) => this.toast.error(e),
    });
  }

  protected openPassword(): void {
    this.menuOpen.set(false);
    this.passwordForm.set({ current: '', next: '', repeat: '' });
  }

  protected savePassword(): void {
    const f = this.passwordForm();
    if (!f) return;
    const hasPassword = !!this.auth.account()?.hasPassword;
    if (hasPassword && !f.current) return void flagInvalid('pw-current', 'Escribí tu contraseña actual.', this.toast);
    const problem = passwordProblem(f.next);
    if (problem) return void flagInvalid('pw-new', problem + '.', this.toast);
    if (f.next !== f.repeat) return void flagInvalid('pw-repeat', 'Las contraseñas no coinciden.', this.toast);
    this.auth.changePassword(hasPassword ? f.current : undefined, f.next).subscribe({
      next: () => {
        this.passwordForm.set(null);
        this.toast.success('Contraseña guardada. Se cerró la sesión en tus otros dispositivos.');
        this.auth.reloadContext().subscribe({ error: () => undefined });
      },
      error: (e) => this.toast.error(e),
    });
  }

  /**
   * Antes de salir: con su caja abierta pide cerrarla (el arqueo queda a su nombre). Solo el dueño
   * o un administrador pueden salir dejándola abierta.
   */
  protected async logout(): Promise<void> {
    this.menuOpen.set(false);
    // 1) Una venta cargada sin cobrar: se avisa primero (después puede ir a cerrar la caja).
    if (!this.cart.isEmpty()) {
      const ok = await this.dialog.confirm({
        title: 'Hay una venta sin cobrar',
        message: 'Cobrala antes de salir, o descartala: se quitan los productos cargados.',
        confirmText: 'Descartar venta',
        cancelText: 'Volver a cobrar',
        tone: 'danger',
      });
      if (!ok) {
        this.router.navigateByUrl('/vender');
        return;
      }
      this.cart.clear();
    }
    // 2) Su caja abierta: cerrarla (el arqueo queda a su nombre). Solo dueño o administrador pueden dejarla abierta.
    const c = this.cash.current();
    if (c && !this.auth.isExpired()) {
      const isAdmin = this.auth.isAdmin();
      const opened = new Date(c.session.openedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const actions: DialogAction[] = [{ label: 'Cerrar caja y salir', value: 'close', kind: 'primary', icon: 'lock' }];
      if (isAdmin) actions.push({ label: 'Salir y dejarla abierta', value: 'leave' });
      actions.push({ label: 'Seguir trabajando', value: 'stay', kind: 'ghost' });
      const r = await this.dialog.open({
        tone: 'warning',
        title: 'Tenés la caja abierta',
        message:
          `La abriste a las ${opened} y debería tener ${money(c.expectedCash)} en efectivo.\n\n` +
          'Antes de salir, cerrala: contás el efectivo y queda registrado tu turno.' +
          (isAdmin ? '' : '\n\nSolo el dueño o un administrador pueden salir dejándola abierta.'),
        actions,
      });
      if (r === 'close') {
        this.router.navigate(['/caja'], { queryParams: { cerrar: 1, salir: 1 } });
        return;
      }
      if (r !== 'leave') return;
    }
    // 3) Su caja abierta en otra sucursal: se cierra desde esa sucursal.
    const other = this.cash.openElsewhere();
    if (!c && other && !this.auth.isExpired()) {
      const isAdmin = this.auth.isAdmin();
      const actions: DialogAction[] = [{ label: `Ir a ${other.branchName} a cerrarla`, value: 'go', kind: 'primary', icon: 'lock' }];
      if (isAdmin) actions.push({ label: 'Salir y dejarla abierta', value: 'leave' });
      actions.push({ label: 'Seguir trabajando', value: 'stay', kind: 'ghost' });
      const r = await this.dialog.open({
        tone: 'warning',
        title: `Tu caja está abierta en ${other.branchName}`,
        message:
          'Antes de salir, cerrala: contás el efectivo y queda registrado tu turno.' +
          (isAdmin ? '' : '\n\nSolo el dueño o un administrador pueden salir dejándola abierta.'),
        actions,
      });
      if (r === 'go') {
        await this.branchSwitcher.go(other.branchId, '/caja?cerrar=1&salir=1');
        return;
      }
      if (r !== 'leave') return;
    }
    this.auth.logout();
  }
}
