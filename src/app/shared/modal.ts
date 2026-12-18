import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, output } from '@angular/core';
import { Icon } from './icon';

/**
 * Ventana modal simple. Esc o clic afuera cierran (emite `closed`).
 * Al abrir enfoca el primer campo marcado con `autofocus`, o el primer input.
 */
@Component({
  selector: 'app-modal',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape($event)' },
  styles: `
    :host { display: contents; }
    .backdrop {
      position: fixed; inset: 0; z-index: 50; background: rgba(8, 13, 20, 0.55);
      display: grid; place-items: center; padding: 16px; animation: fade 0.15s ease-out;
      /* Columna limitada al ancho de la pantalla: un contenido ancho no estira la ventana hacia afuera. */
      grid-template-columns: minmax(0, 1fr);
    }
    .dialog {
      background: var(--surface); border-radius: 20px; box-shadow: var(--shadow-lg);
      width: 100%; min-width: 0; max-height: calc(100dvh - 32px); display: flex; flex-direction: column;
      animation: pop 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.2);
    }
    header { display: flex; align-items: center; gap: 12px; padding: 18px 22px 14px; border-bottom: 1px solid var(--line); }
    header h2 { margin-right: auto; font-size: 1.25rem; font-weight: 800; letter-spacing: -0.02em; }
    .body { padding: 20px 22px; overflow-y: auto; }
    :host ::ng-deep [modal-footer] {
      display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 14px 22px 18px;
      border-top: 1px solid var(--line); background: var(--surface);
      border-radius: 0 0 20px 20px;
    }
    /* fit=false: la ventana toma el ancho de su contenido (como antes del límite). */
    .backdrop.free { grid-template-columns: none; }
    .backdrop.free .dialog { min-width: auto; }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
  `,
  template: `
    <div class="backdrop" [class.free]="!fit()" (mousedown)="onBackdrop($event)">
      <div class="dialog" role="dialog" aria-modal="true" [attr.aria-label]="title()" [style.max-width.px]="width()">
        <header>
          <h2>{{ title() }}</h2>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="closed.emit()" aria-label="Cerrar"><app-icon name="x" /></button>
        </header>
        <div class="body"><ng-content /></div>
        <ng-content select="[modal-footer]" />
      </div>
    </div>
  `,
})
export class Modal {
  private readonly el = inject(ElementRef<HTMLElement>);
  readonly title = input.required<string>();
  readonly width = input(480);
  /** false: en pantallas táctiles no enfoca el primer campo (no abre el teclado del celular solo). */
  readonly focusOnTouch = input(true);
  /** true: nunca más ancha que la pantalla. false: se ajusta al contenido (ej.: "¡Venta registrada!"). */
  readonly fit = input(true);
  readonly closed = output<void>();

  constructor() {
    afterNextRender(() => {
      if (!this.focusOnTouch() && window.matchMedia('(pointer: coarse)').matches) return;
      const root = this.el.nativeElement as HTMLElement;
      const target = root.querySelector<HTMLElement>('[autofocus]') ?? root.querySelector<HTMLElement>('.body input, .body select, .body textarea');
      target?.focus();
      if (target instanceof HTMLInputElement) target.select();
    });
  }

  /**
   * Clic en el fondo oscuro (no dentro de la ventana): cierra. Es un método que no devuelve nada a
   * propósito: si el manejador devolviera `false` (por ej. `a && b`), Angular cancelaría el mousedown
   * y los campos de la ventana no podrían recibir el foco ni abrirse los combos.
   */
  protected onBackdrop(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.closed.emit();
  }

  protected onEscape(e: Event): void {
    // Solo cierra el modal de más arriba.
    // Ni con un diálogo o una foto ampliada encima: Esc cierra eso primero.
    if (document.querySelector('app-dialog-host .dlg-backdrop, .lightbox')) return;
    const all = document.querySelectorAll('app-modal');
    if (all[all.length - 1] === this.el.nativeElement) {
      e.stopPropagation();
      this.closed.emit();
    }
  }
}
