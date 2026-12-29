import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, type TextInput } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useAuth } from './auth-context';

export function LoginScreen() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (busy || !auth) return;
    const next = {
      email: email.trim() ? undefined : lt.auth.emailRequired,
      password: password ? undefined : lt.auth.passwordRequired,
    };
    setErrors(next);
    if (next.email || next.password) return;
    setBusy(true);
    const result = await auth.signIn(email, password);
    setBusy(false);
    if (result === 'wrong') setErrors({ form: lt.auth.wrongCredentials });
    else if (result === 'failed') setErrors({ form: lt.auth.failed });
    // on success the gate swaps this screen for the app
  };

  return (
    <Screen title={lt.auth.title}>
      <Text tone="textMuted">{lt.auth.intro}</Text>
      <TextField
        label={lt.auth.email}
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        ref={passwordRef}
        label={lt.auth.password}
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {errors.form ? (
        <Notice tone="danger" role="alert" style={styles.form}>
          {errors.form}
        </Notice>
      ) : null}
      <Button label={busy ? lt.auth.submitting : lt.auth.submit} onPress={submit} disabled={busy} fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({ form: { marginTop: SPACING.xs } });
