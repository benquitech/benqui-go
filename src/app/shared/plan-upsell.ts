import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FEATURE_LABELS, PlanFeature } from '../core/account-models';
import { AuthService } from '../core/auth.service';
import { Icon } from './icon';

/** Qué plan incluye cada función (para el aviso). Los planes se editan en la API; esto es solo el texto. */
const FEATURE_PLAN: Record<PlanFeature, string> = { sepa: 'Estándar', arca: 'Premium' };
const FEATURE_PITCH: Record<PlanFeature, string> = {
  sepa: 'Compará tus precios con los de los supermercados de tu provincia, actualizalos en un clic y cargá productos nuevos con nombre, categoría y precio sugeridos al escanear.',
  arca: 'Emití factura electrónica de ARCA desde la pantalla de venta.',
};

/** Aviso de una función que no está en el plan del negocio (o que se apagó porque venció). */
@Component({
  selector: 'app-plan-upsell',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .upsell { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; padding: 40px 24px; }
    .lock {
      width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center;
      background: var(--primary-soft, rgba(0, 150, 200, 0.12)); color: var(--primary);
    }
    h2 { font-size: 1.25rem; }
    p { max-width: 520px; line-height: 1.55; }
  `,
  template: `
    <div class="card upsell">
      <span class="lock"><app-icon name="lock" [size]="26" /></span>
      @if (auth.isExpired()) {
        <h2>La suscripción venció</h2>
        <p class="muted">{{ label() }} vuelve a funcionar cuando renueves el plan.</p>
      } @else {
        <h2>{{ label() }}</h2>
        <p class="muted">{{ pitch() }}</p>
        <p><strong>Disponible desde el plan {{ plan() }}.</strong> Tu plan actual: {{ auth.subscription()?.plan?.name ?? '—' }}.</p>
      }
      @if (auth.isAdmin()) {
        <a routerLink="/plan" class="btn btn-primary"><app-icon name="star" [size]="18" /> Ver planes</a>
      } @else {
        <p class="small muted">Pedile al dueño del negocio que cambie de plan.</p>
      }
    </div>
  `,
})
export class PlanUpsell {
  protected readonly auth = inject(AuthService);
  readonly feature = input.required<PlanFeature>();
  protected readonly label = computed(() => FEATURE_LABELS[this.feature()]);
  protected readonly plan = computed(() => FEATURE_PLAN[this.feature()]);
  protected readonly pitch = computed(() => FEATURE_PITCH[this.feature()]);
}
