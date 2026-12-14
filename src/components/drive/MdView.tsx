'use no memo';
import { Renderer, useMarkdown } from 'react-native-marked';
import { isValidElement, type ReactNode, useEffect, useMemo, useRef } from 'react';
import { FlatList, Linking, Text, type TextStyle, View, type ViewStyle } from 'react-native';
import { toast } from '@/components/Toast';
import { MONO, useTheme } from '@/theme';

const REL = 'dvrel:/';
const isRel = (href: string) => !/^([a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(href);

// 検索一致のハイライト片（要素ツリーから一致位置のブロック番号を逆引きするため独立コンポーネントにする）
function Mark({
  children,
  active,
  fresh,
  freshBg,
}: {
  children: string;
  active: boolean;
  fresh: string;
  freshBg: string;
}) {
  return (
    <Text style={{ backgroundColor: active ? fresh : freshBg, color: active ? '#000000' : fresh }}>
      {children}
    </Text>
  );
}

type SearchOpts = {
  needle: string;
  activeIndex: number;
  fresh: string;
  freshBg: string;
};

// リンクは自前で処理：外部URLは端末のブラウザ、相対パスはアプリ内でそのファイルを開く（ADR-0019）
class DriveRenderer extends Renderer {
  private onRel?: (href: string) => void;
  private localOnly: boolean;
  private search: SearchOpts | null;
  private n = 0;
  private hitIdx = 0;

  constructor({
    onRel,
    localOnly = false,
    search = null,
  }: {
    onRel?: (href: string) => void;
    localOnly?: boolean;
    search?: SearchOpts | null;
  }) {
    super({ selectable: true });
    this.onRel = onRel;
    this.localOnly = localOnly;
    this.search = search;
  }

  private highlightStr(str: string): string | ReactNode[] {
    const s = this.search;
    if (!s || !s.needle || !str) return str;
    const lower = str.toLowerCase();
    const len = s.needle.length;
    let pos = 0;
    let hit = lower.indexOf(s.needle, pos);
    if (hit < 0) return str;
    const nodes: ReactNode[] = [];
    while (hit >= 0) {
      if (hit > pos) nodes.push(str.slice(pos, hit));
      const idx = this.hitIdx++;
      nodes.push(
        <Mark key={`m${idx}`} active={idx === s.activeIndex} fresh={s.fresh} freshBg={s.freshBg}>
          {str.slice(hit, hit + len)}
        </Mark>,
      );
      pos = hit + len;
      hit = lower.indexOf(s.needle, pos);
    }
    if (pos < str.length) nodes.push(str.slice(pos));
    return nodes;
  }

  text(text: string | ReactNode[], styles?: TextStyle): ReactNode {
    if (typeof text === 'string' && this.search?.needle) {
      return super.text(this.highlightStr(text), styles);
    }
    return super.text(text, styles);
  }

  codespan(text: string, styles?: TextStyle): ReactNode {
    if (this.search?.needle) {
      const h = this.highlightStr(text);
      if (Array.isArray(h)) {
        return (
          <Text key={`cs${this.n++}`} selectable style={styles}>
            {h}
          </Text>
        );
      }
    }
    return super.codespan(text, styles);
  }

  code(text: string, language?: string, containerStyle?: ViewStyle, textStyle?: TextStyle): ReactNode {
    if (this.search?.needle) {
      const h = this.highlightStr(text);
      if (Array.isArray(h)) {
        return (
          <View key={`cb${this.n++}`} style={containerStyle}>
            <Text selectable style={textStyle}>
              {h}
            </Text>
          </View>
        );
      }
    }
    return super.code(text, language, containerStyle, textStyle);
  }

  link(children: string | ReactNode[], href: string, styles?: TextStyle): ReactNode {
    if (this.localOnly) return this.html(children, styles);
    return (
      <Text
        key={`dl${this.n++}`}
        accessibilityRole="link"
        style={styles}
        onPress={() => {
          // 相対リンクは baseUrl に REL を付けて渡してあるので、外して判定する（ライブラリが先頭に / を足すため）
          if (href.startsWith(REL)) {
            const rel = href.slice(REL.length);
            if (rel.startsWith('#') || !isRel(rel)) return;
            this.onRel?.(rel);
          } else Linking.openURL(href).catch(() => toast('開けませんでした'));
        }}
      >
        {children}
      </Text>
    );
  }

  image(uri: string, alt?: string, style?: Parameters<Renderer['image']>[2], title?: string): ReactNode {
    if (this.localOnly) return this.text(alt || '画像');
    return super.image(uri, alt, style, title);
  }

  linkImage(
    href: string,
    imageUrl: string,
    alt?: string,
    style?: Parameters<Renderer['linkImage']>[3],
    title?: string,
  ): ReactNode {
    if (this.localOnly) return this.text(alt || '画像');
    return super.linkImage(href, imageUrl, alt, style, title);
  }
}

function collectMarkBlocks(elements: ReactNode[]): number[] {
  const blocks: number[] = [];
  const walk = (node: ReactNode, blockIdx: number) => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child, blockIdx);
      return;
    }
    if (isValidElement<{ children?: ReactNode }>(node)) {
      if (node.type === Mark) {
        blocks.push(blockIdx);
        return;
      }
      if (node.props?.children !== undefined) walk(node.props.children, blockIdx);
    }
  };
  elements.forEach((el, idx) => walk(el, idx));
  return blocks;
}

export function MdView({
  text,
  onRelLink,
  localOnly,
  bottom,
  searchQuery,
  searchIndex = 0,
  onMatchCount,
}: {
  text: string;
  onRelLink?: (href: string) => void;
  localOnly?: boolean;
  bottom: number;
  searchQuery?: string;
  searchIndex?: number;
  onMatchCount?: (count: number) => void;
}) {
  const t = useTheme();
  const listRef = useRef<FlatList<ReactNode>>(null);
  const needle = searchQuery?.trim().toLowerCase() ?? '';

  const renderer = useMemo(
    () =>
      new DriveRenderer({
        onRel: onRelLink,
        localOnly,
        search: needle
          ? { needle, activeIndex: searchIndex, fresh: t.fresh, freshBg: t.freshBg }
          : null,
      }),
    [onRelLink, localOnly, needle, searchIndex, t.fresh, t.freshBg],
  );

  const elements = useMarkdown(text, {
    renderer,
    baseUrl: localOnly ? undefined : 'dvrel:',
    theme: { colors: { code: t.paper2, link: localOnly ? t.ink : t.fresh, text: t.ink, border: t.line } },
    styles: {
      text: { color: t.ink, fontSize: 16, lineHeight: 25 },
      codespan: { fontFamily: MONO, fontSize: 14, fontStyle: 'normal', backgroundColor: t.field, color: t.ink },
      code: { backgroundColor: t.field, borderRadius: 8, padding: 12 },
      codeText: { fontFamily: MONO, fontSize: 13.5, fontStyle: 'normal', color: t.ink },
      blockquote: { borderLeftColor: t.fresh, borderLeftWidth: 3, paddingLeft: 10 },
      link: { color: localOnly ? t.ink : t.fresh, fontStyle: 'normal', textDecorationLine: localOnly ? 'none' : 'underline' },
      tableCell: { padding: 8 },
    },
  });

  const matchBlocks = useMemo(() => (needle ? collectMarkBlocks(elements) : []), [elements, needle]);

  useEffect(() => {
    onMatchCount?.(matchBlocks.length);
  }, [matchBlocks.length, onMatchCount]);

  useEffect(() => {
    if (!matchBlocks.length) return;
    const blockIdx = matchBlocks[Math.min(Math.max(searchIndex, 0), matchBlocks.length - 1)];
    if (blockIdx == null) return;
    listRef.current?.scrollToIndex({ index: blockIdx, animated: true, viewPosition: 0.35 });
  }, [searchIndex, matchBlocks]);

  return (
    <FlatList
      ref={listRef}
      data={elements}
      keyExtractor={(_, i) => String(i)}
      renderItem={({ item }) => <>{item}</>}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: bottom }}
      keyboardShouldPersistTaps="handled"
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        listRef.current?.scrollToOffset({ offset: Math.max(0, index * averageItemLength), animated: true });
        setTimeout(() => {
          listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.35 });
        }, 120);
      }}
    />
  );
}

export { isRel };
