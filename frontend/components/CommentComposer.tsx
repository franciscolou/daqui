import { RefObject, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Palette } from '../constants/Colors';
import { api } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';
import { submitOnEnter } from '../lib/keyboard';
import { isDesktopBrowser } from '../lib/platform';
import ActionMenu from './ActionMenu';
import MentionInput from './MentionInput';
import { ROUND_ICON_HIT } from '../lib/iconHit';

/**
 * Campo de comentário do rodapé da tela de post e de anúncio: aviso de
 * "respondendo a", foto anexada (câmera/galeria, enviada na hora), texto com
 * menções e enviar. `onSubmit` recebe o texto e a foto; devolve `true` se
 * publicou (aí o campo limpa) — falha mantém o texto para nova tentativa.
 */
export default function CommentComposer({
  avatar,
  inputRef,
  replyingToName,
  onCancelReply,
  onSubmit,
  cooldown = 0,
  cooldownLabel,
}: {
  avatar?: string;
  inputRef: RefObject<TextInput | null>;
  replyingToName?: string | null;
  onCancelReply: () => void;
  onSubmit: (content: string, imageUrl?: string) => Promise<boolean>;
  // Limite de comentários estourado (429): botão vira relógio até liberar.
  cooldown?: number;
  cooldownLabel?: string;
}) {
  const { t } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  // Foto anexada ao comentário em digitação (câmera ou galeria).
  const [imageDraft, setImageDraft] = useState<{ localUri: string; url?: string; uploading: boolean } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [attachMenuVisible, setAttachMenuVisible] = useState(false);

  // Anexa foto (câmera no nativo, galeria em qualquer plataforma —
  // expo-image-picker não suporta câmera na web).
  const pickImage = async (source: 'camera' | 'library') => {
    setImageError(null);
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setImageError(source === 'camera' ? t('postDetail.cameraPermission') : t('postDetail.mediaPermission'));
        return;
      }
      const res =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (res.canceled) return;

      const asset = res.assets[0];
      const localUri = asset.uri;
      setImageDraft({ localUri, uploading: true });
      try {
        const uploaded = await api.uploadCommentAttachment({
          uri: asset.uri,
          mimeType: asset.mimeType ?? undefined,
          fileName: asset.fileName ?? undefined,
        });
        setImageDraft({ localUri, url: uploaded.url, uploading: false });
      } catch {
        setImageDraft(null);
        setImageError(t('postDetail.imageUploadError'));
      }
    } catch {
      setImageError(t('postDetail.imageLoadError'));
    }
  };

  // No desktop web, abre o seletor diretamente: o atributo `capture` usado
  // pelo expo-image-picker não garante acesso à webcam nesses navegadores.
  const openAttach = () => {
    setImageError(null);
    if (isDesktopBrowser()) {
      void pickImage('library');
      return;
    }
    setAttachMenuVisible(true);
  };

  const submit = async () => {
    const content = text.trim();
    const imageUrl = imageDraft?.url;
    if ((!content && !imageUrl) || sending || imageDraft?.uploading) return;
    setSending(true);
    try {
      if (await onSubmit(content, imageUrl)) {
        setText('');
        setImageDraft(null);
      }
    } finally {
      setSending(false);
    }
  };

  const disabled = (!text.trim() && !imageDraft?.url) || sending || !!imageDraft?.uploading || cooldown > 0;

  return (
    <>
      {!!replyingToName && (
        <View style={styles.replyBanner}>
          <Ionicons name="arrow-undo" size={14} color={Colors.primary} />
          <Text style={styles.replyBannerText} numberOfLines={1}>
            {t('postDetail.replyingTo', { name: replyingToName })}
          </Text>
          <TouchableOpacity style={ROUND_ICON_HIT} onPress={onCancelReply} hitSlop={10}>
            <Ionicons name="close" size={16} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>
      )}

      {!!imageDraft && (
        <View style={styles.imagePreviewRow}>
          <View style={styles.imagePreviewWrap}>
            <Image source={{ uri: imageDraft.localUri }} style={styles.imagePreview} resizeMode="cover" />
            {imageDraft.uploading && (
              <View style={styles.imagePreviewOverlay}>
                <ActivityIndicator color="#fff" size="small" />
              </View>
            )}
            {/* O position:absolute vive num View simples, não no
                TouchableOpacity — nesta build, as classes internas de
                estado (cursor/touchAction) do próprio Touchable empatam
                em especificidade com "position: absolute" e vencem por
                ordem de inserção, jogando o botão pro fluxo normal (canto
                errado) em vez de flutuar no canto (ver mesmo comentário
                em components/ChatView.tsx). */}
            <View style={styles.imagePreviewRemoveWrap}>
              <TouchableOpacity
                style={styles.imagePreviewRemove}
                onPress={() => setImageDraft(null)}
                disabled={imageDraft.uploading}
                hitSlop={8}
              >
                <Ionicons name="close" size={12} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
      {!!imageError && <Text style={styles.imageErrorText}>{imageError}</Text>}

      <View style={styles.composer}>
        <Image source={{ uri: avatar }} style={styles.composerAvatar} />
        <MentionInput
          inputRef={inputRef}
          containerStyle={styles.composerInputWrap}
          style={[styles.composerInput, styles.composerInputInner]}
          dropdownDirection="up"
          placeholder={
            replyingToName
              ? t('postDetail.replyPlaceholder', { name: replyingToName })
              : t('postDetail.commentPlaceholder')
          }
          placeholderTextColor={Colors.textTertiary}
          value={text}
          onChangeText={setText}
          multiline
          onKeyPress={submitOnEnter(submit)}
        />
        <TouchableOpacity style={styles.attachBtn} onPress={openAttach} hitSlop={8}>
          <Ionicons name="image-outline" size={20} color={Colors.textTertiary} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={submit}
          disabled={disabled}
          style={[styles.sendBtn, disabled && styles.sendBtnDisabled]}
          accessibilityLabel={cooldown > 0 ? cooldownLabel : undefined}
        >
          {sending ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : cooldown > 0 ? (
            <Ionicons name="time-outline" size={16} color="#fff" />
          ) : (
            <Ionicons name="send" size={16} color="#fff" />
          )}
        </TouchableOpacity>
      </View>

      <ActionMenu
        visible={attachMenuVisible}
        onClose={() => setAttachMenuVisible(false)}
        options={[
          {
            key: 'camera',
            label: t('postDetail.takePhoto'),
            icon: 'camera-outline',
            onPress: () => pickImage('camera'),
          },
          {
            key: 'library',
            label: t('postDetail.chooseFromLibrary'),
            icon: 'image-outline',
            onPress: () => pickImage('library'),
          },
        ]}
      />
    </>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: Colors.primaryFaint,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  replyBannerText: { flex: 1, fontSize: 13, color: Colors.primary, fontWeight: '600' },

  imagePreviewRow: {
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: Colors.surface,
  },
  imagePreviewWrap: { position: 'relative', width: 64, height: 64 },
  imagePreview: { width: 64, height: 64, borderRadius: 12, backgroundColor: Colors.border },
  imagePreviewOverlay: {
    position: 'absolute',
    inset: 0,
    borderRadius: 12,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  } as any,
  imagePreviewRemoveWrap: { position: 'absolute', top: -6, right: -6, width: 20, height: 20 },
  imagePreviewRemove: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageErrorText: {
    fontSize: 12,
    color: Colors.error,
    paddingHorizontal: 16,
    paddingTop: 6,
    backgroundColor: Colors.surface,
  },

  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  composerAvatar: { width: 32, height: 32, borderRadius: 16 },
  // Mesma caixa 38×38 do sendBtn — garante que os dois ícones fiquem
  // exatamente na mesma altura em vez de só aproximarem por padding.
  attachBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  composerInput: {
    flex: 1,
    maxHeight: 100,
    backgroundColor: Colors.background,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14,
    color: Colors.text,
    outlineStyle: 'none',
  } as any,
  // MentionInput embrulha o campo num wrapper; ele ocupa a vaga flex:1 da
  // linha e o input interno preenche a largura (sem flex vertical).
  composerInputWrap: { flex: 1 },
  composerInputInner: { flex: 0, alignSelf: 'stretch' },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: Colors.textTertiary, opacity: 0.5 },
});
