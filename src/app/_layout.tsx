import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorScreen } from '@/components/ErrorScreen';
import { HubAuthGate } from '@/components/HubAuthGate';
import { ToastHost } from '@/components/Toast';
import { initAuth } from '@/lib/drive/auth';
import { initOffline } from '@/lib/drive/offline';
import { MediaHost } from '@/lib/drive/media';
import { initHubAuth } from '@/lib/hubAuth';
import { WindowSizeProvider } from '@/lib/layout';
import { initLocal } from '@/lib/local';
import { startOtaWatcher } from '@/lib/ota';
import { startWirelessAgent } from '@/lib/wireless/agent';
import { queryClient } from '@/lib/queryClient';
import { useTheme } from '@/theme';
import { WindowControlsProvider } from '../../modules/window-controls/src';

// iOS は標準のシート（formSheet）。Android（Expo Go での確認用）は formSheet の中身が描画されないため通常のモーダルにする。
const SHEET_PRESENTATION = Platform.OS === 'ios' ? 'formSheet' : 'modal';

// ルートの描画中に投げられた例外は、アプリを落とさず画面に出す（expo-router の規約）。
export { ErrorBoundary } from '@/components/RouteError';

// JS の致命的エラーはネイティブの abort に繋がるので、画面表示に回す。
let reportFatal: ((e: unknown) => void) | null = null;
let pendingFatal: unknown = null;
const prevHandler = ErrorUtils.getGlobalHandler();
ErrorUtils.setGlobalHandler((e, isFatal) => {
  if (!isFatal) {
    prevHandler?.(e, isFatal);
    return;
  }
  if (reportFatal) reportFatal(e);
  else pendingFatal = e;
});

// expo-router がスプラッシュを消すのはアプリ全体で1回だけ。2枚目以降のウインドウは自分で消す
let windowsOpened = 0;

export default function RootLayout() {
  const t = useTheme();
  const [fatal, setFatal] = useState<unknown>(pendingFatal);
  useEffect(() => {
    reportFatal = setFatal;
    return () => {
      reportFatal = null;
    };
  }, []);

  useEffect(() => {
    void initHubAuth();
    void initLocal();
    void initAuth();
    initOffline();
    startWirelessAgent();
    return startOtaWatcher();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'ios' || windowsOpened++ === 0) return;
    const id = requestAnimationFrame(() => SplashScreen.hide());
    return () => cancelAnimationFrame(id);
  }, []);

  if (fatal) return <ErrorScreen error={fatal} />;

  // ウインドウ（surface）ごとに、幅の測定と信号機プローブを敷く
  return (
    <WindowSizeProvider>
    <WindowControlsProvider>
    <GestureHandlerRootView style={[styles.flex, { backgroundColor: t.paper }]}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style={t.dark ? 'light' : 'dark'} />
          <HubAuthGate>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: t.paper },
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="manual"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.62, 0.95],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
            <Stack.Screen
              name="review"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.7, 0.95],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
            <Stack.Screen
              name="session-new"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.7, 0.95],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
            <Stack.Screen
              name="chat-context"
              options={{
                presentation: Platform.OS === 'ios' ? 'formSheet' : 'transparentModal',
                animation: Platform.OS === 'ios' ? undefined : 'fade',
                sheetAllowedDetents: [0.5, 0.8],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: 'transparent' },
              }}
            />
            <Stack.Screen
              name="chat-settings"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.7, 0.95],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
            <Stack.Screen
              name="chat-prompt"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.95],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
            <Stack.Screen
              name="viewer"
              options={{
                presentation: 'fullScreenModal',
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                contentStyle: { backgroundColor: t.paper },
              }}
            />
            <Stack.Screen
              name="pc-viewer"
              options={{
                presentation: 'fullScreenModal',
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                contentStyle: { backgroundColor: t.paper },
              }}
            />
            <Stack.Screen
              name="limit"
              options={{
                presentation: SHEET_PRESENTATION,
                animation: Platform.OS === 'ios' ? undefined : 'slide_from_bottom',
                sheetAllowedDetents: [0.3],
                sheetGrabberVisible: true,
                contentStyle: { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
              }}
            />
          </Stack>
          <MediaHost />
          </HubAuthGate>
          <ToastHost />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
    </WindowControlsProvider>
    </WindowSizeProvider>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
