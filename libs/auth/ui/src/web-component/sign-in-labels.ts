import type { SneatLang } from '@sneat/core';

const en = {
  providers: 'Sign-in providers',
  providerButton: 'Sign in with {provider}',
  separator: 'or',
  email: 'Email address',
  password: 'Password',
  passwordHint: 'Use at least 6 characters.',
  signIn: 'Sign in',
  signUp: 'Create account',
  resetPassword: 'Send password reset link',
  requestLink: 'Send sign-in link',
  completeLink: 'Sign in with email link',
  completeLinkHint: 'Enter the email address that received this link.',
  backToSignIn: 'Back to sign in',
  createAccount: 'Create an account',
  forgotPassword: 'Forgot password?',
  useEmailLink: 'Get a sign-in link',
  signingIn: 'Signing in…',
  signingUp: 'Creating account…',
  resetting: 'Sending reset link…',
  requestingLink: 'Sending sign-in link…',
  resetConfirmation:
    'If an account exists for this email, you’ll receive a password reset link.',
  linkConfirmation:
    'If this address can sign in, you’ll receive a sign-in link.',
  stopWaiting: 'Stop waiting',
  stopped: 'Stopped waiting. You can try again.',
  timedOut: 'The request took too long. Try again.',
  loadFailed: 'Couldn’t load sign-in. Reload this page and try again.',
  invalidEmail: 'Enter a valid email address.',
  missingPassword: 'Enter your password.',
  weakPassword: 'Choose a stronger password and try again.',
  popupClosed: 'The sign-in window was closed. Try again when you’re ready.',
  popupBlocked: 'Allow pop-ups for this site and try again.',
  differentCredential:
    'Use the sign-in method you originally used to create your account.',
  wrongPassword: 'Check your email and password and try again.',
  accountExists:
    'Sign in or reset your password if you already have an account.',
  tooManyAttempts: 'Too many attempts. Wait a moment and try again.',
  networkFailed: 'Check your connection and try again.',
  methodUnavailable: 'This sign-in method is unavailable.',
  emailLinkInvalid:
    'Check the email address and try again. If the link has expired, request a new one.',
  resetFailed: 'Couldn’t send a password reset link. Try again.',
  requestLinkFailed: 'Couldn’t send a sign-in link. Try again.',
  signupFailed: 'Couldn’t create your account. Try again.',
  signInFailed: 'Couldn’t sign you in. Try again.',
};

/** Plain-text Web Component labels. The provider button label uses `{provider}`. */
export type SneatSignInLabels = Readonly<Record<keyof typeof en, string>>;
export type SignInLabel = keyof SneatSignInLabels;

const ru: SneatSignInLabels = {
  providers: 'Способы входа',
  providerButton: 'Войти через {provider}',
  separator: 'или',
  email: 'Электронная почта',
  password: 'Пароль',
  passwordHint: 'Используйте не менее 6 символов.',
  signIn: 'Войти',
  signUp: 'Создать аккаунт',
  resetPassword: 'Отправить ссылку для сброса пароля',
  requestLink: 'Отправить ссылку для входа',
  completeLink: 'Войти по ссылке из письма',
  completeLinkHint:
    'Введите адрес электронной почты, на который пришла ссылка.',
  backToSignIn: 'Вернуться ко входу',
  createAccount: 'Создать аккаунт',
  forgotPassword: 'Забыли пароль?',
  useEmailLink: 'Получить ссылку для входа',
  signingIn: 'Выполняем вход…',
  signingUp: 'Создаём аккаунт…',
  resetting: 'Отправляем ссылку для сброса пароля…',
  requestingLink: 'Отправляем ссылку для входа…',
  resetConfirmation:
    'Если аккаунт с таким адресом существует, мы отправим ссылку для сброса пароля.',
  linkConfirmation:
    'Если по этому адресу можно войти, мы отправим ссылку для входа.',
  stopWaiting: 'Прекратить ожидание',
  stopped: 'Ожидание остановлено. Можно попробовать снова.',
  timedOut: 'Запрос занял слишком много времени. Попробуйте снова.',
  loadFailed:
    'Не удалось загрузить форму входа. Обновите страницу и попробуйте снова.',
  invalidEmail: 'Введите действительный адрес электронной почты.',
  missingPassword: 'Введите пароль.',
  weakPassword: 'Выберите более надёжный пароль и попробуйте снова.',
  popupClosed: 'Окно входа закрылось. Попробуйте снова, когда будете готовы.',
  popupBlocked:
    'Разрешите всплывающие окна для этого сайта и попробуйте снова.',
  differentCredential: 'Войдите тем способом, которым вы создали аккаунт.',
  wrongPassword:
    'Проверьте адрес электронной почты и пароль, затем попробуйте снова.',
  accountExists: 'Если у вас уже есть аккаунт, войдите или сбросьте пароль.',
  tooManyAttempts:
    'Слишком много попыток. Подождите немного и попробуйте снова.',
  networkFailed: 'Проверьте подключение к интернету и попробуйте снова.',
  methodUnavailable: 'Этот способ входа недоступен.',
  emailLinkInvalid:
    'Проверьте адрес электронной почты и попробуйте снова. Если срок действия ссылки истёк, запросите новую.',
  resetFailed:
    'Не удалось отправить ссылку для сброса пароля. Попробуйте снова.',
  requestLinkFailed: 'Не удалось отправить ссылку для входа. Попробуйте снова.',
  signupFailed: 'Не удалось создать аккаунт. Попробуйте снова.',
  signInFailed: 'Не удалось войти. Попробуйте снова.',
};

const es: SneatSignInLabels = {
  providers: 'Métodos de acceso',
  providerButton: 'Iniciar sesión con {provider}',
  separator: 'o',
  email: 'Correo electrónico',
  password: 'Contraseña',
  passwordHint: 'Usa al menos 6 caracteres.',
  signIn: 'Iniciar sesión',
  signUp: 'Crear cuenta',
  resetPassword: 'Enviar enlace para restablecer la contraseña',
  requestLink: 'Enviar enlace de acceso',
  completeLink: 'Iniciar sesión con el enlace del correo',
  completeLinkHint: 'Introduce la dirección de correo que recibió este enlace.',
  backToSignIn: 'Volver al inicio de sesión',
  createAccount: 'Crear una cuenta',
  forgotPassword: '¿Olvidaste tu contraseña?',
  useEmailLink: 'Obtener un enlace de acceso',
  signingIn: 'Iniciando sesión…',
  signingUp: 'Creando cuenta…',
  resetting: 'Enviando enlace para restablecer la contraseña…',
  requestingLink: 'Enviando enlace de acceso…',
  resetConfirmation:
    'Si hay una cuenta con esta dirección, recibirás un enlace para restablecer tu contraseña.',
  linkConfirmation:
    'Si puedes acceder con esta dirección, recibirás un enlace de acceso.',
  stopWaiting: 'Dejar de esperar',
  stopped: 'Se ha detenido la espera. Puedes volver a intentarlo.',
  timedOut: 'La solicitud tardó demasiado. Vuelve a intentarlo.',
  loadFailed:
    'No se pudo cargar el formulario. Recarga la página y vuelve a intentarlo.',
  invalidEmail: 'Introduce una dirección de correo válida.',
  missingPassword: 'Introduce tu contraseña.',
  weakPassword: 'Elige una contraseña más segura y vuelve a intentarlo.',
  popupClosed:
    'Se cerró la ventana de inicio de sesión. Puedes volver a intentarlo.',
  popupBlocked:
    'Permite las ventanas emergentes para este sitio y vuelve a intentarlo.',
  differentCredential: 'Usa el método de acceso con el que creaste tu cuenta.',
  wrongPassword: 'Comprueba tu correo y contraseña y vuelve a intentarlo.',
  accountExists:
    'Si ya tienes una cuenta, inicia sesión o restablece tu contraseña.',
  tooManyAttempts:
    'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
  networkFailed: 'Comprueba la conexión y vuelve a intentarlo.',
  methodUnavailable: 'Este método de acceso no está disponible.',
  emailLinkInvalid:
    'Comprueba tu dirección de correo y vuelve a intentarlo. Si el enlace ha caducado, solicita uno nuevo.',
  resetFailed:
    'No se pudo enviar el enlace para restablecer la contraseña. Vuelve a intentarlo.',
  requestLinkFailed:
    'No se pudo enviar el enlace de acceso. Vuelve a intentarlo.',
  signupFailed: 'No se pudo crear tu cuenta. Vuelve a intentarlo.',
  signInFailed: 'No se pudo iniciar sesión. Vuelve a intentarlo.',
};

const de: SneatSignInLabels = {
  providers: 'Anmeldemethoden',
  providerButton: 'Mit {provider} anmelden',
  separator: 'oder',
  email: 'E-Mail-Adresse',
  password: 'Passwort',
  passwordHint: 'Verwende mindestens 6 Zeichen.',
  signIn: 'Anmelden',
  signUp: 'Konto erstellen',
  resetPassword: 'Link zum Zurücksetzen des Passworts senden',
  requestLink: 'Anmeldelink senden',
  completeLink: 'Mit dem Link aus der E-Mail anmelden',
  completeLinkHint:
    'Gib die E-Mail-Adresse ein, an die der Link gesendet wurde.',
  backToSignIn: 'Zurück zur Anmeldung',
  createAccount: 'Ein Konto erstellen',
  forgotPassword: 'Passwort vergessen?',
  useEmailLink: 'Anmeldelink anfordern',
  signingIn: 'Anmeldung läuft…',
  signingUp: 'Konto wird erstellt…',
  resetting: 'Link zum Zurücksetzen wird gesendet…',
  requestingLink: 'Anmeldelink wird gesendet…',
  resetConfirmation:
    'Wenn ein Konto mit dieser Adresse existiert, erhältst du einen Link zum Zurücksetzen des Passworts.',
  linkConfirmation:
    'Wenn du dich mit dieser Adresse anmelden kannst, erhältst du einen Anmeldelink.',
  stopWaiting: 'Warten beenden',
  stopped: 'Der Wartevorgang wurde beendet. Du kannst es erneut versuchen.',
  timedOut: 'Die Anfrage hat zu lange gedauert. Versuche es erneut.',
  loadFailed:
    'Die Anmeldung konnte nicht geladen werden. Lade die Seite neu und versuche es erneut.',
  invalidEmail: 'Gib eine gültige E-Mail-Adresse ein.',
  missingPassword: 'Gib dein Passwort ein.',
  weakPassword: 'Wähle ein stärkeres Passwort und versuche es erneut.',
  popupClosed:
    'Das Anmeldefenster wurde geschlossen. Du kannst es erneut versuchen.',
  popupBlocked: 'Erlaube Pop-ups für diese Website und versuche es erneut.',
  differentCredential:
    'Nutze die Anmeldemethode, mit der du dein Konto erstellt hast.',
  wrongPassword:
    'Überprüfe deine E-Mail-Adresse und dein Passwort und versuche es erneut.',
  accountExists:
    'Wenn du bereits ein Konto hast, melde dich an oder setze dein Passwort zurück.',
  tooManyAttempts: 'Zu viele Versuche. Warte kurz und versuche es erneut.',
  networkFailed: 'Überprüfe deine Internetverbindung und versuche es erneut.',
  methodUnavailable: 'Diese Anmeldemethode ist nicht verfügbar.',
  emailLinkInvalid:
    'Prüfe deine E-Mail-Adresse und versuche es erneut. Falls der Link abgelaufen ist, fordere einen neuen an.',
  resetFailed:
    'Der Link zum Zurücksetzen des Passworts konnte nicht gesendet werden. Versuche es erneut.',
  requestLinkFailed:
    'Der Anmeldelink konnte nicht gesendet werden. Versuche es erneut.',
  signupFailed: 'Dein Konto konnte nicht erstellt werden. Versuche es erneut.',
  signInFailed: 'Die Anmeldung ist fehlgeschlagen. Versuche es erneut.',
};

const fr: SneatSignInLabels = {
  providers: 'Modes de connexion',
  providerButton: 'Se connecter avec {provider}',
  separator: 'ou',
  email: 'Adresse e-mail',
  password: 'Mot de passe',
  passwordHint: 'Utilisez au moins 6 caractères.',
  signIn: 'Se connecter',
  signUp: 'Créer un compte',
  resetPassword: 'Envoyer le lien de réinitialisation du mot de passe',
  requestLink: 'Envoyer un lien de connexion',
  completeLink: 'Se connecter avec le lien reçu par e-mail',
  completeLinkHint:
    'Saisissez l’adresse e-mail à laquelle le lien a été envoyé.',
  backToSignIn: 'Retour à la connexion',
  createAccount: 'Créer un compte',
  forgotPassword: 'Mot de passe oublié ?',
  useEmailLink: 'Recevoir un lien de connexion',
  signingIn: 'Connexion…',
  signingUp: 'Création du compte…',
  resetting: 'Envoi du lien de réinitialisation…',
  requestingLink: 'Envoi du lien de connexion…',
  resetConfirmation:
    'Si un compte est associé à cette adresse, vous recevrez un lien de réinitialisation.',
  linkConfirmation:
    'Si cette adresse permet de se connecter, vous recevrez un lien de connexion.',
  stopWaiting: 'Arrêter d’attendre',
  stopped: 'L’attente a été interrompue. Vous pouvez réessayer.',
  timedOut: 'La demande a pris trop de temps. Réessayez.',
  loadFailed:
    'Le formulaire de connexion n’a pas pu être chargé. Actualisez la page et réessayez.',
  invalidEmail: 'Saisissez une adresse e-mail valide.',
  missingPassword: 'Saisissez votre mot de passe.',
  weakPassword: 'Choisissez un mot de passe plus sûr et réessayez.',
  popupClosed: 'La fenêtre de connexion a été fermée. Vous pouvez réessayer.',
  popupBlocked:
    'Autorisez les fenêtres contextuelles pour ce site et réessayez.',
  differentCredential:
    'Utilisez le mode de connexion avec lequel vous avez créé le compte.',
  wrongPassword:
    'Vérifiez votre adresse e-mail et votre mot de passe, puis réessayez.',
  accountExists:
    'Si vous avez déjà un compte, connectez-vous ou réinitialisez votre mot de passe.',
  tooManyAttempts: 'Trop de tentatives. Patientez un instant et réessayez.',
  networkFailed: 'Vérifiez votre connexion et réessayez.',
  methodUnavailable: 'Ce mode de connexion est indisponible.',
  emailLinkInvalid:
    'Vérifiez votre adresse e-mail et réessayez. Si le lien a expiré, demandez-en un nouveau.',
  resetFailed:
    'Le lien de réinitialisation du mot de passe n’a pas pu être envoyé. Réessayez.',
  requestLinkFailed: 'Le lien de connexion n’a pas pu être envoyé. Réessayez.',
  signupFailed: 'Votre compte n’a pas pu être créé. Réessayez.',
  signInFailed: 'La connexion a échoué. Réessayez.',
};

const ptBR: SneatSignInLabels = {
  providers: 'Métodos de acesso',
  providerButton: 'Entrar com {provider}',
  separator: 'ou',
  email: 'Endereço de e-mail',
  password: 'Senha',
  passwordHint: 'Use pelo menos 6 caracteres.',
  signIn: 'Entrar',
  signUp: 'Criar conta',
  resetPassword: 'Enviar link para redefinir a senha',
  requestLink: 'Enviar link de acesso',
  completeLink: 'Entrar com o link recebido por e-mail',
  completeLinkHint: 'Digite o endereço de e-mail que recebeu este link.',
  backToSignIn: 'Voltar para o login',
  createAccount: 'Criar uma conta',
  forgotPassword: 'Esqueceu a senha?',
  useEmailLink: 'Receber um link de acesso',
  signingIn: 'Entrando…',
  signingUp: 'Criando conta…',
  resetting: 'Enviando link para redefinir a senha…',
  requestingLink: 'Enviando link de acesso…',
  resetConfirmation:
    'Se houver uma conta com este endereço, você receberá um link para redefinir a senha.',
  linkConfirmation:
    'Se for possível entrar com este endereço, você receberá um link de acesso.',
  stopWaiting: 'Parar de esperar',
  stopped: 'A espera foi interrompida. Você pode tentar de novo.',
  timedOut: 'A solicitação demorou demais. Tente de novo.',
  loadFailed:
    'Não foi possível carregar o formulário. Recarregue a página e tente de novo.',
  invalidEmail: 'Digite um endereço de e-mail válido.',
  missingPassword: 'Digite sua senha.',
  weakPassword: 'Escolha uma senha mais forte e tente de novo.',
  popupClosed: 'A janela de login foi fechada. Você pode tentar de novo.',
  popupBlocked: 'Permita pop-ups para este site e tente de novo.',
  differentCredential: 'Use o método de acesso com que você criou a conta.',
  wrongPassword: 'Confira seu e-mail e sua senha e tente de novo.',
  accountExists: 'Se você já tem uma conta, entre ou redefina a senha.',
  tooManyAttempts: 'Muitas tentativas. Espere um pouco e tente de novo.',
  networkFailed: 'Confira sua conexão e tente de novo.',
  methodUnavailable: 'Este método de acesso está indisponível.',
  emailLinkInvalid:
    'Confira seu endereço de e-mail e tente de novo. Se o link tiver expirado, solicite um novo.',
  resetFailed:
    'Não foi possível enviar o link para redefinir a senha. Tente de novo.',
  requestLinkFailed: 'Não foi possível enviar o link de acesso. Tente de novo.',
  signupFailed: 'Não foi possível criar sua conta. Tente de novo.',
  signInFailed: 'Não foi possível entrar. Tente de novo.',
};

const labelsByLanguage: Readonly<Record<SneatLang, SneatSignInLabels>> = {
  en,
  es,
  de,
  fr,
  'pt-BR': ptBR,
  ru,
};

function isSupportedLanguage(lang: string): lang is SneatLang {
  return Object.hasOwn(labelsByLanguage, lang);
}

export function resolveSignInLabels(
  lang: string,
  overrides: Partial<SneatSignInLabels> = {},
): SneatSignInLabels {
  const primary = lang.trim().toLowerCase().split('-')[0];
  const language = primary === 'pt' ? 'pt-BR' : primary;
  const defaults = isSupportedLanguage(language)
    ? labelsByLanguage[language]
    : en;
  const labels = { ...defaults };
  for (const key of Object.keys(defaults) as SignInLabel[]) {
    const value = overrides[key];
    if (typeof value === 'string' && value.trim()) labels[key] = value.trim();
  }
  return labels;
}
