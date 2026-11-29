/**
 * Die rechte Spalte des Spieltischs: oben immer die Mitschrift (`JournalPanel`), darunter die
 * Fächer Im Spiel, Hier, Dieser Abend, Sonst noch und Verlauf. Höchstens eines ist offen und füllt
 * den Rest der Spalte als einzige Rollfläche; die anderen sagen in einer Zeile, was drin ist
 * (`folds.ts`). Welches offen ist, merkt `foldView.ts` im Arbeitsspeicher.
 */
import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useData } from '../../data/hooks';
import { cx } from '../../ui';
import { AgendaList } from './Agenda';
import { EveningBlock } from './EveningBlock';
import { defaultFold, foldInput, foldLines, toggleFold, type FoldKey } from './folds';
import { setOpenFold, useFoldMemo } from './foldView';
import { HereFold } from './HereFold';
import { JournalLog, JournalPanel } from './Journal';
import { PlayFold } from './PlayPanel';
import { stagePlan, stageShown } from './stagePlan';
import { useStageMemo } from './stageView';

export function TableSide() {
  const data = useData();
  const plan = useMemo(() => stagePlan(data), [data]);
  const { shown } = stageShown(plan, useStageMemo());
  const placeOnStage = shown === 'place' && !plan.journey && plan.placeId !== null;
  const input = useMemo(
    () => foldInput(data, { placeOnStage, journey: plan.journey }),
    [data, placeOnStage, plan.journey],
  );
  const heads = useMemo(() => foldLines(input), [input]);
  const memo = useFoldMemo();
  const open = memo.open === undefined ? defaultFold(input) : memo.open;

  const body = (key: FoldKey) => {
    switch (key) {
      case 'play':
        return <PlayFold />;
      case 'here':
        return <HereFold placeOnStage={placeOnStage} journey={plan.journey} />;
      case 'evening':
        return <EveningBlock />;
      case 'agenda':
        return <AgendaList />;
      case 'log':
        return <JournalLog />;
    }
  };

  return (
    <div className="wf-tisch__side">
      <JournalPanel />
      <div className="wf-tisch-folds">
        {heads.map((head) => {
          const isOpen = open === head.key;
          return (
            <section
              key={head.key}
              className={cx('wf-tisch-fold', isOpen && 'wf-tisch-fold--open')}
              aria-label={head.label}
            >
              <button
                type="button"
                className="wf-tisch-fold__head"
                aria-expanded={isOpen}
                title={`${head.label}: ${head.line}`}
                onClick={() => setOpenFold(toggleFold(open, head.key))}
              >
                <span className="wf-tisch-fold__label">{head.label}</span>
                <span className="wf-tisch-fold__line">{head.line}</span>
                {head.count !== null ? (
                  <span className="wf-tisch-fold__count" data-overdue={head.overdue || undefined}>
                    {head.count}
                  </span>
                ) : (
                  <ChevronRight className="wf-tisch-fold__chev" aria-hidden />
                )}
              </button>
              {isOpen && <div className="wf-tisch-fold__body">{body(head.key)}</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
