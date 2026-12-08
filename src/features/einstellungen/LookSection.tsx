/**
 * Einstellungen → Darstellung: dunkel oder hell. Gilt für diesen Rechner (`shell/theme.ts`).
 */
import { THEME_LABEL, setTheme, useTheme, type Theme } from '../../shell/theme';

const THEMES: readonly Theme[] = ['dark', 'light'];

export function LookSection() {
  const theme = useTheme();
  return (
    <div className="wf-einstellungen-look">
      <div className="wf-btn-group" role="group" aria-label="Dunkel oder hell">
        {THEMES.map((entry) => (
          <button
            key={entry}
            type="button"
            className="wf-btn"
            aria-pressed={theme === entry}
            onClick={() => setTheme(entry)}
          >
            {THEME_LABEL[entry]}
          </button>
        ))}
      </div>
      <p className="wf-einstellungen-tools__note">
        Gilt für diesen Rechner. Die Karten behalten ihre Farben.
      </p>
    </div>
  );
}
