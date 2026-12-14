import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { BusinessRef } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { Icon } from '../../shared/icon';
import { ToastService } from '../../shared/toast';
import { AuthLayout } from './auth-layout';

/** Elegir negocio (quien está en varios) o crear el primero (cuenta nueva). */
@Component({
  selector: 'app-businesses',
  imports: [RouterLink, AuthLayout, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .list { display: flex; flex-direction: column; gap: 8px; }
    .biz {
      display: flex; align-items: center; gap: 12px; padding: 12px 14px; text-align: left; width: 100%;
      border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); font: inherit; cursor: pointer;
    }
    .biz:hover:not(:disabled) { border-color: var(--primary); background: var(--primary-soft); }
    .biz.current { border-color: var(--primary); }
    .biz .avatar {
      width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
      background: var(--navy-800); color: var(--cyan); font-weight: 700;
    }
    .biz .txt { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .biz .name { font-weight: 650; }
  `,
  template: `
    <app-auth-layout [subtitle]="'Hola, ' + (auth.account()?.firstName ?? '') + '.'">
      @if (auth.businesses().length) {
        <h1>¿En qué negocio vas a trabajar?</h1>
        <div class="list">
          @for (b of auth.businesses(); track b.id) {
            <button type="button" class="biz" [class.current]="b.id === auth.business()?.id" (click)="choose(b)" [disabled]="busy()">
              <span class="avatar">{{ b.name.slice(0, 1).toUpperCase() }}</span>
              <span class="txt">
                <span class="name">{{ b.name }}</span>
                <span class="small muted">{{ b.role }} · {{ b.code }}</span>
              </span>
              <app-icon name="chevron" [size]="18" />
            </button>
          }
        </div>
        @if (!auth.account()?.isStaff) {
          <a routerLink="/negocios/nuevo" class="btn"><app-icon name="plus" [size]="18" /> Crear otro negocio</a>
        }
      } @else if (auth.account()?.isStaff) {
        <h1>No tenés acceso a ningún negocio</h1>
        <p class="muted">Tu usuario fue desactivado. Hablá con el dueño del negocio.</p>
      } @else {
        <h1>Creá tu negocio</h1>
        <p class="muted">Cargá el nombre y el código con el que van a entrar tus empleados. Tenés 14 días gratis con todas las funciones.</p>
        <a routerLink="/negocios/nuevo" class="btn btn-primary btn-lg"><app-icon name="plus" [size]="18" /> Crear mi negocio</a>
        <p class="hint">¿Trabajás en un negocio? No hace falta crear uno: pedile al dueño tu usuario (<strong>usuario&#64;negocio</strong>) y entrá con él.</p>
      }
      <p auth-foot class="auth-foot"><a href="" (click)="$event.preventDefault(); auth.logout()">Salir</a></p>
    </app-auth-layout>
  `,
})
export class Businesses {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly busy = signal(false);

  protected choose(b: BusinessRef): void {
    this.busy.set(true);
    this.auth.switchBusiness(b.id).subscribe({
      // Recarga para arrancar con los datos del negocio elegido (catálogo, caja, guías).
      next: () => this.router.navigateByUrl('/vender').then(() => location.reload()),
      error: (e) => {
        this.busy.set(false);
        this.toast.error(e);
      },
    });
  }
}
