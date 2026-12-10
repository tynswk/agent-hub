'use no memo';
import { useLocalSearchParams } from 'expo-router';
import { DriveFileViewer } from '@/components/drive/DriveFileViewer';

export default function ViewerRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DriveFileViewer id={String(id)} />;
}
