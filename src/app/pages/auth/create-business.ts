import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AccountApi } from '../../core/account-api';
import { BUSINESS_CODE_RE, CodeAvailability, PROVINCES, slugifyCode } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { BUSINESS_TYPES, BusinessType } from '../../core/models';
import { environment } from '../../../environments/environment';
import { Icon } from '../../shared/icon';
import { CategoryIcon } from '../../shared/category-icon';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/** Alta del negocio: nombre, código (para usuario@codigo), tipo (categorías iniciales) y provincia. */
@Component({
  selector: 'app-create-business',
  imports: [FormsModule, RouterLink, AuthLayout, Icon, CategoryIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .types { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; }
    .type {
      display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 6px;
      border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--text); font: inherit; font-weight: 600; cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    .type:hover { border-color: var(--line-strong); }
    .t-icon { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--bg); color: var(--text-2); }
    .type.active { border-color: var(--cyan); background: #ecfeff; box-shadow: inset 0 0 0 1px var(--cyan); }
    .type.active .t-icon { background: var(--cyan); color: var(--navy-950); }
    .code { display: flex; align-items: stretch; }
    .code input { border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .code .suffix {
      display: flex; align-items: center; padding: 0 10px; border: 1px solid var(--line-strong); border-left: 0;
      border-radius: 0 var(--radius) var(--radius) 0; background: var(--surface-2); color: var(--muted); white-space: nowrap;
    }
    .status { font-size: 0.85rem; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .ok { color: var(--success); }
    .bad { color: var(--danger); }
    .sugg { cursor: pointer; }
  `,
  template: `
    <app-auth-layout [width]="520" subtitle="14 días gratis con todas las funciones. Sin tarjeta.">
      <h1>Tu negocio</h1>
      <form class="auth-form" (ngSubmit)="submit()">
        <div class="field">
          <label for="b-name">Nombre del negocio</label>
          <input id="b-name" class="input input-lg" name="name" [(ngModel)]="name" (ngModelChange)="onName($event)" placeholder="Kiosco Ana" autofocus />
        </div>

        <div class="field">
          <label for="b-code">Código del negocio</label>
          <div class="code">
            <input id="b-code" class="input" name="code" [ngModel]="code()" (ngModelChange)="onCode($event)" autocapitalize="none" spellcheck="false" maxlength="30" placeholder="kioscoana" />
          </div>
          <span class="hint">Tus empleados entran con <strong>usuario&#64;{{ code() || 'codigo' }}</strong>. Minúsculas, números y guiones; sin puntos ni espacios.</span>
          @if (availability(); as a) {
            <span class="status">
              @if (a.code !== code()) {
                <span class="muted">Revisando…</span>
              } @else if (a.available) {
                <span class="ok"><app-icon name="check" [size]="14" /> Disponible</span>
              } @else {
                <span class="bad">{{ a.reason ?? 'No está disponible' }}.</span>
                @for (s of a.suggestions; track s) {
                  <button type="button" class="chip sugg" (click)="onCode(s)">{{ s }}</button>
                }
              }
            </span>
          }
        </div>

        <div class="field">
          <span class="label">¿Qué tipo de negocio es?</span>
          <div class="types">
            @for (t of types; track t.value) {
              <button type="button" class="type" [class.active]="type() === t.value" (click)="type.set(t.value)">
                <span class="t-icon" aria-hidden="true"><app-cat-icon [icon]="t.icon" [size]="24" /></span>{{ t.label }}
              </button>
            }
          </div>
          <span class="hint">Arrancás con las categorías típicas de ese rubro. Después las cambiás como quieras.</span>
        </div>

        <div class="field">
          <label for="b-prov">Provincia</label>
          <select id="b-prov" class="input" name="province" [(ngModel)]="province">
            @for (p of provinces; track p.code) {
              <option [value]="p.code">{{ p.name }}</option>
            }
          </select>
          <span class="hint">Se usa para los precios de referencia de los supermercados de tu zona.</span>
        </div>

        <button class="btn btn-primary btn-lg" type="submit" [disabled]="busy()"><app-icon name="check" [size]="18" /> Crear negocio</button>
      </form>
      <p auth-foot class="auth-foot"><a routerLink="/negocios">Volver</a></p>
    </app-auth-layout>
  `,
})
export class CreateBusiness {
  private readonly auth = inject(AuthService);
  private readonly api = inject(AccountApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly types = BUSINESS_TYPES;
  protected readonly provinces = PROVINCES;
  protected readonly busy = signal(false);

  protected name = '';
  protected readonly code = signal('');
  protected readonly type = signal<BusinessType>('KIOSK');
  protected province = environment.defaultProvince || 'AR-A';
  protected readonly availability = signal<CodeAvailability | null>(null);
  /** Mientras el usuario no toque el código, se arma solo con el nombre. */
  private codeTouched = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected onName(v: string): void {
    if (!this.codeTouched) this.setCode(slugifyCode(v));
  }

  protected onCode(v: string): void {
    this.codeTouched = true;
    this.setCode(v.toLowerCase().replace(/[^a-z0-9-]/g, ''));
  }

  private setCode(v: string): void {
    this.code.set(v);
    clearTimeout(this.timer);
    if (!v) {
      this.availability.set(null);
      return;
    }
    if (!BUSINESS_CODE_RE.test(v)) {
      this.availability.set({ code: v, available: false, reason: 'De 3 a 30 caracteres, sin guion al principio ni al final', suggestions: [] });
      return;
    }
    this.timer = setTimeout(() => {
      this.api.codeAvailability(v).subscribe({
        next: (a) => {
          if (a.code === this.code()) this.availability.set(a);
        },
        error: () => this.availability.set(null),
      });
    }, 350);
  }

  protected submit(): void {
    if (!this.name.trim()) return void flagInvalid('b-name', 'Escribí el nombre del negocio.', this.toast);
    const code = this.code();
    if (!BUSINESS_CODE_RE.test(code)) return void flagInvalid('b-code', 'Elegí un código de 3 a 30 letras, números o guiones.', this.toast);
    const a = this.availability();
    if (a && a.code === code && !a.available) return void flagInvalid('b-code', a.reason ?? 'Ese código no está disponible.', this.toast);

    this.busy.set(true);
    this.auth.createBusiness({ name: this.name.trim(), code, businessType: this.type(), province: this.province }).subscribe({
      next: (s) => {
        this.toast.success(`¡${s.business?.name ?? 'Tu negocio'} está listo! Tenés 14 días de prueba.`);
        // A Vender, que ofrece cargar el catálogo de ejemplo antes de la guía.
        this.router.navigateByUrl('/vender?bienvenida=1').then(() => location.reload());
      },
      error: (e) => {
        this.busy.set(false);
        const sugg: string[] | undefined = e?.error?.suggestions;
        if (sugg?.length) this.availability.set({ code, available: false, reason: 'Ese código ya lo usa otro negocio', suggestions: sugg });
        this.toast.error(e);
      },
    });
  }
}
