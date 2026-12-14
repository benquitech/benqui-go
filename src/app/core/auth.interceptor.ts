import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, retry, switchMap, throwError, timer } from 'rxjs';
import { environment } from '../../environments/environment';
import { apiErrorCode } from './api-error';
import { AuthService, SKIP_AUTH } from './auth.service';
import { CashStore } from './stores';

/** 503 DB_UNAVAILABLE en una consulta: reintentos y espera (1 s, 2 s). */
const DB_RETRIES = 2;
const DB_RETRY_MS = 1000;

/**
 * Pedidos a la API:
 * - Agrega `Authorization: Bearer` y, con más de una sucursal, `X-Branch-Id`.
 * - 401: renueva los tokens una vez (compartiendo la renovación) y repite el pedido. Si no se puede, vuelve al login.
 * - Códigos de la API: BUSINESS_REQUIRED (elegir negocio), BRANCH_NOT_ALLOWED (vuelve a la sucursal
 *   por defecto) y SUBSCRIPTION_EXPIRED (relee el plan para mostrar el aviso de solo lectura).
 * - DB_UNAVAILABLE (503, la base no respondió): las consultas se reintentan solas; los cambios
 *   (vender, guardar) no, porque podrían duplicarse: se muestra el mensaje y el usuario repite la acción.
 *   Nunca cierra la sesión.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiUrl) || req.context.get(SKIP_AUTH)) return next(req);
  const auth = inject(AuthService);
  const router = inject(Router);
  const injector = inject(Injector);
  if (!auth.session()) return next(req);

  const withAuth = (r: HttpRequest<unknown>, token: string) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    const branch = auth.branch();
    if (branch && auth.branches().length > 1) headers['X-Branch-Id'] = branch.id;
    return r.clone({ setHeaders: headers });
  };

  // Consultas (GET): si la base no respondió, se reintentan solas un par de veces antes de mostrar el error.
  const send = (r: HttpRequest<unknown>) =>
    req.method !== 'GET'
      ? next(r)
      : next(r).pipe(
          retry({
            count: DB_RETRIES,
            delay: (e, attempt) => (apiErrorCode(e) === 'DB_UNAVAILABLE' ? timer(DB_RETRY_MS * attempt) : throwError(() => e)),
          }),
        );

  return send(withAuth(req, auth.session()!.accessToken)).pipe(
    catchError((err) => {
      if (!(err instanceof HttpErrorResponse)) return throwError(() => err);
      if (err.status === 401) {
        return auth.refreshTokens().pipe(
          catchError((refreshErr) => {
            // Solo se cierra la sesión si la API rechazó el refresh token. Sin red o con la base
            // caída (0, 503 DB_UNAVAILABLE) la sesión sigue: se muestra el error y se puede reintentar.
            const status = refreshErr instanceof HttpErrorResponse ? refreshErr.status : 0;
            if (status === 401 || status === 403) {
              auth.clear();
              return throwError(() => err);
            }
            return throwError(() => refreshErr);
          }),
          switchMap((token) => send(withAuth(req, token))),
        );
      }
      switch (apiErrorCode(err)) {
        case 'BUSINESS_REQUIRED':
          router.navigateByUrl('/negocios');
          break;
        case 'BRANCH_NOT_ALLOWED':
          auth.resetBranch();
          auth.reloadContext().subscribe({ error: () => undefined });
          break;
        case 'SUBSCRIPTION_EXPIRED':
          auth.reloadContext().subscribe({ error: () => undefined });
          break;
        case 'CASH_OPEN_ELSEWHERE':
          // La caja del usuario está abierta en otra sucursal: se relee para mostrar el aviso con "Ir a …".
          injector.get(CashStore).refresh();
          break;
      }
      return throwError(() => err);
    }),
  );
};
