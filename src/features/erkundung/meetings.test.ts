import { describe, expect, it } from 'vitest';
import { createCreature } from '../../domain/schema';
import { meetingsToField } from './actions';

describe('Begegnung anlegen auf der Hexkarte', () => {
  it('bietet nur Wesen mit Werten an, Platzhalter-Wesen bekommen einen Hinweis', () => {
    const wolf = createCreature({ name: 'Wolf', block: { cr: '1/4' } });
    const crawler = createCreature({ name: 'Grubenkrabbler' });
    const creatures = { [wolf.id]: wolf, [crawler.id]: crawler };
    const found = [
      { creatureId: wolf.id, text: 'Wolf' },
      { creatureId: crawler.id, text: 'Grubenkrabbler' },
      { creatureId: null, text: 'Ein Händler' },
      { creatureId: 'weg', text: 'Fehlt' },
    ];
    const { ready, noStats } = meetingsToField(creatures, found);
    expect(ready.map((entry) => entry.text)).toEqual(['Wolf']);
    expect(noStats.map((entry) => entry.text)).toEqual(['Grubenkrabbler']);
  });
});
