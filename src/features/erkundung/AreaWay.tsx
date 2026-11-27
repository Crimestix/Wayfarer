/** Im Kopf einer Hexkarte: der Weg, dessen Gelände sie ist – ein Klick öffnet ihn. */
import { useMemo, useState } from 'react';
import { useData } from '../../data/hooks';
import { formatWayTime } from '../../domain/ways';
import { Button } from '../../ui';
import { WayDialog } from '../wege/WayDialog';
import { areaWay } from './wayLink';

export function AreaWay({ areaId }: { areaId: string }) {
  const data = useData();
  const view = useMemo(() => areaWay(data, areaId), [data, areaId]);
  const [open, setOpen] = useState(false);
  if (!view) return null;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        title="Den Weg ansehen und ändern"
        onClick={() => setOpen(true)}
      >
        Weg: {view.label}
        {view.minutes !== null ? ` · ${formatWayTime(view.minutes)}` : ''}
      </Button>
      {open && <WayDialog way={view.path} onClose={() => setOpen(false)} />}
    </>
  );
}
