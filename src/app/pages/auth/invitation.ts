import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AccountApi } from '../../core/account-api';
import { InvitationPreview } from '../../core/account-models';
import { apiErrorMessage } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { Icon } from '../../shared/icon';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/**
 * Link del mail de invitación (/invitacion?token=).
 * - Con sesión: acepta y entra al negocio.
 * - Sin sesión y con cuenta: ingresa y vuelve acá a aceptar.
 * - Sin cuenta: se registra con el token (el correo queda verificado y entra directo).
 */
@Component({
  selector: 'app-invitation',
  imports: [RouterLink, AuthLayout, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-layout>
      @if (error(); as msg) {
        <h1>Invitación no disponible</h1>
        <div class="notice danger">{{ msg }}</div>
        <p class="hint">Pedile a quien te invitó que te mande una nueva.</p>
        <a routerLink="/login" class="btn">Ir a ingresar</a>
      } @else if (preview(); as p) {
        <h1>Te invitaron a {{ p.business.name }}</h1>
        <p>Vas a entrar como <strong>{{ p.role }}</strong> con el correo <strong>{{ p.email }}</strong>.</p>
        @if (auth.session(); as s) {
          @if (s.user.email && s.user.email !== p.email) {
            <div class="notice warn">
              Estás con la cuenta <strong>{{ s.user.email }}</strong>. La invitación es para <strong>{{ p.email }}</strong>: salí y entrá con ese correo.
            </div>
            <button type="button" class="btn" (click)="switchAccount(p)"><app-icon name="logout" [size]="18" /> Salir y cambiar de cuenta</button>
          } @else {
            <button type="button" class="btn btn-primary btn-lg" (click)="accept()" [disabled]="busy()"><app-icon name="check" [size]="18" /> Aceptar y entrar</button>
          }
        } @else if (p.hasAccount) {
          <a class="btn btn-primary btn-lg" routerLink="/login" [queryParams]="{ email: p.email, volver: backUrl }">Ingresar para aceptar</a>
        } @else {
          <a class="btn btn-primary btn-lg" routerLink="/registro" [queryParams]="{ invitacion: token, email: p.email }">Crear mi cuenta</a>
          <p class="hint">Es gratis: solo te pedimos tu nombre y una contraseña.</p>
        }
      } @else {
        <h1>Buscando la invitación…</h1>
      }
    </app-auth-layout>
  `,
})
export class InvitationPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(AccountApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly token = inject(ActivatedRoute).snapshot.queryParamMap.get('token') ?? '';
  protected readonly backUrl = `/invitacion?token=${encodeURIComponent(this.token)}`;
  protected readonly preview = signal<InvitationPreview | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  ngOnInit(): void {
    if (!this.token) {
      this.error.set('El link está incompleto.');
      return;
    }
    this.api.invitationPreview(this.token).subscribe({
      next: (p) => this.preview.set(p),
      error: (e) => this.error.set(apiErrorMessage(e)),
    });
  }

  protected accept(): void {
    this.busy.set(true);
    this.auth.acceptInvitation(this.token).subscribe({
      next: (s) => {
        this.toast.success(`¡Bienvenido a ${s.business?.name ?? 'tu nuevo negocio'}!`);
        this.router.navigateByUrl(this.auth.homeUrl());
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }

  protected switchAccount(p: InvitationPreview): void {
    this.auth.logout();
    this.router.navigate(['/login'], { queryParams: { email: p.email, volver: this.backUrl } });
  }
}
