export * from './lib/pages/sneat-auth-routing.module';
export * from './lib/pages/login-page/auth-panel.component';
export type { AuthPanelInitialMode } from './lib/pages/login-page/email-login-form/email-login-form.component';
export * from './lib/pages/login-page/telegram-login-config';
export { LoginWithTelegramComponent } from './lib/pages/login-page/login-with-telegram.component';
export * from './lib/components';
export * from './lib/pipes/person-names.pipe';
export * from './lib/sso';
export * from './lib/pages/login-page/auth-panel-ui-config';
export * from './lib/pages/login-page/auth-ui-config';
export { TelegramAuthAccountComponent } from './lib/components/user-auth-providers/telegram-auth-account.component';
export * from './lib/i18n/auth-ui-labels';
export {
  pseudoLocalize,
  pseudoLocalizeLabels,
} from './lib/i18n/auth-ui-labels.pseudo';
