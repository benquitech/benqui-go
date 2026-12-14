import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { apiErrorMessage } from '../../core/api-error';
import { AuthLayout } from './auth-layout';

/** Link del mail de verificación (/verificar-email?token=): confirma el correo y abre la sesión. */
@Component({
  selector: 'app-verify-email',
  imports: [RouterLink, AuthLayout],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout>
      @if (error(); as msg) {
        <h1>No pudimos confirmar tu correo</h1>
        <div class="notice danger">{{ msg }}</div>
        <p class="hint">Si el link venció, ingresá con tu email y contraseña: te ofrecemos mandarlo de nuevo.</p>
        <a routerLink="/login" class="btn btn-primary">Ir a ingresar</a>
      } @else {
        <h1>Confirmando tu correo…</h1>
        <p class="muted">Un momento.</p>
      }
    </app-auth-layout>
  `,
})
export class VerifyEmail implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly token = inject(ActivatedRoute).snapshot.queryParamMap.get('token');
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    if (!this.token) {
      this.error.set('El link está incompleto.');
      return;
    }
    this.auth.verifyEmail(this.token).subscribe({
      // Cuenta nueva: no tiene negocios, va a crear el primero.
      next: () => this.router.navigateByUrl(this.auth.homeUrl()),
      error: (e) => this.error.set(apiErrorMessage(e)),
    });
  }
}
