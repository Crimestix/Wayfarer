/**
 * Das eine Bild einer Seite in Vorbereiten: zeigt, was schon da ist, und nimmt ein neues an –
 * hineinziehen oder „Bild wählen“. Gelesen wird die Datei wie beim Eintrag (`fileToImage`,
 * verkleinert); wohin es geschrieben wird, entscheidet der Aufrufer (`setPageImage`).
 */
import { useRef, useState, type DragEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useMediaSrc } from '../../data/media';
import { cx, toast } from '../../ui';
import { fileToImage } from '../welt/image';

export function PrepImage({
  image,
  name,
  onChange,
}: {
  image: string | null;
  /** Wovon das Bild ist – für Bildschirmleser. */
  name: string;
  onChange: (image: string | null) => void;
}) {
  const src = useMediaSrc();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);

  const take = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange(await fileToImage(file));
      setBroken(null);
    } catch (error) {
      toast({ title: 'Bild nicht übernommen', body: (error as Error).message, tone: 'danger' });
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer.files[0]);
  };
  const shown = image && broken !== image ? src(image) : undefined;

  return (
    <figure
      className={cx('wf-vorbereiten-pic', !shown && 'wf-vorbereiten-pic--empty')}
      data-over={over || undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {shown ? (
        <img src={shown} alt={`Bild: ${name}`} onError={() => setBroken(image)} />
      ) : (
        <button
          type="button"
          className="wf-vorbereiten-pic__add"
          onClick={() => input.current?.click()}
        >
          <ImagePlus aria-hidden />
          <span>Bild hineinziehen oder wählen</span>
        </button>
      )}
      {shown && (
        <figcaption className="wf-vorbereiten-pic__tools">
          <button type="button" onClick={() => input.current?.click()}>
            <ImagePlus aria-hidden /> Anderes Bild
          </button>
          <button type="button" onClick={() => onChange(null)} title="Bild entfernen">
            <Trash2 aria-hidden /> Entfernen
          </button>
        </figcaption>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void take(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </figure>
  );
}
