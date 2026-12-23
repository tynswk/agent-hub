import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { type KeyboardTypeOptions, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field } from '@/components/Form';
import { Loader } from '@/components/Loader';
import { PillSegment } from '@/components/PillSegment';
import { Press } from '@/components/Press';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';
import { type ApproveMode, chatUi, patchSettings } from '@/lib/chat';
import { askConfirm } from '@/lib/dialog';
import { setTranslationOn, translation } from '@/lib/translate';
import { useTheme } from '@/theme';

const APPROVE: { key: ApproveMode; label: string }[] = [
  { key: 'manual', label: '毎回確認' },
  { key: 'review', label: '自動判定' },
  { key: 'auto', label: '自動実行' },
];

const patch = patchSettings;

function Row({ label, children }: { label: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <Field>
      <Text style={[styles.rowLabel, { color: t.ink }]}>{label}</Text>
      {children}
    </Field>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <Row label={label}>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: t.green, false: t.field }}
        ios_backgroundColor={t.field}
        thumbColor="#ffffff"
      />
    </Row>
  );
}

// オンでモデルをこの端末に取り込み、オフで消す
function TranslateToggle() {
  const t = useTheme();
  const tr = translation.useStore();
  const size = `${Math.round(tr.total / 1e6)}MB`;
  const change = async (on: boolean) => {
    const ok = on
      ? await askConfirm('翻訳モデルを取り込みますか', `${size}をこの端末に保存します。`, '取り込む')
      : tr.state === 'none' || tr.state === 'error' || (await askConfirm('翻訳モデルを消しますか', `この端末の${size}が空きます。`, '消す'));
    if (ok) setTranslationOn(on);
  };
  const note = !tr.on ? '' : tr.state === 'error' ? '失敗' : tr.state === 'download' ? `${Math.floor((tr.loaded / tr.total) * 100)}%` : '';
  return (
    <Row label="思考を日本語で表示">
      <View style={styles.trail}>
        {note ? <Text style={{ color: t.ink2, fontSize: 14, fontVariant: ['tabular-nums'] }}>{note}</Text> : null}
        <Switch
          value={tr.on}
          onValueChange={(v) => void change(v)}
          trackColor={{ true: t.green, false: t.field }}
          ios_backgroundColor={t.field}
          thumbColor="#ffffff"
        />
      </View>
    </Row>
  );
}

// 確定（フォーカスが外れる・return）で patch を送る。範囲は画面（hub.js）と同じ（外れた値は画面が無視するので、ここで収める）。
// empty：空欄を「未指定」として送れる（最大トークン・シード）
function NumInput({
  value,
  int,
  min,
  max,
  empty,
  keyboardType,
  onCommit,
  label,
}: {
  value: unknown;
  int?: boolean;
  min?: number;
  max?: number;
  empty?: boolean;
  keyboardType: KeyboardTypeOptions;
  onCommit: (v: number | '') => void;
  label: string;
}) {
  const t = useTheme();
  const shown = value === null || value === undefined ? '' : String(value);
  const [s, setS] = useState(shown);
  const commit = () => {
    const raw = s.trim();
    if (raw === '' && empty) {
      setS('');
      if (shown !== '') onCommit('');
      return;
    }
    let n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) {
      setS(shown);
      return;
    }
    if (int) n = Math.round(n);
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    setS(String(n));
    if (String(n) !== shown) onCommit(n);
  };
  return (
    <TextInput
      value={s}
      onChangeText={setS}
      onEndEditing={commit}
      onSubmitEditing={commit}
      keyboardType={keyboardType}
      autoComplete="off"
      autoCorrect={false}
      accessibilityLabel={label}
      selectionColor={t.fresh}
      style={[styles.num, { backgroundColor: t.field, borderColor: t.glassBrd, color: t.ink }]}
    />
  );
}

export default function ChatSettingsSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const headerH = useSheetHeaderHeight();
  const { settings: s } = chatUi.useStore();
  // 「自動実行」を取り消したとき、ドラッグで動いたセグメントを元の位置へ戻すために作り直す
  const [segKey, setSegKey] = useState(0);

  const setApprove = async (k: ApproveMode) => {
    if (k === 'auto' && s?.approveMode !== 'auto') {
      const ok = await askConfirm('自動実行にしますか', 'PCでコマンドが確認なしで実行されます。', '自動実行');
      if (!ok) {
        setSegKey((n) => n + 1);
        return;
      }
    }
    patch({ approveMode: k });
  };

  return (
    <SheetSurface>
      <SheetHeader title="設定" onClose={() => router.back()} />
      {s ? (
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingTop: headerH, paddingBottom: insets.bottom + 24 }}
        >
          <Field label="コマンド承認" column>
            <View style={styles.seg}>
              <PillSegment
                key={'a' + segKey}
                options={APPROVE}
                value={(s.approveMode ?? 'manual') as ApproveMode}
                onChange={(k) => void setApprove(k)}
                width={280}
              />
            </View>
          </Field>
          <Press mode="dim" onPress={() => router.push('/chat-prompt')} accessibilityLabel="システムプロンプト">
            <Row label="システムプロンプト">
              <ChevronRight size={18} color={t.ink2} />
            </Row>
          </Press>
          <Toggle label="ツールの使用" value={!!s.mcp} onChange={(v) => patch({ mcp: v })} />
          <TranslateToggle />
          <Toggle label="数式を描画" value={!!s.math} onChange={(v) => patch({ math: v })} />
          <Row label="思考中の温度">
            <NumInput
              key={'think_temp' + String(s.think_temp)}
              label="思考中の温度"
              value={s.think_temp}
              min={0.01}
              max={2}
              keyboardType="decimal-pad"
              onCommit={(n) => patch({ think_temp: Number(n) })}
            />
          </Row>
          <Row label="回答の温度">
            <NumInput
              key={'temp' + String(s.temperature)}
              label="回答の温度"
              value={s.temperature}
              min={0}
              max={2}
              keyboardType="decimal-pad"
              onCommit={(n) => patch({ temperature: Number(n) })}
            />
          </Row>
          <Row label="Top-p">
            <NumInput
              key={'top_p' + String(s.top_p)}
              label="Top-p"
              value={s.top_p}
              min={0}
              max={1}
              keyboardType="decimal-pad"
              onCommit={(n) => patch({ top_p: Number(n) })}
            />
          </Row>
          <Row label="Top-k">
            <NumInput
              key={'top_k' + String(s.top_k)}
              label="Top-k"
              value={s.top_k}
              int
              min={0}
              max={1000}
              keyboardType="number-pad"
              onCommit={(n) => patch({ top_k: Number(n) })}
            />
          </Row>
          <Row label="最大トークン">
            <NumInput
              key={'max' + String(s.max)}
              label="最大トークン"
              value={s.max}
              int
              min={1}
              empty
              keyboardType="number-pad"
              onCommit={(n) => patch({ max: n })}
            />
          </Row>
          <Row label="シード">
            <NumInput
              key={'seed' + String(s.seed)}
              label="シード"
              value={s.seed}
              int
              empty
              keyboardType="numbers-and-punctuation"
              onCommit={(n) => patch({ seed: n })}
            />
          </Row>
        </ScrollView>
      ) : (
        <View style={[styles.center, { paddingTop: headerH }]}>
          <Loader />
        </View>
      )}
    </SheetSurface>
  );
}

const styles = StyleSheet.create({
  trail: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  seg: { alignItems: 'flex-start' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, fontSize: 15 },
  num: {
    width: 120,
    borderWidth: 1,
    borderRadius: 9,
    borderCurve: 'continuous',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
