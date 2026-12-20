import AsyncStorage from '@react-native-async-storage/async-storage';
import { Tabs, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MiniPlayer } from '@/components/drive/MiniPlayer';
import { LAST_TAB_KEY, PillTabBar } from '@/components/PillTabBar';
import { useQuickActions } from '@/lib/quickActions';
import { tabBoot } from '@/tabState';

const TABS = ['index', 'chat', 'kakeibo', 'drive'];

export default function TabsLayout() {
  const router = useRouter();
  const launchPath = useRef(usePathname());
  useQuickActions();
  const [initial, setInitial] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(LAST_TAB_KEY)
      .then((v) => setInitial(v && TABS.includes(v) ? v : 'index'))
      .catch(() => setInitial('index'));
  }, []);

  // 前回開いていたタブへ。ナビゲータが立ち上がった後に1回だけ移動し、移動中は隠す。
  useEffect(() => {
    if (!initial) return;
    const id = setTimeout(() => {
      if (initial !== 'index' && launchPath.current === '/') {
        router.navigate(`/${initial}` as '/chat' | '/kakeibo' | '/drive');
      }
      setTimeout(() => {
        tabBoot.instant = false;
        setReady(true);
      }, 60);
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  if (!initial) return null;
  return (
    <View style={[styles.flex, { opacity: ready ? 1 : 0 }]}>
      <View style={styles.flex}>
        <Tabs
          tabBar={(props) => <PillTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            sceneStyle: { backgroundColor: 'transparent' },
          }}
        >
          <Tabs.Screen name="index" options={{ title: 'セッション' }} />
          <Tabs.Screen name="chat" options={{ title: 'チャット' }} />
          <Tabs.Screen name="kakeibo" options={{ title: '家計簿' }} />
          <Tabs.Screen name="drive" options={{ title: 'ファイル' }} />
        </Tabs>
        <MiniPlayer />
      </View>
    </View>
  );
}

// 幅の使い方は各タブが決める（1 列の画面は ScreenShell の column で最大 720pt の中央寄せ）
const styles = StyleSheet.create({
  flex: { flex: 1 },
});
