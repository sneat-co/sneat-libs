import { AUTH_UI_LABEL_SETS } from '../lib/i18n/auth-ui-labels';
import { resolveSignInLabels, type SignInLabel } from './sign-in-labels';

describe('Web Component sign-in labels', () => {
  const english = resolveSignInLabels('en');
  const labelKeys = Object.keys(english) as SignInLabel[];

  it.each(Object.keys(AUTH_UI_LABEL_SETS))(
    'supplies every label in %s',
    (lang) => {
      const labels = resolveSignInLabels(lang);
      expect(Object.keys(labels)).toEqual(labelKeys);
      for (const key of labelKeys) {
        expect(labels[key], `${lang}.${key}`).toBeTruthy();
        if (lang !== 'en')
          expect(labels[key], `${lang}.${key}`).not.toBe(english[key]);
      }
      expect(labels.providerButton).toContain('{provider}');
    },
  );

  it('resolves language tags and falls back when a language or override is unavailable', () => {
    expect(resolveSignInLabels(' pt-br ')).toEqual(
      resolveSignInLabels('pt-BR'),
    );
    expect(resolveSignInLabels('es-MX')).toEqual(resolveSignInLabels('es'));
    expect(resolveSignInLabels('ja')).toEqual(english);
    expect(resolveSignInLabels('constructor')).toEqual(english);
    expect(
      resolveSignInLabels('de', { signIn: ' ', password: ' Kennwort ' }),
    ).toMatchObject({
      signIn: resolveSignInLabels('de').signIn,
      password: 'Kennwort',
    });
  });
});
