import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { storage } from '../core/storage';

declare global {
  interface Window {
    google?: any;
  }
}

/**
 * Marca que deja "Salir": la próxima vez Google no entra solo con la última cuenta (sí muestra el
 * aviso para elegirla con un toque). Se borra cuando vuelve a entrar con Google.
 */
const GOOGLE_AUTO_OFF_KEY = 'benqui-go.google-auto-off';

let loader: Promise<void> | null = null;

/** Carga Google Identity Services una sola vez. */
function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  loader ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loader = null;
      reject(new Error('No se pudo cargar el ingreso con Google. Revisá la conexión.'));
    };
    document.head.appendChild(s);
  });
  return loader;
}

/** Hay "Entrar con Google" si está configurado el ID de cliente. */
export const googleEnabled = () => !!environment.googleClientId;

/** Al salir: Google deja de entrar solo con la última cuenta (si no, "Salir" no serviría). */
export function googleSignedOut(): void {
  storage.set(GOOGLE_AUTO_OFF_KEY, true);
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    /* Google no está cargado en esta pantalla: alcanza con la marca */
  }
}

/** Entró con Google: la próxima vez puede entrar directo. */
export function googleSignedIn(): void {
  storage.remove(GOOGLE_AUTO_OFF_KEY);
}

/**
 * Botón oficial "Continuar con Google" (Google Identity Services). Emite el ID token, que la API
 * verifica en POST /auth/google. No aparece si environment.googleClientId está vacío.
 *
 * Con `oneTap`, además muestra el aviso de Google con la cuenta abierta en el navegador
 * ("Continuar como Ana"). Si ya entró antes con Google y no tocó "Salir", entra solo.
 */
@Component({
  selector: 'app-google-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: flex; justify-content: center; min-height: 44px; }
  `,
  template: `<div #host></div>`,
})
export class GoogleButton {
  private readonly zone = inject(NgZone);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  readonly text = input<'continue_with' | 'signup_with' | 'signin_with'>('continue_with');
  /** Mostrar el aviso de Google (One Tap) y entrar solo si se puede. */
  readonly oneTap = input(false);
  readonly credential = output<string>();
  readonly failed = output<string>();

  constructor() {
    let prompted = false;
    inject(DestroyRef).onDestroy(() => {
      // Al irse de la pantalla (entró o fue a otra), el aviso de Google no queda flotando.
      if (prompted) window.google?.accounts?.id?.cancel();
    });

    afterNextRender(() => {
      if (!googleEnabled()) return;
      loadGis()
        .then(() => {
          const g = window.google.accounts.id;
          const autoOff = !!storage.get<boolean>(GOOGLE_AUTO_OFF_KEY);
          g.initialize({
            client_id: environment.googleClientId,
            callback: (r: { credential?: string }) =>
              this.zone.run(() => {
                if (!r.credential) return this.failed.emit('Google no devolvió la cuenta');
                googleSignedIn();
                this.credential.emit(r.credential);
              }),
            ux_mode: 'popup',
            // Entra sin tocar nada si ya eligió esta cuenta antes y no salió a propósito.
            auto_select: this.oneTap() && !autoOff,
            cancel_on_tap_outside: true,
            context: this.text() === 'signup_with' ? 'signup' : 'signin',
            itp_support: true,
            // Chrome está pasando el aviso a FedCM (el diálogo de cuentas del propio navegador).
            use_fedcm_for_prompt: true,
          });
          if (autoOff) g.disableAutoSelect();
          const el = this.host().nativeElement;
          g.renderButton(el, {
            theme: 'outline',
            size: 'large',
            text: this.text(),
            shape: 'pill',
            locale: 'es',
            width: Math.min(el.parentElement?.clientWidth || 360, 400),
          });
          if (this.oneTap()) {
            prompted = true;
            g.prompt();
          }
        })
        .catch((e: Error) => this.zone.run(() => this.failed.emit(e.message)));
    });
  }
}
