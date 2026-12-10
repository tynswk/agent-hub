import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewSessionFields, useNewSession } from '@/components/NewSessionForm';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';
import { useDiscardGuard } from '@/lib/discard';
import { beginSession } from '@/lib/sessions';

export default function NewSessionSheet() {
  const insets = useSafeAreaInsets();
  const headerH = useSheetHeaderHeight();
  const s = useNewSession();
  const { close, leave } = useDiscardGuard(s.dirty);

  const start = () => {
    const req = s.request();
    const file = s.file;
    leave();
    void beginSession(req, file);
  };

  return (
    <SheetSurface>
      <SheetHeader title="新規セッション" onClose={close} onOk={start} okIcon="play" okLabel="セッションを開始" />
      <ScrollView
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: headerH, paddingBottom: insets.bottom + 24 }}
      >
        <NewSessionFields s={s} />
      </ScrollView>
    </SheetSurface>
  );
}
