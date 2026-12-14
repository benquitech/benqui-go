import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthSession } from '../../core/account-models';
import { apiErrorCode } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { GoogleButton, googleEnabled } from '../../shared/google-button';
import { Icon } from '../../shared/icon';
import { PasswordToggle } from '../../shared/password-toggle';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/** Ingreso: email (dueños y encargados) o usuario@negocio (empleados sin email), o Google. */
@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, AuthLayout, GoogleButton, Icon, PasswordToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout subtitle="Vendé rápido. Controlá tu caja, tu stock y el fiado.">
      <h1>Ingresar</h1>

      @if (unverified(); as email) {
        <div class="notice warn">
          Confirmá tu correo con el link que te mandamos a <strong>{{ email }}</strong>.
          <div style="margin-top: 8px">
            <button type="button" class="btn btn-sm" (click)="resend(email)" [disabled]="resent()">
              <app-icon name="refresh" [size]="16" /> {{ resent() ? 'Mail reenviado' : 'Reenviar el mail' }}
            </button>
          </div>
        </div>
      }

      @if (google) {
        <app-google-button [oneTap]="true" (credential)="withGoogle($event)" (failed)="toast.error($event)" />
        <div class="divider">o con tu email o usuario</div>
      }

      <form class="auth-form" (ngSubmit)="submit()">
        <div class="field">
          <label for="login">Email o usuario</label>
          <input id="login" class="input input-lg" name="login" [(ngModel)]="login" autocomplete="username" autocapitalize="none" spellcheck="false" [attr.autofocus]="google ? null : ''" />
          <span class="hint">Si sos empleado sin email: <strong>usuario&#64;negocio</strong> (por ejemplo, ccolque&#64;kioscoana).</span>
        </div>
        <div class="field">
          <label for="pass">Contraseña</label>
          <input id="pass" class="input input-lg" type="password" name="pass" [(ngModel)]="password" autocomplete="current-password" />
        </div>
        <button class="btn btn-primary btn-lg" type="submit" [disabled]="busy()"><app-icon name="lock" [size]="18" /> Ingresar</button>
        <a routerLink="/olvide-clave" [queryParams]="emailParam()" class="small" style="text-align: center">Olvidé mi contraseña</a>
      </form>

      <p auth-foot class="auth-foot">¿Tu negocio todavía no usa Benqui Go? <a routerLink="/registro" queryParamsHandling="preserve">Creá tu cuenta gratis</a></p>
    </app-auth-layout>
  `,
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly toast = inject(ToastService);
  protected readonly google = googleEnabled();
  protected readonly busy = signal(false);
  protected readonly unverified = signal<string | null>(null);
  protected readonly resent = signal(false);
  protected login = this.route.snapshot.queryParamMap.get('email') ?? '';
  protected password = '';

  /** Si escribió un email, lo pasa a "Olvidé mi contraseña". */
  protected emailParam(): Record<string, string> {
    const v = this.login.trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? { email: v } : {};
  }

  protected submit(): void {
    if (!this.login.trim()) return void flagInvalid('login', 'Escribí tu email o usuario.', this.toast);
    if (!this.login.includes('@')) {
      return void flagInvalid('login', 'Los empleados entran con usuario@negocio (por ejemplo, ccolque@kioscoana).', this.toast);
    }
    if (!this.password) return void flagInvalid('pass', 'Escribí tu contraseña.', this.toast);
    this.run(this.auth.login(this.login, this.password));
  }

  protected withGoogle(idToken: string): void {
    this.run(this.auth.google(idToken));
  }

  protected resend(email: string): void {
    this.auth.resendVerification(email).subscribe({
      next: () => {
        this.resent.set(true);
        this.toast.success('Te mandamos el mail de nuevo. Revisá también la carpeta de spam.');
      },
      error: (e) => this.toast.error(e),
    });
  }

  private run(req: Observable<AuthSession>): void {
    this.busy.set(true);
    this.unverified.set(null);
    req.subscribe({
      next: () => this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('volver') ?? this.auth.homeUrl()),
      error: (e) => {
        this.busy.set(false);
        if (apiErrorCode(e) === 'EMAIL_NOT_VERIFIED') {
          this.resent.set(false);
          this.unverified.set(this.login.trim());
          return;
        }
        this.toast.error(e);
      },
    });
  }
}
