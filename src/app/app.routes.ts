import { Routes } from '@angular/router';
import { adminGuard, ownerGuard, authGuard, guestGuard, sessionGuard } from './core/guards';

export const routes: Routes = [
  // Cuenta (sin sesión)
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/login').then((m) => m.Login) },
  { path: 'registro', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/register').then((m) => m.Register) },
  { path: 'olvide-clave', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/forgot-password').then((m) => m.ForgotPassword) },
  // Links de los mails: funcionan con o sin sesión.
  { path: 'verificar-email', loadComponent: () => import('./pages/auth/verify-email').then((m) => m.VerifyEmail) },
  { path: 'restablecer-clave', loadComponent: () => import('./pages/auth/reset-password').then((m) => m.ResetPassword) },
  { path: 'invitacion', loadComponent: () => import('./pages/auth/invitation').then((m) => m.InvitationPage) },
  // Cuenta (con sesión, sin negocio elegido)
  { path: 'negocios', canActivate: [sessionGuard], loadComponent: () => import('./pages/auth/businesses').then((m) => m.Businesses) },
  { path: 'negocios/nuevo', canActivate: [sessionGuard], loadComponent: () => import('./pages/auth/create-business').then((m) => m.CreateBusiness) },
  // Sistema
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'vender' },
      { path: 'vender', loadComponent: () => import('./pages/pos/pos').then((m) => m.Pos) },
      { path: 'caja', loadComponent: () => import('./pages/cash/cash').then((m) => m.Cash) },
      { path: 'ventas', loadComponent: () => import('./pages/sales/sales').then((m) => m.Sales) },
      { path: 'productos', loadComponent: () => import('./pages/products/products').then((m) => m.Products) },
      { path: 'precios', loadComponent: () => import('./pages/prices/prices').then((m) => m.Prices) },
      { path: 'clientes', loadComponent: () => import('./pages/customers/customers').then((m) => m.Customers) },
      { path: 'reportes', canActivate: [adminGuard], loadComponent: () => import('./pages/reports/reports').then((m) => m.Reports) },
      { path: 'equipo', canActivate: [adminGuard], loadComponent: () => import('./pages/team/team').then((m) => m.Team) },
      { path: 'plan/pagar', canActivate: [ownerGuard], loadComponent: () => import('./pages/plan/checkout').then((m) => m.PlanCheckout) },
      { path: 'plan', canActivate: [adminGuard], loadComponent: () => import('./pages/plan/plan').then((m) => m.PlanPage) },
      { path: 'configuracion', canActivate: [adminGuard], loadComponent: () => import('./pages/settings/settings').then((m) => m.Settings) },
    ],
  },
  { path: '**', redirectTo: '' },
];
