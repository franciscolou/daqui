import { useState } from 'react';
import { User } from '../data/mock';
import { api } from '../lib/api';
import { trackClick } from '../lib/analytics';
import { useT } from '../lib/i18n';
import ConfirmModal from './ConfirmModal';

/**
 * Confirmação de bloquear/desbloquear `user` (decide pelo `user.isBlocked`
 * atual). Usado no "..." do perfil, nos detalhes da conversa, no aviso do
 * chat bloqueado e na lista de Configurações. `onChange` recebe o novo estado.
 */
export default function BlockUserModal({
  user,
  visible,
  onClose,
  onChange,
}: {
  user: Pick<User, 'id' | 'name' | 'isBlocked'> | null;
  visible: boolean;
  onClose: () => void;
  onChange?: (isBlocked: boolean) => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const blocking = !user?.isBlocked;
  const name = user?.name ?? '';

  const confirm = async () => {
    if (!user) return;
    setBusy(true);
    setError(false);
    try {
      if (blocking) await api.blockUser(user.id);
      else await api.unblockUser(user.id);
      trackClick(blocking ? 'user_block' : 'user_unblock');
      onChange?.(blocking);
      onClose();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmModal
      visible={visible && !!user}
      title={t(blocking ? 'block.confirmTitle' : 'block.unblockConfirmTitle', { name })}
      message={error ? t('block.error') : t(blocking ? 'block.confirmMessage' : 'block.unblockConfirmMessage', { name })}
      confirmLabel={t(blocking ? 'block.block' : 'block.unblock')}
      destructive={blocking}
      loading={busy}
      onConfirm={confirm}
      onClose={() => {
        setError(false);
        onClose();
      }}
    />
  );
}
