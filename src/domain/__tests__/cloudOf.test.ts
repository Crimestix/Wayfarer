import { describe, expect, it } from 'vitest';
import { CLOUD_NAMES, cloudOf } from '../cloudFolder';

describe('cloudOf', () => {
  it('erkennt Google Drive unter Windows', () => {
    expect(cloudOf('G:\\Meine Ablage\\Wayfarer-Cloud')).toBe('googleDrive');
    expect(cloudOf('G:\\My Drive\\Wayfarer-Cloud')).toBe('googleDrive');
    expect(cloudOf('G:/Meine Ablage/Wayfarer-Cloud')).toBe('googleDrive');
    expect(cloudOf('H:\\Geteilte Ablagen\\Runde\\Elaris')).toBe('googleDrive');
    expect(cloudOf('C:\\Users\\Spieler\\Google Drive\\Elaris')).toBe('googleDrive');
    expect(cloudOf('C:\\Users\\Spieler\\Meine Ablage\\Elaris')).toBe('googleDrive');
  });

  it('erkennt Ordner aus „Für mich freigegeben“ in Google Drive', () => {
    expect(cloudOf('G:\\.shortcut-targets-by-id\\1AbCdEf\\Wayfarer-Cloud')).toBe('googleDrive');
    expect(cloudOf('G:\\Für mich freigegeben\\Wayfarer-Cloud')).toBe('googleDrive');
    expect(cloudOf('G:\\Shared with me\\Wayfarer-Cloud')).toBe('googleDrive');
  });

  it('erkennt Google Drive am Mac', () => {
    expect(
      cloudOf(
        '/Users/spieler/Library/CloudStorage/GoogleDrive-spieler@example.com/Meine Ablage/Wayfarer-Cloud',
      ),
    ).toBe('googleDrive');
    expect(cloudOf('/Users/spieler/Library/CloudStorage/GoogleDrive-x/My Drive/Elaris')).toBe(
      'googleDrive',
    );
    expect(cloudOf('/Volumes/GoogleDrive/My Drive/Elaris')).toBe('googleDrive');
  });

  it('erkennt OneDrive', () => {
    expect(cloudOf('C:\\Users\\Spieler\\OneDrive\\Dokumente\\Elaris')).toBe('oneDrive');
    expect(cloudOf('C:\\Users\\Spieler\\OneDrive - Firma\\Elaris')).toBe('oneDrive');
    expect(cloudOf('/Users/spieler/Library/CloudStorage/OneDrive-Persönlich/Elaris')).toBe(
      'oneDrive',
    );
  });

  it('erkennt iCloud Drive', () => {
    expect(cloudOf('C:\\Users\\Spieler\\iCloudDrive\\Elaris')).toBe('iCloud');
    expect(cloudOf('/Users/spieler/Library/Mobile Documents/com~apple~CloudDocs/Elaris')).toBe(
      'iCloud',
    );
  });

  it('erkennt Dropbox', () => {
    expect(cloudOf('C:\\Users\\Spieler\\Dropbox\\Elaris')).toBe('dropbox');
    expect(cloudOf('C:\\Users\\Spieler\\Dropbox (Persönlich)\\Elaris')).toBe('dropbox');
    expect(cloudOf('/Users/spieler/Library/CloudStorage/Dropbox/Elaris')).toBe('dropbox');
    expect(cloudOf('/Users/spieler/Dropbox/Elaris')).toBe('dropbox');
  });

  it('meldet gewöhnliche Ordner nicht', () => {
    expect(cloudOf('C:\\Users\\Spieler\\Documents\\Elaris-Wayfarer')).toBeNull();
    expect(cloudOf('D:\\Spiele\\Wayfarer-Cloud')).toBeNull();
    expect(cloudOf('/Users/spieler/Documents/Elaris')).toBeNull();
    expect(cloudOf('/Users/spieler/Library/Application Support/Elaris')).toBeNull();
    expect(cloudOf('C:\\Users\\Spieler\\Drive-Notizen\\Elaris')).toBeNull();
    expect(cloudOf('')).toBeNull();
    expect(cloudOf(null)).toBeNull();
  });

  it('hat für jeden Dienst einen Namen', () => {
    expect(CLOUD_NAMES.googleDrive).toBe('Google Drive');
  });
});
