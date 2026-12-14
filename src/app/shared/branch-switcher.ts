import { Injectable, inject } from '@angular/core';
import { AuthService } from '../core/auth.service';
import { Cart } from '../pages/pos/cart';
import { DialogService } from './dialog';

/** Cambiar de sucursal (selector del menú o "Ir a {sucursal}" cuando la caja está abierta en otra). */
@Injectable({ providedIn: 'root' })
export class BranchSwitcher {
  private readonly auth = inject(AuthService);
  private readonly cart = inject(Cart);
  private readonly dialog = inject(DialogService);

  /** Stock, caja y ventas son de cada sucursal: se recarga todo con la nueva. */
  async go(id: string, thenUrl?: string): Promise<void> {
    if (id === this.auth.branch()?.id || !(await this.confirmLeaveCart())) return;
    this.auth.setBranch(id);
    if (thenUrl) location.href = thenUrl;
    else location.reload();
  }

  /** Antes de cambiar de sucursal o de negocio: una venta cargada sin cobrar se perdería. */
  async confirmLeaveCart(): Promise<boolean> {
    if (this.cart.isEmpty()) return true;
    const ok = await this.dialog.confirm({
      title: 'Hay una venta sin cobrar',
      message: 'Si seguís, se quitan los productos cargados.',
      confirmText: 'Descartar y seguir',
      cancelText: 'Volver',
      tone: 'danger',
    });
    if (ok) this.cart.clear();
    return ok;
  }
}
