import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { Check, Copy, KeyRound, LogOut, ShieldAlert, Trash2, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { toast } from '@/components/Toast';
import {
  type ElevatedRequest,
  approveElevatedRequest,
  clearApprovalSecret,
  denyElevatedRequest,
  fetchElevatedRequests,
  getApprovalSecret,
  setApprovalSecret,
  signElevatedRequest,
} from '@/lib/elevated';
import { logoutHub, useHubAuth } from '@/lib/hubAuth';
import { MONO, useTheme } from '@/theme';

const QUERY_KEY = ['elevated-requests'] as const;

function toUnixSec(ts: number): number {
  return ts > 1e12 ? Math.floor(ts / 1000) : ts;
}

export function ElevatedSecretButton() {
  const t = useTheme();
  const { device } = useHubAuth();
  const [hasSecret, setHasSecret] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const refreshFlag = useCallback(async () => {
    const s = await getApprovalSecret();
    setHasSecret(!!s);
  }, []);

  useEffect(() => {
    let active = true;
    void getApprovalSecret().then((s) => {
      if (active) setHasSecret(!!s);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleOpen = async () => {
    await refreshFlag();
    setDraft('');
    setOpen(true);
  };

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      toast('署名鍵を入力してください');
      return;
    }
    setSaving(true);
    try {
      await setApprovalSecret(trimmed);
      setHasSecret(true);
      setDraft('');
      setOpen(false);
      toast('署名鍵を保存しました');
    } catch {
      toast('署名鍵の保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await clearApprovalSecret();
      setHasSecret(false);
      setDraft('');
      setOpen(false);
      toast('署名鍵を消去しました');
    } catch {
      toast('署名鍵の消去に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Press
        mode="dim"
        onPress={handleOpen}
        style={[
          styles.keyBtn,
          {
            borderColor: hasSecret ? t.fresh : t.glassBrd,
            backgroundColor: t.field,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="管理者承認の署名鍵を設定"
      >
        <KeyRound size={16} color={hasSecret ? t.fresh : t.ink2} />
      </Press>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: t.dark ? '#000000' : t.paper, borderColor: t.glassBrd }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <KeyRound size={16} color={hasSecret ? t.fresh : t.ink2} />
                <Text style={[styles.modalTitle, { color: t.ink }]}>承認署名鍵</Text>
              </View>
              <Press mode="dim" onPress={() => setOpen(false)} style={styles.iconBtn} accessibilityLabel="閉じる">
                <X size={18} color={t.ink2} />
              </Press>
            </View>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={hasSecret ? '新しい鍵で上書き' : '署名鍵を入力'}
              placeholderTextColor={t.ink2}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  color: t.ink,
                  backgroundColor: t.dark ? '#0d0e11' : t.paper2,
                  borderColor: t.glassBrd,
                },
              ]}
            />

            <View style={styles.modalActions}>
              {hasSecret ? (
                <Press
                  mode="dim"
                  disabled={saving}
                  onPress={handleClear}
                  style={[styles.btnSecondary, { borderColor: t.red, backgroundColor: t.dark ? '#000000' : t.paper }]}
                >
                  <Trash2 size={14} color={t.red} />
                  <Text style={[styles.btnText, { color: t.red }]}>消去</Text>
                </Press>
              ) : (
                <View />
              )}

              <Press
                mode="dim"
                disabled={saving}
                onPress={handleSave}
                style={[styles.btnPrimary, { backgroundColor: t.fresh, opacity: saving ? 0.6 : 1 }]}
              >
                <Check size={15} color="#000000" />
                <Text style={[styles.btnText, { color: '#000000' }]}>保存</Text>
              </Press>
            </View>

            {device && !device.local ? (
              <View style={[styles.authFooter, { borderTopColor: t.line }]}>
                <Text style={[styles.authDevice, { color: t.ink2 }]} numberOfLines={1}>
                  接続端末: {device.name}
                </Text>
                <Press
                  mode="dim"
                  disabled={saving}
                  onPress={async () => {
                    setOpen(false);
                    await logoutHub();
                    toast('接続を解除しました');
                  }}
                  style={[styles.btnSecondary, { borderColor: t.line, backgroundColor: t.dark ? '#000000' : t.paper }]}
                >
                  <LogOut size={14} color={t.ink2} />
                  <Text style={[styles.btnText, { color: t.ink }]}>接続解除</Text>
                </Press>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

function PendingCard({
  req,
  nowSec,
  onDone,
}: {
  req: ElevatedRequest;
  nowSec: number;
  onDone: () => void;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [needSecret, setNeedSecret] = useState(false);
  const [inlineSecret, setInlineSecret] = useState('');

  const remainingSec = Math.max(0, toUnixSec(req.expiresAt) - nowSec);

  const handleCopy = async () => {
    await Clipboard.setStringAsync(req.command);
    Haptics.selectionAsync();
    toast('コマンドをコピーしました');
  };

  const executeApprove = async (secret: string) => {
    const sig = signElevatedRequest(secret, req);
    await approveElevatedRequest(req.id, sig);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast('承認しました');
    onDone();
  };

  const handleApprove = async () => {
    if (busy) return;
    setBusy('approve');
    try {
      if (needSecret) {
        const trimmed = inlineSecret.trim();
        if (!trimmed) {
          toast('署名鍵を入力してください');
          setBusy(null);
          return;
        }
        await setApprovalSecret(trimmed);
        await executeApprove(trimmed);
        return;
      }

      const stored = await getApprovalSecret();
      if (!stored) {
        setNeedSecret(true);
        setBusy(null);
        return;
      }
      await executeApprove(stored);
    } catch (e) {
      toast(e instanceof Error ? e.message : '承認に失敗しました');
    } finally {
      setBusy(null);
    }
  };

  const handleDeny = async () => {
    if (busy) return;
    setBusy('deny');
    try {
      await denyElevatedRequest(req.id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      toast('却下しました');
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : '却下に失敗しました');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: t.dark ? '#000000' : t.paper,
          borderColor: t.fresh,
        },
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.reasonRow}>
          <ShieldAlert size={15} color={t.fresh} />
          <Text style={[styles.reason, { color: t.ink }]} numberOfLines={1}>
            {req.reason}
          </Text>
        </View>
        <Text style={[styles.countdown, { color: remainingSec <= 15 ? t.red : t.fresh }]}>
          {remainingSec}s
        </Text>
      </View>

      <Press
        mode="dim"
        onPress={handleCopy}
        style={[
          styles.cmdBox,
          {
            backgroundColor: t.dark ? '#000000' : t.paper2,
            borderColor: t.glassBrd,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="コマンドをコピー"
      >
        <Text selectable style={[styles.cmdText, { color: t.ink }]}>
          {req.command}
        </Text>
        <Copy size={14} color={t.ink2} style={styles.copyIcon} />
      </Press>

      {needSecret ? (
        <TextInput
          value={inlineSecret}
          onChangeText={setInlineSecret}
          placeholder="署名鍵を入力して承認"
          placeholderTextColor={t.ink2}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          style={[
            styles.input,
            styles.inlineInput,
            {
              color: t.ink,
              backgroundColor: t.dark ? '#0d0e11' : t.paper2,
              borderColor: t.glassBrd,
            },
          ]}
        />
      ) : null}

      <View style={styles.cardActions}>
        <Press
          mode="dim"
          disabled={busy !== null}
          onPress={handleDeny}
          style={[
            styles.actionBtn,
            styles.denyBtn,
            {
              borderColor: t.glassBrd,
              backgroundColor: t.dark ? '#000000' : t.paper2,
              opacity: busy !== null ? 0.5 : 1,
            },
          ]}
        >
          {busy === 'deny' ? (
            <Loader />
          ) : (
            <>
              <X size={15} color={t.ink2} />
              <Text style={[styles.btnText, { color: t.ink }]}>却下</Text>
            </>
          )}
        </Press>

        <Press
          mode="dim"
          disabled={busy !== null}
          onPress={handleApprove}
          style={[
            styles.actionBtn,
            styles.approveBtn,
            {
              backgroundColor: t.fresh,
              opacity: busy !== null ? 0.6 : 1,
            },
          ]}
        >
          {busy === 'approve' ? (
            <Loader />
          ) : (
            <>
              <Check size={15} color="#000000" />
              <Text style={[styles.btnText, { color: '#000000' }]}>
                {needSecret ? '保存して承認' : '承認'}
              </Text>
            </>
          )}
        </Press>
      </View>
    </View>
  );
}

export function ElevatedApprovalBar() {
  const queryClient = useQueryClient();
  const [focused, setFocused] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      const sub = AppState.addEventListener('change', (st) => {
        if (st === 'active') {
          void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
        }
      });
      return () => {
        setFocused(false);
        sub.remove();
      };
    }, [queryClient]),
  );

  const q = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchElevatedRequests,
    refetchInterval: focused ? 5_000 : false,
    retry: false,
  });

  const pending = (q.data ?? []).filter((r) => r.status === 'pending');

  useEffect(() => {
    if (!pending.length) return;
    const id = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [pending.length]);

  if (!pending.length) return null;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  return (
    <View style={styles.container}>
      {pending.map((req) => (
        <PendingCard key={req.id} req={req} nowSec={nowSec} onDone={invalidate} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  reasonRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  reason: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  countdown: {
    fontSize: 12,
    fontFamily: MONO,
    fontWeight: '600',
  },
  cmdBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  cmdText: {
    flex: 1,
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 17,
  },
  copyIcon: {
    marginTop: 2,
  },
  inlineInput: {
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  actionBtn: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  denyBtn: {
    borderWidth: 1,
  },
  approveBtn: {},
  btnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  keyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  iconBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  modalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  btnPrimary: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  btnSecondary: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  authFooter: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  authDevice: {
    flex: 1,
    fontSize: 12.5,
  },
});
