# Benqui Go – Punto de venta (front)

Sistema de ventas para **kioscos, drugstores, farmacias y almacenes**: vender rápido con lector de código de barras, código corto o fotos; controlar la caja, el stock y el fiado; actualizar precios en masa. Multi-negocio, con planes y prueba gratis.

Angular 21 (standalone, signals). Las pantallas son las de `benqui-go-demo`, conectadas a la API real `benqui-go-api` (NestJS + Prisma + PostgreSQL). El contrato está en `benqui-go-api/FRONT_SISTEMA.md` y en su README.

## Puesta en marcha

```bash
npm install
npm start          # http://localhost:4200
```

Necesita la API corriendo (`npm run start:dev` en `benqui-go-api`), con `FRONTEND_URL` y `APP_URL` en `http://localhost:4200`.

## Entornos

`src/environments/environment.ts` es el de desarrollo (`ng serve`) y `environment.prod.ts` el de producción (`ng build`, lo que corre Vercel). `angular.json` los intercambia con `fileReplacements`; los dos tienen los mismos campos:

| Campo | Para qué |
|---|---|
| `apiUrl` | URL de la API terminada en `/api`. Local: `http://localhost:3000/api` (el `PORT` del `.env` de la API). Producción: `https://benqui-go-api.vercel.app/api` |
| `googleClientId` | El mismo `GOOGLE_CLIENT_ID` de la API. Vacío = no aparece "Continuar con Google" |
| `defaultProvince` | Provincia de los precios de referencia si el negocio no tiene una |

`vercel.json` publica `dist/benqui-go/browser` y redirige todas las rutas a `index.html` (los links de los mails, como `/verificar-email?token=`, entran directo).

## Cuentas y negocios

| Pantalla | Ruta | Qué hace |
|---|---|---|
| Ingresar | `/login` | Email o `usuario@negocio` + contraseña, o Google. Si el correo no está confirmado, ofrece reenviar el mail |
| Crear cuenta | `/registro` | Nombre, email y contraseña → mail de verificación. Con `?invitacion=` entra directo al negocio |
| Confirmar correo | `/verificar-email?token=` | Link del mail: confirma y abre la sesión |
| Olvidé mi contraseña | `/olvide-clave` → `/restablecer-clave?token=` | Link por mail (los empleados sin email se la piden al dueño) |
| Invitación | `/invitacion?token=` | Acepta (con sesión), ingresa y acepta (con cuenta) o crea la cuenta |
| Negocios | `/negocios` | Elegir negocio (si tiene varios) o crear el primero |
| Crear negocio | `/negocios/nuevo` | Nombre, código (con sugerencias si está tomado), tipo y provincia. Arranca con 14 días de Premium y entra a **Vender**, que ofrece cargar el catálogo de ejemplo |

**Menú "Cuenta"** (abajo en el menú lateral): plan, sucursal (si hay más de una), cambiar de negocio, crear otro negocio, cambiar contraseña y salir.

## Sesión (`core/auth.service.ts`, `core/auth.interceptor.ts`)

- La sesión (tokens + usuario + negocio elegido con rol, plan y sucursales) se guarda en `localStorage`. El último negocio se manda en el login para entrar directo.
- El interceptor agrega `Authorization: Bearer` y, con más de una sucursal, `X-Branch-Id`.
- **401**: renueva con el refresh token **una sola vez aunque fallen varios pedidos juntos** y repite el pedido. Si no se puede, vuelve al login.
- Códigos de la API: `BUSINESS_REQUIRED` → elegir negocio; `BRANCH_NOT_ALLOWED` → vuelve a la sucursal por defecto; `SUBSCRIPTION_EXPIRED` (402) → relee el plan y muestra el aviso de solo lectura. Los demás errores muestran el `message` de la API en un aviso.
- `core/http-api.ts` implementa los contratos de `core/api.ts` (los mismos de la demo) y convierte los montos y cantidades que llegan como texto (`"1500.00"`) a número.

## Roles

`isAdmin` = Propietario o Administrador.

| | Propietario | Administrador | Cajero |
|---|---|---|---|
| Vender, caja, ventas, fiado, ver productos | ✓ | ✓ | ✓ (sin costo) |
| Cargar productos, precios, stock; anular ventas; Reportes; Ajustes | ✓ | ✓ | – |
| Equipo | Administradores y cajeros | Solo cajeros | – |
| Plan: ver / pagar y cambiar | ✓ / ✓ | ✓ / – | – |
| Cambiar el código del negocio | ✓ | – | – |

## Planes

Los límites y funciones salen de la API (tabla `plans`). El front solo mira `business.subscription.features` y `effectiveStatus`:

| | Básico | Estándar | Premium |
|---|---|---|---|
| Vender, caja, stock, fiado, reportes | ✓ | ✓ | ✓ |
| Usuarios / sucursales | 3 / 1 | 6 / 1 | 15 / 3 |
| **Precios** (SEPA) y sugerencias al dar de alta | – (candado) | ✓ | ✓ |
| Factura ARCA | – | – | Próximamente |

- **Función fuera del plan:** el ítem del menú aparece con candado y la pantalla explica desde qué plan está (`shared/plan-upsell.ts`).
- **Avisos de la suscripción** (`layout/shell.ts`, fijos arriba). Los ven todos (un empleado puede avisarle al dueño); el botón para pagar, solo el Propietario.
  - Prueba, 7 a 4 días antes: informativo, se puede ocultar hasta el otro día.
  - Prueba, 3 días o menos: advertencia, no se oculta. Último día: además, un modal al dueño una vez por día.
  - Con el débito automático ya autorizado no se avisa nada de la prueba.
  - Vencida en gracia / vencida (solo lectura): "Pagar ahora". La prueba vencida no tiene gracia: pasa directo a solo lectura.
- **Plan** (`/plan`): estado, días que quedan, débito automático (estado, próximo cobro, dar de baja), historial de cobros, uso de usuarios y sucursales, comparación de planes y sucursales.
- **Pagar** (`/plan/pagar`, solo Propietario, `pages/plan/checkout.ts`): elegir plan → email de la cuenta de Mercado Pago → "Pagar con Mercado Pago" (`POST /subscription/checkout` y redirección a `checkoutUrl`). Con débito activo, elegir otro plan solo cambia el monto (`planChanged`, sin ir a Mercado Pago).
- **Vuelta de Mercado Pago** (`/plan?preapproval_id=…`, o `?pago=mp`): `POST /subscription/sync` → "Débito automático activo" o "No se completó la autorización" con Reintentar.

## Sucursales

Stock, caja y ventas son de cada sucursal; productos, precios, categorías y clientes son del negocio. Con una sola sucursal no se ve nada distinto. Con varias, se elige en el menú "Cuenta" (se recuerda por negocio) y la app se recarga con los datos de esa sucursal.

## Usuarios del negocio (Equipo)

Los usuarios se crean solo con **usuario del negocio y contraseña**: entran con `usuario@código` (por ejemplo, `eventa@benquiprueba`), así no se mezclan con cuentas personales. "Invitar por email" está apagado desde el front (`inviteByEmail = false` en `pages/team/team.ts`); la API y la pantalla de invitación siguen, y las invitaciones pendientes que existan se ven y se pueden cancelar.

## Catálogo de ejemplo (negocio nuevo)

Al crear un negocio se entra a **Vender** (`/vender?bienvenida=1`) y aparece un modal que **solo se cierra con sus botones** (no con Esc ni tocando afuera). El catálogo lo sirve la API según el rubro del negocio (`core/example-catalog.ts`):

- `GET /products/examples`: cantidad, descripción y categorías para el texto del modal.
- **Importar el catálogo** → `POST /products/examples`: un solo pedido. Crea las categorías que falten y deja todos los productos como favoritos. Repetirlo no duplica, porque saltea lo que ya existe. Después se recargan categorías y productos.
- **Rubro "Otro"**: el GET responde `available: false` y el modal ofrece elegir entre Kiosco, Drugstore, Almacén y Farmacia (`POST { type }`).
- **Después lo hago**: no carga nada.

En todos los casos sigue la guía de Vender. Los productos de SEPA traen nombre y precio de referencia de la provincia del negocio; los propios, un precio orientativo con la nota "Precio de ejemplo: revisalo".

## Caja por usuario

Cada usuario (cajero, administrador o dueño) abre y cierra **su propia caja**, y tiene **una sola abierta en todo el negocio**. Sus ventas, cobros de fiado en efectivo, ingresos, gastos y retiros van a esa caja, y el arqueo queda a su nombre. Nadie vende con la caja de otro.

- **Caja** (`pages/cash`): "Tu caja", con el detalle del efectivo. Si se anularon ventas entre cajas, aparecen "Anuladas desde otra caja" (`voidedElsewhere`) y "Devoluciones de otras cajas" (`voidRefunds`).
- **Dueño y administrador** además ven **"Cajas abiertas de otros usuarios"** (`GET /cash/open-sessions`) y pueden cerrarlas contando el efectivo (`POST /cash/sessions/:id/close`). El historial muestra todas las cajas, con un filtro por usuario y "La cerró …" cuando la cerró otro. El cajero ve solo las suyas.
- **Al entrar** (dueño o administrador): si quedó abierta una caja de otro usuario desde un día anterior, avisa y ofrece ir a Caja. Los turnos del mismo día no generan aviso.
- **Caja abierta en otra sucursal** (`GET /cash/status` → `openElsewhere`, o error `CASH_OPEN_ELSEWHERE`): en Vender y en Caja, en lugar de "Abrir caja", aparece "Tu caja está en {sucursal}" con el botón **Ir a {sucursal}** (`shared/branch-switcher.ts`). El interceptor relee el estado de la caja cuando la API rechaza una operación por esto.
- **Al salir**: con la caja propia abierta (acá o en otra sucursal), pide cerrarla. Solo el dueño o un administrador pueden salir dejándola abierta.
- Cada cierre se puede reimprimir desde el historial. **Reportes** muestra las ventas del día por usuario.

## Pantallas del punto de venta

Las mismas de la demo: **Vender**, **Caja**, **Ventas**, **Productos**, **Precios**, **Fiado**, **Reportes**, **Ajustes**, más **Equipo** y **Plan**. Atajos de Vender: escribir/escanear va al buscador, `Enter` agrega (o cobra con el buscador vacío), `3*12` + `Enter` agrega 3 del código 12, `F2` cobrar, `F3` producto varios, `F4` buscador, `F8` cancelar, `Esc` limpiar.

La primera vez que se entra a Vender, Caja, Productos, Precios o Fiado aparece una guía paso a paso (`shared/tours.ts`); el botón **Ayuda** la repite.

El ticket sale por la impresora del sistema (58 u 80 mm) y es **no fiscal**.

## Pendiente

- **Cobro de la suscripción**: falta probarlo contra Mercado Pago real (credenciales de prueba, webhook, precios en `plans.priceMonthly`).
- **Factura ARCA**: falta en la API.
- **Precios: cruce con tus productos.** Hoy se consulta SEPA de a un código de barras (hasta 80 por vez, guardados en la pestaña). Con muchos productos conviene que la API ofrezca una consulta por lote de códigos de barras; el cambio en el front es solo `ReferenceCatalog.byBarcodes()`.
