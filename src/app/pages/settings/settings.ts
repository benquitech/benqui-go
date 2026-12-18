import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogApi, SettingsApi } from '../../core/api';
import { AccountApi } from '../../core/account-api';
import { BUSINESS_CODE_RE, PROVINCES } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { BusinessSettings, Category, PaymentKind, PaymentMethod } from '../../core/models';
import { parseAmount } from '../../core/money';
import { CatalogStore } from '../../core/stores';
import { Icon, IconName } from '../../shared/icon';
import { Modal } from '../../shared/modal';
import { DialogService } from '../../shared/dialog';
import { ToastService } from '../../shared/toast';
import { flagInvalid } from '../../shared/invalid';
import { NumberField } from '../../shared/number-field';
import { WriteGuard } from '../../shared/write-guard';
import { CATEGORY_ICONS, CATEGORY_ICON_KEYS, CategoryIcon } from '../../shared/category-icon';
import { PhoneField, phoneError } from '../../shared/phone-field';

const EMOJIS = CATEGORY_ICON_KEYS;
const COLORS = ['#0ea5e9', '#ec4899', '#f59e0b', '#64748b', '#84cc16', '#38bdf8', '#a78bfa', '#14b8a6', '#f97316', '#ef4444', '#22c55e'];

interface CategoryForm {
  name: string;
  icon: string;
  color: string;
  isActive: boolean;
}

@Component({
  selector: 'app-settings',
  imports: [PhoneField, CategoryIcon, WriteGuard, NumberField, FormsModule, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './settings.scss',
  templateUrl: './settings.html',
  host: { class: 'screen' },
})
export class Settings {
  /** Ícono de cada tipo de medio de pago (los mismos que en Cobrar). */
  protected readonly kindIcon: Record<PaymentKind, IconName> = { CASH: 'cash', DEBIT: 'card', CREDIT: 'card', TRANSFER: 'transfer', QR: 'qr', ACCOUNT: 'book' };
  private readonly settingsApi = inject(SettingsApi);
  private readonly catalogApi = inject(CatalogApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  private readonly accountApi = inject(AccountApi);
  protected readonly auth = inject(AuthService);
  protected readonly catalog = inject(CatalogStore);
  protected readonly provinces = PROVINCES;
  protected readonly emojis = EMOJIS;
  protected iconLabel(key: string): string {
    return CATEGORY_ICONS[key]?.label ?? key;
  }
  protected readonly colors = COLORS;

  /** Copia editable de la configuración. */
  protected form: BusinessSettings = { ...this.catalog.settings()! };
  protected readonly saving = signal(false);

  protected readonly editingCat = signal<{ id: string | null } | null>(null);
  protected catForm: CategoryForm = { name: '', icon: '📦', color: COLORS[0], isActive: true };

  protected saveSettings(): void {
    if (!this.form.name.trim()) {
      flagInvalid('s-name', 'Escribí el nombre del negocio: sale en el ticket.', this.toast);
      return;
    }
    const phoneMsg = phoneError(this.form.phone);
    if (phoneMsg) return void flagInvalid('s-phone', phoneMsg, this.toast);
    const f = this.form;
    const clean = (v: string | null) => v?.trim() || null;
    this.saving.set(true);
    this.settingsApi
      .update({
        name: f.name.trim(),
        address: clean(f.address),
        phone: clean(f.phone),
        cuit: f.cuit?.replace(/\D/g, '') || null,
        ticketFooter: clean(f.ticketFooter),
        ticketWidth: Number(f.ticketWidth) === 58 ? 58 : 80,
        printTicket: f.printTicket,
        allowNegativeStock: f.allowNegativeStock,
        requireCashSession: f.requireCashSession,
      })
      .subscribe({
        next: (s) => {
          this.saving.set(false);
          this.catalog.settings.set(s);
          this.form = { ...s };
          this.toast.success('Cambios guardados.');
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.error(e);
        },
      });
  }

  // ---------- Medios de pago ----------

  protected toggleMethod(m: PaymentMethod): void {
    this.updateMethod(m, { isActive: !m.isActive });
  }

  protected setSurcharge(m: PaymentMethod, raw: string): void {
    const v = parseAmount(raw) ?? 0;
    if (v < 0 || v > 100) {
      this.toast.error('El recargo tiene que estar entre 0 y 100%.');
      return;
    }
    if (v !== m.surchargePercent) this.updateMethod(m, { surchargePercent: v });
  }

  private updateMethod(m: PaymentMethod, patch: Partial<PaymentMethod>): void {
    this.settingsApi.updatePaymentMethod(m.id, patch).subscribe({
      next: (u) => this.catalog.paymentMethods.update((ms) => ms.map((x) => (x.id === u.id ? u : x))),
      error: (e) => this.toast.error(e),
    });
  }

  // ---------- Categorías ----------

  protected newCategory(): void {
    const used = new Set(this.catalog.categories().map((c) => c.color));
    this.catForm = { name: '', icon: '📦', color: COLORS.find((c) => !used.has(c)) ?? COLORS[0], isActive: true };
    this.editingCat.set({ id: null });
  }

  protected editCategory(c: Category): void {
    this.catForm = { name: c.name, icon: c.icon, color: c.color, isActive: c.isActive };
    this.editingCat.set({ id: c.id });
  }

  protected saveCategory(): void {
    const e = this.editingCat();
    if (!e) return;
    if (!this.catForm.name.trim()) {
      flagInvalid('cat-name', 'Escribí el nombre de la categoría.', this.toast);
      return;
    }
    const existing = e.id ? this.catalog.categories().find((c) => c.id === e.id) : null;
    const order = existing?.order ?? Math.max(0, ...this.catalog.categories().map((c) => c.order)) + 1;
    this.catalogApi.saveCategory(e.id, { ...this.catForm, icon: this.catForm.icon.trim() || '📦', order }).subscribe({
      next: (saved) => {
        this.editingCat.set(null);
        this.toast.success(e.id ? 'Categoría actualizada.' : 'Categoría creada.');
        this.catalog.upsertCategory(saved);
      },
      error: (err) => this.toast.error(err),
    });
  }

  protected async deleteCategory(c: Category): Promise<void> {
    const count = this.catalog.products().filter((p) => p.categoryId === c.id).length;
    const ok = await this.dialog.confirm({
      title: `¿Borrar la categoría "${c.name}"?`,
      message: count ? `Sus ${count} productos no se borran: quedan sin categoría.` : 'No tiene productos.',
      confirmText: 'Borrar',
      tone: 'danger',
    });
    if (!ok) return;
    this.catalogApi.deleteCategory(c.id).subscribe({
      next: () => {
        this.editingCat.set(null);
        this.toast.success('Categoría borrada.');
        this.catalog.removeCategory(c.id);
      },
      error: (e) => this.toast.error(e),
    });
  }

  protected deleteEditing(id: string): void {
    const c = this.catalog.category(id);
    if (c) this.deleteCategory(c);
  }

  protected productCount(c: Category): number {
    return this.catalog.products().filter((p) => p.categoryId === c.id).length;
  }

  // ---------- Acceso de empleados y provincia (datos del negocio en /businesses/current) ----------

  protected code = this.auth.business()?.code ?? '';
  protected province = this.auth.business()?.province ?? '';

  protected async saveAccess(): Promise<void> {
    const b = this.auth.business();
    if (!b) return;
    const code = this.code.trim().toLowerCase();
    const patch: { code?: string; province?: string } = {};
    if (code !== b.code) {
      if (!BUSINESS_CODE_RE.test(code)) return void flagInvalid('s-code', 'El código va en minúsculas, con letras, números y guiones (de 3 a 30).', this.toast);
      const ok = await this.dialog.confirm({
        title: `¿Cambiar el código a "${code}"?`,
        message: `Tus empleados sin email van a tener que entrar con usuario@${code} en lugar de usuario@${b.code}.`,
        confirmText: 'Cambiar código',
        tone: 'warning',
      });
      if (!ok) return;
      patch.code = code;
    }
    if (this.province && this.province !== (b.province ?? '')) patch.province = this.province;
    if (!Object.keys(patch).length) return void this.toast.info('No hay cambios.');
    this.accountApi.updateBusiness(patch).subscribe({
      next: () => {
        this.toast.success('Cambios guardados.');
        this.auth.reloadContext().subscribe({ error: () => undefined });
      },
      error: (e) => this.toast.error(e),
    });
  }
}
