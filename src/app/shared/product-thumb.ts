import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';
import { Category, Product } from '../core/models';

/**
 * Foto del producto entera (sin recortar el envase) sobre fondo blanco. Sin foto, un recuadro gris
 * neutro que dice "Sin foto" (o un ícono si es chico).
 */
@Component({
  selector: 'app-product-thumb',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[class.empty]': '!product().imageUrl' },
  styles: `
    :host {
      display: grid; place-items: center; flex-shrink: 0; overflow: hidden; border-radius: 18%;
      background: #fff;
      outline: 1px solid rgba(15, 23, 42, 0.06); outline-offset: -1px;
    }
    :host(.empty) { background: #f3f4f6; color: #9ca3af; }
    img { width: 100%; height: 100%; object-fit: contain; padding: 6%; box-sizing: border-box; }
    .none { font-size: 0.72rem; font-weight: 600; letter-spacing: 0.01em; user-select: none; text-align: center; line-height: 1.1; }
  `,
  template: `
    @if (product().imageUrl; as src) {
      <img [src]="src" alt="" loading="lazy" />
    } @else if (size() >= 56) {
      <span class="none">Sin foto</span>
    } @else {
      <app-icon name="camera" [size]="size() * 0.42" />
    }
  `,
})
export class ProductThumb {
  readonly product = input.required<Pick<Product, 'imageUrl'>>();
  /** Se mantiene por compatibilidad: ya no se usa para dibujar. */
  readonly category = input<Category | null | undefined>(null);
  readonly size = input(48);
}
