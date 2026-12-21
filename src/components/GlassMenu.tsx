import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import {
  type ComponentRef,
  Fragment,
  type ReactNode,
  type Ref,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ActionSheetIOS,
  Modal,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Glass, liquidGlass } from '@/components/Glass';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';
import { useWindowSize } from '@/lib/layout';

// sep：この項目の前に区切り線を入れる（iOS のネイティブメニューは Divider、ActionSheet では無視）
export type MenuItem = { key: string; label: string; onSelect: () => void; danger?: boolean; sep?: boolean };

export type Anchor = { x: number; y: number; w: number; h: number };
export type GlassMenuHandle = { openAt: (a: Anchor) => void };
const DUR = 140;
const MENU_W = 220;
const ROW_H = 46;
const SEP_H = 9;

type SwiftUiLib = typeof import('@expo/ui/swift-ui');
type SwiftUiMods = typeof import('@expo/ui/swift-ui/modifiers');

let swiftUi: SwiftUiLib | null = null;
let swiftMods: SwiftUiMods | null = null;
if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    swiftUi = require('@expo/ui/swift-ui');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    swiftMods = require('@expo/ui/swift-ui/modifiers');
  } catch {
    swiftUi = null;
    swiftMods = null;
  }
}

// iOS は SwiftUI のネイティブ UIMenu（画面を覆わないプルダウン）、imperative 起動時は ActionSheetIOS。
// Android はフォールバックメニュー。
export function GlassMenu({
  items,
  selectedKey,
  onPrimaryAction,
  children,
  ref,
  width = MENU_W,
  style,
}: {
  items: MenuItem[];
  selectedKey?: string;
  onPrimaryAction?: () => void;
  children?: (open: () => void) => ReactNode;
  ref?: Ref<GlassMenuHandle>;
  width?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const { width: sw, height: sh } = useWindowSize();
  const box = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [visible, setVisible] = useState(false);
  const k = useSharedValue(0);

  const openActionSheetIos = useCallback(() => {
    const options = [...items.map((it) => (it.key === selectedKey ? `✓ ${it.label}` : it.label)), 'キャンセル'];
    const cancelButtonIndex = items.length;
    const destructiveIndex = items.findIndex((it) => it.danger);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex,
        destructiveButtonIndex: destructiveIndex >= 0 ? destructiveIndex : undefined,
        userInterfaceStyle: t.dark ? 'dark' : 'light',
      },
      (idx) => {
        if (idx >= 0 && idx < items.length) {
          Haptics.selectionAsync();
          items[idx].onSelect();
        }
      },
    );
  }, [items, selectedKey, t.dark]);

  const show = useCallback(
    (a: Anchor) => {
      if (Platform.OS === 'ios') {
        openActionSheetIos();
        return;
      }
      setAnchor(a);
      setVisible(true);
      k.value = 0;
      k.value = withTiming(1, { duration: DUR, easing: Easing.out(Easing.cubic) });
    },
    [k, openActionSheetIos],
  );
  const open = useCallback(() => {
    if (Platform.OS === 'ios') {
      openActionSheetIos();
      return;
    }
    box.current?.measureInWindow((x, y, w, h) => show({ x, y, w, h }));
  }, [openActionSheetIos, show]);
  useImperativeHandle(ref, () => ({ openAt: show }), [show]);

  const close = useCallback(
    (after?: () => void) => {
      k.value = withTiming(0, { duration: DUR, easing: Easing.out(Easing.cubic) });
      setTimeout(() => {
        setVisible(false);
        after?.();
      }, DUR);
    },
    [k],
  );

  // iOS で children がある場合は SwiftUI のネイティブ UIMenu をボタン矩形にぴったり重ねて開く
  // selectedKey 指定時は Toggle を使い、左端のチェック列を揃えて文字がズレないようにする
  if (Platform.OS === 'ios' && children && swiftUi && swiftMods) {
    const { Host, Menu, Button, Toggle, Rectangle, Divider } = swiftUi;
    const { frame, opacity } = swiftMods;
    const selectable = selectedKey !== undefined;
    return (
      <View style={style} collapsable={false}>
        <View pointerEvents="none">{children(() => {})}</View>
        <Host style={StyleSheet.absoluteFill} colorScheme={t.dark ? 'dark' : 'light'}>
          <Menu
            onPrimaryAction={onPrimaryAction}
            label={
              <Rectangle
                modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity }), opacity(0.001)]}
              />
            }
          >
            {items.flatMap((it) => [
              it.sep ? <Divider key={it.key + ':sep'} /> : null,
              selectable && !it.danger ? (
                <Toggle
                  key={it.key}
                  label={it.label}
                  isOn={it.key === selectedKey}
                  onIsOnChange={() => {
                    Haptics.selectionAsync();
                    it.onSelect();
                  }}
                />
              ) : (
                <Button
                  key={it.key}
                  label={it.label}
                  role={it.danger ? 'destructive' : undefined}
                  onPress={() => {
                    Haptics.selectionAsync();
                    it.onSelect();
                  }}
                />
              ),
            ])}
          </Menu>
        </Host>
      </View>
    );
  }

  const menuH = items.length * ROW_H + items.filter((it) => it.sep).length * SEP_H + 8;
  const a = anchor;
  const right = a ? a.x + a.w / 2 > sw / 2 : false;
  const left = a ? Math.max(12, Math.min(sw - width - 12, right ? a.x + a.w - width : a.x)) : 0;
  const below = a ? a.y + a.h + 6 + menuH < sh - 20 : true;
  const top = a ? (below ? a.y + a.h + 6 : a.y - 6 - menuH) : 0;
  const origin = `${right ? 'right' : 'left'} ${below ? 'top' : 'bottom'}` as const;

  const animStyle = useAnimatedStyle(() => ({
    opacity: k.value,
    transform: [{ scale: 0.82 + 0.18 * k.value }],
  }));

  return (
    <>
      {children ? (
        <View ref={box} collapsable={false} style={style}>
          {children(open)}
        </View>
      ) : null}
      {Platform.OS !== 'ios' ? (
        <Modal transparent visible={visible} animationType="none" onRequestClose={() => close()}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} />
          <Animated.View
            style={[
              styles.menu,
              { left, top, width, borderColor: liquidGlass ? 'transparent' : t.glassBrd, backgroundColor: liquidGlass ? undefined : t.paper2, transformOrigin: origin },
              animStyle,
            ]}
          >
            <Glass radius={14} border={false} blur={80} style={StyleSheet.absoluteFill} />
            <View style={{ padding: 4 }}>
              {items.map((it) => (
                <Fragment key={it.key}>
                {it.sep ? <View style={[styles.sep, { backgroundColor: t.glassBrd }]} /> : null}
                <Press
                  style={styles.row}
                  onPress={() => {
                    Haptics.selectionAsync();
                    close(it.onSelect);
                  }}
                >
                  <Text style={[styles.label, { color: it.danger ? t.red : t.ink }]} numberOfLines={1}>
                    {it.label}
                  </Text>
                  {it.key === selectedKey ? <Check size={18} color={t.fresh} strokeWidth={2.4} /> : null}
                </Press>
                </Fragment>
              ))}
            </View>
          </Animated.View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  menu: { position: 'absolute', borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, overflow: 'hidden' },
  row: {
    height: ROW_H,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: { fontSize: 15.5, flexShrink: 1 },
  sep: { height: StyleSheet.hairlineWidth, marginVertical: 4, marginHorizontal: 8 },
});
