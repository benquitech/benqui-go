import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsAr from '@angular/common/locales/es-AR';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { loadingInterceptor } from './core/loading';
import { authInterceptor } from './core/auth.interceptor';
import { provideHttpBackend } from './core/http-api';

import { routes } from './app.routes';

// Formato argentino: fechas dd/MM/yyyy y separador de miles con punto.
registerLocaleData(localeEsAr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    { provide: LOCALE_ID, useValue: 'es-AR' },
    // El overlay de carga va primero (el más externo): cubre también la renovación del token.
    provideHttpClient(withFetch(), withInterceptors([loadingInterceptor, authInterceptor])),
    // Capa de datos: HTTP contra benqui-go-api.
    provideHttpBackend(),
  ],
};
