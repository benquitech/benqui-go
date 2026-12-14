import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { AuthService } from '../core/auth.service';
import { ToastService } from './toast';

/**
 * Marca un botón que guarda o cambia datos. Con la suscripción vencida el sistema queda en solo
 * lectura (el backend rechaza todo lo que no sea consultar): el botón se ve deshabilitado y al
 * tocarlo avisa por qué, en vez de abrir un formulario que después no se va a poder guardar.
 *
 * No usa `disabled` para no pisar los `[disabled]` que ya tienen los botones: corta el click
 * antes que nadie (también el click que el navegador simula al apretar Enter en un formulario).
 */
@Directive({
  selector: '[appWrite]',
  host: {
    '[class.ro-locked]': 'auth.isExpired()',
    '[attr.aria-disabled]': 'auth.isExpired() || null',
  },
})
export class WriteGuard {
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const stop = (e: Event): void => {
      if (!this.auth.isExpired()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.toast.warning(
        this.auth.isOwner()
          ? 'Tu suscripción venció: el sistema quedó en solo lectura. Pagá el plan para volver a cargar datos.'
          : 'La suscripción del negocio venció: el sistema quedó en solo lectura. Avisale al dueño del negocio.',
      );
    };
    this.el.addEventListener('click', stop, true);
    inject(DestroyRef).onDestroy(() => this.el.removeEventListener('click', stop, true));
  }
}
