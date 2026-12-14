import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Sistema: sesión con un negocio elegido. Sin negocio, a elegirlo o crearlo. */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.session()) return inject(Router).parseUrl('/login');
  return auth.business() ? true : inject(Router).parseUrl('/negocios');
};

/** Pantallas de cuenta (elegir o crear negocio): alcanza con estar logueado. */
export const sessionGuard: CanActivateFn = () => (inject(AuthService).session() ? true : inject(Router).parseUrl('/login'));

/** Login y registro: si ya hay sesión, adentro. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.session() ? inject(Router).parseUrl(auth.homeUrl()) : true;
};

/** Dueño o Administrador. */
export const adminGuard: CanActivateFn = () => (inject(AuthService).isAdmin() ? true : inject(Router).parseUrl('/vender'));

/** Solo el Propietario (pagar la suscripción). */
export const ownerGuard: CanActivateFn = () => (inject(AuthService).isOwner() ? true : inject(Router).parseUrl('/plan'));
