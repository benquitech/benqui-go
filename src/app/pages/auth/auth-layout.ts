import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Logo } from '../../shared/logo';

/** Marco de las pantallas de cuenta (login, registro, links de los mails): fondo de marca y tarjeta centrada. */
@Component({
  selector: 'app-auth-layout',
  imports: [Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      min-height: 100dvh; display: grid; place-items: center; padding: 24px 16px;
      background:
        radial-gradient(600px 400px at 20% 10%, rgba(0, 212, 255, 0.16), transparent 70%),
        radial-gradient(500px 400px at 90% 90%, rgba(0, 212, 255, 0.08), transparent 70%),
        var(--navy-950);
    }
    .box { width: 100%; display: flex; flex-direction: column; gap: 20px; }
    .head { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: #f0f6ff; }
    .head p { color: #8ea3bd; }
    .card-body { padding: 24px; display: flex; flex-direction: column; gap: 14px; }
    .card-body ::ng-deep h1 { font-size: 1.3rem; }
    :host ::ng-deep .auth-foot { text-align: center; color: #c7d6e8; font-size: 0.92rem; }
    :host ::ng-deep .auth-foot a { color: var(--cyan); font-weight: 600; }
    :host ::ng-deep .divider { display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: 0.85rem; }
    :host ::ng-deep .divider::before, :host ::ng-deep .divider::after { content: ''; flex: 1; height: 1px; background: var(--line); }
    :host ::ng-deep .auth-form { display: flex; flex-direction: column; gap: 14px; }
    :host ::ng-deep .hint { font-size: 0.85rem; color: var(--muted); line-height: 1.4; }
    :host ::ng-deep .notice { padding: 12px 14px; border-radius: var(--radius); background: var(--primary-soft); color: var(--text); line-height: 1.5; }
    :host ::ng-deep .notice.warn { background: var(--warn-soft); }
    :host ::ng-deep .notice.danger { background: var(--danger-soft); }
  `,
  template: `
    <div class="box" [style.max-width.px]="width()">
      <div class="head">
        <app-logo [size]="52" />
        @if (subtitle()) {
          <p>{{ subtitle() }}</p>
        }
      </div>
      <div class="card card-body">
        <ng-content />
      </div>
      <ng-content select="[auth-foot]" />
    </div>
  `,
})
export class AuthLayout {
  readonly subtitle = input<string>('');
  readonly width = input(420);
}
