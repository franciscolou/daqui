import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Calendar, LocaleConfig } from 'react-native-calendars';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useState } from 'react';
import { Palette } from '../../constants/Colors';
import { DESKTOP_BREAKPOINT, MAX_POST_MEDIA, SALE_MIN_PHOTOS, SALE_PRODUCT_NAME_MAX_LENGTH } from '../../constants/config';
import { CATEGORIES, PostCategory } from '../../data/mock';
import { trackClick } from '../../lib/analytics';
import { useRateLimitCooldown } from '../../lib/rateLimit';
import { api, ApiError, ImportantQuota } from '../../lib/api';
import { invalidateMapPins } from '../../lib/mapPinsCache';
import { useAuth } from '../../lib/auth';
import { getDeviceCoords } from '../../lib/location';
import { useTheme, useThemedStyles } from '../../lib/theme';
import WideLayout from '../../components/WideLayout';
import LocationPickerModal from '../../components/LocationPickerModal';
import LocationAutocompleteInput from '../../components/LocationAutocompleteInput';
import MentionInput from '../../components/MentionInput';
import PollEditor, {
  PollDraft,
  emptyPollDraft,
  pollDraftValid,
  cleanPollOptions,
  buildClosesAt,
  maskTime,
} from '../../components/PollEditor';
import EventTypeSelect from '../../components/EventTypeSelect';
import { router } from 'expo-router';
import { goBack } from '../../lib/navigation';
import { useT } from '../../lib/i18n';
import { activeLocale } from '../../lib/time';

// Calendário em português
LocaleConfig.locales['pt-br'] = {
  monthNames: [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
  ],
  monthNamesShort: [
    'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
    'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
  ],
  dayNames: [
    'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
    'Quinta-feira', 'Sexta-feira', 'Sábado',
  ],
  dayNamesShort: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
  today: 'Hoje',
};
LocaleConfig.locales.en = {
  monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  monthNamesShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  dayNames: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  dayNamesShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  today: 'Today',
};
LocaleConfig.defaultLocale = 'pt-br';

const CREATE_CATEGORIES = CATEGORIES.filter((c) => c.key !== 'todos');

interface DraftMedia {
  localUri: string;
  type: 'image' | 'video';
  url?: string; // preenchido quando o upload termina
  uploading: boolean;
}

// Máscara de moeda BR: trata a entrada como centavos e formata com vírgula.
function maskPrice(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  const cents = parseInt(digits, 10);
  return (cents / 100).toLocaleString(activeLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// "X dias (12 de setembro)" até a cota mensal de posts importantes renovar.
function formatQuotaReset(resetsAtIso: string, locale: string, dayLabel: (count: number) => string): string {
  const resetDate = new Date(resetsAtIso);
  const days = Math.max(1, Math.ceil((resetDate.getTime() - Date.now()) / 86400000));
  const label = resetDate.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  return `${dayLabel(days)} (${label})`;
}

export default function PublishScreen() {
  const { t, i18n } = useT();
  useEffect(() => {
    LocaleConfig.defaultLocale = i18n.language.startsWith('en') ? 'en' : 'pt-br';
  }, [i18n.language]);
  const { user } = useAuth();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;
  const [selectedCategory, setSelectedCategory] = useState<PostCategory | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isImportant, setIsImportant] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cota mensal de posts importantes — consultada ao abrir a tela pra já
  // desabilitar o toggle (com o motivo) em vez de deixar o usuário tentar
  // publicar e só então descobrir que estourou o limite.
  const [importantQuota, setImportantQuota] = useState<ImportantQuota | null>(null);
  useEffect(() => {
    api.getImportantQuota().then(setImportantQuota).catch(() => {});
  }, []);
  const importantQuotaExhausted = !!importantQuota && importantQuota.remaining <= 0;

  // Conta empresarial sem bairro de atuação: o post vai pro bairro do local
  // marcado nele ou, sem local, pro bairro onde o aparelho está agora (o
  // mesmo "perto de mim" do feed — só usado como destino, não fica gravado).
  const needsTarget = user?.accountType === 'business' && !user?.neighborhood;
  const [targetNeighborhood, setTargetNeighborhood] = useState<string | null>(null);
  const [targetStatus, setTargetStatus] = useState<'idle' | 'locating' | 'error'>(
    needsTarget ? 'locating' : 'idle',
  );
  useEffect(() => {
    if (!needsTarget) return;
    let cancelled = false;
    getDeviceCoords()
      .then((c) => api.reportPresence(c.latitude, c.longitude))
      .then((res) => {
        if (cancelled) return;
        setTargetNeighborhood(res.neighborhood);
        setTargetStatus('idle');
      })
      .catch(() => { if (!cancelled) setTargetStatus('error'); });
    return () => { cancelled = true; };
  }, [needsTarget]);

  // Campos específicos por categoria
  const [location, setLocationRaw] = useState('');
  // `valid` só é alcançado escolhendo uma sugestão do autocomplete ou um ponto
  // no mapa — nunca só digitando (ver LocationAutocompleteInput/LocationPickerModal).
  const [locationStatus, setLocationStatus] = useState<'idle' | 'valid'>('idle');
  // Coordenadas já resolvidas na escolha (autocomplete ou mapa) — mandadas
  // junto pro backend pra não regeocodificar `location` do zero ao publicar
  // (o que perderia a precisão do HERE, se foi o provedor usado na busca).
  const [locationCoords, setLocationCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [eventDates, setEventDates] = useState<string[]>([]);
  const [allDay, setAllDay] = useState(false);
  const [eventTime, setEventTime] = useState('');
  const [eventEndTime, setEventEndTime] = useState('');
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [price, setPrice] = useState('');
  const [priceNegotiable, setPriceNegotiable] = useState(false);
  const [productName, setProductName] = useState('');
  const [saleVisibility, setSaleVisibility] = useState<'neighborhood' | 'public'>('neighborhood');
  const [media, setMedia] = useState<DraftMedia[]>([]); // até 10 fotos/vídeos
  const [pollDraft, setPollDraft] = useState<PollDraft>(emptyPollDraft());
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);

  // Ao editar o endereço à mão, a escolha anterior deixa de valer — só volta
  // a ficar `valid` escolhendo de novo uma sugestão ou um ponto no mapa.
  const setLocation = (v: string) => {
    setLocationRaw(v);
    setLocationStatus('idle');
    setLocationCoords(null);
  };

  // Endereço confirmado (sugestão do autocomplete ou ponto escolhido no
  // mapa — os dois já saem filtrados pro bairro do usuário, então não precisa
  // geocodificar de novo aqui).
  const confirmLocation = (address: string, coords?: { latitude: number; longitude: number }) => {
    setLocationRaw(address);
    setLocationStatus('valid');
    setLocationCoords(coords ?? null);
  };

  const handlePickLocation = (address: string, coords?: { latitude: number; longitude: number }) => {
    confirmLocation(address, coords);
    setLocationPickerOpen(false);
  };

  // Centro inicial do mapa de seleção: coordenadas do usuário (mesmas usadas
  // na tela Mapa) ou o centro de São Paulo como fallback.
  const pickerCenter = useMemo(
    () =>
      user?.latitude != null && user?.longitude != null
        ? { latitude: user.latitude, longitude: user.longitude }
        : { latitude: -23.5505, longitude: -46.6333 },
    [user],
  );

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const markedDates = useMemo(() => {
    const marks: Record<string, { selected: boolean; selectedColor: string }> = {};
    for (const d of eventDates) {
      marks[d] = { selected: true, selectedColor: Colors.category.evento ?? Colors.primary };
    }
    return marks;
  }, [eventDates, Colors]);

  const toggleDate = (day: string) => {
    setEventDates((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  };

  // Horários do evento: ambos opcionais, mas o que for preenchido precisa
  // ser um HH:MM válido, e o fim só vale junto de um início (o fim pode ser
  // "antes" do início — evento que vira a madrugada).
  const isValidTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const eventTimesValid =
    allDay ||
    ((!eventTime || isValidTime(eventTime)) &&
      (!eventEndTime || isValidTime(eventEndTime)) &&
      (!eventEndTime || !!eventTime));

  // Converte a string mascarada ("1.234,56") em número.
  const priceNumber = () => activeLocale().startsWith('en')
    ? parseFloat(price.replace(/,/g, ''))
    : parseFloat(price.replace(/\./g, '').replace(',', '.'));
  const priceValid = priceNegotiable || priceNumber() > 0;

  // Vendas: nome do produto obrigatório e ao menos SALE_MIN_PHOTOS fotos
  // (vídeo não conta) — ver services/post.py::create_post no backend.
  const productNameValid = selectedCategory !== 'venda' || productName.trim().length > 0;
  const salePhotoCount = media.filter((m) => m.type === 'image' && m.url).length;
  const salePhotoValid = selectedCategory !== 'venda' || salePhotoCount >= SALE_MIN_PHOTOS;

  // Requisitos extras por categoria
  const categoryValid =
    selectedCategory === 'venda'
      ? priceValid && productNameValid && salePhotoValid
      : selectedCategory === 'evento'
      ? eventDates.length > 0 && eventTypes.length > 0 && eventTimesValid
      : selectedCategory === 'enquete'
      ? pollDraftValid(pollDraft)
      : true;

  // Título é obrigatório em Eventos e Vendas.
  const titleValid = (selectedCategory !== 'evento' && selectedCategory !== 'venda') || title.trim().length > 0;
  // A mensagem é obrigatória (basta não estar vazia) exceto em Eventos e Vendas.
  const contentValid = selectedCategory === 'evento' || selectedCategory === 'venda' || content.trim().length > 0;

  // Local digitado mas nunca confirmado (nem por sugestão, nem pelo mapa)
  // bloqueia a publicação — evita mandar um texto vago/não geocodificado.
  const locationOk = !location.trim() || locationStatus === 'valid';

  // Bloqueado por limite de posts (429 do backend): botão fica em "Aguarde" até liberar.
  const publishCooldown = useRateLimitCooldown('posts.create');

  const targetOk = !needsTarget || !!locationCoords || !!targetNeighborhood;
  const canPublish =
    !!selectedCategory && titleValid && contentValid && categoryValid &&
    locationOk && targetOk && !media.some((m) => m.uploading) && !publishing && publishCooldown === 0;

  // Mensagem explicando por que o botão está desabilitado (ajuda o usuário).
  const disabledReason = (() => {
    if (publishCooldown > 0) return t('rateLimit.cooldownButton');
    if (!selectedCategory) return t('publish.validation.category');
    if (!titleValid)
      return t(selectedCategory === 'venda' ? 'publish.validation.saleTitle' : 'publish.validation.eventName');
    if (media.some((m) => m.uploading)) return t('publish.validation.uploading');
    if (selectedCategory === 'evento' && eventTypes.length === 0)
      return t('publish.validation.eventType');
    if (selectedCategory === 'evento' && !eventTimesValid)
      return eventEndTime && !eventTime
        ? t('publish.validation.eventStart')
        : t('publish.validation.eventTime');
    if (selectedCategory === 'evento' && eventDates.length === 0)
      return t('publish.validation.eventDate');
    if (selectedCategory === 'venda' && !priceValid)
      return t('publish.validation.price');
    if (selectedCategory === 'venda' && !productNameValid)
      return t('publish.validation.productName');
    if (selectedCategory === 'venda' && !salePhotoValid)
      return t('publish.validation.photo');
    if (selectedCategory === 'enquete' && !pollDraftValid(pollDraft))
      return t('publish.validation.poll');
    if (!contentValid) return t('publish.validation.message');
    if (!locationOk) return t('publish.validation.location');
    if (!targetOk) return t('publish.validation.businessTarget');
    return null;
  })();

  const pickMedia = async () => {
    setError(null);
    const remaining = MAX_POST_MEDIA - media.length;
    if (remaining <= 0) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError(t('publish.errors.mediaPermission'));
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.7,
      });
      if (res.canceled) return;

      const picked = res.assets.slice(0, remaining);
      const drafts: DraftMedia[] = picked.map((a) => ({
        localUri: a.uri,
        type: a.type === 'video' ? 'video' : 'image',
        uploading: true,
      }));
      setMedia((prev) => [...prev, ...drafts]);

      await Promise.all(
        picked.map(async (asset, i) => {
          const localUri = drafts[i].localUri;
          try {
            const uploaded = await api.uploadPostMedia({
              uri: asset.uri,
              mimeType: asset.mimeType ?? undefined,
              fileName: asset.fileName ?? undefined,
            });
            setMedia((prev) =>
              prev.map((m) =>
                m.localUri === localUri ? { ...m, url: uploaded.url, uploading: false } : m,
              ),
            );
          } catch {
            setMedia((prev) => prev.filter((m) => m.localUri !== localUri));
            setError(t('publish.errors.upload'));
          }
        }),
      );
    } catch {
      setError(t('publish.errors.mediaLoad'));
    }
  };

  const removeMedia = (localUri: string) => {
    setMedia((prev) => prev.filter((m) => m.localUri !== localUri));
  };

  const buildDetails = (): Record<string, any> | undefined => {
    switch (selectedCategory) {
      case 'evento':
        return {
          event_dates: eventDates,
          all_day: allDay,
          event_time: allDay ? null : eventTime.trim() || null,
          event_end_time: allDay ? null : eventEndTime.trim() || null,
          location: location.trim() || null,
        };
      case 'recomendacao':
        return {
          place_name: placeName.trim() || null,
          location: location.trim() || null,
        };
      case 'venda':
        return {
          price: priceNegotiable ? null : priceNumber(),
          price_negotiable: priceNegotiable,
          visibility: saleVisibility,
          location: location.trim() || null,
        };
      case 'perdidos':
        return { location: location.trim() || null };
      case 'seguranca':
        return { location: location.trim() || null };
      default:
        return undefined;
    }
  };

  const resetForm = () => {
    setSelectedCategory(null);
    setTitle('');
    setContent('');
    setIsImportant(false);
    setPublishing(false);
    setError(null);
    setLocationRaw('');
    setLocationStatus('idle');
    setLocationCoords(null);
    setPlaceName('');
    setEventDates([]);
    setAllDay(false);
    setEventTime('');
    setEventEndTime('');
    setEventTypes([]);
    setPrice('');
    setPriceNegotiable(false);
    setProductName('');
    setSaleVisibility('neighborhood');
    setMedia([]);
    setPollDraft(emptyPollDraft());
  };

  const handlePublish = async () => {
    if (!canPublish || !selectedCategory) return;
    setError(null);
    setPublishing(true);
    try {
      await api.createPost({
        category: selectedCategory,
        title: title.trim() || undefined,
        productName: selectedCategory === 'venda' ? productName.trim() : undefined,
        content: content.trim(),
        media: media.filter((m) => m.url).map((m) => ({ url: m.url as string, type: m.type })),
        details: buildDetails(),
        important: isImportant,
        latitude: locationCoords?.latitude,
        longitude: locationCoords?.longitude,
        targetNeighborhood: needsTarget && !locationCoords ? targetNeighborhood ?? undefined : undefined,
        eventTypes: selectedCategory === 'evento' ? eventTypes : undefined,
        poll:
          selectedCategory === 'enquete'
            ? {
                options: cleanPollOptions(pollDraft).map((o) => o.text),
                multiple: pollDraft.multiple,
                closes_at: buildClosesAt(pollDraft.date, pollDraft.time)!,
              }
            : undefined,
      });
      invalidateMapPins();
      trackClick('publish_post');
      // A aba continua montada: sem zerar, o próximo "Novo post" abria com o
      // botão preso no spinner (e o rascunho anterior).
      resetForm();
      if (isImportant) api.getImportantQuota().then(setImportantQuota).catch(() => {});
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('publish.errors.publish'));
      setPublishing(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WideLayout showMobileMenu={false}>
      <KeyboardAvoidingView
        style={[styles.flex, styles.column]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <TouchableOpacity style={styles.closeBtn} onPress={() => goBack('/(tabs)' as any)}>
              <Ionicons name="close" size={22} color={Colors.text} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{t('publish.title')}</Text>
            {isWide ? (
              // No desktop o botão fica no rodapé, após os campos.
              <View style={styles.headerSpacer} />
            ) : (
              <TouchableOpacity
                style={[styles.publishBtn, !canPublish && styles.publishBtnDisabled]}
                onPress={handlePublish}
                disabled={!canPublish}
                activeOpacity={0.85}
              >
                {publishing ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={[styles.publishBtnText, !canPublish && styles.publishBtnTextDisabled]}>
                    {publishCooldown > 0 ? t('rateLimit.cooldownButton') : t('publish.publish')}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>

        <ScrollView style={styles.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {/* Author preview */}
          <View style={styles.authorRow}>
            <Image source={{ uri: user?.avatar }} style={styles.authorAvatar} />
            <View>
              <Text style={styles.authorName}>{user?.name}</Text>
              <View style={styles.authorMeta}>
                <Ionicons name={needsTarget ? 'navigate-outline' : 'location-outline'} size={12} color={Colors.primary} />
                <Text style={styles.authorNeighborhood}>
                  {!needsTarget
                    ? user?.neighborhood
                    : locationCoords
                    ? t('publish.business.targetPin')
                    : targetNeighborhood
                    ? t('publish.business.target', { neighborhood: targetNeighborhood })
                    : targetStatus === 'locating'
                    ? t('publish.business.locating')
                    : t('publish.business.noTarget')}
                </Text>
              </View>
            </View>
          </View>

          {error && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color={Colors.error} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {/* Category selector */}
          <View style={styles.section}>
            <FieldLabel styles={styles}>{t('publish.category')}</FieldLabel>
            <View style={styles.categoryRow}>
              {CREATE_CATEGORIES.map((cat) => {
                const isActive = selectedCategory === cat.key;
                const color = Colors.category[cat.key as PostCategory] ?? Colors.primary;
                return (
                  <TouchableOpacity
                    key={cat.key}
                    style={[
                      styles.categoryChip,
                      isActive && { backgroundColor: color, borderColor: color },
                      !isActive && { backgroundColor: Colors.surface, borderColor: Colors.border },
                    ]}
                    onPress={() => setSelectedCategory(cat.key as PostCategory)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name={cat.icon as any} size={15} color={isActive ? '#fff' : color} />
                    <Text style={[styles.categoryChipText, isActive && { color: '#fff' }, !isActive && { color }]}>
                      {t(`categories.${cat.key}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Important toggle */}
          <View style={[styles.importantRow, importantQuotaExhausted && styles.importantRowDisabled]}>
            <View style={styles.importantLeft}>
              <View style={[styles.importantIcon, isImportant && styles.importantIconActive]}>
                <Ionicons name="alert-circle" size={18} color={isImportant ? '#fff' : Colors.error} />
              </View>
              <View style={styles.importantTextWrap}>
                <Text style={styles.importantLabel}>{t('publish.important.label')}</Text>
                <Text style={styles.importantDesc}>
                  {importantQuotaExhausted && importantQuota
                    ? t('publish.important.exhausted', {
                        limit: importantQuota.limit,
                        reset: formatQuotaReset(
                          importantQuota.resetsAt,
                          i18n.language,
                          (count) => t('publish.important.days', { count }),
                        ),
                      })
                    : importantQuota
                    ? t('publish.important.remaining', {
                        count: importantQuota.remaining,
                        limit: importantQuota.limit,
                      })
                    : t('publish.important.description')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={[styles.toggle, isImportant && styles.toggleActive]}
              onPress={() => setIsImportant(!isImportant)}
              disabled={importantQuotaExhausted}
            >
              <View style={[styles.toggleThumb, isImportant && styles.toggleThumbActive]} />
            </TouchableOpacity>
          </View>

          {/* Title / Nome do evento */}
          {selectedCategory === 'evento' ? (
            <>
              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.event.name')}</FieldLabel>
                <TextInput
                  style={styles.fieldInput}
                  placeholder={t('publish.event.namePlaceholder')}
                  placeholderTextColor={Colors.textTertiary}
                  value={title}
                  onChangeText={setTitle}
                  maxLength={80}
                />
              </View>

              {/* Tipo (dropdown com busca) + Início + Fim. No desktop numa
                  linha só; no celular o tipo ganha a linha inteira e os
                  horários dividem a de baixo. zIndex: o painel do dropdown
                  precisa passar por cima das seções seguintes (calendário). */}
              <View style={[styles.section, { zIndex: 30 }]}>
                <View style={[styles.fieldRow, !isWide && styles.fieldRowStack]}>
                  <View style={isWide ? styles.fieldColType : undefined}>
                    <FieldLabel styles={styles}>{t('publish.event.type')}</FieldLabel>
                    <EventTypeSelect value={eventTypes} onChange={setEventTypes} />
                  </View>
                  <View style={isWide ? styles.fieldColWide : undefined}>
                    <View style={styles.fieldRow}>
                      <View style={styles.fieldCol}>
                        <FieldLabel styles={styles} optional>{t('publish.event.start')}</FieldLabel>
                        <TextInput
                          style={[styles.fieldInput, allDay && styles.priceInputDisabled]}
                          placeholder={allDay ? '—' : '19:00'}
                          placeholderTextColor={Colors.textTertiary}
                          value={allDay ? '' : eventTime}
                          onChangeText={(v) => setEventTime(maskTime(v))}
                          editable={!allDay}
                          maxLength={5}
                          keyboardType="number-pad"
                        />
                      </View>
                      <View style={styles.fieldCol}>
                        <FieldLabel styles={styles} optional>{t('publish.event.end')}</FieldLabel>
                        <TextInput
                          style={[styles.fieldInput, allDay && styles.priceInputDisabled]}
                          placeholder={allDay ? '—' : '22:00'}
                          placeholderTextColor={Colors.textTertiary}
                          value={allDay ? '' : eventEndTime}
                          onChangeText={(v) => setEventEndTime(maskTime(v))}
                          editable={!allDay}
                          maxLength={5}
                          keyboardType="number-pad"
                        />
                      </View>
                    </View>
                    {/* Sem o realce global de hover (ver #event-all-day-no-hover
                        em lib/globalStyles.web.ts): o próprio check já mostra o
                        estado; foco por teclado continua funcionando. */}
                    <Pressable
                      nativeID="event-all-day-no-hover"
                      style={({ pressed }) => [styles.checkboxRow, pressed && { opacity: 0.7 }]}
                      onPress={() => setAllDay(!allDay)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: allDay }}
                    >
                      <View style={[styles.checkbox, allDay && styles.checkboxChecked]}>
                        {allDay && <Ionicons name="checkmark" size={14} color="#fff" />}
                      </View>
                      <Text style={styles.checkboxLabel}>
                        {eventDates.length > 1 ? t('publish.event.fullDays') : t('publish.event.fullDay')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Data(s) do evento — acima de Mensagem */}
              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.event.dates')}</FieldLabel>
                <View style={styles.calendarWrap}>
                  <Calendar
                    // Remonta ao trocar de tema para o calendário recalcular seus estilos
                    key={Colors.background}
                    style={{ minHeight: 350 }}
                    minDate={today}
                    hideExtraDays
                    markedDates={markedDates}
                    onDayPress={(day) => toggleDate(day.dateString)}
                    theme={{
                      // Botão da seta é um TouchableOpacity quadrado (padding
                      // 10 em volta do ícone) — o raio fica nele mesmo pra o
                      // hover global sair circular (ver lib/globalStyles.web.ts).
                      arrowStyle: { borderRadius: 999 },
                      calendarBackground: Colors.surface,
                      monthTextColor: Colors.text,
                      dayTextColor: Colors.text,
                      textDisabledColor: Colors.textTertiary,
                      todayTextColor: Colors.primary,
                      arrowColor: Colors.primary,
                      textSectionTitleColor: Colors.textSecondary,
                      selectedDayBackgroundColor: Colors.primary,
                      selectedDayTextColor: '#fff',
                      dotColor: Colors.primary,
                      selectedDotColor: '#fff',
                    }}
                  />
                </View>
                {eventDates.length > 0 && (
                  <Text style={styles.helperText}>
                    {t('publish.event.selectedDays', { count: eventDates.length })}
                  </Text>
                )}
              </View>
            </>
          ) : (
            <View style={styles.section}>
              <FieldLabel styles={styles} optional={selectedCategory !== 'venda'}>{t('publish.postTitle')}</FieldLabel>
              <TextInput
                style={styles.titleInput}
                placeholder={t('publish.postTitlePlaceholder')}
                placeholderTextColor={Colors.textTertiary}
                value={title}
                onChangeText={setTitle}
                maxLength={80}
              />
              <Text style={styles.charCount}>{title.length}/80</Text>
            </View>
          )}

          {/* Content / Pergunta da enquete */}
          {/* zIndex garante que o dropdown de menções do MentionInput fique na
              frente de campos/botões seguintes (ex.: o "Publicar" do rodapé
              no desktop), já que no web cada View vira sua própria stacking
              context e um z-index alto lá dentro não escapa sozinho. */}
          <View style={[styles.section, { zIndex: 20 }]}>
            <FieldLabel styles={styles} optional={selectedCategory === 'evento' || selectedCategory === 'venda'}>
              {selectedCategory === 'enquete' ? t('publish.poll.question') : t('publish.message')}
            </FieldLabel>
            <MentionInput
              style={selectedCategory === 'enquete' ? styles.titleInput : styles.contentInput}
              placeholder={
                selectedCategory === 'enquete'
                  ? t('publish.poll.questionPlaceholder')
                  : t('publish.messagePlaceholder')
              }
              placeholderTextColor={Colors.textTertiary}
              value={content}
              onChangeText={setContent}
              multiline={selectedCategory !== 'enquete'}
              numberOfLines={selectedCategory === 'enquete' ? 1 : 6}
              textAlignVertical="top"
              maxLength={selectedCategory === 'enquete' ? 200 : 2000}
            />
            {selectedCategory !== 'enquete' && (
              <Text style={styles.charCount}>{content.length}/2000</Text>
            )}
          </View>

          {/* Editor da enquete */}
          {selectedCategory === 'enquete' && (
            <View style={styles.section}>
              <PollEditor value={pollDraft} onChange={setPollDraft} />
            </View>
          )}

          {/* Fotos e vídeos (opcional, até 10; não se aplica a enquetes) */}
          {!!selectedCategory && selectedCategory !== 'enquete' && (
            <View style={styles.section}>
              <FieldLabel styles={styles} optional={selectedCategory !== 'venda'}>
                {`${selectedCategory === 'venda' ? t('publish.media.product') : t('publish.media.label')} (${media.length}/${MAX_POST_MEDIA})`}
              </FieldLabel>
              {media.length === 0 ? (
                <TouchableOpacity style={styles.imagePicker} onPress={pickMedia} activeOpacity={0.8}>
                  <Ionicons name="image-outline" size={22} color={Colors.primary} />
                  <Text style={styles.imagePickerText}>{t('publish.media.add')}</Text>
                </TouchableOpacity>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.imageThumbRow}>
                  {media.map((m) => (
                    <View key={m.localUri} style={styles.imageThumbWrap}>
                      {m.type === 'video' ? (
                        <View style={[styles.imageThumb, styles.videoThumb]}>
                          <Ionicons name="videocam" size={22} color="#fff" />
                        </View>
                      ) : (
                        <Image source={{ uri: m.localUri }} style={styles.imageThumb} resizeMode="cover" />
                      )}
                      {m.uploading && (
                        <View style={styles.thumbUploadingOverlay}>
                          <ActivityIndicator color="#fff" size="small" />
                        </View>
                      )}
                      <View style={styles.removeImageBtnWrap}>
                        <TouchableOpacity
                          style={styles.removeImageBtn}
                          onPress={() => removeMedia(m.localUri)}
                          disabled={m.uploading}
                        >
                          <Ionicons name="close" size={14} color="#fff" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {media.length < MAX_POST_MEDIA && (
                    <TouchableOpacity style={styles.addImageThumb} onPress={pickMedia} activeOpacity={0.8}>
                      <Ionicons name="add" size={26} color={Colors.primary} />
                    </TouchableOpacity>
                  )}
                </ScrollView>
              )}
            </View>
          )}

          {/* Campos específicos por categoria */}
          {selectedCategory === 'evento' && (
            <View style={styles.section}>
              <FieldLabel styles={styles}>{t('publish.location')}</FieldLabel>
              <LocationAutocompleteInput
                value={location}
                onChangeText={setLocation}
                onSelect={confirmLocation}
                onSelectResult={(r) => setLocationCoords({ latitude: r.latitude, longitude: r.longitude })}
                onPickOnMap={() => setLocationPickerOpen(true)}
                status={locationStatus}
              />
            </View>
          )}

          {selectedCategory === 'recomendacao' && (
            <View style={styles.section}>
              <View style={styles.fieldRow}>
                <View style={styles.fieldCol}>
                  <FieldLabel styles={styles}>{t('publish.recommendation.placeName')}</FieldLabel>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder={t('publish.recommendation.placePlaceholder')}
                    placeholderTextColor={Colors.textTertiary}
                    value={placeName}
                    onChangeText={setPlaceName}
                    maxLength={80}
                  />
                </View>
                <View style={styles.fieldCol}>
                  <FieldLabel styles={styles}>{t('publish.location')}</FieldLabel>
                  <LocationAutocompleteInput
                    value={location}
                    onChangeText={setLocation}
                    onSelect={confirmLocation}
                    onSelectResult={(r) => setLocationCoords({ latitude: r.latitude, longitude: r.longitude })}
                    onPickOnMap={() => setLocationPickerOpen(true)}
                    status={locationStatus}
                    placeholder={t('publish.recommendation.locationPlaceholder')}
                  />
                </View>
              </View>
            </View>
          )}

          {selectedCategory === 'venda' && (
            <>
              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.sale.productName')}</FieldLabel>
                <TextInput
                  style={styles.fieldInput}
                  placeholder={t('publish.sale.productPlaceholder')}
                  placeholderTextColor={Colors.textTertiary}
                  value={productName}
                  onChangeText={setProductName}
                  maxLength={SALE_PRODUCT_NAME_MAX_LENGTH}
                />
              </View>

              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.sale.price')}</FieldLabel>
                <View style={styles.priceRow}>
                  <View style={[styles.priceInputWrap, priceNegotiable && styles.priceInputDisabled]}>
                    <Text style={styles.priceCurrency}>R$</Text>
                    <TextInput
                      style={styles.priceInput}
                      placeholder="0,00"
                      placeholderTextColor={Colors.textTertiary}
                      value={priceNegotiable ? '' : price}
                      onChangeText={(t) => setPrice(maskPrice(t))}
                      editable={!priceNegotiable}
                      keyboardType="decimal-pad"
                      maxLength={14}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.negChip, priceNegotiable && styles.negChipActive]}
                    onPress={() => setPriceNegotiable(!priceNegotiable)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.negChipText, priceNegotiable && styles.negChipTextActive]}>
                      {t('publish.sale.negotiable')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.location')}</FieldLabel>
                <LocationAutocompleteInput
                  value={location}
                  onChangeText={setLocation}
                  onSelect={confirmLocation}
                  onSelectResult={(r) => setLocationCoords({ latitude: r.latitude, longitude: r.longitude })}
                  onPickOnMap={() => setLocationPickerOpen(true)}
                  status={locationStatus}
                />
              </View>

              <View style={styles.section}>
                <FieldLabel styles={styles}>{t('publish.sale.visibilityLabel')}</FieldLabel>
                <View style={styles.visibilityRow}>
                  <TouchableOpacity
                    style={[styles.visibilityOption, saleVisibility === 'neighborhood' && styles.visibilityOptionActive]}
                    onPress={() => setSaleVisibility('neighborhood')}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.visibilityText, saleVisibility === 'neighborhood' && styles.visibilityTextActive]}>
                      {t('publish.sale.visibility.neighborhood')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.visibilityOption, saleVisibility === 'public' && styles.visibilityOptionActive]}
                    onPress={() => setSaleVisibility('public')}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.visibilityText, saleVisibility === 'public' && styles.visibilityTextActive]}>
                      {t('publish.sale.visibility.public')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}

          {selectedCategory === 'perdidos' && (
            <View style={styles.section}>
              <FieldLabel styles={styles}>{t('publish.location')}</FieldLabel>
              <LocationAutocompleteInput
                value={location}
                onChangeText={setLocation}
                onSelect={confirmLocation}
                onSelectResult={(r) => setLocationCoords({ latitude: r.latitude, longitude: r.longitude })}
                onPickOnMap={() => setLocationPickerOpen(true)}
                status={locationStatus}
              />
            </View>
          )}

          {selectedCategory === 'seguranca' && (
            <View style={styles.section}>
              <FieldLabel styles={styles}>{t('publish.location')}</FieldLabel>
              <LocationAutocompleteInput
                value={location}
                onChangeText={setLocation}
                onSelect={confirmLocation}
                onSelectResult={(r) => setLocationCoords({ latitude: r.latitude, longitude: r.longitude })}
                onPickOnMap={() => setLocationPickerOpen(true)}
                status={locationStatus}
              />
            </View>
          )}

          {/* Dica do que falta preencher para habilitar o botão */}
          {!!selectedCategory && !!disabledReason && (
            <View style={styles.hintRow}>
              <Ionicons name="information-circle-outline" size={16} color={Colors.textTertiary} />
              <Text style={styles.hintText}>{disabledReason}</Text>
            </View>
          )}

          {/* Botão de publicar no rodapé (apenas desktop) */}
          {isWide && (
            <View style={styles.section}>
              <TouchableOpacity
                style={[styles.bottomPublishBtn, !canPublish && styles.bottomPublishBtnDisabled]}
                onPress={handlePublish}
                disabled={!canPublish}
                activeOpacity={0.85}
              >
                {publishing ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Ionicons name={publishCooldown > 0 ? 'time-outline' : 'send'} size={18} color="#fff" />
                    <Text style={styles.bottomPublishText}>
                      {publishCooldown > 0
                        ? t('rateLimit.cooldownButton')
                        : t('publish.publish')}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
      </WideLayout>

      <LocationPickerModal
        visible={locationPickerOpen}
        onClose={() => setLocationPickerOpen(false)}
        onConfirm={handlePickLocation}
        initialCenter={pickerCenter}
      />
    </SafeAreaView>
  );
}

// Rótulo de campo. Por padrão mostra asterisco vermelho; `optional` o omite.
function FieldLabel({
  styles,
  children,
  optional,
}: {
  styles: ReturnType<typeof makeStyles>;
  children: string;
  optional?: boolean;
}) {
  return (
    <Text style={styles.sectionLabel}>
      {children}
      {!optional && <Text style={styles.requiredMark}> *</Text>}
    </Text>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: Colors.background },
  column: { flex: 1, backgroundColor: Colors.background },
  header: {
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
    paddingHorizontal: 16,
    // Padding vertical simétrico: centraliza os botões da barra superior
    // (como acontece na barra inferior no mobile).
    paddingVertical: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
  },
  publishBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  publishBtnDisabled: {
    backgroundColor: Colors.borderLight,
  },
  publishBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  publishBtnTextDisabled: { color: Colors.textTertiary },
  headerSpacer: { width: 38, height: 38 },
  bottomPublishBtn: {
    // No desktop o botão fica compacto e alinhado à direita, não ocupando a
    // largura toda.
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 32,
    ...Colors.shadow.sm,
  },
  bottomPublishBtnDisabled: { backgroundColor: Colors.border },
  bottomPublishText: { fontSize: 15, fontWeight: '800', color: '#fff' },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  hintText: { fontSize: 13, color: Colors.textTertiary, fontWeight: '500' },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  authorAvatar: {
    width: 46,
    height: 46,
    borderRadius: 14,
  },
  authorName: { fontSize: 15, fontWeight: '700', color: Colors.text },
  authorMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  authorNeighborhood: { fontSize: 12, color: Colors.primary, fontWeight: '600' },
  audienceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.primaryFaint,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  section: { paddingHorizontal: 16, paddingTop: 18 },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 10,
  },
  requiredMark: { color: Colors.error, fontWeight: '700' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 4 },
  fieldRow: { flexDirection: 'row', gap: 12 },
  fieldCol: { flex: 1, minWidth: 0 },
  fieldColWide: { flex: 2, minWidth: 0 },
  fieldRowStack: { flexDirection: 'column', gap: 18 },
  fieldColType: { flex: 3, minWidth: 0 },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    marginTop: 12,
    borderRadius: 6,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  checkboxLabel: { fontSize: 14, fontWeight: '600', color: Colors.text },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  categoryChipText: { fontSize: 13, fontWeight: '700' },
  importantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  importantRowDisabled: { opacity: 0.55 },
  importantLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  importantIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.error + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  importantIconActive: { backgroundColor: Colors.error },
  importantTextWrap: { flexShrink: 1 },
  importantLabel: { fontSize: 14, fontWeight: '700', color: Colors.text },
  importantDesc: { fontSize: 12, color: Colors.textTertiary, marginTop: 1 },
  toggle: {
    width: 48,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.border,
    justifyContent: 'center',
    paddingHorizontal: 3,
    flexShrink: 0,
  },
  toggleActive: { backgroundColor: Colors.primary },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#fff',
    ...Colors.shadow.sm,
  },
  toggleThumbActive: { alignSelf: 'flex-end' },
  titleInput: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.text,
    fontWeight: '600',
  },
  contentInput: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: 14,
    fontSize: 15,
    color: Colors.text,
    minHeight: 140,
    lineHeight: 22,
  },
  charCount: {
    fontSize: 11,
    color: Colors.textTertiary,
    textAlign: 'right',
    marginTop: 5,
  },
  fieldInput: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.text,
  },
  helperText: { fontSize: 12, color: Colors.textSecondary, marginTop: 8, fontWeight: '600' },
  calendarWrap: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  imagePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primaryFaint,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
    paddingVertical: 22,
  },
  imagePickerText: { fontSize: 14, fontWeight: '700', color: Colors.primary },
  imageThumbRow: { flexDirection: 'row', gap: 10, paddingRight: 4 },
  imageThumbWrap: { position: 'relative' },
  imageThumb: { width: 92, height: 92, borderRadius: 14, backgroundColor: Colors.border },
  videoThumb: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#111' },
  thumbUploadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addImageThumb: {
    width: 92,
    height: 92,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryFaint,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
  },
  removeImageBtnWrap: {
    position: 'absolute',
    top: -6,
    right: -6,
  },
  removeImageBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  priceInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingHorizontal: 14,
  },
  priceInputDisabled: { opacity: 0.5 },
  priceCurrency: { fontSize: 15, fontWeight: '700', color: Colors.textSecondary },
  priceInput: { flex: 1, paddingVertical: 12, fontSize: 16, color: Colors.text, fontWeight: '600' },
  negChip: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  negChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  negChipText: { fontSize: 14, fontWeight: '700', color: Colors.textSecondary },
  negChipTextActive: { color: '#fff' },
  visibilityRow: { flexDirection: 'row', gap: 10 },
  visibilityOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  visibilityOptionActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  visibilityText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, textAlign: 'center' },
  visibilityTextActive: { color: '#fff' },
  tipCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  tipText: { flex: 1, fontSize: 13, color: '#92400E', lineHeight: 19 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 16,
    marginTop: 14,
    backgroundColor: Colors.error + '12',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.error, fontWeight: '500' },
});
