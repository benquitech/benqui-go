import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AccountApi } from '../../core/account-api';
import { Invitation, Member, Role, STAFF_USERNAME_RE, SubscriptionDetail, passwordProblem } from '../../core/account-models';
import { AuthService } from '../../core/auth.service';
import { RoleName } from '../../core/models';
import { DialogService } from '../../shared/dialog';
import { Icon } from '../../shared/icon';
import { PasswordToggle } from '../../shared/password-toggle';
import { flagInvalid } from '../../shared/invalid';
import { Modal } from '../../shared/modal';
import { ToastService } from '../../shared/toast';
import { WriteGuard } from '../../shared/write-guard';

type Editor =
  | { kind: 'staff' }
  | { kind: 'invite' }
  | { kind: 'edit'; member: Member }
  | { kind: 'password'; member: Member };

const ROLE_HELP: Record<RoleName, string> = {
  Propietario: 'Todo, incluido el plan.',
  Administrador: 'Todo menos el plan: productos, precios, reportes, ajustes y cajeros.',
  Cajero: 'Vender, caja, clientes y cobrar fiado.',
};

/** Usuarios del negocio: empleados sin email (usuario@negocio) e invitaciones por mail. */
@Component({
  selector: 'app-team',
  imports: [WriteGuard, FormsModule, DatePipe, NgTemplateOutlet, RouterLink, Icon, Modal, PasswordToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'screen' },
  styles: `
    .page { max-width: 1080px; }
    .usage { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding: 16px 20px; border: 1px solid var(--line); border-radius: 18px; background: #fbfcfd; }
    .usage .count { font-size: 1.6rem; font-weight: 800; letter-spacing: -0.02em; }
    .usage .bar { flex: 1 1 200px; height: 10px; border-radius: 99px; background: var(--bg); overflow: hidden; }
    .usage .bar span { display: block; height: 100%; border-radius: inherit; background: var(--cyan); }
    .usage .bar span.full { background: #f59e0b; }
    .usage .note { flex-basis: 100%; }
    .panel-head p { flex-basis: 100%; margin: 0; }
    .who { display: flex; align-items: center; gap: 12px; min-width: 180px; }
    .who .info { display: flex; flex-direction: column; }
    .who .name { font-weight: 600; }
    .avatar { width: 40px; height: 40px; flex-shrink: 0; border-radius: 50%; display: grid; place-items: center; background: var(--bg); color: var(--text-2); font-weight: 700; font-size: 0.9rem; }
    .avatar.me { background: #ecfeff; color: var(--primary); }
    .login { font-family: ui-monospace, Consolas, monospace; font-size: 0.85rem; padding: 2px 8px; border-radius: 6px; background: var(--bg); color: var(--text-2); white-space: nowrap; }
    .role { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.8rem; font-weight: 700; background: var(--bg); color: var(--text-2); }
    .role.admin { background: #ecfeff; color: var(--primary); }
    .status { display: inline-flex; align-items: center; gap: 6px; font-size: 0.88rem; font-weight: 600; white-space: nowrap; }
    .status .dot { width: 8px; height: 8px; border-radius: 50%; background: #16a34a; }
    .status.off .dot { background: var(--line-strong); }
    .status.locked .dot { background: #f59e0b; }
    .actions { display: flex; gap: 6px; justify-content: flex-end; }
    .icon-btn { width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--line); background: var(--surface); color: var(--text-2); display: grid; place-items: center; cursor: pointer; }
    .icon-btn:hover { border-color: var(--line-strong); color: var(--text); }
    .icon-btn.danger:hover { border-color: var(--danger); color: var(--danger); background: var(--danger-soft); }
    .roles { display: flex; flex-direction: column; gap: 8px; }
    .login-preview { font-family: ui-monospace, Consolas, monospace; }
    /* Usuario + "@código" pegado: la etiqueta mide lo que el código (hasta 45%), el campo ocupa el resto. */
    .user-group { display: flex; align-items: stretch; }
    .user-group .input { flex: 1 1 0; min-width: 0; border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .user-group .input:focus { position: relative; z-index: 1; }
    .user-code {
      flex: 0 0 auto; max-width: 45%; display: flex; align-items: center; padding: 0 12px;
      border-radius: 0 12px 12px 0; background: var(--line); color: var(--text-2); font-family: ui-monospace, Consolas, monospace; font-weight: 600;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    h2 { margin-bottom: 4px; }
    .edit-footer .del { margin-right: auto; }
    @media (max-width: 520px) {
      /* Cancelar y Guardar en la misma fila; Quitar abajo, aparte (que no se toque sin querer). */
      .edit-footer { display: grid !important; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); }
      .edit-footer .cancel { order: 1; }
      .edit-footer .save { order: 2; }
      .edit-footer .del { order: 3; grid-column: 1 / -1; margin: 0; border-color: transparent; background: none; }
    }
    @media (max-width: 720px) {
      /* Editar y contraseña, fijos a la derecha (como Stock en Productos). */
      th.act-col, td.act-cell { position: sticky; right: 0; z-index: 1; background: var(--surface); box-shadow: -10px 0 12px -12px rgba(15, 23, 42, 0.35); }
      .panel table.table th.act-col { background: var(--surface); }
    }
    .access-row { display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; }
    tr.off td { opacity: 0.55; }
  `,
  template: `
    <div class="page">
      <header class="screen-head">
        <div class="screen-title">
          <h1>Equipo</h1>
          <span class="screen-sub">Quiénes usan el sistema en {{ auth.business()?.name }}</span>
        </div>
        @if (inviteByEmail) {
          <button appWrite type="button" class="pill" (click)="open({ kind: 'invite' })"><app-icon name="user" [size]="16" /> Invitar por email</button>
        }
        <button appWrite type="button" class="btn-cta" (click)="open({ kind: 'staff' })"><app-icon name="plus" [size]="18" [stroke]="2.4" /> Nuevo usuario</button>
      </header>

      @if (sub(); as s) {
        <section class="usage">
          <span><span class="count num">{{ s.usage.users }} de {{ s.maxUsers }}</span> usuarios del plan {{ s.plan.name }}</span>
          <span class="bar"><span [class.full]="s.usage.users >= s.maxUsers" [style.width.%]="(100 * s.usage.users) / (s.maxUsers || 1)"></span></span>
          @if (s.usage.users >= s.maxUsers) {
            <a routerLink="/plan" class="pill">Ampliar el plan</a>
          }
          <span class="small muted note">Cuentan el dueño, los usuarios activos y las invitaciones pendientes.</span>
        </section>
      }

      <section class="panel">
        <div class="panel-head">
          <h2>Usuarios</h2>
          <p class="small muted">
            Cada usuario entra con <strong>usuario&#64;{{ auth.business()?.code }}</strong> y la contraseña que le armás acá. Desactivar a alguien le corta el acceso al instante.
          </p>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Ingresa con</th>
                <th>Rol</th>
                @if (hasBranches()) {
                  <th>Sucursales</th>
                }
                <th>Estado</th>
                <th class="act-col"></th>
              </tr>
            </thead>
            <tbody>
              @for (m of members(); track m.id) {
                <tr [class.off]="!m.isActive">
                  <td>
                    <div class="who">
                      <span class="avatar" [class.me]="m.id === auth.account()?.id">{{ initials(m) }}</span>
                      <span class="info">
                        <span class="name">{{ m.firstName }} {{ m.lastName }}</span>
                        @if (m.id === auth.account()?.id) {
                          <span class="small muted">Vos</span>
                        }
                      </span>
                    </div>
                  </td>
                  <td><span class="login">{{ m.login }}</span></td>
                  <td>
                    <span class="role" [class.admin]="m.role.name !== 'Cajero'">{{ m.isOwner ? 'Dueño' : m.role.name }}</span>
                  </td>
                  @if (hasBranches()) {
                    <td class="small">{{ branchNames(m) }}</td>
                  }
                  <td>
                    @if (!m.isActive) {
                      <span class="status off"><span class="dot"></span>Desactivado</span>
                    } @else if (m.isLocked) {
                      <span class="status locked" title="Muchos intentos fallidos: se desbloquea solo en 15 minutos"><span class="dot"></span>Bloqueado</span>
                    } @else {
                      <span class="status"><span class="dot"></span>Activo</span>
                    }
                  </td>
                  <td class="act-cell">
                    @if (canManage(m)) {
                      <div class="actions">
                        <button appWrite type="button" class="icon-btn" (click)="open({ kind: 'edit', member: m })" title="Editar rol, sucursales y acceso" [attr.aria-label]="'Editar a ' + m.firstName"><app-icon name="edit" [size]="16" /></button>
                        @if (m.type === 'staff') {
                          <button appWrite type="button" class="icon-btn" (click)="open({ kind: 'password', member: m })" title="Cambiar contraseña" [attr.aria-label]="'Cambiar la contraseña de ' + m.firstName">
                            <app-icon name="lock" [size]="16" />
                          </button>
                        }
                      </div>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6"><div class="state-empty">Cargando…</div></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      @if (invitations().length) {
        <section class="panel">
          <div class="panel-head">
            <h2>Invitaciones pendientes</h2>
            <p class="small muted">El link del mail vence a los 7 días. Mientras tanto ocupan un lugar del plan.</p>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Rol</th>
                  <th>Vence</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (i of invitations(); track i.id) {
                  <tr>
                    <td>{{ i.email }}</td>
                    <td><span class="role">{{ i.role.name }}</span></td>
                    <td class="small">{{ i.expiresAt | date: 'dd/MM HH:mm' }}</td>
                    <td class="right">
                      @if (assignable(i.role.name)) {
                        <button appWrite type="button" class="pill" (click)="revoke(i)"><app-icon name="x" [size]="15" /> Cancelar</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>

    @if (editor(); as e) {
      @switch (e.kind) {
        @case ('staff') {
          <app-modal title="Nuevo usuario" [width]="540" (closed)="close()">
            <form id="staff-form" class="stack" (ngSubmit)="saveStaff()">
              <div class="grid-2">
                <div class="field">
                  <label for="st-first">Nombre</label>
                  <input id="st-first" name="first" class="input" [(ngModel)]="form.firstName" (ngModelChange)="suggestUser()" autofocus />
                </div>
                <div class="field">
                  <label for="st-last">Apellido</label>
                  <input id="st-last" name="last" class="input" [(ngModel)]="form.lastName" (ngModelChange)="suggestUser()" />
                </div>
              </div>
              <div class="field">
                <label for="st-user">Usuario</label>
                <div class="user-group">
                  <input id="st-user" name="user" class="input" [(ngModel)]="form.userName" (ngModelChange)="userTouched = true" autocapitalize="none" spellcheck="false" placeholder="usuario" />
                  <span class="user-code" [title]="'Código del negocio: ' + auth.business()?.code">&#64;{{ auth.business()?.code }}</span>
                </div>
                <span class="hint small muted">
                  Para entrar escribí todo junto: <strong class="login-preview">{{ form.userName || 'usuario' }}&#64;{{ auth.business()?.code }}</strong>
                </span>
              </div>
              <div class="field">
                <label for="st-pass">Contraseña</label>
                <input id="st-pass" name="pass" class="input" type="password" passwordShown [(ngModel)]="form.password" autocomplete="new-password" spellcheck="false" />
                <span class="small muted">Al menos 8 caracteres, con mayúscula, minúscula, número y símbolo. Pasásela a tu empleado.</span>
              </div>
              <ng-container *ngTemplateOutlet="roleAndBranches" />
            </form>
            <div modal-footer>
              <button type="button" class="btn" (click)="close()">Cancelar</button>
              <button appWrite type="submit" form="staff-form" class="btn btn-primary" [disabled]="busy()">Crear</button>
            </div>
          </app-modal>
        }
        @case ('invite') {
          <app-modal title="Invitar por email" [width]="520" (closed)="close()">
            <form id="inv-form" class="stack" (ngSubmit)="saveInvite()">
              <p class="small muted">Le llega un mail con un link. Si no tiene cuenta, la crea en un minuto; si ya tiene, se suma a este negocio.</p>
              <div class="field">
                <label for="inv-email">Email</label>
                <input id="inv-email" name="email" class="input" type="email" [(ngModel)]="form.email" autofocus />
              </div>
              <ng-container *ngTemplateOutlet="roleOnly" />
            </form>
            <div modal-footer>
              <button type="button" class="btn" (click)="close()">Cancelar</button>
              <button appWrite type="submit" form="inv-form" class="btn btn-primary" [disabled]="busy()">Mandar invitación</button>
            </div>
          </app-modal>
        }
        @case ('edit') {
          <app-modal [title]="'Editar a ' + e.member.firstName" [width]="540" (closed)="close()">
            <form id="edit-form" class="stack" (ngSubmit)="saveEdit(e.member)">
              @if (e.member.type === 'staff') {
                <div class="grid-2">
                  <div class="field">
                    <label for="ed-first">Nombre</label>
                    <input id="ed-first" name="first" class="input" [(ngModel)]="form.firstName" />
                  </div>
                  <div class="field">
                    <label for="ed-last">Apellido</label>
                    <input id="ed-last" name="last" class="input" [(ngModel)]="form.lastName" />
                  </div>
                </div>
              }
              <ng-container *ngTemplateOutlet="roleAndBranches" />
              <div class="access-row">
                <span class="grow">
                  <strong>Puede entrar a este negocio</strong>
                  <span class="small muted" style="display: block">Si lo apagás, no puede entrar hasta que lo vuelvas a activar.</span>
                </span>
                <button type="button" class="switch" role="switch" [attr.aria-checked]="form.isActive" [class.on]="form.isActive" (click)="form.isActive = !form.isActive" aria-label="Puede entrar a este negocio"><span></span></button>
              </div>
            </form>
            <div modal-footer class="edit-footer">
              <button appWrite type="button" class="btn btn-danger del" (click)="remove(e.member)"><app-icon name="trash" [size]="16" /> Quitar del negocio</button>
              <button type="button" class="btn cancel" (click)="close()">Cancelar</button>
              <button appWrite type="submit" form="edit-form" class="btn btn-primary save" [disabled]="busy()">Guardar</button>
            </div>
          </app-modal>
        }
        @case ('password') {
          <app-modal [title]="'Contraseña de ' + e.member.firstName" [width]="460" (closed)="close()">
            <form id="pw-form" class="stack" (ngSubmit)="savePassword(e.member)">
              <div class="field">
                <label for="pw-new">Contraseña nueva</label>
                <input id="pw-new" name="pass" class="input" type="password" passwordShown [(ngModel)]="form.password" autocomplete="new-password" spellcheck="false" autofocus />
                <span class="small muted">Se cierran sus sesiones abiertas. Entra con {{ e.member.login }}.</span>
              </div>
            </form>
            <div modal-footer>
              <button type="button" class="btn" (click)="close()">Cancelar</button>
              <button appWrite type="submit" form="pw-form" class="btn btn-primary" [disabled]="busy()">Guardar</button>
            </div>
          </app-modal>
        }
      }
    }

    <ng-template #roleOnly>
      <div class="field">
        <span class="label">Rol</span>
        <div class="roles">
          @for (r of assignableRoles(); track r.id) {
            <label class="choice" [class.active]="form.roleId === r.id">
              <input type="radio" name="role" [value]="r.id" [(ngModel)]="form.roleId" />
              <span>
                <strong>{{ r.name }}</strong>
                <span class="small muted" style="display: block">{{ roleHelp(r.name) }}</span>
              </span>
            </label>
          }
        </div>
      </div>
    </ng-template>

    <ng-template #roleAndBranches>
      <ng-container *ngTemplateOutlet="roleOnly" />
      @if (hasBranches()) {
        <div class="field">
          <span class="label">Sucursales donde trabaja</span>
          <div class="toggle-pills">
            @for (b of auth.branches(); track b.id) {
              <label class="toggle-pill" [class.on]="form.branchIds.includes(b.id)">
                <input type="checkbox" [checked]="form.branchIds.includes(b.id)" (change)="toggleBranch(b.id)" />
                <app-icon [name]="form.branchIds.includes(b.id) ? 'check' : 'store'" [size]="15" />
                {{ b.name }}
              </label>
            }
          </div>
          <span class="small muted">Sin marcar ninguna: trabaja en todas.</span>
        </div>
      }
    </ng-template>
  `,
})
export class Team implements OnInit {
  protected initials(m: Member): string {
    return ((m.firstName?.[0] ?? '') + (m.lastName?.[0] ?? '')).toUpperCase() || '?';
  }

  /**
   * Invitar por email queda apagado: los usuarios del negocio se crean con usuario@código y contraseña,
   * así no se mezclan con cuentas personales. La API y la pantalla siguen, por si se vuelve a habilitar.
   */
  protected readonly inviteByEmail = false;
  protected readonly auth = inject(AuthService);
  private readonly api = inject(AccountApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);

  protected readonly members = signal<Member[]>([]);
  protected readonly invitations = signal<Invitation[]>([]);
  protected readonly roles = signal<Role[]>([]);
  protected readonly sub = signal<SubscriptionDetail | null>(null);
  protected readonly editor = signal<Editor | null>(null);
  protected readonly busy = signal(false);
  protected readonly hasBranches = computed(() => this.auth.branches().length > 1);

  /** El dueño asigna Administrador o Cajero; un Administrador, solo Cajero. */
  protected readonly assignableRoles = computed(() => this.roles().filter((r) => this.assignable(r.name)));

  protected form = this.emptyForm();
  protected userTouched = false;

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    forkJoin({ members: this.api.members(), invitations: this.api.invitations(), roles: this.api.roles(), sub: this.api.subscription() }).subscribe({
      next: (r) => {
        this.members.set(r.members);
        this.invitations.set(r.invitations);
        this.roles.set(r.roles);
        this.sub.set(r.sub);
      },
      error: (e) => this.toast.error(e),
    });
  }

  protected assignable(role: RoleName): boolean {
    if (role === 'Propietario') return false;
    return this.auth.isOwner() || role === 'Cajero';
  }

  /** Nadie toca al dueño; un Administrador solo administra Cajeros; nadie se edita a sí mismo acá. */
  protected canManage(m: Member): boolean {
    return !m.isOwner && m.id !== this.auth.account()?.id && this.assignable(m.role.name);
  }

  protected roleHelp(r: RoleName): string {
    return ROLE_HELP[r];
  }

  protected branchNames(m: Member): string {
    if (!m.branchIds.length) return 'Todas';
    return this.auth
      .branches()
      .filter((b) => m.branchIds.includes(b.id))
      .map((b) => b.name)
      .join(', ');
  }

  private emptyForm() {
    return { firstName: '', lastName: '', userName: '', password: '', email: '', roleId: '', branchIds: [] as string[], isActive: true };
  }

  protected open(e: Editor): void {
    this.form = this.emptyForm();
    this.userTouched = false;
    const cashier = this.roles().find((r) => r.name === 'Cajero');
    this.form.roleId = cashier?.id ?? '';
    if (e.kind === 'edit') {
      const m = e.member;
      this.form = { ...this.form, firstName: m.firstName, lastName: m.lastName, roleId: m.role.id, branchIds: [...m.branchIds], isActive: m.isActive };
    }
    this.editor.set(e);
  }

  protected close(): void {
    this.editor.set(null);
    this.busy.set(false);
  }

  protected toggleBranch(id: string): void {
    const set = new Set(this.form.branchIds);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.form.branchIds = [...set];
  }

  /** Arma el usuario con el nombre ("Carlos Colque" → "ccolque") mientras no lo toquen. */
  protected suggestUser(): void {
    if (this.userTouched) return;
    const clean = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const first = clean(this.form.firstName);
    const last = clean(this.form.lastName.split(' ')[0] ?? '');
    this.form.userName = (first.slice(0, 1) + last || first).slice(0, 40);
  }

  protected saveStaff(): void {
    const f = this.form;
    if (!f.firstName.trim()) return void flagInvalid('st-first', 'Escribí el nombre.', this.toast);
    if (!f.lastName.trim()) return void flagInvalid('st-last', 'Escribí el apellido.', this.toast);
    const userName = f.userName.trim().toLowerCase();
    if (!STAFF_USERNAME_RE.test(userName)) {
      return void flagInvalid('st-user', 'El usuario va en minúsculas, de 3 a 40 letras o números (también . _ -), sin @.', this.toast);
    }
    const problem = passwordProblem(f.password);
    if (problem) return void flagInvalid('st-pass', problem + '.', this.toast);
    if (!f.roleId) return void this.toast.warning('Elegí el rol.');
    this.busy.set(true);
    this.api
      .createStaff({ userName, password: f.password, firstName: f.firstName.trim(), lastName: f.lastName.trim(), roleId: f.roleId, branchIds: f.branchIds })
      .subscribe({
        next: (m) => {
          this.close();
          this.toast.success(`Listo: ${m.firstName} entra con ${m.login}.`, 8000);
          this.load();
        },
        error: (err) => {
          this.busy.set(false);
          this.toast.error(err);
        },
      });
  }

  protected saveInvite(): void {
    const email = this.form.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void flagInvalid('inv-email', 'Escribí un email válido.', this.toast);
    if (!this.form.roleId) return void this.toast.warning('Elegí el rol.');
    this.busy.set(true);
    this.api.invite(email, this.form.roleId).subscribe({
      next: () => {
        this.close();
        this.toast.success(`Le mandamos la invitación a ${email}.`);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(err);
      },
    });
  }

  protected saveEdit(m: Member): void {
    const f = this.form;
    const patch: Parameters<AccountApi['updateMember']>[1] = { roleId: f.roleId, isActive: f.isActive };
    if (this.hasBranches()) patch.branchIds = f.branchIds;
    if (m.type === 'staff') {
      if (!f.firstName.trim()) return void flagInvalid('ed-first', 'Escribí el nombre.', this.toast);
      if (!f.lastName.trim()) return void flagInvalid('ed-last', 'Escribí el apellido.', this.toast);
      patch.firstName = f.firstName.trim();
      patch.lastName = f.lastName.trim();
    }
    this.busy.set(true);
    this.api.updateMember(m.id, patch).subscribe({
      next: () => {
        this.close();
        this.toast.success('Cambios guardados.');
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(err);
      },
    });
  }

  protected savePassword(m: Member): void {
    const problem = passwordProblem(this.form.password);
    if (problem) return void flagInvalid('pw-new', problem + '.', this.toast);
    this.busy.set(true);
    this.api.setStaffPassword(m.id, this.form.password).subscribe({
      next: () => {
        this.close();
        this.toast.success(`Contraseña cambiada. ${m.firstName} entra con ${m.login}.`, 8000);
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(err);
      },
    });
  }

  protected async remove(m: Member): Promise<void> {
    const ok = await this.dialog.confirm({
      title: `¿Quitar a ${m.firstName} ${m.lastName}?`,
      message:
        m.type === 'staff'
          ? 'Deja de poder entrar y se cierran sus sesiones. Sus ventas y cajas quedan registradas a su nombre.'
          : 'Deja de tener acceso a este negocio (su cuenta sigue existiendo). Sus ventas quedan registradas.',
      confirmText: 'Quitar',
      tone: 'danger',
    });
    if (!ok) return;
    this.api.removeMember(m.id).subscribe({
      next: () => {
        this.close();
        this.toast.success('Usuario quitado.');
        this.load();
      },
      error: (e) => this.toast.error(e),
    });
  }

  protected async revoke(i: Invitation): Promise<void> {
    const ok = await this.dialog.confirm({ title: `¿Cancelar la invitación a ${i.email}?`, message: 'El link del mail deja de funcionar.', confirmText: 'Cancelar invitación', tone: 'danger' });
    if (!ok) return;
    this.api.revokeInvitation(i.id).subscribe({
      next: () => {
        this.toast.success('Invitación cancelada.');
        this.load();
      },
      error: (e) => this.toast.error(e),
    });
  }
}
