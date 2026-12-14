// Desarrollo (ng serve): API local. Al compilar para producción (ng build, lo que corre Vercel)
// angular.json reemplaza este archivo por environment.prod.ts. Mantener los dos con los mismos campos.
export const environment = {
  production: false,
  /** API local: npm run start:dev en benqui-go-api (PORT del .env de la API). */
  apiUrl: 'http://localhost:3010/api',
  /**
   * "Entrar con Google": GOOGLE_CLIENT_ID de la API (ID de cliente OAuth "Aplicación web" con esta
   * URL en "Orígenes autorizados de JavaScript"). Vacío = el botón no aparece.
   */
  googleClientId: '669609856766-5r7g8lq9pmc64kvaciber5a20r3315om.apps.googleusercontent.com',
  /** Provincia inicial de los precios de referencia si el negocio no tiene una (AR-A = Salta). */
  defaultProvince: 'AR-A',
};
