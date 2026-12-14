import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { passwordProblem } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { GoogleButton, googleEnabled } from '../../shared/google-button';
import { Icon } from '../../shared/icon';
import { PasswordToggle } from '../../shared/password-toggle';
import { flagInvalid } from '../../shared/invalid';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/**
 * Crear cuenta (dueño o encargado, con email). Manda el mail de verificación; con una invitación
 * (?invitacion=token) el correo queda verificado y entra directo al negocio que lo invitó.
 */
@Component({
  selector: 'app-register',
  imports: [FormsModule, RouterLink, AuthLayout, GoogleButton, Icon, PasswordToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout subtitle="Probalo gratis 14 días, con todas las funciones.">
      @if (sentTo(); as email) {
        <h1>Revisá tu correo</h1>
        <p>Te mandamos un link a <strong>{{ email }}</strong> para confirmar tu cuenta. Vence en 24 horas.</p>
        <p class="hint">¿No llegó? Fijate en la carpeta de spam o pedilo de nuevo.</p>
        <button type="button" class="btn" (click)="resend(email)" [disabled]="busy()"><app-icon name="refresh" [size]="18" /> Reenviar el mail</button>
        <a routerLink="/login" class="btn btn-ghost">Volver a ingresar</a>
      } @else {
        <h1>{{ invitation ? 'Creá tu cuenta para sumarte' : 'Creá tu cuenta' }}</h1>
        @if (google && !invitation) {
          <app-google-button text="signup_with" (credential)="withGoogle($event)" (failed)="toast.error($event)" />
          <div class="divider">o con tu email</div>
        }
        <form class="auth-form" (ngSubmit)="submit()">
          <div class="grid-2">
            <div class="field">
              <label for="r-first">Nombre</label>
              <input id="r-first" class="input" name="first" [(ngModel)]="firstName" autocomplete="given-name" autofocus />
            </div>
            <div class="field">
              <label for="r-last">Apellido</label>
              <input id="r-last" class="input" name="last" [(ngModel)]="lastName" autocomplete="family-name" />
            </div>
          </div>
          <div class="field">
            <label for="r-email">Email</label>
            <input id="r-email" class="input" type="email" name="email" [(ngModel)]="email" autocomplete="email" [readonly]="!!invitation && !!presetEmail" />
          </div>
          <div class="field">
            <label for="r-pass">Contraseña</label>
            <input id="r-pass" class="input" type="password" name="pass" [(ngModel)]="password" autocomplete="new-password" />
            <span class="hint">Al menos 8 caracteres, con mayúscula, minúscula, número y un símbolo (! &#64; # $ %).</span>
          </div>
          <button class="btn btn-primary btn-lg" type="submit" [disabled]="busy()">Crear cuenta</button>
        </form>
      }
      <p auth-foot class="auth-foot">¿Ya tenés cuenta? <a routerLink="/login" queryParamsHandling="preserve">Ingresá</a></p>
    </app-auth-layout>
  `,
})
export class Register {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly toast = inject(ToastService);
  protected readonly google = googleEnabled();
  protected readonly busy = signal(false);
  protected readonly sentTo = signal<string | null>(null);

  protected readonly invitation = this.route.snapshot.queryParamMap.get('invitacion');
  protected readonly presetEmail = this.route.snapshot.queryParamMap.get('email') ?? '';
  protected firstName = '';
  protected lastName = '';
  protected email = this.presetEmail;
  protected password = '';

  protected submit(): void {
    if (!this.firstName.trim()) return void flagInvalid('r-first', 'Escribí tu nombre.', this.toast);
    if (!this.lastName.trim()) return void flagInvalid('r-last', 'Escribí tu apellido.', this.toast);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) return void flagInvalid('r-email', 'Escribí un email válido.', this.toast);
    const problem = passwordProblem(this.password);
    if (problem) return void flagInvalid('r-pass', problem + '.', this.toast);

    this.busy.set(true);
    this.auth
      .register({
        email: this.email.trim(),
        password: this.password,
        firstName: this.firstName.trim(),
        lastName: this.lastName.trim(),
        invitationToken: this.invitation ?? undefined,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if ('accessToken' in r) {
            this.toast.success(r.business ? `¡Bienvenido a ${r.business.name}!` : '¡Listo!');
            this.router.navigateByUrl(this.auth.homeUrl());
          } else {
            this.sentTo.set(r.email);
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.toast.error(e);
        },
      });
  }

  protected withGoogle(idToken: string): void {
    this.busy.set(true);
    this.auth.google(idToken).subscribe({
      next: () => this.router.navigateByUrl(this.auth.homeUrl()),
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  protected resend(email: string): void {
    this.busy.set(true);
    this.auth.resendVerification(email).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success('Te mandamos el mail de nuevo.');
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }
}
