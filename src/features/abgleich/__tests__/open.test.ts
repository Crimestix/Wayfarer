import { describe, expect, it } from 'vitest';
import { focusOn, pendingFocus } from '../../../shell/focus';
import { showSyncSettings, takeFocus } from '../open';

describe('showSyncSettings', () => {
  it('öffnet in den Einstellungen die Gruppe mit dem Abgleich, nicht nur die Seite', () => {
    focusOn(null);
    const went: string[] = [];
    showSyncSettings((to) => went.push(to), 'bilder');
    expect(went).toEqual(['/einstellungen']);
    expect(pendingFocus()).toEqual({ type: 'settings', section: 'sync' });
    expect(takeFocus()).toBe('bilder');
    focusOn(null);
  });
});
