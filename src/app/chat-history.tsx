import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatList } from '@/components/chat/ChatList';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';

// compact のときの会話履歴（medium / wide は左の列に常設）
export default function ChatHistorySheet() {
  const insets = useSafeAreaInsets();
  const headerH = useSheetHeaderHeight();
  return (
    <SheetSurface>
      <SheetHeader title="履歴" onClose={() => router.back()} />
      <ChatList top={headerH} bottom={insets.bottom + 24} onPicked={() => router.back()} />
    </SheetSurface>
  );
}
