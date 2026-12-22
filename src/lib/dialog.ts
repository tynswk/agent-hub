import { Alert, Platform } from 'react-native';

// 確認ダイアログ（OK で true）。Web は window.confirm（RN の Alert は Web で何もしない）
export function askConfirm(title: string, message: string | undefined, okLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message ? `${title}\n${message}` : title));
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'キャンセル', style: 'cancel', onPress: () => resolve(false) },
        { text: okLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

// 1 行の入力ダイアログ。キャンセルは null。Android には標準の入力ダイアログが無いので null（呼び出し側で扱う）
export function askText(title: string, initial: string): Promise<string | null> {
  if (Platform.OS === 'web') return Promise.resolve(window.prompt(title, initial));
  if (Platform.OS !== 'ios') return Promise.resolve(null);
  return new Promise((resolve) => {
    Alert.prompt(
      title,
      undefined,
      [
        { text: 'キャンセル', style: 'cancel', onPress: () => resolve(null) },
        { text: '変更', onPress: (v?: string) => resolve(v ?? '') },
      ],
      'plain-text',
      initial,
    );
  });
}
