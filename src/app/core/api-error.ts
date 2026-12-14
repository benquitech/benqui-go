import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from './api';

/** Códigos que manda la API para mostrar una pantalla en particular (FRONT_SISTEMA.md, sección 6). */
export type ApiErrorCode =
  | 'EMAIL_NOT_VERIFIED'
  | 'BUSINESS_REQUIRED'
  | 'BRANCH_NOT_ALLOWED'
  | 'PLAN_FEATURE'
  | 'PLAN_LIMIT'
  | 'SUBSCRIPTION_EXPIRED'
  | 'INVALID_LINK'
  | 'DB_UNAVAILABLE'
  | 'CASH_OPEN_ELSEWHERE';

export function apiErrorCode(err: unknown): ApiErrorCode | null {
  return err instanceof HttpErrorResponse && typeof err.error?.code === 'string' ? (err.error.code as ApiErrorCode) : null;
}

/** Mensajes genéricos de NestJS que no le dicen nada al usuario. */
const GENERIC = new Set(['Forbidden', 'Forbidden resource', 'Unauthorized', 'Bad Request', 'Not Found', 'Acceso denegado']);

/**
 * Convierte un error (de la API o inesperado) en un texto claro para el usuario.
 * Los 4xx de la API traen en `message` un texto en castellano listo para mostrar.
 */
export function apiErrorMessage(err: unknown, fallback = 'Ocurrió un error inesperado'): string {
  const status = err instanceof ApiError || err instanceof HttpErrorResponse ? err.status : null;
  if (status === 0) return 'No se pudo conectar con el servidor';
  if (status === 401) {
    // En el login el 401 trae el motivo ("Email o contraseña incorrectos", "Esta cuenta entra con Google…").
    const m = err instanceof HttpErrorResponse ? err.error?.message : null;
    if (typeof m === 'string' && !GENERIC.has(m)) return m;
    return 'Tu sesión se cerró. Iniciá sesión de nuevo.';
  }
  if (status != null && status >= 500) {
    if (status === 503 && err instanceof HttpErrorResponse && typeof err.error?.message === 'string') return err.error.message;
    return 'Error del servidor. Intentá de nuevo en un momento.';
  }
  if (err instanceof ApiError) return err.message;
  if (err instanceof HttpErrorResponse) {
    if (status === 402) return 'La suscripción venció: el sistema quedó en solo lectura. Renovala para seguir cargando datos.';
    const m = err.error?.message;
    if (Array.isArray(m)) return m.join('. ');
    if (typeof m === 'string' && !GENERIC.has(m)) return m;
    if (status === 403) return 'No tenés permiso para realizar esta acción';
  }
  if (typeof err === 'string') return err;
  return fallback;
}
