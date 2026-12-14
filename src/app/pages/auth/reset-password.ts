import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { passwordProblem } from '../../core/account-models';
import { PasswordToggle } from '../../shared/password-toggle';
import { apiErrorCode } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/** Link del mail de recuperación (/restablecer-clave?token=): elige la contraseña nueva. */
@Component({
  selector: 'app-reset-password',
  imports: [FormsModule, RouterLink, AuthLayout, PasswordToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout>
      <h1>Elegí una contraseña nueva</h1>
      @if (!token || invalid()) {
        <div class="notice danger">El link no es válido, ya se usó o venció. Pedí uno nuevo.</div>
        <a routerLink="/olvide-clave" class="btn btn-primary">Pedir otro link</a>
      } @else {
        <form class="auth-form" (ngSubmit)="submit()">
          <div class="field">
            <label for="n-pass">Contraseña nueva</label>
            <input id="n-pass" class="input input-lg" type="password" name="pass" [(ngModel)]="password" autocomplete="new-password" autofocus />
            <span class="hint">Al menos 8 caracteres, con mayúscula, minúscula, número y un símbolo.</span>
          </div>
          <div class="field">
            <label for="n-pass2">Repetila</label>
            <input id="n-pass2" class="input input-lg" type="password" name="pass2" [(ngModel)]="repeat" autocomplete="new-password" />
          </div>
          <button class="btn btn-primary btn-lg" type="submit" [disabled]="busy()">Guardar contraseña</button>
          <p class="hint">Por seguridad se cierra la sesión en todos tus dispositivos.</p>
        </form>
      }
    </app-auth-layout>
  `,
})
export class ResetPassword {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly token = inject(ActivatedRoute).snapshot.queryParamMap.get('token');
  protected readonly busy = signal(false);
  protected readonly invalid = signal(false);
  protected password = '';
  protected repeat = '';

  protected submit(): void {
    const problem = passwordProblem(this.password);
    if (problem) return void flagInvalid('n-pass', problem + '.', this.toast);
    if (this.password !== this.repeat) return void flagInvalid('n-pass2', 'Las contraseñas no coinciden.', this.toast);
    this.busy.set(true);
    this.auth.resetPassword(this.token!, this.password).subscribe({
      next: () => {
        // Cerró todas las sesiones, también la de este navegador si había una.
        this.auth.clear(false);
        this.toast.success('Listo: ya podés entrar con tu contraseña nueva.');
        this.router.navigateByUrl('/login');
      },
      error: (e) => {
        this.busy.set(false);
        if (apiErrorCode(e) === 'INVALID_LINK') this.invalid.set(true);
        else this.toast.error(e);
      },
    });
  }
}
