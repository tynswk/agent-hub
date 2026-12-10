'use no memo';
import { useLocalSearchParams } from 'expo-router';
import { PcFileViewer } from '@/components/pc/PcFileViewer';

export default function PcViewerRoute() {
  const params = useLocalSearchParams();
  const param = (value?: string | string[]) => typeof value === 'string' ? value : undefined;
  const root = param(params.root);
  const path = param(params.path);
  const t = param(params.t);
  return <PcFileViewer key={JSON.stringify([root, path, t])} root={root} path={path}
    t={t} name={param(params.name)} size={param(params.size)} />;
}

