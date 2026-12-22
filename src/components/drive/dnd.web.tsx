// ファイル一覧のドラッグ＆ドロップ（Web：HTML5）。
// 行は「つかめるもの」と「落とし先」を登録するだけで、判定・色付け・自動スクロールは一覧側（DropArea）でまとめて行う
import { type ComponentRef, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { DragRowProps, DropAreaProps } from '@/components/drive/dnd';
import { mimeFromName } from '@/lib/drive/api';
import { type Item, type Picked, type Target, canDrop, itemKey, locKey, topLevel } from '@/lib/drive/items';
import { moveTo, opsUi, uploadFiles } from '@/lib/drive/ops';
import { clearSel, withSelection } from '@/lib/drive/select';
import { createStore } from '@/lib/kakeibo';
import { useTheme } from '@/theme';

export const nativeRowMenu: boolean = false;

const MARK = 'data-dnd-row';
const SPRING_MS = 700;
const EDGE = 48; // 上下端からこの幅に入ると自動でスクロールする
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

const hover = createStore({ key: '' }); // 色を付ける落とし先（locKey）
const setHover = (key: string) => {
  if (hover.get().key !== key) hover.set({ key });
};
let dragging: Item[] | null = null;
const rows = new WeakMap<Element, { current: DragRowProps }>();

const asElement = (v: unknown) => v as HTMLElement | null;

function countBadge(n: number) {
  const el = document.createElement('div');
  el.textContent = `${n} 件`;
  el.style.cssText =
    'position:fixed;top:-100px;left:0;padding:6px 12px;border-radius:14px;background:#e3a23f;color:#000;font:700 14px system-ui';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 0);
  return el;
}

export function DragRow(props: DragRowProps) {
  const t = useTheme();
  const { key } = hover.useStore();
  const box = useRef<ComponentRef<typeof View>>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const { item, target, folder, children } = props;
  const draggable = !!item && !item.protect;

  useEffect(() => {
    const el = asElement(box.current);
    if (!el) return;
    el.setAttribute(MARK, '');
    rows.set(el, latest);
    const start = (e: DragEvent) => {
      const it = latest.current.item;
      if (!it || !e.dataTransfer) return;
      dragging = topLevel(withSelection(it));
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-agenthub', '1'); // 何か入れないと始まらないブラウザがある
      if (dragging.length > 1) e.dataTransfer.setDragImage(countBadge(dragging.length), -12, -8);
    };
    const end = () => {
      dragging = null;
      setHover('');
    };
    el.addEventListener('dragstart', start);
    el.addEventListener('dragend', end);
    return () => {
      el.removeEventListener('dragstart', start);
      el.removeEventListener('dragend', end);
    };
  }, []);
  useEffect(() => {
    const el = asElement(box.current);
    if (el) el.draggable = draggable;
  }, [draggable]);

  const on = !!folder && !!target && key === locKey(target.loc);
  return (
    <View ref={box} style={on ? { backgroundColor: t.freshBg } : undefined}>
      {children}
    </View>
  );
}

/* ===== 外部から落とされたファイル・フォルダ ===== */
async function walk(entry: FileSystemEntry, dirs: string[], out: { files: Picked[]; folders: string[][] }) {
  if (JUNK.has(entry.name)) return;
  if (entry.isFile) {
    const f = await new Promise<File>((ok, ng) => (entry as FileSystemFileEntry).file(ok, ng));
    out.files.push(asPicked(f, dirs));
    return;
  }
  const here = [...dirs, entry.name];
  out.folders.push(here);
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // 1回で全部は返らない（Chrome は100件ずつ）ので、空になるまで読む
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((ok, ng) => reader.readEntries(ok, ng));
    if (!part.length) return;
    for (const e of part) await walk(e, here, out);
  }
}
const asPicked = (f: File, dirs: string[]): Picked => ({
  name: f.name, mime: f.type || mimeFromName(f.name), src: { uri: '', blob: f, size: f.size }, dirs,
});

async function dropExternal(dt: DataTransfer, target: Target) {
  // DataTransfer はイベントを抜けると空になるので、待つ前に取り出す
  const entries = [...dt.items].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter((e) => e != null);
  const plain = [...dt.files];
  const out = { files: [] as Picked[], folders: [] as string[][] };
  if (entries.length) for (const e of entries) await walk(e, [], out);
  else out.files = plain.map((f) => asPicked(f, []));
  if (out.files.length || out.folders.length) await uploadFiles(target.loc, out.files, out.folders);
}

/* ===== 一覧 ===== */
const isExternal = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

export function DropArea({ root, top, children }: DropAreaProps) {
  const t = useTheme();
  const { key } = hover.useStore();
  const box = useRef<ComponentRef<typeof View>>(null);
  const latest = useRef({ root, top });
  useEffect(() => {
    latest.current = { root, top };
  });

  useEffect(() => {
    const area = asElement(box.current);
    if (!area) return;
    let springEl: Element | null = null;
    let springTimer: ReturnType<typeof setTimeout> | undefined;
    let scroller: Element | null = null;
    let speed = 0;
    let frame = 0;

    const tick = () => {
      if (!speed || !scroller) {
        frame = 0;
        return;
      }
      scroller.scrollTop += speed;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      clearTimeout(springTimer);
      springEl = null;
      speed = 0;
      setHover('');
    };
    const rowAt = (e: DragEvent) => {
      const el = e.target instanceof Element ? e.target.closest(`[${MARK}]`) : null;
      return { el, row: el ? rows.get(el)?.current : undefined };
    };
    const targetOf = (e: DragEvent) => {
      const to = rowAt(e).row?.target ?? latest.current.root;
      if (!to) return null;
      return isExternal(e) || (dragging && canDrop(dragging, to)) ? to : null;
    };

    const over = (e: DragEvent) => {
      if (!isExternal(e) && !dragging) return;
      e.preventDefault();
      const to = targetOf(e);
      if (e.dataTransfer) e.dataTransfer.dropEffect = !to ? 'none' : isExternal(e) ? 'copy' : 'move';
      setHover(to ? locKey(to.loc) : '');

      const { el, row } = rowAt(e);
      if (el !== springEl) {
        clearTimeout(springTimer);
        springEl = el;
        const self = row?.item && dragging?.some((d) => itemKey(d) === itemKey(row.item!));
        if (row?.spring && !self) springTimer = setTimeout(() => el && rows.get(el)?.current.spring?.(), SPRING_MS);
      }

      if (!scroller?.isConnected) {
        scroller = e.target instanceof Element ? e.target : null;
        while (scroller && scroller !== area && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
          scroller = scroller.parentElement;
        }
        if (scroller === area) scroller = null;
      }
      const r = area.getBoundingClientRect();
      const up = r.top + latest.current.top + EDGE - e.clientY;
      const down = e.clientY - (Math.min(r.bottom, window.innerHeight) - EDGE);
      speed = up > 0 ? -Math.min(14, 2 + up / 4) : down > 0 ? Math.min(14, 2 + down / 4) : 0;
      if (speed && !frame) frame = requestAnimationFrame(tick);
    };
    const leave = (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node) || !area.contains(e.relatedTarget)) stop();
    };
    const drop = (e: DragEvent) => {
      if (!isExternal(e) && !dragging) return;
      e.preventDefault();
      const to = targetOf(e);
      // dragging は渡してから空にする。先にローカルへ退避する書き方は、本番ビルドの最適化で退避ごと消えて動かない
      if (to && e.dataTransfer) {
        if (isExternal(e)) void dropExternal(e.dataTransfer, to);
        else if (dragging) void moveTo(dragging, to.loc);
      }
      dragging = null;
      stop();
    };
    // 一覧の外に落とし損ねても、ブラウザがそのファイルを開いて画面が消えないようにする
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented || !isExternal(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !opsUi.get().sheet) clearSel();
    };
    area.addEventListener('dragover', over);
    area.addEventListener('dragleave', leave);
    area.addEventListener('drop', drop);
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    window.addEventListener('dragend', stop); // 取り消しでも、自動展開とスクロールを残さない
    window.addEventListener('keydown', esc);
    return () => {
      stop();
      cancelAnimationFrame(frame);
      area.removeEventListener('dragover', over);
      area.removeEventListener('dragleave', leave);
      area.removeEventListener('drop', drop);
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
      window.removeEventListener('dragend', stop);
      window.removeEventListener('keydown', esc);
    };
  }, []);

  return (
    <View ref={box} style={styles.fill}>
      {children}
      {root && key === locKey(root.loc) ? (
        <View style={[styles.frame, { top, borderColor: t.fresh, pointerEvents: 'none' }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  frame: { position: 'absolute', left: 0, right: 0, bottom: 0, borderWidth: 2 },
});
