import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/** "Olvidé mi contraseña": manda el link por mail. Los empleados sin email se la piden al dueño. */
@Component({
  selector: 'app-forgot-password',
  imports: [FormsModule, RouterLink, AuthLayout],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout>
      <h1>Recuperar la contraseña</h1>
      @if (sent()) {
        <p>Si <strong>{{ email.trim() }}</strong> tiene una cuenta, te llega un mail con un link para elegir una contraseña nueva. Vence en 60 minutos.</p>
        <p class="hint">¿No llegó? Fijate en la carpeta de spam.</p>
        <a routerLink="/login" class="btn btn-primary">Volver a ingresar</a>
      } @else {
        <form class="auth-form" (ngSubmit)="submit()">
          <div class="field">
            <label for="f-email">Tu email</label>
            <input id="f-email" class="input input-lg" type="email" name="email" [(ngModel)]="email" autocomplete="email" autofocus />
          </div>
          <button class="btn btn-primary btn-lg" type="submit" [disabled]="busy()">Mandarme el link</button>
        </form>
        <div class="notice">
          <strong>¿Entrás con usuario&#64;negocio?</strong> Pedile al dueño o al encargado del negocio que te ponga una contraseña nueva desde
          <em>Equipo</em>.
        </div>
      }
      <p auth-foot class="auth-foot"><a routerLink="/login">Volver a ingresar</a></p>
    </app-auth-layout>
  `,
})
export class ForgotPassword {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected email = inject(ActivatedRoute).snapshot.queryParamMap.get('email') ?? '';

  protected submit(): void {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) return void flagInvalid('f-email', 'Escribí tu email.', this.toast);
    this.busy.set(true);
    this.auth.forgotPassword(this.email.trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.sent.set(true);
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }
}
