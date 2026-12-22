// Drive の行まわりの小部品：名前（途中を省略して拡張子を残す）・種別アイコン
import {
  Circle,
  CircleCheck,
  File as FileIcon,
  FileCode,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Music,
  Presentation,
} from 'lucide-react-native';
import { type StyleProp, Text, type TextStyle, View } from 'react-native';
import type { DFile } from '@/lib/drive/api';
import { type Kind, kindOf, splitName } from '@/lib/drive/util';
import { useTheme } from '@/theme';

// クエリ語に一致する部分をハイライトしたインラインテキスト
function renderHighlighted(text: string, terms: string[], color: string) {
  if (!terms.length || !text) return text;
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const term of terms) {
    let idx = 0;
    while (idx < lower.length) {
      const hit = lower.indexOf(term, idx);
      if (hit < 0) break;
      ranges.push([hit, hit + term.length]);
      idx = hit + term.length;
    }
  }
  if (!ranges.length) return text;
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && r[0] <= prev[1]) prev[1] = Math.max(prev[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const nodes: (string | ReturnType<typeof Text>)[] = [];
  let pos = 0;
  merged.forEach(([s, e], i) => {
    if (s > pos) nodes.push(text.slice(pos, s));
    nodes.push(
      <Text key={i} style={{ color, fontWeight: '700' }}>
        {text.slice(s, e)}
      </Text>,
    );
    pos = e;
  });
  if (pos < text.length) nodes.push(text.slice(pos));
  return nodes;
}

// 長い名前は途中を「…」にして、拡張子は必ず見せる
export function FileName({
  name,
  folder,
  style,
  highlight,
  highlightColor,
}: {
  name: string;
  folder?: boolean;
  style?: StyleProp<TextStyle>;
  highlight?: string;
  highlightColor?: string;
}) {
  const [stem, ext] = splitName(name, folder);
  const terms = highlight && highlightColor ? highlight.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
  return (
    <View style={{ flexDirection: 'row', flexShrink: 1, minWidth: 0 }}>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[style, { flexShrink: 1 }]}>
        {terms.length && highlightColor ? renderHighlighted(stem, terms, highlightColor) : stem}
      </Text>
      {ext ? (
        <Text numberOfLines={1} style={[style, { flexShrink: 0 }]}>
          {terms.length && highlightColor ? renderHighlighted(ext, terms, highlightColor) : ext}
        </Text>
      ) : null}
    </View>
  );
}

const ICONS: Record<Kind, typeof FileIcon> = {
  md: FileText,
  code: FileCode,
  video: Film,
  audio: Music,
  image: ImageIcon,
  pdf: Presentation,
  html: Globe,
  other: FileIcon,
};
export function KindIcon({ file, size = 20, color }: { file: Pick<DFile, 'name' | 'mimeType' | 'size'>; size?: number; color: string }) {
  const I = ICONS[kindOf(file)];
  return <I size={size} color={color} strokeWidth={1.9} />;
}
// 選択中に行のアイコンの代わりに出す印
export function SelectMark({ on }: { on: boolean }) {
  const t = useTheme();
  return on ? <CircleCheck size={20} color={t.fresh} strokeWidth={2.2} /> : <Circle size={20} color={t.ink2} strokeWidth={1.7} />;
}
export const kindIcon = (k: Kind) => ICONS[k];
