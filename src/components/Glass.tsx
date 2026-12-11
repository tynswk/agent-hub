import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';

// iOS 26 以上だけ Apple 純正の Liquid Glass。それ以外（iOS 26 未満・Web・Android）は従来のブラー＋半透明色。
export const liquidGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();

type GlassProps = Omit<ViewProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  // 角丸（ガラスは style.borderRadius で指定する）
  radius: number;
  // 以下 3 つは従来の見た目（ガラスが使えないとき）。blur：ブラー強度（無指定なら無し）、fill：重ねる半透明色
  blur?: number;
  fill?: string;
  // 外周の線。ガラスのときは線を描かず、レイアウトだけ同じ 1px 分を残す。false で線なし
  border?: string | false;
  // ガラスの反応（押したときの光り方）。動的には変えられないので、変えるなら key で作り直す
  interactive?: boolean;
  tint?: string;
  children?: ReactNode;
};

// ナビゲーション層（タブバー・ミニプレーヤー・トースト・浮いたボタン）だけに使う。ガラスの上にガラスは重ねない。
export function Glass({ style, radius, blur, fill, border, interactive = false, tint, children, ...rest }: GlassProps) {
  const t = useTheme();
  const bw = border === false ? 0 : 1;
  // zIndex 0 で重なりの文脈を作り、下地の zIndex -1 がこの外へ沈まないようにする
  const base: ViewStyle = { borderRadius: radius, borderCurve: 'circular', borderWidth: bw, overflow: 'hidden', zIndex: 0 };
  if (liquidGlass) {
    return (
      <GlassView
        key={interactive ? 'i' : 'n'}
        glassEffectStyle="regular"
        isInteractive={interactive}
        tintColor={tint}
        colorScheme={t.dark ? 'dark' : 'light'}
        // 押したときに膨らむ反応を切らないよう、ガラスでは overflow を戻す
        style={[base, { borderColor: 'transparent', overflow: 'visible' }, style]}
        {...rest}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[base, { borderColor: border === false ? undefined : (border ?? t.glassBrd) }, style]} {...rest}>
      {/* 下地は中身より奥へ（Web では absolute の層が static な svg より手前に描かれるため） */}
      {blur ? <BlurView intensity={blur} tint={t.blurTint} style={[StyleSheet.absoluteFill, styles.under]} /> : null}
      {fill ? <View style={[StyleSheet.absoluteFill, styles.under, { backgroundColor: fill }]} /> : null}
      {children}
    </View>
  );
}

type GlassButtonProps = {
  // 外側（押せる範囲）の寸法・位置
  style?: StyleProp<ViewStyle>;
  radius: number;
  fill?: string;
  border?: string | false;
  tint?: string;
  innerStyle?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: 'button';
  children?: ReactNode;
};

// 浮いた丸ボタン。ガラスのときは押下の反応をガラスに任せ、Press の dim は外す。
export function GlassButton({ style, radius, fill, border, tint, innerStyle, children, ...press }: GlassButtonProps) {
  return (
    <Press mode={liquidGlass ? 'none' : 'dim'} style={style} {...press}>
      <Glass
        radius={radius}
        fill={fill}
        border={border}
        tint={tint}
        interactive
        style={[styles.btnInner, innerStyle]}
      >
        {children}
      </Glass>
    </Press>
  );
}

const styles = StyleSheet.create({
  under: { zIndex: -1 },
  // 外側が alignItems: center でも幅が縮まないよう、外枠いっぱいに広げる
  btnInner: { flex: 1, alignSelf: 'stretch', width: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 0 },
});
