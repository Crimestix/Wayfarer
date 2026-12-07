/**
 * Einstellungen → Werkzeuge: je Werkzeug ein Schalter, Name und ein Satz. Was ausgeschaltet ist,
 * steht nirgends in der Oberfläche; Daten bleiben. Die Rechnung steht in `shell/tools.ts`.
 */
import { CORE_LINE, TOOL_GROUPS, TOOLS, setTool, toolInfo, useTools } from '../../shell/tools';

export function ToolsSection() {
  const tools = useTools();
  return (
    <div className="wf-einstellungen-tools">
      <p className="wf-einstellungen-tools__core">{CORE_LINE}</p>
      <p className="wf-einstellungen-tools__note">
        Gilt für diesen Rechner. Ausschalten blendet nur aus – nichts wird gelöscht.
      </p>
      {TOOL_GROUPS.map((group) => (
        <section key={group.id} className="wf-einstellungen-tools__group" aria-label={group.title}>
          <h3 className="wf-einstellungen-tools__title">{group.title}</h3>
          {TOOLS.filter((tool) => tool.group === group.id).map((tool) => {
            const on = tools.has(tool.key);
            const needs = (tool.needs ?? []).map((key) => toolInfo(key).label);
            return (
              <div key={tool.key} className="wf-einstellungen-tool" data-on={on || undefined}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={tool.label}
                  className="wf-einstellungen-switch"
                  onClick={() => setTool(tool.key, !on)}
                >
                  <span className="wf-einstellungen-switch__knob" aria-hidden />
                </button>
                <div className="wf-einstellungen-tool__text">
                  <span className="wf-einstellungen-tool__name">{tool.label}</span>
                  <span className="wf-einstellungen-tool__line">
                    {tool.line}
                    {needs.length > 0 && ` Schaltet ${needs.join(' und ')} mit ein.`}
                  </span>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
