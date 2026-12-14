// Producción (ng build / Vercel): angular.json usa este archivo en lugar de environment.ts.
// Mantener los dos con los mismos campos.
export const environment = {
  production: true,
  /** API publicada (HTTPS). */
  apiUrl: 'https://benqui-go-api.vercel.app/api',
  /** GOOGLE_CLIENT_ID de la API. Vacío = el botón "Entrar con Google" no aparece. */
  googleClientId: '669609856766-5r7g8lq9pmc64kvaciber5a20r3315om.apps.googleusercontent.com',
  /** Provincia inicial de los precios de referencia si el negocio no tiene una (AR-A = Salta). */
  defaultProvince: 'AR-A',
};
