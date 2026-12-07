import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../data/platform';
import { AREAS, areaPaths } from '../features/registry';
import { HANDGRIPS } from './handgrips';
import {
  ALL_TOOLS,
  NO_TOOLS,
  TOOLS,
  TOOL_GROUPS,
  TOOL_KEYS,
  TOOL_OF_GRIP,
  TOOL_OF_PATH,
  currentTools,
  gripAllowed,
  hitsWithTools,
  keepTools,
  loadTools,
  pathAllowed,
  planWithTools,
  quickAllowed,
  resetTools,
  setTool,
  stagesOff,
  foldsOff,
  toolList,
  toolOfPath,
  toolOfRequest,
  toolsChosenInConfig,
  toolsMemory,
  toolsOfConfig,
  visibleAreas,
  withTool,
  type ToolKey,
} from './tools';

afterEach(() => resetTools());

const only = (...keys: ToolKey[]) => new Set<ToolKey>(keys);

describe('Werkzeuge', () => {
  it('kennt jedes Werkzeug genau einmal, mit Name, Satz und Gruppe', () => {
    expect(TOOLS.map((tool) => tool.key).sort()).toEqual([...TOOL_KEYS].sort());
    for (const tool of TOOLS) {
      expect(tool.label.trim()).not.toBe('');
      expect(tool.line.trim()).not.toBe('');
      expect(TOOL_GROUPS.some((group) => group.id === tool.group)).toBe(true);
    }
  });

  it('liest die Konfiguration: ohne Eintrag ist alles aus, Unbekanntes fällt weg', () => {
    expect(toolsOfConfig(undefined)).toBe(NO_TOOLS);
    expect(toolsOfConfig(null)).toBe(NO_TOOLS);
    expect(toolsOfConfig('kampf')).toBe(NO_TOOLS);
    expect([...toolsOfConfig(['kampf', 'zauberei', 3])]).toEqual(['kampf']);
    expect(toolsChosenInConfig(undefined)).toBe(false);
    expect(toolsChosenInConfig([])).toBe(true);
  });

  it('Kampf nimmt beim Einschalten das Bestiarium mit, Ausschalten nimmt nichts mit', () => {
    const on = withTool(NO_TOOLS, 'kampf', true);
    expect(toolList(on)).toEqual(['bestiarium', 'kampf']);
    const off = withTool(on, 'kampf', false);
    expect(toolList(off)).toEqual(['bestiarium']);
    expect(toolList(withTool(on, 'bestiarium', false))).toEqual(['kampf']);
  });

  it('ordnet Adressen ihrem Werkzeug zu – alles andere ist Kern', () => {
    expect(toolOfPath('/faeden')).toBe('geschichten');
    expect(toolOfPath('/geschichte/abc')).toBe('geschichten');
    expect(toolOfPath('/erkundung/x?y')).toBe('hexkarten');
    expect(toolOfPath('/damals/123')).toBe('zeitleiste');
    expect(toolOfPath('/')).toBeNull();
    expect(toolOfPath('/welt/abc')).toBeNull();
    expect(toolOfPath('/kalender')).toBeNull();
    expect(toolOfPath('/faedenx')).toBeNull();
    expect(pathAllowed(NO_TOOLS, '/chronik')).toBe(true);
    expect(pathAllowed(NO_TOOLS, '/abend')).toBe(false);
  });

  it('jede Adresse der Leiste ist bekannt: Kern oder ein Werkzeug', () => {
    const core = new Set(['/', '/chronik', '/welt', '/wiki', '/gruppe', '/kalender']);
    for (const path of AREAS.flatMap(areaPaths))
      expect(core.has(path) || path in TOOL_OF_PATH, path).toBe(true);
  });

  it('beim ersten Start zeigt die Leiste nur den Kern', () => {
    const areas = visibleAreas(AREAS, NO_TOOLS);
    expect(areas.map((area) => area.label)).toEqual(['Spieltisch', 'Welt', 'Gefährten', 'Zeit']);
    expect(areas.find((a) => a.label === 'Spieltisch')!.tabs!.map((t) => t.path)).toEqual([
      '/',
      '/chronik',
    ]);
    expect(areas.find((a) => a.label === 'Zeit')!.also).toEqual([]);
    // Eingeschaltet erscheinen Bereiche und Reiter.
    const more = visibleAreas(AREAS, only('geschichten', 'dungeons', 'bestiarium'));
    expect(more.map((area) => area.label)).toContain('Fadenbrett');
    expect(more.map((area) => area.label)).toContain('Dungeons');
    expect(more.map((area) => area.label)).toContain('Bestiarium');
    expect(visibleAreas(AREAS, ALL_TOOLS)).toHaveLength(AREAS.length);
  });

  it('führt einen Bereich zu seinem ersten sichtbaren Reiter', () => {
    const story = visibleAreas(AREAS, only('wegenetze')).find((a) => a.label === 'Fadenbrett')!;
    expect(story.path).toBe('/wegenetze');
    expect(story.tabs!.map((t) => t.path)).toEqual(['/wegenetze']);
  });

  it('blendet Bühnen, Fächer, Abschnitte, Arten und Treffer aus', () => {
    expect(stagesOff(NO_TOOLS).sort()).toEqual(['board', 'dungeon', 'fight', 'hex', 'net']);
    expect(stagesOff(ALL_TOOLS)).toEqual([]);
    expect(foldsOff(NO_TOOLS).sort()).toEqual(['evening', 'fight', 'play']);
    const plan = planWithTools(
      {
        main: ['shop', 'box', 'travel', 'text'],
        side: ['stories', 'relations', 'tracks'],
        add: ['magic', 'notes', 'scheme'],
      },
      NO_TOOLS,
    );
    expect(plan).toEqual({ main: ['box', 'text'], side: ['relations'], add: ['notes'] });
    expect(quickAllowed(NO_TOOLS, 'loot')).toBe(false);
    expect(quickAllowed(NO_TOOLS, 'spell')).toBe(false);
    expect(quickAllowed(NO_TOOLS, 'travel')).toBe(true);
    expect(quickAllowed(NO_TOOLS, 'note')).toBe(true);
    expect(quickAllowed(only('beute'), 'loot')).toBe(true);
    const hits = [
      { sort: 'entity' as const },
      { sort: 'story' as const },
      { sort: 'creature' as const },
    ];
    expect(hitsWithTools(hits, NO_TOOLS)).toEqual([{ sort: 'entity' }]);
  });

  it('jeder Handgriff der Suche ist zugeordnet', () => {
    for (const grip of HANDGRIPS) {
      if (grip.key.startsWith('settings:')) continue;
      expect(grip.key in TOOL_OF_GRIP, grip.key).toBe(true);
    }
    expect(gripAllowed(NO_TOOLS, 'move')).toBe(true);
    expect(gripAllowed(NO_TOOLS, 'journey')).toBe(false);
    expect(gripAllowed(NO_TOOLS, 'journey:abc')).toBe(false);
    expect(gripAllowed(NO_TOOLS, 'move:abc')).toBe(true);
    expect(gripAllowed(NO_TOOLS, 'settings:tables')).toBe(false);
    expect(gripAllowed(NO_TOOLS, 'settings:tools')).toBe(true);
    expect(gripAllowed(NO_TOOLS, 'pass:60')).toBe(true);
  });

  it('kennt das Werkzeug der Fenster', () => {
    expect(toolOfRequest({ type: 'spell', request: {} })).toBe('kampf');
    expect(toolOfRequest({ type: 'journey', toId: null })).toBe('reisen');
    expect(toolOfRequest({ type: 'log', request: { own: 'loot' } })).toBe('beute');
    expect(toolOfRequest({ type: 'log', request: { kind: 'note' } })).toBeNull();
    expect(toolOfRequest({ type: 'time' })).toBeNull();
    expect(toolOfRequest(null)).toBeNull();
  });
});

describe('Werkzeuge merken', () => {
  it('gilt ungeladen (in Tests) als alles an', () => {
    expect(currentTools()).toBe(ALL_TOOLS);
  });

  it('schaltet sofort um und merkt die Wahl in der Konfiguration', async () => {
    let config: AppConfig = { campaignDir: 'D:/Elaris', lastRoute: '/kalender', face: 'lead' };
    const port = {
      get: async () => config,
      set: async (next: AppConfig) => {
        config = { ...config, ...next };
      },
    };
    const remember = toolsMemory(port);
    const writes: Promise<void>[] = [];
    loadTools(toolsOfConfig(config.tools), toolsChosenInConfig(config.tools), (set) => {
      const run = remember(set);
      writes.push(run);
      return run;
    });
    expect(currentTools().size).toBe(0);
    setTool('kampf', true);
    expect(toolList(currentTools())).toEqual(['bestiarium', 'kampf']);
    await Promise.all(writes);
    expect(config.tools).toEqual(['bestiarium', 'kampf']);
    expect(config.campaignDir).toBe('D:/Elaris');
    expect(config.lastRoute).toBe('/kalender');
    expect(config.face).toBe('lead');
  });

  it('der Hinweis weggeklickt: die Wahl „nichts“ gilt als getroffen', async () => {
    const saved: string[][] = [];
    loadTools(NO_TOOLS, false, async (set) => {
      saved.push(toolList(set));
    });
    keepTools();
    expect(saved).toEqual([[]]);
  });
});
