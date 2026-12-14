import { DestroyRef, Directive, ElementRef, booleanAttribute, inject, input, afterNextRender } from '@angular/core';

const EYE =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M10.73 5.08A10.75 10.75 0 0 1 21.94 11.65a1 1 0 0 1 0 .7 10.8 10.8 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/>' +
  '<path d="M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/></svg>';

/**
 * Botón del ojo en los campos de contraseña: muestra u oculta lo que se escribe. Se aplica solo a
 * cualquier `<input type="password">` del componente que la importe. Con `passwordShown`, arranca
 * visible (por ejemplo, la contraseña que el dueño le arma a un empleado para pasársela).
 */
@Directive({ selector: 'input[type=password]' })
export class PasswordToggle {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  readonly passwordShown = input(false, { transform: booleanAttribute });

  constructor() {
    let wrap: HTMLElement | null = null;
    afterNextRender(() => {
      const inputEl = this.el;
      const parent = inputEl.parentNode;
      if (!parent) return;
      wrap = document.createElement('span');
      wrap.className = 'pw-wrap';
      parent.insertBefore(wrap, inputEl);
      wrap.appendChild(inputEl);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pw-toggle';
      const render = (shown: boolean) => {
        inputEl.type = shown ? 'text' : 'password';
        btn.innerHTML = shown ? EYE_OFF : EYE;
        btn.setAttribute('aria-label', shown ? 'Ocultar contraseña' : 'Mostrar contraseña');
        btn.title = shown ? 'Ocultar contraseña' : 'Mostrar contraseña';
        btn.setAttribute('aria-pressed', String(shown));
      };
      // Que el foco (y el cursor) se queden en el campo al tocar el ojo.
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => render(inputEl.type === 'password'));
      wrap.appendChild(btn);
      render(this.passwordShown());
    });
    // Si la pantalla se va, el envoltorio no queda suelto en el DOM.
    inject(DestroyRef).onDestroy(() => wrap?.remove());
  }
}
