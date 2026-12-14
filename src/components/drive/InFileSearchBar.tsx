'use no memo';
// 開いたファイル内のテキスト検索バー（生テキスト・Markdown 共通）
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react-native';
import { type ComponentRef, useRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';

export function InFileSearchBar({
  query,
  onChangeQuery,
  total,
  current,
  onPrev,
  onNext,
  onClose,
}: {
  query: string;
  onChangeQuery: (q: string) => void;
  total: number;
  current: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const hasQuery = query.trim().length > 0;
  const navDisabled = total === 0;

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      style={[styles.bar, { backgroundColor: t.paper, borderBottomColor: t.line }]}
    >
      <View style={[styles.inputRow, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
        <Search size={16} color={t.ink2} />
        <TextInput
          ref={inputRef}
          autoFocus
          value={query}
          onChangeText={onChangeQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => {
            if (!navDisabled) onNext();
          }}
          accessibilityLabel="ファイル内を検索"
          style={[styles.input, { color: t.ink }]}
          selectionColor={t.fresh}
        />
        {query ? (
          <Press
            mode="dim"
            onPress={() => {
              onChangeQuery('');
              inputRef.current?.focus();
            }}
            style={styles.clear}
            accessibilityLabel="消去"
          >
            <X size={15} color={t.ink2} />
          </Press>
        ) : null}
      </View>

      {hasQuery ? (
        <Text style={[styles.count, { color: total > 0 ? t.ink2 : t.red }]}>
          {total > 0 ? `${current + 1}/${total}` : '0'}
        </Text>
      ) : null}

      <Press
        mode="dim"
        disabled={navDisabled}
        onPress={onPrev}
        style={[styles.navBtn, navDisabled && styles.disabled]}
        accessibilityLabel="前の一致"
      >
        <ChevronUp size={20} color={t.ink} strokeWidth={2} />
      </Press>
      <Press
        mode="dim"
        disabled={navDisabled}
        onPress={onNext}
        style={[styles.navBtn, navDisabled && styles.disabled]}
        accessibilityLabel="次の一致"
      >
        <ChevronDown size={20} color={t.ink} strokeWidth={2} />
      </Press>
      <Press mode="dim" onPress={onClose} style={styles.navBtn} accessibilityLabel="検索を閉じる">
        <X size={19} color={t.ink2} strokeWidth={2} />
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inputRow: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 11,
    paddingRight: 2,
    gap: 6,
  },
  input: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: 0, height: 36 },
  clear: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 12.5, fontVariant: ['tabular-nums'], minWidth: 36, textAlign: 'center' },
  navBtn: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
});
