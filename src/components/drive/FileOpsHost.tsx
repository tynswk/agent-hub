'use no memo';
// ファイル操作のシート（名前入力・移動先・ゴミ箱の確認）。ファイルタブに 1 つだけ置き、lib/drive/ops.ts の opsUi で開く。
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Folder, X } from 'lucide-react-native';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { type DFile, getRootId, listChildren } from '@/lib/drive/api';
import { type Item, type Loc, type Sheet, opsUi } from '@/lib/drive/ops';
import { childrenQuery, rootsQuery } from '@/lib/pcTree';
import { useTheme } from '@/theme';

export function FileOpsHost() {
  const { sheet } = opsUi.useStore();
  if (!sheet) return null;
  if (sheet.kind === 'name') return <NameSheet key={sheet.title + sheet.initial} sheet={sheet} />;
  if (sheet.kind === 'trash') return <TrashSheet sheet={sheet} />;
  return <FolderSheet sheet={sheet} />;
}

function Shell({ onClose, children, bottom }: { onClose: () => void; children: React.ReactNode; bottom?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={[styles.fill, bottom ? styles.bottom : { paddingTop: insets.top + 56 }]}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} onPress={onClose} />
        <View
          style={[
            styles.card,
            bottom && { height: '72%', maxHeight: 640, paddingBottom: insets.bottom },
            { backgroundColor: t.paper2, borderColor: t.glassBrd },
          ]}
        >
          {children}
        </View>
      </View>
    </Modal>
  );
}

function Buttons({ cancel, ok, onCancel, onOk, danger, disabled }: {
  cancel: string; ok: string; onCancel: () => void; onOk: () => void; danger?: boolean; disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.buttons}>
      <Press mode="dim" onPress={onCancel} style={styles.btn} accessibilityRole="button">
        <Text style={[styles.btnText, { color: t.ink2 }]}>{cancel}</Text>
      </Press>
      <Press mode="dim" onPress={onOk} disabled={disabled} style={styles.btn} accessibilityRole="button">
        <Text style={[styles.btnText, { color: danger ? t.red : t.fresh, fontWeight: '700', opacity: disabled ? 0.4 : 1 }]}>{ok}</Text>
      </Press>
    </View>
  );
}

function NameSheet({ sheet }: { sheet: Extract<Sheet, { kind: 'name' }> }) {
  const t = useTheme();
  const [value, setValue] = useState(sheet.initial);
  const [sel, setSel] = useState<{ start: number; end: number } | undefined>(undefined);
  const applied = useRef(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // フォーカスが落ち着いてから拡張子の前までを選択し、その後は入力に任せる
  useEffect(() => {
    const id = setTimeout(() => {
      applied.current = true;
      input.current?.focus();
      setSel({ start: 0, end: sheet.base });
    }, 80);
    return () => clearTimeout(id);
  }, [sheet.base]);
  const submit = () => sheet.resolve(value);
  return (
    <Shell onClose={() => sheet.resolve(null)}>
      <Text style={[styles.title, { color: t.ink }]} numberOfLines={1}>{sheet.title}</Text>
      <TextInput
        ref={input}
        autoFocus
        value={value}
        onChangeText={setValue}
        selection={sel}
        onSelectionChange={() => applied.current && sel && setSel(undefined)}
        onSubmitEditing={submit}
        returnKeyType="done"
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={t.fresh}
        style={[styles.input, { color: t.ink, backgroundColor: t.field }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        accessibilityLabel="名前"
      />
      <Buttons cancel="キャンセル" ok="決定" onCancel={() => sheet.resolve(null)} onOk={submit} disabled={!value.trim()} />
    </Shell>
  );
}

function TrashSheet({ sheet }: { sheet: Extract<Sheet, { kind: 'trash' }> }) {
  const t = useTheme();
  return (
    <Shell onClose={() => sheet.resolve(false)}>
      <Text style={[styles.title, { color: t.ink }]} numberOfLines={2}>{`「${sheet.name}」をゴミ箱に入れる`}</Text>
      <Buttons cancel="キャンセル" ok="ゴミ箱に入れる" danger onCancel={() => sheet.resolve(false)} onOk={() => sheet.resolve(true)} />
    </Shell>
  );
}

/* ===== 移動先 ===== */
type Node = { key: string; name: string; loc: Loc };
const locKey = (l: Loc) => (l.kind === 'drive' ? 'd:' + l.id : 'p:' + JSON.stringify([l.root, l.path]));
const sameLoc = (a: Loc, b: Loc) => locKey(a) === locKey(b);

function useKids(open: Set<string>, tops: Node[]) {
  const qc = useQueryClient();
  const [kids, setKids] = useState<Record<string, Node[] | 'error'>>({});
  const nodes = useRef(new Map<string, Node>());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    tops.forEach((n) => nodes.current.set(n.key, n));
    for (const key of open) {
      const node = nodes.current.get(key);
      if (!node || asked.current.has(key)) continue;
      asked.current.add(key);
      const l = node.loc;
      const run = async (): Promise<Node[]> => {
        if (l.kind === 'drive') {
          return (await listChildren(l.id)).folders.map((f: DFile) => ({ key: 'd:' + f.id, name: f.name, loc: { kind: 'drive', id: f.id } }));
        }
        const entries = await qc.fetchQuery(childrenQuery({ root: l.root, path: l.path }));
        return entries.filter((e) => e.dir).map((e) => ({
          key: locKey({ kind: 'pc', root: l.root, path: e.path }), name: e.name, loc: { kind: 'pc', root: l.root, path: e.path },
        }));
      };
      run().then(
        (list) => {
          list.forEach((n) => nodes.current.set(n.key, n));
          setKids((k) => ({ ...k, [key]: list }));
        },
        () => setKids((k) => ({ ...k, [key]: 'error' })),
      );
    }
  }, [open, tops, qc]);
  return kids;
}

function FolderSheet({ sheet }: { sheet: Extract<Sheet, { kind: 'folder' }> }) {
  const t = useTheme();
  const item: Item = sheet.item;
  const drive = item.kind === 'drive';
  const [selected, setSelected] = useState<Loc | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [driveRoot, setDriveRoot] = useState<string | null>(null);
  const roots = useQuery({ ...rootsQuery, enabled: !drive });
  useEffect(() => {
    if (drive) void getRootId().then(setDriveRoot, () => sheet.resolve(null));
  }, [drive, sheet]);

  const tops = useMemo<Node[]>(() => {
    if (drive) return driveRoot ? [{ key: 'd:' + driveRoot, name: 'マイドライブ', loc: { kind: 'drive', id: driveRoot } }] : [];
    return (roots.data ?? []).map((r) => ({ key: locKey({ kind: 'pc', root: r.id, path: '' }), name: r.name, loc: { kind: 'pc', root: r.id, path: '' } }));
  }, [drive, driveRoot, roots.data]);
  const kids = useKids(open, tops);

  // 移動元の場所（親）。親へ移しても何も変わらないので選べない
  const parent: Loc | null = item.kind === 'drive'
    ? (item.f.parents[0] ? { kind: 'drive', id: item.f.parents[0] } : null)
    : { kind: 'pc', root: item.root, path: item.path.split('/').slice(0, -1).join('/') };
  const self: Loc = item.kind === 'drive' ? { kind: 'drive', id: item.f.id } : { kind: 'pc', root: item.root, path: item.path };
  const blocked = (l: Loc) => sameLoc(l, self) || (parent != null && sameLoc(l, parent));

  type Row = { node: Node; depth: number; state?: 'load' | 'error' };
  const rows: Row[] = [];
  const walk = (node: Node, depth: number) => {
    rows.push({ node, depth });
    if (sameLoc(node.loc, self) || !open.has(node.key)) return;
    const k = kids[node.key];
    if (!k) rows.push({ node: { key: node.key + ':load', name: '', loc: node.loc }, depth: depth + 1, state: 'load' });
    else if (k === 'error') rows.push({ node: { key: node.key + ':err', name: '読み込めませんでした', loc: node.loc }, depth: depth + 1, state: 'error' });
    else k.forEach((c) => walk(c, depth + 1));
  };
  tops.forEach((n) => walk(n, 0));

  const toggle = (key: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });
  const cancel = () => sheet.resolve(null);
  return (
    <Shell onClose={cancel} bottom>
      <View style={styles.head}>
        <Press mode="dim" onPress={cancel} style={styles.headBtn} accessibilityLabel="閉じる">
          <X size={21} color={t.ink} strokeWidth={2} />
        </Press>
        <Text style={[styles.title, styles.headTitle, { color: t.ink }]} numberOfLines={1}>移動先</Text>
        <View style={styles.headBtn} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 8 }}>
        {(drive ? !driveRoot : roots.isLoading) ? <View style={styles.center}><Loader size={20} /></View> : null}
        {rows.map(({ node, depth, state }) => {
          const left = 12 + depth * 18;
          if (state === 'load') return <View key={node.key} style={[styles.row, { paddingLeft: left + 28 }]}><Loader size={16} /></View>;
          if (state === 'error') return <Text key={node.key} style={[styles.rowText, styles.err, { color: t.ink2, paddingLeft: left + 28 }]}>{node.name}</Text>;
          const dis = blocked(node.loc);
          const isSelf = sameLoc(node.loc, self);
          const isOpen = open.has(node.key);
          const on = selected != null && sameLoc(selected, node.loc);
          const Chev = isOpen ? ChevronDown : ChevronRight;
          return (
            <View key={node.key} style={[styles.row, { paddingLeft: left }, on && { backgroundColor: t.freshBg }]}>
              {isSelf ? <View style={styles.chev} /> : (
                <Press mode="dim" onPress={() => toggle(node.key)} style={styles.chev} accessibilityLabel={isOpen ? '閉じる' : '開く'}>
                  <Chev size={16} color={t.ink2} />
                </Press>
              )}
              <Press
                disabled={dis}
                onPress={() => setSelected(node.loc)}
                style={[styles.pick, dis && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={node.name}
                accessibilityState={{ selected: on, disabled: dis }}
              >
                <Folder size={20} color={on ? t.fresh : t.ink2} strokeWidth={1.9} />
                <Text style={[styles.rowText, { color: on ? t.fresh : t.ink }]} numberOfLines={1}>{node.name}</Text>
              </Press>
            </View>
          );
        })}
      </ScrollView>
      <Buttons cancel="キャンセル" ok="ここに移動" onCancel={cancel} onOk={() => selected && sheet.resolve(selected)} disabled={!selected} />
    </Shell>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center' },
  bottom: { justifyContent: 'flex-end' },
  card: {
    width: '90%', maxWidth: 460, borderRadius: 18, borderCurve: 'continuous', borderWidth: 1, padding: 16, gap: 12,
  },
  title: { fontSize: 16, fontWeight: '700' },
  input: { height: 46, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 12, fontSize: 16 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  btn: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' },
  btnText: { fontSize: 15.5 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -8, marginTop: -8 },
  headBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headTitle: { flex: 1, textAlign: 'center' },
  center: { padding: 20, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 12, borderRadius: 10 },
  chev: { width: 28, height: 44, alignItems: 'center', justifyContent: 'center' },
  pick: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowText: { fontSize: 16, flexShrink: 1 },
  err: { paddingVertical: 10, fontSize: 14 },
});
