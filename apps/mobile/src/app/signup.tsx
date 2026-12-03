import { t } from '../ui/i18n';
import { useAppPreferences } from '../ui/preferences';
import { themeStyles, colors, space } from '../ui/theme';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import {
  signUpEmail,
  appOrigin,
  getAuthCapabilities,
  startSocial,
} from '../features/auth/auth-api';
import { AuthShell, Field, FormError, Note, TextLink, withNext } from '../features/auth/auth-ui';
import { safeNextPath } from '../features/auth/safe-next';
import { useAuthAction } from '../features/auth/use-auth-action';
import { Button } from '../ui/primitives';

const USERNAME_RE = /^[A-Za-z0-9_.]+$/;

export default function SignUp() {
  useAppPreferences();
  const { next: rawNext, error: oauthError } = useLocalSearchParams<{
    next?: string;
    error?: string;
  }>();
  const next = safeNextPath(rawNext);
  const { error, pending, run, setError } = useAuthAction();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [fieldError, setFieldError] = useState<{
    field: 'username' | 'email' | 'password' | 'confirm';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    void getAuthCapabilities()
      .then(({ google }) => {
        if (active) setGoogleAvailable(google === true);
      })
      .catch(() => {
        // Email signup remains available if provider discovery fails.
      });
    return () => {
      active = false;
    };
  }, []);

  const errorFor = (field: NonNullable<typeof fieldError>['field']) =>
    fieldError?.field === field ? t(fieldError.message) : null;

  const editField =
    (field: NonNullable<typeof fieldError>['field'], setValue: (value: string) => void) =>
    (value: string) => {
      setValue(value);
      setFieldError((current) => (current?.field === field ? null : current));
    };

  const onSubmit = async () => {
    if (pending) return;
    setError(null);
    setFieldError(null);
    const name = username.trim();
    const mail = email.trim();
    if (name.length < 3 || name.length > 30 || !USERNAME_RE.test(name)) {
      setFieldError({
        field: 'username',
        message: 'Tên đăng nhập 3-30 ký tự: chữ, số, dấu _ và dấu chấm',
      });
      return;
    }
    if (!mail.includes('@')) {
      setFieldError({ field: 'email', message: 'Email không hợp lệ' });
      return;
    }
    if (password.length < 8) {
      setFieldError({ field: 'password', message: 'Mật khẩu cần ít nhất 8 ký tự' });
      return;
    }
    if (password !== confirm) {
      setFieldError({ field: 'confirm', message: 'Mật khẩu nhập lại không khớp' });
      return;
    }
    const ok = await run(() =>
      signUpEmail({
        email: mail,
        password,
        username: name,
        name,
        callbackURL: `${appOrigin()}${next || '/'}`,
      }),
    );
    if (ok) {
      const params = new URLSearchParams({ email: mail });
      if (next) params.set('next', next);
      router.replace(`/check-email?${params.toString()}` as never);
    }
  };

  return (
    <AuthShell title={t('Tạo tài khoản')} prominentTitle next={next}>
      <Stack.Screen options={{ title: t('Đăng ký') }} />
      {googleAvailable ? (
        <>
          <Button
            label={t('Tiếp tục với Google')}
            tone="ghost"
            disabled={pending}
            onPress={() => {
              setFieldError(null);
              void run(() =>
                startSocial(
                  'sign-in/social',
                  `${appOrigin()}${next || '/'}`,
                  `${appOrigin()}${withNext('/signup', next)}`,
                ),
              );
            }}
          />
          <View style={styles.divider}>
            <View style={styles.rule} />
            <Text style={styles.dividerText}>{t('Hoặc đăng ký bằng email')}</Text>
            <View style={styles.rule} />
          </View>
        </>
      ) : null}
      <View style={styles.form}>
        <Field
          label={t('Tên đăng nhập')}
          value={username}
          onChangeText={editField('username', setUsername)}
          error={errorFor('username')}
          maxLength={30}
          autoComplete="username"
          textContentType="username"
          hint={t('Chữ, số, dấu _ và dấu chấm')}
        />
        <Field
          label="Email"
          value={email}
          onChangeText={editField('email', setEmail)}
          error={errorFor('email')}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
        />
        <Field
          label={t('Mật khẩu')}
          value={password}
          onChangeText={editField('password', setPassword)}
          error={errorFor('password')}
          hint={t('Mật khẩu cần ít nhất 8 ký tự')}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
        />
        <Field
          label={t('Nhập lại mật khẩu')}
          value={confirm}
          onChangeText={editField('confirm', setConfirm)}
          error={errorFor('confirm')}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          onSubmitEditing={() => void onSubmit()}
        />
        <FormError
          message={
            error ??
            (oauthError ? t('Không thể tiếp tục với Google. Hãy thử lại hoặc dùng email.') : null)
          }
        />
        <Button
          label={pending ? t('Đang xử lý…') : t('Đăng ký')}
          disabled={pending}
          onPress={() => void onSubmit()}
        />
        <Note>{t('Cần xác minh email trước khi đăng nhập.')}</Note>
        <Note>
          {t('Đã có tài khoản?')}{' '}
          <TextLink href={withNext('/login', next)}>{t('Đăng nhập')}</TextLink>
        </Note>
      </View>
    </AuthShell>
  );
}

const styles = themeStyles(() =>
  StyleSheet.create({
    form: { gap: space.md },
    divider: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    dividerText: { color: colors.muted, fontSize: 13 },
    rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  }),
);
