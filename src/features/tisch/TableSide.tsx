/**
 * Die rechte Spalte des Spieltischs: oben immer die Mitschrift (`JournalPanel`), darunter die
 * Fächer Kampf (das Logbuch, solange einer läuft), Im Spiel, Hier, Dieser Abend, Sonst noch und
 * Verlauf. Höchstens eines ist offen und füllt den Rest der Spalte als einzige Rollfläche; die
 * anderen sagen in einer Zeile, was drin ist (`folds.ts`). Welches offen ist, merkt `foldView.ts`
 * im Arbeitsspeicher.
 */
import { useEffect, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useData } from '../../data/hooks';
import { cx } from '../../ui';
import { FightLog } from '../kampf/FightLog';
import { AgendaList } from './Agenda';
import { EveningBlock } from './EveningBlock';
import { foldInput, foldLines, hereMode, shownFold, toggleFold, type FoldKey } from './folds';
import { openFoldForFight, setOpenFold, useFoldMemo } from './foldView';
import { HereFold } from './HereFold';
import { JournalLog, JournalPanel } from './Journal';
import { PlayFold } from './PlayPanel';
import { stagePlan, stageShown, withStagesOff } from './stagePlan';
import { stagesOff, useTools } from '../../shell/tools';
import { useStageMemo } from './stageView';

export function TableSide() {
  const data = useData();
  const tools = useTools();
  const plan = useMemo(() => withStagesOff(stagePlan(data), stagesOff(tools)), [data, tools]);
  const { shown } = stageShown(plan, useStageMemo());
  const mode = hereMode(plan, shown);
  // Fächer ausgeschalteter Werkzeuge stehen nicht da (`shell/tools.ts`).
  const input = useMemo(() => foldInput(data, mode, tools), [data, mode, tools]);
  const heads = useMemo(() => foldLines(input), [input]);
  const memo = useFoldMemo();
  const open = shownFold(memo.open, input);
  // Beginnt ein Kampf, liegt sein Logbuch offen – auch wenn vorher ein anderes Fach gewählt war.
  const fightId = input.fight ? (plan.fight?.fightId ?? null) : null;
  useEffect(() => {
    if (fightId) openFoldForFight(fightId);
  }, [fightId]);

  const body = (key: FoldKey) => {
    switch (key) {
      case 'fight':
        return fightId ? <FightLog fightId={fightId} /> : null;
      case 'play':
        return <PlayFold />;
      case 'here':
        return <HereFold mode={mode} />;
      case 'evening':
        return <EveningBlock />;
      case 'agenda':
        return <AgendaList />;
      case 'log':
        return <JournalLog />;
    }
  };

  return (
    <div className="wf-panel wf-tisch__side">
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
