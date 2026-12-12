import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import DaquiMark from '../../components/DaquiMark';
import GoogleSignInButton from '../../components/GoogleSignInButton';
import { Colors } from '../../constants/Colors';
import { useT } from '../../lib/i18n';
import { submitOnEnter } from '../../lib/keyboard';
import { goBack } from '../../lib/navigation';
import { useAuth } from '../../lib/auth';
import { useLoginFlow } from '../../lib/useLoginFlow';

export default function LoginScreen() {
  const { t } = useT();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const {
    email, setEmail, password, setPassword, showPassword, setShowPassword,
    submitting, error, mode, code, onCodeChange, resending, resent,
    handleLogin, handleVerify, handleResend, cancelSecondStep,
  } = useLoginFlow();
  const { loginWithGoogle } = useAuth();
  const [googleError, setGoogleError] = useState<string | null>(null);

  const handleGoogleToken = async (idToken: string) => {
    setGoogleError(null);
    try {
      const result = await loginWithGoogle(idToken);
      if (result.status === 'needs_username') {
        router.push({ pathname: '/(auth)/google-username', params: { ticket: result.ticket, name: result.name } });
      } else {
        router.replace('/(tabs)');
      }
    } catch {
      setGoogleError(t('auth.login.googleError'));
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.scrollOuter}
        contentContainerStyle={[styles.scroll, isWide && styles.scrollWide]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, isWide && styles.cardWide]}>
          {/* Header gradiente */}
          <LinearGradient
            colors={['#0D2918', '#15803D']}
            style={[styles.header, isWide && styles.headerWide]}
          >
            <TouchableOpacity style={styles.backBtn} onPress={() => goBack('/(auth)/welcome')}>
              <Ionicons name="chevron-back" size={20} color="#fff" />
            </TouchableOpacity>

            <View style={styles.logoRow}>
              <View style={styles.logoIcon}>
                <DaquiMark size={18} color={Colors.primary} />
              </View>
              <Text style={styles.logoText}>daqui</Text>
            </View>

            <Text style={styles.headerTitle}>
              {mode === '2fa' ? t('auth.login.twoFaTitle')
                : mode === 'verify' ? t('auth.login.verifyTitle')
                : t('auth.login.title')}
            </Text>
            <Text style={styles.headerSubtitle}>
              {mode === '2fa' ? t('auth.login.twoFaSubtitle')
                : mode === 'verify' ? t('auth.login.verifySubtitle')
                : t('auth.login.subtitle')}
            </Text>
          </LinearGradient>

          {/* Formulário */}
          <View style={styles.form}>
            {mode !== 'login' ? (
              <View>
                <View style={styles.twoFaIntro}>
                  <Ionicons
                    name={mode === '2fa' ? 'shield-checkmark' : 'mail-open-outline'}
                    size={22}
                    color={Colors.primary}
                  />
                  <Text style={styles.twoFaText}>
                    {mode === '2fa'
                      ? t('auth.login.twoFaCodeHintApp')
                      : t('auth.login.twoFaCodeHintEmail')}
                  </Text>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>{t('auth.login.verificationCode')}</Text>
                  <View style={styles.inputWrapper}>
                    <Ionicons name="keypad-outline" size={18} color={Colors.textTertiary} style={styles.inputIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder="000000"
                      placeholderTextColor={Colors.textTertiary}
                      value={code}
                      onChangeText={onCodeChange}
                      keyboardType="number-pad"
                      maxLength={6}
                      autoFocus
                      onKeyPress={submitOnEnter(handleVerify)}
                      onSubmitEditing={handleVerify}
                    />
                  </View>
                </View>

                {mode === 'verify' && (
                  <TouchableOpacity onPress={handleResend} disabled={resending} style={styles.forgotBtn}>
                    <Text style={styles.forgotText}>
                      {resending ? t('auth.login.resending') : resent ? t('auth.login.resent') : t('auth.login.resendCode')}
                    </Text>
                  </TouchableOpacity>
                )}

                {error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={Colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.btnPrimary, submitting && styles.btnDisabled]}
                  onPress={handleVerify}
                  activeOpacity={0.85}
                  disabled={submitting}
                >
                  <LinearGradient
                    colors={Colors.gradient.primary}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.btnGradient}
                  >
                    {submitting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <>
                        <Text style={styles.btnText}>{t('auth.login.verify')}</Text>
                        <Ionicons name="arrow-forward" size={18} color="#fff" />
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity style={styles.altRow} onPress={cancelSecondStep}>
                  <Text style={styles.altLink}>{t('auth.login.backToLogin')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
            <>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.login.email')}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="mail-outline" size={18} color={Colors.textTertiary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('auth.emailPlaceholder')}
                  placeholderTextColor={Colors.textTertiary}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onKeyPress={submitOnEnter(handleLogin)}
                  onSubmitEditing={handleLogin}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{t('auth.login.password')}</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="lock-closed-outline" size={18} color={Colors.textTertiary} style={styles.inputIcon} />
                <TextInput
                  style={styles.inputFlex}
                  placeholder={t('auth.login.passwordPlaceholder')}
                  placeholderTextColor={Colors.textTertiary}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  onKeyPress={submitOnEnter(handleLogin)}
                  onSubmitEditing={handleLogin}
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn} id="password-eye-no-hover-login">
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={18}
                    color={Colors.textTertiary}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Sem o realce global de hover (ver #login-forgot-password-no-hover
                em lib/globalStyles.web.ts) — é um link de texto. */}
            <Pressable
              nativeID="login-forgot-password-no-hover"
              style={({ pressed }) => [styles.forgotBtn, pressed && { opacity: 0.6 }]}
              onPress={() => router.push('/(auth)/forgot-password')}
            >
              <Text style={styles.forgotText}>{t('auth.login.forgotPassword')}</Text>
            </Pressable>

            {error && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={Colors.error} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.btnPrimary, submitting && styles.btnDisabled]}
              onPress={handleLogin}
              activeOpacity={0.85}
              disabled={submitting}
            >
              <LinearGradient
                colors={Colors.gradient.primary}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.btnGradient}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={styles.btnText}>{t('auth.login.signIn')}</Text>
                    <Ionicons name="arrow-forward" size={18} color="#fff" />
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>{t('auth.login.orContinueWith')}</Text>
              <View style={styles.dividerLine} />
            </View>

            {googleError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={Colors.error} />
                <Text style={styles.errorText}>{googleError}</Text>
              </View>
            )}

            <View style={styles.socialRow}>
              <GoogleSignInButton
                style={styles.socialBtn}
                textStyle={styles.socialText}
                onIdToken={handleGoogleToken}
                onError={setGoogleError}
              />
            </View>

            <View style={styles.altRow}>
              <Text style={styles.altText}>{t('auth.login.noAccount')}</Text>
              <TouchableOpacity style={styles.altLinkBtn} onPress={() => router.replace('/(auth)/signup')}>
                <Text style={styles.altLink}>{t('auth.login.signUpLink')}</Text>
              </TouchableOpacity>
            </View>
            </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#F0FDF4',
  },
  scrollOuter: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  scrollWide: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },

  // Card
  card: {
    backgroundColor: Colors.surface,
    overflow: 'hidden',
  },
  cardWide: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 24,
    ...Colors.shadow.lg,
  },

  // Header
  header: {
    paddingTop: 56,
    paddingBottom: 32,
    paddingHorizontal: 28,
  },
  headerWide: {
    paddingTop: 36,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  logoIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -0.5,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.6)',
    marginTop: 4,
  },

  // Form
  form: {
    padding: 28,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 7,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingHorizontal: 13,
    height: 50,
  },
  inputIcon: { marginRight: 9 },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.text,
  },
  inputFlex: {
    flex: 1,
    fontSize: 15,
    color: Colors.text,
  },
  eyeBtn: { padding: 4, borderRadius: 8 },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: 22,
    marginTop: -4,
  },
  forgotText: {
    fontSize: 13,
    color: Colors.primaryDark,
    fontWeight: '600',
  },
  btnPrimary: {
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 24,
    ...Colors.shadow.md,
  },
  btnDisabled: { opacity: 0.7 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: Colors.error + '12',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.error, fontWeight: '500' },
  btnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  btnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '500' },
  socialRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 28,
  },
  socialBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    paddingVertical: 13,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  socialText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  altRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  altText: { fontSize: 14, color: Colors.textSecondary },
  altLinkBtn: { borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2, marginHorizontal: -4, marginVertical: -2 },
  altLink: { fontSize: 14, color: Colors.primaryDark, fontWeight: '700' },

  twoFaIntro: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.primaryFaint,
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  twoFaText: { flex: 1, fontSize: 13, color: Colors.primaryDark, lineHeight: 18 },
});
