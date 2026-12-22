import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';
import { toast } from '@/components/Toast';
import { apiGet, apiSend } from '@/lib/api';
import { useDiscardGuard } from '@/lib/discard';
import { useKeyboardInset } from '@/lib/keyboard';
import { useTheme } from '@/theme';

const PATH = '/strata/hub/system-prompt';
type Prompt = { text: string };

// チャットのシステムプロンプト。正本は PC の1ファイルで、次の送信から全端末で効く
export default function ChatPromptSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const headerH = useSheetHeaderHeight();
  const kb = useKeyboardInset();
  // 開くたびに読み直す（別の端末や PC のエディタで変わっていることがある）
  const q = useQuery({
    queryKey: ['chat', 'system-prompt'],
    queryFn: () => apiGet<Prompt>(PATH),
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = draft !== null && draft !== q.data?.text;
  const { close, leave } = useDiscardGuard(dirty);

  const save = async () => {
    if (!dirty) {
      close();
      return;
    }
    setBusy(true);
    try {
      await apiSend<Prompt>('PUT', PATH, { text: draft });
      leave();
    } catch (e) {
      setBusy(false);
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <SheetSurface>
      <SheetHeader
        title="システムプロンプト"
        onClose={close}
        onOk={q.data ? () => void save() : undefined}
        okLabel="保存"
        busy={busy}
      />
      <View style={[styles.body, { paddingTop: headerH, paddingBottom: kb.height }]}>
        {q.data ? (
          <TextInput
            value={draft ?? q.data.text}
            onChangeText={setDraft}
            editable={!busy}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            scrollEnabled
            textAlignVertical="top"
            accessibilityLabel="システムプロンプト"
            selectionColor={t.fresh}
            style={[styles.edit, { color: t.ink, paddingBottom: kb.open ? 12 : insets.bottom + 24 }]}
          />
        ) : q.isError ? (
          <Press mode="dim" onPress={() => void q.refetch()} style={styles.center}>
            <Text style={[styles.error, { color: t.ink2 }]}>{q.error.message}</Text>
            <Text style={[styles.retry, { color: t.fresh }]}>再試行</Text>
          </Press>
        ) : (
          <View style={styles.center}>
            <Loader />
          </View>
        )}
      </View>
    </SheetSurface>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  error: { fontSize: 14, textAlign: 'center' },
  retry: { fontSize: 15 },
  edit: { flex: 1, fontSize: 16, lineHeight: 24, paddingHorizontal: 16, paddingTop: 14 },
});
