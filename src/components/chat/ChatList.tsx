'use no memo';
// 会話の履歴：検索・新しい順・日付の見出し。スワイプで削除、長押しで名前の変更
import { FlashList } from '@shopify/flash-list';
import { Search, X } from 'lucide-react-native';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { GlassMenu, type Anchor, type GlassMenuHandle } from '@/components/GlassMenu';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { SkeletonGate, SkeletonText } from '@/components/Skeleton';
import { SwipeRow } from '@/components/SwipeRow';
import { toast } from '@/components/Toast';
import {
  type ChatGroup,
  type ChatSummary,
  chatGroup,
  chatTimeLabel,
  chatTimeMs,
  chatUi,
  deleteChat,
  openChat,
  renameChat,
  useChatList,
  useDebounced,
} from '@/lib/chat';
import { askText } from '@/lib/dialog';
import { useTheme } from '@/theme';

type Item =
  | { t: 'sec'; key: string; label: ChatGroup }
  | { t: 'row'; key: string; c: ChatSummary; ms: number };

function ChatRow({
  c,
  ms,
  selected,
  onPick,
  onMenu,
}: {
  c: ChatSummary;
  ms: number;
  selected: boolean;
  onPick: () => void;
  onMenu: (c: ChatSummary, a: Anchor) => void;
}) {
  const t = useTheme();
  const box = useRef<ComponentRef<typeof View>>(null);
  return (
    <SwipeRow
      onPress={onPick}
      onDelete={() => void deleteChat(c.id)}
      onLongPress={() => box.current?.measureInWindow((x, y, w, h) => onMenu(c, { x, y, w, h }))}
    >
      <View
        ref={box}
        collapsable={false}
        style={[styles.row, { borderBottomColor: t.glassBrd }, selected && { backgroundColor: t.freshBg }]}
      >
        <Text style={[styles.ttl, { color: selected ? t.fresh : t.ink }]} numberOfLines={1}>
          {c.title || '（無題）'}
        </Text>
        <Text style={[styles.time, { color: t.ink2 }]}>{chatTimeLabel(ms)}</Text>
      </View>
    </SwipeRow>
  );
}

function RowSkeleton() {
  const t = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: t.glassBrd }]}>
      <SkeletonText style={styles.ttl} chars={14} />
      <SkeletonText style={styles.time} chars={3} />
    </View>
  );
}

// top：検索欄より上の余白（ヘッダの高さなど）、bottom：一覧の下の余白、onPicked：会話を選んだあと
export function ChatList({ top, bottom, onPicked }: { top: number; bottom: number; onPicked?: () => void }) {
  const t = useTheme();
  const { chatId } = chatUi.useStore();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim(), 300);
  const list = useChatList(q);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const menu = useRef<GlassMenuHandle>(null);
  const [target, setTarget] = useState<{ c: ChatSummary; a: Anchor } | null>(null);
  useEffect(() => {
    if (target) menu.current?.openAt(target.a);
  }, [target]);

  const rename = (c: ChatSummary) => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'web') {
      toast('この端末では名前を変更できません');
      return;
    }
    // メニューが閉じ終わってから入力ダイアログを出す
    setTimeout(() => {
      void askText('名前を変更', c.title).then((v) => {
        if (v === null) return;
        const title = v.trim();
        if (title !== c.title) void renameChat(c.id, title);
      });
    }, 260);
  };

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    let last: ChatGroup | null = null;
    for (const c of list.data ?? []) {
      const ms = chatTimeMs(c.time);
      const g = chatGroup(ms);
      if (g !== last) {
        out.push({ t: 'sec', key: 'sec-' + g, label: g });
        last = g;
      }
      out.push({ t: 'row', key: c.id, c, ms });
    }
    return out;
  }, [list.data]);

  const pick = (id: string) => {
    openChat(id);
    onPicked?.();
  };

  return (
    <View style={styles.flex}>
      <View style={[styles.barWrap, { paddingTop: top + 8, borderBottomColor: t.line }]}>
        <View style={[styles.inputRow, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
          <Search size={17} color={t.ink2} />
          <TextInput
            ref={input}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="会話を検索"
            style={[styles.input, { color: t.ink }]}
            selectionColor={t.fresh}
          />
          {list.isFetching && list.data ? <Loader size={15} color={t.ink2} /> : null}
          {query ? (
            <Press
              mode="dim"
              onPress={() => {
                setQuery('');
                input.current?.focus();
              }}
              style={styles.clear}
              accessibilityLabel="消去"
            >
              <X size={16} color={t.ink2} />
            </Press>
          ) : null}
        </View>
      </View>
      <FlashList
        data={items}
        keyExtractor={(it) => it.key}
        getItemType={(it) => it.t}
        extraData={chatId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottom }}
        renderItem={({ item }) =>
          item.t === 'sec' ? (
            <Text style={[styles.sec, { color: t.ink2 }]}>{item.label}</Text>
          ) : (
            <ChatRow
              c={item.c}
              ms={item.ms}
              selected={item.c.id === chatId}
              onPick={() => pick(item.c.id)}
              onMenu={(c, a) => setTarget({ c, a })}
            />
          )
        }
        ListEmptyComponent={
          list.isError ? (
            <Text style={[styles.empty, { color: t.ink2 }]}>読み込めませんでした</Text>
          ) : list.isPending ? (
            <SkeletonGate>
              {Array.from({ length: 8 }, (_, i) => (
                <RowSkeleton key={i} />
              ))}
            </SkeletonGate>
          ) : (
            <Text style={[styles.empty, { color: t.ink2 }]}>{q ? '見つかりませんでした' : '会話がありません'}</Text>
          )
        }
      />
      <GlassMenu
        ref={menu}
        width={200}
        items={target ? [{ key: 'rename', label: '名前を変更', onSelect: () => rename(target.c) }] : []}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  barWrap: { paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  inputRow: {
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    gap: 7,
  },
  input: { flex: 1, minWidth: 0, fontSize: 15.5, paddingVertical: 0, height: 38 },
  clear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  sec: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4, fontSize: 12, letterSpacing: 0.6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ttl: { flex: 1, minWidth: 0, fontSize: 15 },
  time: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
  empty: { padding: 26, fontSize: 13.5 },
});
