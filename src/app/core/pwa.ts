import { Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { DialogService } from '../shared/dialog';
import { somethingOpen } from '../shared/tour';

/** Evento de Chrome/Edge/Samsung Internet para ofrecer instalar la app (no está en los tipos de TS). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Cada cuánto se busca una versión nueva con la app abierta. */
const CHECK_EVERY_MS = 30 * 60 * 1000;

/**
 * App instalable (PWA):
 * - Versión nueva publicada: avisa y recarga (la venta en curso queda guardada, ver Cart).
 * - "Instalar app": guarda el aviso de instalación del navegador para ofrecerlo desde el menú.
 */
@Injectable({ providedIn: 'root' })
export class PwaService {
  private readonly sw = inject(SwUpdate);
  private readonly dialog = inject(DialogService);

  /** El navegador permite instalarla ahora (Android / escritorio). En iPhone se usa "Agregar a inicio". */
  readonly canInstall = signal(false);
  private installEvent: InstallPromptEvent | null = null;
  private updateReady = false;
  private asking = false;
  private started = false;

  init(): void {
    if (this.started) return;
    this.started = true;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installEvent = e as InstallPromptEvent;
      this.canInstall.set(!this.isInstalled());
    });
    window.addEventListener('appinstalled', () => {
      this.installEvent = null;
      this.canInstall.set(false);
    });

    if (!this.sw.isEnabled) return;
    this.sw.versionUpdates.subscribe((e) => {
      if (e.type === 'VERSION_READY') {
        this.updateReady = true;
        this.askUpdate();
      }
    });
    // La versión guardada quedó rota (ej.: se borraron archivos viejos): se recarga la nueva.
    this.sw.unrecoverable.subscribe(() => location.reload());
    // Al volver a la app (estaba en segundo plano) y cada tanto: buscar versión nueva.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.check();
    });
    setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  async install(): Promise<void> {
    const e = this.installEvent;
    if (!e) return;
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === 'accepted') {
      this.installEvent = null;
      this.canInstall.set(false);
    }
  }

  /** Abierta como app instalada (pantalla completa, sin barra del navegador). */
  isInstalled(): boolean {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  }

  private check(): void {
    if (this.updateReady) {
      this.askUpdate();
      return;
    }
    this.sw.checkForUpdate().catch(() => undefined);
  }

  /** Pregunta antes de recargar. Con un formulario o ventana abiertos espera a la próxima vez. */
  private async askUpdate(): Promise<void> {
    if (this.asking || somethingOpen()) return;
    this.asking = true;
    const ok = await this.dialog.confirm({
      title: 'Hay una versión nueva de Benqui Go',
      message: 'Actualizá para usar las últimas mejoras. Si tenés una venta en curso, no se pierde.',
      confirmText: 'Actualizar ahora',
      cancelText: 'Más tarde',
      tone: 'info',
    });
    this.asking = false;
    if (ok) location.reload();
  }
}
