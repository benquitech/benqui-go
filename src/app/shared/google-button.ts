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

/**
 * Celular, tablet o app instalada: Google se abre en la misma pestaña (redirección) y vuelve a /login
 * con el token. La ventana emergente falla en algunos navegadores (Samsung Internet ofrece "Abrir con
 * app" al elegir la cuenta). En la computadora se usa el botón oficial con ventana emergente.
 */
const useRedirect = () => window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(display-mode: standalone)').matches;

/** Estado de la redirección (anti-falsificación): se guarda al salir a Google y se compara al volver. */
const REDIRECT_STATE_KEY = 'benqui-go.google-state';

/** Lleva a Google en la misma pestaña; vuelve a /login#id_token=…&state=… (ver readRedirect). */
function goToGoogle(): void {
  const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const state = random();
  sessionStorage.setItem(REDIRECT_STATE_KEY, state);
  const params = new URLSearchParams({
    client_id: environment.googleClientId,
    redirect_uri: location.origin + '/login',
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: random(),
    state,
    prompt: 'select_account',
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString());
}

/**
 * Vuelta de Google (redirección): lee el token del fragmento de la URL y lo borra de la barra.
 * null = no se volvió de Google. Sin token = canceló o falló.
 */
function readRedirect(): { token: string | null; error: string | null } | null {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (!hash.has('id_token') && !hash.has('error')) return null;
  history.replaceState(history.state, '', location.pathname + location.search);
  const expected = sessionStorage.getItem(REDIRECT_STATE_KEY);
  sessionStorage.removeItem(REDIRECT_STATE_KEY);
  if (hash.get('error')) return { token: null, error: hash.get('error') === 'access_denied' ? null : 'No se pudo entrar con Google. Probá de nuevo.' };
  if (!expected || hash.get('state') !== expected) return { token: null, error: 'No se pudo entrar con Google. Probá de nuevo.' };
  return { token: hash.get('id_token'), error: null };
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
    .g-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 12px;
      width: 100%; max-width: 400px; height: 44px; padding: 0 16px;
      border: 1px solid #dadce0; border-radius: 999px; background: #fff; color: #1f1f1f;
      font: inherit; font-size: 0.95rem; font-weight: 600; cursor: pointer;
    }
    .g-btn:active { background: #f1f3f4; }
  `,
  template: `
    @if (redirect) {
      <button type="button" class="g-btn" (click)="go()">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
        {{ label() }}
      </button>
    } @else {
      <div #host></div>
    }
  `,
})
export class GoogleButton {
  protected go(): void {
    goToGoogle();
  }

  protected label(): string {
    return this.text() === 'signup_with' ? 'Registrarte con Google' : this.text() === 'signin_with' ? 'Acceder con Google' : 'Continuar con Google';
  }

  private readonly zone = inject(NgZone);
  private readonly host = viewChild<ElementRef<HTMLElement>>('host');
  /** Celular / app instalada: botón propio que lleva a Google en la misma pestaña. */
  protected readonly redirect = useRedirect();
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
      // Volvió de Google por redirección (celular): entra con ese token.
      const back = readRedirect();
      if (back) {
        if (back.token) {
          googleSignedIn();
          this.credential.emit(back.token);
        } else if (back.error) this.failed.emit(back.error);
      }
      if (this.redirect) return;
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
          const el = this.host()!.nativeElement;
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
