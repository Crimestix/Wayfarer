/**
 * Ein ausgeschaltetes Werkzeug, zu dem eine Adresse oder ein Laufendes führt (alter Link,
 * „Weiterarbeiten“, eine Reise, die noch läuft): ein ruhiger Satz und „Werkzeug einschalten“ –
 * nie ein Fehler, nie ein Umleiten. Die Rechnung steht in `tools.ts`.
 */
import type { ComponentType, ReactNode } from 'react';
import { Power } from 'lucide-react';
import { Button, EmptyState } from '../ui';
import { setTool, toolInfo, useTool, type ToolKey } from './tools';

export function ToolOff({ tool, children }: { tool: ToolKey; children?: ReactNode }) {
  const info = toolInfo(tool);
  return (
    <EmptyState
      icon={<Power />}
      title={`${info.label} ist ausgeschaltet.`}
      action={
        <Button icon={<Power />} onClick={() => setTool(tool, true)}>
          Werkzeug einschalten
        </Button>
      }
    >
      {children ?? info.line}
    </EmptyState>
  );
}

/** Eine Seite, die zu einem Werkzeug gehört: ausgeschaltet steht dort `ToolOff`. */
export function toolPage(tool: ToolKey, Page: ComponentType): ComponentType {
  function ToolPage() {
    const on = useTool(tool);
    if (on) return <Page />;
    return (
      <div className="wf-page">
        <div className="wf-page__body">
          <ToolOff tool={tool} />
        </div>
      </div>
    );
  }
  return ToolPage;
}

/**
 * Ein Baustein, der zu einem Werkzeug gehört: ausgeschaltet steht er nicht da. So fragt er
 * `useTool` selbst ganz oben – wo immer er eingebaut ist.
 */
export function gated<P extends object>(tool: ToolKey, Inner: ComponentType<P>): ComponentType<P> {
  function Gated(props: P) {
    return useTool(tool) ? <Inner {...props} /> : null;
  }
  Gated.displayName = `Gated(${Inner.displayName ?? Inner.name ?? 'Baustein'})`;
  return Gated;
}
