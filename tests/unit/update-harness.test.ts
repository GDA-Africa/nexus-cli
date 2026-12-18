/**
 * NEXUS CLI — `nexus update` harness step unit tests
 *
 * Tests for updateHarness() in src/commands/update.ts
 */

import os from 'node:os';
import path from 'node:path';

import fs from 'fs-extra';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { updateHarness } from '../../src/commands/update.js';
import { isLinkedHarnessInstall, resolveGlobalHarnessDir } from '../../src/utils/harness-update.js';
import { logger } from '../../src/utils/logger.js';

function info(current: string | null, latest: string, hasUpdate: boolean) {
  return { current, latest, hasUpdate, installCmd: 'npm install -g @nexus-framework/harness' };
}

describe('updateHarness', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `nexus-update-harness-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await fs.ensureDir(tmpDir);
    for (const level of ['nexus', 'info', 'warn', 'success', 'error'] as const) {
      vi.spyOn(logger, level).mockImplementation(() => undefined);
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.remove(tmpDir);
  });

  it('installs the latest harness when a newer version exists', async () => {
    const download = vi.fn().mockResolvedValue(true);
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: null,
      detectVersion: async () => '1.1.3',
      checkUpdate: async () => info('1.1.3', '1.2.0', true),
      download,
    });
    expect(outcome).toBe('updated');
    expect(download).toHaveBeenCalledWith('npm install -g @nexus-framework/harness');
  });

  it('does nothing when the harness is up to date', async () => {
    const download = vi.fn();
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: null,
      detectVersion: async () => '1.2.0',
      checkUpdate: async () => info('1.2.0', '1.2.0', false),
      download,
    });
    expect(outcome).toBe('up-to-date');
    expect(download).not.toHaveBeenCalled();
  });

  it('does not install the harness when it is missing', async () => {
    const check = vi.fn();
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: null,
      detectVersion: async () => null,
      checkUpdate: check,
    });
    expect(outcome).toBe('not-installed');
    expect(check).not.toHaveBeenCalled();
  });

  it('reports offline when the registry is unreachable', async () => {
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: null,
      detectVersion: async () => '1.1.3',
      checkUpdate: async () => null,
    });
    expect(outcome).toBe('offline');
  });

  it('reports failure when the install command fails', async () => {
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: null,
      detectVersion: async () => '1.1.3',
      checkUpdate: async () => info('1.1.3', '1.2.0', true),
      download: async () => false,
    });
    expect(outcome).toBe('failed');
  });

  it('skips a harness linked to a local checkout', async () => {
    const checkout = path.join(tmpDir, 'checkout');
    const linked = path.join(tmpDir, 'node_modules', '@nexus-framework', 'harness');
    await fs.ensureDir(checkout);
    await fs.ensureDir(path.dirname(linked));
    await fs.symlink(checkout, linked);

    const detect = vi.fn();
    const outcome = await updateHarness({
      projectRoot: tmpDir,
      globalHarnessDir: linked,
      detectVersion: detect,
    });
    expect(outcome).toBe('linked');
    expect(detect).not.toHaveBeenCalled();
  });
});

describe('isLinkedHarnessInstall', () => {
  it('is false for null, missing and real directories', async () => {
    const dir = path.join(os.tmpdir(), `nexus-linked-${Date.now()}`);
    expect(await isLinkedHarnessInstall(null)).toBe(false);
    expect(await isLinkedHarnessInstall(dir)).toBe(false);
    await fs.ensureDir(dir);
    expect(await isLinkedHarnessInstall(dir)).toBe(false);
    await fs.remove(dir);
  });
});

describe('resolveGlobalHarnessDir', () => {
  it('returns the harness sibling in a global layout', () => {
    const cliRoot = path.join('/usr', 'lib', 'node_modules', '@nexus-framework', 'cli');
    expect(resolveGlobalHarnessDir(cliRoot)).toBe(
      path.join('/usr', 'lib', 'node_modules', '@nexus-framework', 'harness'),
    );
  });

  it('returns null outside a global layout', () => {
    expect(resolveGlobalHarnessDir(path.join('/home', 'me', 'nexus-cli'))).toBeNull();
  });
});
