'use no memo';
// 等幅の生表示。大きなテキストでも重くならないよう、行をまとめて FlashList に載せる
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { Text } from 'react-native';
import { MONO, useTheme } from '@/theme';

const PER = 40;

type ChunkMatch = {
  // チャンク内の開始インデックス配列
  starts: number[];
  // 全体での開始連番
  baseOffset: number;
};

export function RawText({
  text,
  bottom,
  searchQuery,
  searchIndex = 0,
  onMatchCount,
}: {
  text: string;
  bottom: number;
  searchQuery?: string;
  searchIndex?: number;
  onMatchCount?: (count: number) => void;
}) {
  const t = useTheme();
  const listRef = useRef<FlashListRef<string>>(null);

  const parts = useMemo(() => {
    const lines = text.split('\n');
    const out: string[] = [];
    for (let i = 0; i < lines.length; i += PER) out.push(lines.slice(i, i + PER).join('\n'));
    return out.length ? out : [''];
  }, [text]);

  const needle = searchQuery?.trim().toLowerCase() ?? '';
  const needleLen = needle.length;

  const { byChunk, matchChunk, total } = useMemo(() => {
    const map = new Map<number, ChunkMatch>();
    const chunks: number[] = [];
    if (!needleLen) return { byChunk: map, matchChunk: chunks, total: 0 };
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
      const lower = parts[i].toLowerCase();
      const starts: number[] = [];
      let pos = 0;
      while (pos < lower.length) {
        const hit = lower.indexOf(needle, pos);
        if (hit < 0) break;
        starts.push(hit);
        chunks.push(i);
        pos = hit + needleLen;
      }
      if (starts.length) {
        map.set(i, { starts, baseOffset: offset });
        offset += starts.length;
      }
    }
    return { byChunk: map, matchChunk: chunks, total: offset };
  }, [parts, needle, needleLen]);

  useEffect(() => {
    onMatchCount?.(total);
  }, [total, onMatchCount]);

  useEffect(() => {
    if (!total) return;
    const chunkIdx = matchChunk[Math.min(Math.max(searchIndex, 0), total - 1)];
    if (chunkIdx == null) return;
    try {
      listRef.current?.scrollToIndex({ index: chunkIdx, animated: true, viewPosition: 0.35 });
    } catch {
      // 未レイアウト時は無視
    }
  }, [searchIndex, total, matchChunk]);

  return (
    <FlashList
      ref={listRef}
      data={parts}
      extraData={`${needle}:${searchIndex}`}
      keyExtractor={(_, i) => String(i)}
      renderItem={({ item, index }) => {
        const m = byChunk.get(index);
        if (!m || !needleLen) {
          return (
            <Text selectable style={{ color: t.ink, fontFamily: MONO, fontSize: 13, lineHeight: 19 }}>
              {item}
            </Text>
          );
        }
        const nodes: ReactNode[] = [];
        let pos = 0;
        m.starts.forEach((s, j) => {
          if (s > pos) nodes.push(item.slice(pos, s));
          const active = m.baseOffset + j === searchIndex;
          nodes.push(
            <Text
              key={j}
              style={{
                backgroundColor: active ? t.fresh : t.freshBg,
                color: active ? '#000000' : t.fresh,
              }}
            >
              {item.slice(s, s + needleLen)}
            </Text>,
          );
          pos = s + needleLen;
        });
        if (pos < item.length) nodes.push(item.slice(pos));
        return (
          <Text selectable style={{ color: t.ink, fontFamily: MONO, fontSize: 13, lineHeight: 19 }}>
            {nodes}
          </Text>
        );
      }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: bottom }}
    />
  );
}
