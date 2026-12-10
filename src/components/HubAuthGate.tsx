import * as Clipboard from 'expo-clipboard';
import { ClipboardPaste, KeyRound, LogIn } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { toast } from '@/components/Toast';
import { loginWithHubKey, useHubAuth } from '@/lib/hubAuth';
import { useTheme } from '@/theme';

export function HubAuthGate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { status } = useHubAuth();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (status === 'ready') return <>{children}</>;

  if (status === 'loading') {
    return (
      <View style={[styles.center, { backgroundColor: t.paper }]}>
        <Loader />
      </View>
    );
  }

  const submit = async (override?: string) => {
    const value = (override ?? draft).trim();
    if (!value || busy) return;
    setBusy(true);
    setError('');
    try {
      const dev = await loginWithHubKey(value);
      setDraft('');
      toast(`${dev.name} で接続しました`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '認証に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (!text) return;
      setDraft(text);
      setError('');
    } catch {
      // クリップボード取得不可
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.center, { backgroundColor: t.paper }]}
    >
      <View style={[styles.card, { backgroundColor: t.paper2, borderColor: t.line }]}>
        <View style={styles.titleRow}>
          <KeyRound size={20} color={t.fresh} />
          <Text style={[styles.title, { color: t.ink }]}>Agent Hub</Text>
        </View>

        <TextInput
          value={draft}
          onChangeText={(v) => {
            setDraft(v);
            if (error) setError('');
          }}
          placeholder="接続鍵"
          placeholderTextColor={t.ink2}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          editable={!busy}
          onSubmitEditing={() => void submit()}
          style={[
            styles.input,
            {
              color: t.ink,
              backgroundColor: t.paper,
              borderColor: error ? t.red : t.line,
            },
          ]}
        />

        {error ? <Text style={[styles.error, { color: t.red }]}>{error}</Text> : null}

        <View style={styles.actions}>
          <Press
            mode="dim"
            disabled={busy}
            onPress={() => void paste()}
            style={[styles.btnSub, { borderColor: t.line, backgroundColor: t.paper }]}
            accessibilityRole="button"
          >
            <ClipboardPaste size={15} color={t.ink2} />
            <Text style={[styles.btnSubText, { color: t.ink }]}>貼り付け</Text>
          </Press>

          <Press
            mode="dim"
            disabled={busy || !draft.trim()}
            onPress={() => void submit()}
            style={[
              styles.btnPrimary,
              { backgroundColor: t.fresh, opacity: busy || !draft.trim() ? 0.5 : 1 },
            ]}
            accessibilityRole="button"
          >
            {busy ? (
              <Loader size={16} />
            ) : (
              <>
                <LogIn size={15} color="#000000" />
                <Text style={styles.btnPrimaryText}>接続</Text>
              </>
            )}
          </Press>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 14,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  error: {
    fontSize: 12.5,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  btnSub: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnSubText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  btnPrimary: {
    flex: 1,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnPrimaryText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700',
  },
});
