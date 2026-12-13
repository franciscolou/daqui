import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated, Easing, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Palette } from '../constants/Colors';
import { DESKTOP_BREAKPOINT, POLL_RESULT_FILL_MS } from '../constants/config';
import { Poll } from '../data/mock';
import { api } from '../lib/api';
import { useTheme, useThemedStyles } from '../lib/theme';
import { useT } from '../lib/i18n';

// "Encerra 12/07 às 18:00" / "Encerrada" — prazo exato da enquete.
function formatCloses(iso: string, closed: boolean, locale: string, closedLabel: string, openLabel: (date: string, time: string) => string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return closed ? closedLabel : openLabel(date, time);
}

// Barra de resultado de uma opção. `fromZero`: acabou de votar — monta vazia
// e enche até a porcentagem; senão já monta cheia. Mudança de porcentagem
// depois de montada (voto de outra pessoa ao recarregar) também anima.
function ResultFill({ pct, fromZero, color }: { pct: number; fromZero: boolean; color: string }) {
  const styles = useThemedStyles(makeStyles);
  const [anim] = useState(() => new Animated.Value(fromZero ? 0 : pct));
  useEffect(() => {
    const a = Animated.timing(anim, {
      toValue: pct,
      duration: POLL_RESULT_FILL_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // largura (layout) não roda no driver nativo
    });
    a.start();
    return () => a.stop();
  }, [anim, pct]);
  const width = anim.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] });
  return <Animated.View style={[styles.resultFill, { width, backgroundColor: color }]} />;
}

export default function PollBlock({
  poll: pollProp,
  postId,
  onChange,
}: {
  poll: Poll;
  postId: string;
  onChange?: (poll: Poll) => void;
}) {
  const { t, i18n } = useT();
  const Colors = useTheme();
  const styles = useThemedStyles(makeStyles);
  const accent = Colors.category.enquete ?? Colors.primary;

  const [poll, setPoll] = useState<Poll>(pollProp);
  const [mode, setMode] = useState<'vote' | 'results'>(
    pollProp.closed || pollProp.myVotes.length > 0 ? 'results' : 'vote',
  );
  const [selected, setSelected] = useState<Set<string>>(new Set(pollProp.myVotes));
  const [busy, setBusy] = useState(false);
  // Resultado que veio de um voto agora (não da carga do post): barras enchem.
  const [justVoted, setJustVoted] = useState(false);
  // Mobile: contagem/prazo numa linha e os botões embaixo — lado a lado não cabiam.
  const { width } = useWindowDimensions();
  const isWide = width >= DESKTOP_BREAKPOINT;

  // Sincroniza quando a enquete muda por fora (ex.: após edição do autor).
  useEffect(() => {
    setPoll(pollProp);
    setSelected(new Set(pollProp.myVotes));
    setMode(pollProp.closed || pollProp.myVotes.length > 0 ? 'results' : 'vote');
  }, [pollProp]);

  const submit = async (ids: string[]) => {
    if (busy || ids.length === 0) return;
    setBusy(true);
    try {
      const updated = await api.votePoll(postId, ids);
      if (updated.poll) {
        setPoll(updated.poll);
        onChange?.(updated.poll);
        setJustVoted(true);
        setMode('results');
      }
    } catch {
      // reverte a seleção visual
      setSelected(new Set(poll.myVotes));
    } finally {
      setBusy(false);
    }
  };

  const onOptionPress = (id: string) => {
    if (busy) return;
    if (poll.multiple) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    } else {
      setSelected(new Set([id]));
      submit([id]); // voto único: confirma na hora
    }
  };

  const startEdit = () => {
    setSelected(new Set(poll.myVotes));
    setMode('vote');
  };

  const unvote = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.unvotePoll(postId);
      if (updated.poll) {
        setPoll(updated.poll);
        onChange?.(updated.poll);
        setSelected(new Set());
        setMode('vote');
      }
    } catch {
      // ignora
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      {mode === 'vote' ? (
        <>
          {poll.options.map((o) => {
            const on = selected.has(o.id);
            return (
              <TouchableOpacity
                key={o.id}
                style={[styles.voteRow, on && { borderColor: accent, backgroundColor: accent + '10' }]}
                activeOpacity={0.8}
                onPress={() => onOptionPress(o.id)}
                disabled={busy}
              >
                <View
                  style={[
                    poll.multiple ? styles.checkbox : styles.radio,
                    on && { borderColor: accent, backgroundColor: accent },
                  ]}
                >
                  {on && <Ionicons name="checkmark" size={13} color="#fff" />}
                </View>
                <Text style={styles.voteText} numberOfLines={2}>{o.text}</Text>
              </TouchableOpacity>
            );
          })}
          {poll.multiple && (
            <TouchableOpacity
              style={[styles.voteBtn, (selected.size === 0 || busy) && styles.voteBtnDisabled]}
              onPress={() => submit([...selected])}
              disabled={selected.size === 0 || busy}
              activeOpacity={0.85}
            >
              {busy ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.voteBtnText}>{t('poll.vote')}</Text>
              )}
            </TouchableOpacity>
          )}
        </>
      ) : (
        poll.options.map((o) => {
          const pct = poll.totalVotes > 0 ? Math.round((o.votesCount / poll.totalVotes) * 100) : 0;
          const mine = poll.myVotes.includes(o.id);
          return (
            <View key={o.id} style={styles.resultRow}>
              <ResultFill pct={pct} fromZero={justVoted} color={accent + (mine ? '2E' : '18')} />
              <View style={styles.resultContent}>
                <View style={styles.resultLeft}>
                  {mine && <Ionicons name="checkmark-circle" size={15} color={accent} />}
                  <Text style={[styles.resultText, mine && { fontWeight: '800', color: Colors.text }]} numberOfLines={2}>
                    {o.text}
                  </Text>
                </View>
                <Text style={[styles.resultPct, mine && { color: accent }]}>{pct}%</Text>
              </View>
            </View>
          );
        })
      )}

      <View style={[styles.footer, !isWide && styles.footerStacked]}>
        <Text style={styles.footerText}>
          {t('poll.voteCount', { count: poll.totalVotes })}
          {'  ·  '}
          {formatCloses(poll.closesAt, poll.closed, i18n.language, t('poll.closed'), (date, time) => t('poll.closes', { date, time }))}
        </Text>
        {mode === 'results' && !poll.closed && (
          <View style={[styles.footerActions, !isWide && styles.footerActionsStacked]}>
            {poll.myVotes.length > 0 && (
              <TouchableOpacity onPress={unvote} hitSlop={8} disabled={busy} style={styles.footerAction} id={`poll-unvote-plain-hover-${postId}`}>
                <Text style={[styles.changeVote, { color: Colors.textTertiary }]}>{t('poll.removeVote')}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={startEdit} hitSlop={8} style={styles.footerAction} id={`poll-change-vote-plain-hover-${postId}`}>
              <Text style={[styles.changeVote, { color: accent }]}>
                {poll.myVotes.length > 0 ? t('poll.changeVote') : t('poll.vote')}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const makeStyles = (Colors: Palette) => StyleSheet.create({
  wrap: { gap: 8, marginBottom: 12 },
  voteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: Colors.surface,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteText: { flex: 1, fontSize: 14, color: Colors.text, fontWeight: '600' },
  voteBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  voteBtnDisabled: { backgroundColor: Colors.textTertiary, opacity: 0.5 },
  voteBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  resultRow: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    backgroundColor: Colors.surface,
    overflow: 'hidden',
    justifyContent: 'center',
    minHeight: 42,
  },
  resultFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 12 },
  resultContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  resultLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  resultText: { fontSize: 14, color: Colors.textSecondary, fontWeight: '600', flexShrink: 1 },
  resultPct: { fontSize: 13, color: Colors.textSecondary, fontWeight: '800' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  footerStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
  footerText: { fontSize: 12, color: Colors.textTertiary, fontWeight: '500', flexShrink: 1 },
  footerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: -8 },
  // Embaixo da contagem: alinha o texto dos botões com ela (o padding do hover fica pra fora).
  footerActionsStacked: { marginRight: 0, marginLeft: -8 },
  footerAction: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  changeVote: { fontSize: 12, fontWeight: '800' },
});
