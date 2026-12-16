import { NgModule } from '@angular/core';
import { Route, RouterModule, Routes } from '@angular/router';
import { createLoginRedirectGuard, sneatAuthGuard } from '@sneat/auth-core';

export const ssoRoutes: Routes = [
  {
    path: 'sso',
    loadComponent: () =>
      import('../sso/sso-login-page.component').then(
        (m) => m.SsoLoginPageComponent,
      ),
  },
  {
    path: 'sso/callback',
    loadComponent: () =>
      import('../sso/sso-callback-page.component').then(
        (m) => m.SsoCallbackPageComponent,
      ),
  },
  {
    path: 'sso/setup',
    canActivate: [sneatAuthGuard],
    loadComponent: () =>
      import('../sso/sso-onboarding-page.component').then(
        (m) => m.SsoOnboardingPageComponent,
      ),
  },
  {
    path: 'spaces/:spaceID/settings/sso',
    canActivate: [sneatAuthGuard],
    loadComponent: () =>
      import('../sso/sso-settings-page.component').then(
        (m) => m.SsoSettingsPageComponent,
      ),
  },
  {
    path: 'space/:spaceType/:spaceID/settings/sso',
    canActivate: [sneatAuthGuard],
    loadComponent: () =>
      import('../sso/sso-settings-page.component').then(
        (m) => m.SsoSettingsPageComponent,
      ),
  },
];

export const loginAuthRoute: Route = {
  path: 'login',
  loadComponent: () =>
    import('./login-page/login-page.component').then(
      (m) => m.LoginPageComponent,
    ),
};

export const emailLinkAuthRoute: Route = {
  path: 'sign-in-from-email-link',
  loadComponent: () =>
    import('./sign-in-from-email-link/sign-in-from-email-link-page.component').then(
      (m) => m.SignInFromEmailLinkPageComponent,
    ),
};

/**
 * Creates a redirect route (e.g. legacy `/login` -> `/app/login`) that
 * preserves query parameters (`?returnTo=`, `?switch=1`, `?lang=`, `?reason=`)
 * and `#hash` fragments.
 */
export function createLoginRedirectRoute(
  fromPath: string,
  targetPath: string,
): Route {
  let start = 0;
  let end = fromPath.length;
  while (start < end && fromPath.charCodeAt(start) === 47) {
    start += 1;
  }
  while (end > start && fromPath.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return {
    path: fromPath.slice(start, end),
    canActivate: [createLoginRedirectGuard(targetPath)],
    loadComponent: () =>
      import('./login-page/login-page.component').then(
        (m) => m.LoginPageComponent,
      ),
  };
}

export const basicAuthRoutes: Routes = [loginAuthRoute, emailLinkAuthRoute];

export const authRoutes: Routes = [...ssoRoutes, ...basicAuthRoutes];

@NgModule({
  imports: [RouterModule.forChild(authRoutes)],
  exports: [RouterModule],
})
export class SneatAuthRoutingModule {}
