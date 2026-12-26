import { beforeEach, describe, expect, it, vi } from 'vitest';

const did: string[] = [];
let closes = true;
vi.mock('@tauri-apps/plugin-updater', () => ({ check: async () => null }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => void did.push('relaunch') }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string) => {
    did.push(cmd);
    if (!closes) throw { kind: 'other', text: 'x' };
  },
  convertFileSrc: (p: string) => p,
  Channel: class {},
}));

const { updates } = await import('./updates.svelte');

function found(download: () => Promise<void> = async () => {}) {
  updates.available = {
    version: '9.9.9',
    download: () => (did.push('download'), download()),
    install: async () => void did.push('install'),
  } as unknown as typeof updates.available;
}

describe('installing an update', () => {
  beforeEach(() => {
    did.length = 0;
    closes = true;
    updates.state = 'idle';
  });

  it('closes the chat before installing, which ends the app at once', async () => {
    found();
    await updates.install();
    expect(did).toEqual(['download', 'chat_close', 'install', 'relaunch']);
  });

  it('installs also when the chat could not be closed', async () => {
    closes = false;
    found();
    await updates.install();
    expect(did).toEqual(['download', 'chat_close', 'install', 'relaunch']);
    expect(updates.state).toBe('installing');
  });

  it('leaves the chat alone when the download fails', async () => {
    found(async () => {
      throw new Error('offline');
    });
    await updates.install();
    expect(did).toEqual(['download']);
    expect(updates.state).toBe('failed');
  });
});
