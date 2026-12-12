import { useState } from 'react';
import { api, ApiError } from './api';
import { useT } from './i18n';

// Lógica de "esqueci a senha" (pedir o link por e-mail) e de redefinir a senha
// (a partir do ?token= do link), compartilhada entre as telas avulsas
// app/(auth)/forgot-password.tsx / reset-password.tsx e os painéis embutidos
// em app/(auth)/welcome.tsx (versão desktop) — mesmo padrão de useLoginFlow.
export function useForgotPasswordFlow() {
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);
    if (!email.trim()) {
      setError(t('auth.forgotPassword.emailRequired'));
      return;
    }
    setSubmitting(true);
    try {
      await api.forgotPassword(email.trim());
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.forgotPassword.genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  // Volta ao formulário (ex.: reabrir o painel no desktop depois de já ter
  // enviado), mantendo o e-mail digitado.
  const reset = () => {
    setSent(false);
    setError(null);
  };

  return { email, setEmail, submitting, error, sent, handleSubmit, reset };
}

export function useResetPasswordFlow(token: string | undefined) {
  const { t } = useT();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async () => {
    if (submitting || !token) return;
    setError(null);
    if (password.length < 6) {
      setError(t('auth.resetPassword.tooShort'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('auth.resetPassword.mismatch'));
      return;
    }
    setSubmitting(true);
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('auth.resetPassword.genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    password, setPassword, confirmPassword, setConfirmPassword,
    showPassword, setShowPassword, submitting, error, done, handleSubmit,
  };
}
