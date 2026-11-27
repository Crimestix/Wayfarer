import { describe, expect, it } from 'vitest';
import { closeShellRequest, openQuickLog, openSearch, openShop, shortcutMayOpen } from './commands';
import { offersLeave } from './ErrorBoundary';
import { isUnwritten } from '../ui/writtenDraft';

describe('Tastenkürzel werfen kein offenes Fenster weg', () => {
  it('öffnen nur, wenn nichts offen ist oder nur die Suche', () => {
    closeShellRequest();
    expect(shortcutMayOpen()).toBe(true);
    openSearch();
    expect(shortcutMayOpen()).toBe(true);
    openQuickLog({ text: 'Ein langer Satz' });
    expect(shortcutMayOpen()).toBe(false);
    openShop('laden-1');
    expect(shortcutMayOpen()).toBe(false);
    closeShellRequest();
    expect(shortcutMayOpen()).toBe(true);
  });
});

describe('Fehlerseite', () => {
  it('bietet „Zum Spieltisch“ nicht am Spieltisch selbst an', () => {
    expect(offersLeave('/', '/')).toBe(false);
    expect(offersLeave('/welt/abc', '/')).toBe(true);
  });
});

describe('Feld auf einem Blatt', () => {
  it('hält nach dem Schreiben nichts fest, auch wenn bereinigt gespeichert wurde', () => {
    // Getippt mit Leerzeichen am Ende, gespeichert ohne – der Wert bleibt gleich.
    expect(isUnwritten('Bruder Anselm ', 'Bruder Anselm', null)).toBe(true);
    expect(isUnwritten('Bruder Anselm ', 'Bruder Anselm', 'Bruder Anselm ')).toBe(false);
    // Leere neue Zeile mit nur Leerzeichen.
    expect(isUnwritten('   ', '', '   ')).toBe(false);
    // Weitergetippt: wieder ungeschrieben.
    expect(isUnwritten('Bruder Anselm von', 'Bruder Anselm', 'Bruder Anselm ')).toBe(true);
    expect(isUnwritten('gleich', 'gleich', null)).toBe(false);
  });
});
