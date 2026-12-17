'use no memo';
// md・テキスト/コード・HTML のビューア。表示／生の切替、編集、保存時の3方向マージ、15秒ごとの更新確認
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { InFileSearchBar } from '@/components/drive/InFileSearchBar';
import { MdView, isRel } from '@/components/drive/MdView';
import { MergeModal, type MergeAction, type MergeState } from '@/components/drive/MergeModal';
import { RawText } from '@/components/drive/RawText';
import { FullscreenExitButton, ViewerHeader } from '@/components/drive/ViewerHeader';
import { PillSegment } from '@/components/PillSegment';
import { BodySkeleton } from '@/components/Skeleton';
import { toast } from '@/components/Toast';
import { type DFile, DriveError, fetchText, findByPath, getVersion, parentDirs, saveText } from '@/lib/drive/api';
import { putBodyText, readBodyText } from '@/lib/drive/cache';
import { diff3, mergedText } from '@/lib/drive/diff';
import { localBody, putOfflineText } from '@/lib/drive/offline';
import { useFileOpeners } from '@/lib/drive/open';
import { setPreviewDirtyCheck, useSelectPreview } from '@/lib/drive/preview';
import { startPoll } from '@/lib/drive/poll';
import { ago, fmtSize, freshness } from '@/lib/drive/util';
import { useDiscardGuard } from '@/lib/discard';
import { PaneCtx, useWindowId } from '@/lib/layout';
import { MONO, useTheme } from '@/theme';

type K = 'md' | 'code' | 'html';
type Meta = { version: string; modifiedTime: string; size?: string };

export function DocViewer({ file, kind }: { file: DFile; kind: K }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [f, setF] = useState(file);
  const [transfer, setTransfer] = useState('端末の保存内容を確認中…');
  const [text, setText] = useState<string | null>(null);
  const ver = useRef<string | null>(null);
  const [mode, setMode] = useState<'view' | 'raw'>('view');
  const [fullscreen, setFullscreen] = useState(false);
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  const [draft, setDraft] = useState('');
  const editBase = useRef('');
  const editV = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [merge, setMerge] = useState<MergeState | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [matchCount, setMatchCount] = useState(0);
  const notified = useRef<string | null>(null);
  const loadingRef = useRef(false);

  const dirty = editing && draft !== editBase.current;
  // 右ペインの中では、閉じる・別ファイルへ移るときの破棄確認を selectPreview が担う
  const embedded = useContext(PaneCtx).embedded;
  const guard = useDiscardGuard(dirty && !embedded);
  const selectPreview = useSelectPreview();
  const { openFile, openViewer } = useFileOpeners();
  const winId = useWindowId();
  const close = embedded ? () => selectPreview(null) : guard.close;
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    if (!embedded) return;
    setPreviewDirtyCheck(winId, () => dirtyRef.current);
    return () => setPreviewDirtyCheck(winId, null);
  }, [embedded, winId]);

  const applyMeta = (m: Meta) =>
    setF((cur) => {
      const nf = {
        ...cur,
        version: m.version,
        modifiedTime: m.modifiedTime,
        t: Date.parse(m.modifiedTime),
        ...(m.size != null && { size: Number(m.size) }),
      };
      file.version = nf.version;
      file.t = nf.t;
      file.modifiedTime = nf.modifiedTime;
      return nf;
    });

  // 端末に保存した本文を先に出し、裏で版を確かめる。版が同じなら通信は版の確認1回だけ
  const load = useCallback(async () => {
    loadingRef.current = true;
    notified.current = null;
    try {
      const cached = await localBody(file.id);
      let shown = false;
      if (cached) {
        const s = await readBodyText(cached.path);
        if (s !== undefined) {
          setText(s);
          ver.current = cached.version;
          shown = true;
        }
      }
      let m: Meta;
      try {
        m = await getVersion(file.id);
      } catch (e) {
        // 手元を出せていれば、通信できないことは知らせない
        if (shown && !(e instanceof DriveError)) return;
        throw e;
      }
      applyMeta(m);
      if (shown && cached && cached.version === m.version) return;
      const expected = Number(m.size || file.size || 0);
      setTransfer(expected ? '読み込み中　0%　/　' + fmtSize(expected) : '読み込み中…');
      const body = await fetchText(file.id, (loaded, reported) => {
        const total = reported || expected;
        setTransfer(total > 0
          ? '読み込み中　' + Math.min(100, Math.floor(loaded * 100 / total)) + '%　' + fmtSize(loaded) + ' / ' + fmtSize(total)
          : '読み込み中　' + fmtSize(loaded));
      });
      void putBodyText(file.id, m.version, body);
      void putOfflineText(file.id, m.version, body);
      if (editingRef.current) {
        notified.current = m.version;
        toast(`${file.name} が別の場所で更新されました`);
        return;
      }
      setText(body);
      ver.current = m.version;
    } catch (e) {
      setTransfer('読み込みに失敗しました');
      console.warn('load', e);
      toast('読み込めませんでした');
    } finally {
      loadingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  useEffect(() => {
    void load();
  }, [load]);

  // 画面が見えている間だけ更新を見る（Wi-Fi 15秒・モバイル60秒）
  useFocusEffect(
    useCallback(() => {
      const tick = async () => {
        if (AppState.currentState !== 'active') return;
        if (loadingRef.current || savingRef.current || ver.current == null) return;
        try {
          const m = await getVersion(file.id);
          if (savingRef.current) return;
          if (m.version !== ver.current && m.version !== notified.current) {
            notified.current = m.version;
            if (editingRef.current) toast(`${file.name} が別の場所で更新されました`);
            else {
              toast(`${file.name} が更新されたので再読込しました`);
              void load();
            }
          }
        } catch (e) {
          console.warn('更新の確認に失敗', e);
        }
      };
      return startPoll(tick);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [file.id, load]),
  );

  /* ===== 編集 ===== */
  const enterEdit = () => {
    if (editingRef.current || text == null || loadingRef.current) return;
    editingRef.current = true;
    setFullscreen(false);
    setSearching(false);
    editBase.current = text;
    editV.current = ver.current;
    setDraft(text);
    setEditing(true);
    if (process.env.EXPO_PUBLIC_DRIVE_MOCK === '1') (require('@/lib/drive/mock') as typeof import('@/lib/drive/mock')).mockOnEdit(file.id);
  };
  const leaveEdit = () => {
    editingRef.current = false;
    notified.current = null;
    setEditing(false);
    setMode('view');
  };
  const persist = async (body: string) => {
    const r = await saveText(file.id, body, f.mimeType);
    applyMeta(r);
    setText(body);
    ver.current = r.version;
    void putBodyText(file.id, r.version, body);
    void putOfflineText(file.id, r.version, body);
  };
  const openMerge = (theirs: string, theirsV: string) => {
    const chunks = diff3(editBase.current.split('\n'), draft.split('\n'), theirs.split('\n'));
    setMerge({ chunks, theirsV, onlyChanges: true });
  };
  const saveEdit = async () => {
    if (savingRef.current) return;
    if (!dirty) {
      leaveEdit();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const cur = await getVersion(file.id);
      if (cur.version !== editV.current) {
        openMerge(await fetchText(file.id), cur.version);
        return;
      }
      await persist(draft);
      leaveEdit();
      toast('保存しました');
    } catch (e) {
      console.warn('save', e);
      toast('保存できませんでした');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const cancelEdit = () => {
    if (!dirty) return leaveEdit();
    Alert.alert('変更を破棄しますか', undefined, [
      { text: 'キャンセル', style: 'cancel' },
      { text: '破棄', style: 'destructive', onPress: leaveEdit },
    ]);
  };
  const mergeAction = async (a: MergeAction) => {
    const ms = merge;
    if (!ms || a === 'cancel') {
      setMerge(null);
      return;
    }
    setMerge(null);
    if (a === 'reload') {
      leaveEdit();
      await load();
      toast('最新を読み込みました');
      return;
    }
    try {
      // 差分を見ている間にさらに更新されていたら、取り直して差分を出し直す
      const cur = await getVersion(file.id);
      if (cur.version !== ms.theirsV) {
        openMerge(await fetchText(file.id), cur.version);
        toast('さらに更新されていました');
        return;
      }
      await persist(a === 'merge' ? mergedText(ms.chunks) : draft);
      leaveEdit();
      toast(a === 'merge' ? 'マージして保存しました' : '上書きして保存しました');
    } catch (e) {
      console.warn('merge save', e);
      toast('保存できませんでした');
    }
  };

  /* ===== md の相対リンク ===== */
  const followLink = useCallback(
    async (href: string) => {
      try {
        const dir = await parentDirs(file);
        let rel = href.split(/[?#]/)[0];
        try {
          rel = decodeURIComponent(rel);
        } catch {
          // そのまま
        }
        for (const seg of rel.split('/')) {
          if (seg === '..') dir.pop();
          else if (seg && seg !== '.') dir.push(seg);
        }
        const path = dir.join('/');
        const target = path ? await findByPath(path) : null;
        if (!target) {
          toast('リンク先が見つかりません');
          return;
        }
        openFile(target, !embedded);
      } catch (e) {
        console.warn('link', e);
        toast('リンク先を開けませんでした');
      }
    },
    [file, embedded, openFile],
  );

  const bottom = insets.bottom + 24;
  const editable = kind !== 'html';
  const modes: { key: 'view' | 'raw'; label: string }[] =
    kind === 'md'
      ? [
          { key: 'view', label: '表示' },
          { key: 'raw', label: '生' },
        ]
      : [
          { key: 'view', label: '描画' },
          { key: 'raw', label: '生' },
        ];
  const fr = freshness(f.t);

  const canSearch = text != null && !editing && (kind !== 'html' || mode === 'raw');
  const activeQuery = searching && canSearch ? searchQuery : '';
  const handleMatchCount = useCallback((n: number) => {
    setMatchCount(n);
    setSearchIndex((cur) => (n === 0 ? 0 : Math.min(cur, n - 1)));
  }, []);
  const stepMatch = (delta: number) => {
    if (matchCount <= 0) return;
    setSearchIndex((cur) => (cur + delta + matchCount) % matchCount);
  };

  let body;
  if (editing) {
    body = (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          scrollEnabled
          textAlignVertical="top"
          accessibilityLabel={`${file.name} を編集`}
          selectionColor={t.fresh}
          style={[styles.edit, { color: t.ink, fontFamily: MONO, paddingBottom: bottom }]}
        />
      </KeyboardAvoidingView>
    );
  } else if (text == null) {
    body = (
      <View style={{ flex: 1 }}>
        <Text accessibilityLiveRegion="polite" style={{ color: t.ink2, padding: 16 }}>{transfer}</Text>
        <BodySkeleton />
      </View>
    );
  } else if (kind === 'md' && mode === 'view') {
    body = (
      <MdView
        text={text}
        onRelLink={followLink}
        bottom={bottom}
        searchQuery={activeQuery}
        searchIndex={searchIndex}
        onMatchCount={handleMatchCount}
      />
    );
  } else if (kind === 'html' && mode === 'view') {
    body = (
      <WebView
        source={{ html: text, baseUrl: 'about:blank' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled={false}
        allowFileAccess={false}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url.startsWith('about:') || r.url.startsWith('data:')}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    );
  } else {
    body = (
      <RawText
        text={text}
        bottom={bottom}
        searchQuery={activeQuery}
        searchIndex={searchIndex}
        onMatchCount={handleMatchCount}
      />
    );
  }

  const fs = fullscreen && !editing;
  return (
    <View style={{ flex: 1, backgroundColor: t.paper }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} hidden={fs} />
      {!fs ? (
        <>
          <ViewerHeader
            file={f}
            onClose={close}
            onFullscreen={text != null && !embedded ? () => setFullscreen(true) : undefined}
            onExpand={embedded ? () => openViewer(file, true) : undefined}
            onSearch={
              canSearch
                ? () => {
                    setSearching((v) => {
                      if (v) {
                        setSearchQuery('');
                        setSearchIndex(0);
                      }
                      return !v;
                    });
                  }
                : undefined
            }
            searchActive={searching && canSearch}
            edit={
              editable && text != null
                ? { editing, busy: saving, onEdit: enterEdit, onSave: () => void saveEdit(), onCancel: cancelEdit }
                : undefined
            }
          />
          {searching && canSearch ? (
            <InFileSearchBar
              query={searchQuery}
              onChangeQuery={(q) => {
                setSearchQuery(q);
                setSearchIndex(0);
              }}
              total={matchCount}
              current={searchIndex}
              onPrev={() => stepMatch(-1)}
              onNext={() => stepMatch(1)}
              onClose={() => {
                setSearching(false);
                setSearchQuery('');
                setSearchIndex(0);
              }}
            />
          ) : null}
          {!editing ? (
            <View style={styles.sub}>
              <Text style={[styles.meta, { color: fr === 'fresh' ? t.fresh : t.ink2 }]} numberOfLines={1}>
                {ago(f.t)}に更新{f.size != null ? ` ・ ${fmtSize(f.size)}` : ''}
              </Text>
              {kind !== 'code' ? <PillSegment width={124} options={modes} value={mode} onChange={setMode} /> : null}
            </View>
          ) : null}
        </>
      ) : null}
      <View style={{ flex: 1, paddingTop: fs && !(kind === 'html' && mode === 'view') ? insets.top : 0 }}>{body}</View>
      {fs ? <FullscreenExitButton onPress={() => setFullscreen(false)} /> : null}
      <MergeModal state={merge} onChange={setMerge} onAction={(a) => void mergeAction(a)} />
    </View>
  );
}

const styles = StyleSheet.create({
  sub: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  meta: { fontSize: 13, flexShrink: 1 },
  edit: { flex: 1, fontSize: 14, lineHeight: 21, paddingHorizontal: 16, paddingTop: 10 },
});
