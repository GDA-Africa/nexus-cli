/**
 * NEXUS CLI - Update Command
 *
 * `nexus update`
 *
 * Checks npm for the latest @nexus-framework/cli, shows what's new,
 * and runs the correct package-manager install command automatically
 * so the user never has to remember the full install command. Then does
 * the same for an installed @nexus-framework/harness.
 */

import { execSync } from 'node:child_process';

import boxen from 'boxen';
import chalk from 'chalk';
import fs from 'fs-extra';

import {
  checkForHarnessUpdate,
  detectInstalledHarnessVersion,
  downloadHarnessUpdate,
  HARNESS_NPM_PACKAGE,
  isLinkedHarnessInstall,
  resolveGlobalHarnessDir,
  type HarnessUpdateInfo,
} from '../utils/harness-update.js';
import { logger } from '../utils/logger.js';
import { checkForUpdate, getReleaseHighlights } from '../utils/update-check.js';
import { version as currentVersion } from '../version.js';

export async function updateCommand(): Promise<void> {
  await updateCli();
  logger.newline();
  await updateHarness();
}

async function updateCli(): Promise<void> {
  logger.nexus('Checking npm registry for NEXUS CLI updates …');
  logger.newline();

  const info = await checkForUpdate(8000); // give a generous timeout for explicit update command

  // ── Offline / registry unreachable ──────────────────────────
  if (info === null) {
    logger.warn('Could not reach the npm registry.');
    logger.info('Check your internet connection and try again.');
    logger.newline();
    logger.info('Manual update:  npm install -g @nexus-framework/cli');
    logger.newline();
    return;
  }

  // ── Already up to date ───────────────────────────────────────
  if (!info.hasUpdate) {
    logger.success(`You are already on the latest version: v${info.current}`);
    const activeHighlights = getReleaseHighlights(info.current);
    const statusCard = [
      `${chalk.bold.green('✔ NEXUS CLI is up to date')}  ${chalk.dim(`(v${info.current})`)}`,
      '',
      chalk.bold(`Active Capabilities in v${info.current}:`),
      ...activeHighlights.map((item) => `  ${chalk.cyan('•')} ${item}`),
      '',
      chalk.bold('Quick Start Commands:'),
      `  ${chalk.cyan('nexus harness')}                 ${chalk.dim('# Launch Web IDE & Agent Cockpit (http://localhost:3080)')}`,
      `  ${chalk.cyan('nexus agent "<task>"')}          ${chalk.dim('# Run an autonomous task in your terminal')}`,
      `  ${chalk.cyan('nexus init <name> --yes')}       ${chalk.dim('# Scaffold a project non-interactively')}`,
      `  ${chalk.cyan('nexus plan verify <id>')}        ${chalk.dim('# Run Provable Done verification & coverage tiers')}`,
      `  ${chalk.cyan('nexus upgrade')}                 ${chalk.dim('# Sync .nexus/ brain & MCP config in current project')}`,
      `  ${chalk.cyan('nexus doctor')}                  ${chalk.dim('# Run 16 project brain health checks')}`,
    ].join('\n');

    console.log(
      boxen(statusCard, {
        padding: 1,
        margin: { top: 1, bottom: 1, left: 0, right: 0 },
        borderStyle: 'round',
        borderColor: 'green',
      }),
    );
    return;
  }

  // ── Update available ─────────────────────────────────────────
  const releaseHighlights = info.highlights ?? getReleaseHighlights(info.latest);
  const banner = [
    chalk.bold.cyan('📦 NEXUS CLI Update Available!'),
    '',
    `  ${chalk.dim('Installed:')}  v${info.current}`,
    `  ${chalk.green.bold('Latest:')}     v${info.latest}`,
    '',
    `  ${chalk.bold("What's new in v" + info.latest + ':')}`,
    `  ${info.headline}`,
    '',
    ...releaseHighlights.map((item) => `  ${chalk.cyan('•')} ${item}`),
    '',
    chalk.dim('Installing update now …'),
  ].join('\n');

  console.log(
    boxen(banner, {
      padding: 1,
      margin: { top: 0, bottom: 1, left: 0, right: 0 },
      borderStyle: 'round',
      borderColor: 'cyan',
    }),
  );

  // Run the install
  try {
    logger.info(`Running: ${info.installCmd}`);
    logger.newline();

    execSync(info.installCmd, { stdio: 'inherit' });

    logger.newline();
    logger.success(`NEXUS CLI updated to v${info.latest} ✨`);

    const postUpdateCard = [
      `${chalk.bold.green(`🎉 Welcome to NEXUS CLI v${info.latest}!`)}`,
      '',
      chalk.bold('Recommended Next Steps:'),
      `  ${chalk.cyan('nexus upgrade')}                 ${chalk.dim('# Upgrade your current repo\'s .nexus/ brain & .mcp.json')}`,
      `  ${chalk.cyan('nexus harness')}                 ${chalk.dim('# Launch the Web IDE & Agent Cockpit (http://localhost:3080)')}`,
      `  ${chalk.cyan('nexus agent "<task>"')}          ${chalk.dim('# Run an autonomous task in your terminal')}`,
      `  ${chalk.cyan('nexus doctor')}                  ${chalk.dim('# Verify 16 project brain & alignment gates')}`,
    ].join('\n');

    console.log(
      boxen(postUpdateCard, {
        padding: 1,
        margin: { top: 1, bottom: 1, left: 0, right: 0 },
        borderStyle: 'round',
        borderColor: 'cyan',
      }),
    );
  } catch {
    logger.error('Automatic install failed.');
    logger.newline();
    logger.info('Run this manually:');
    logger.info(`  ${info.installCmd}`);
    logger.newline();
    logger.info('Or with a specific package manager:');
    logger.info('  npm install -g @nexus-framework/cli');
    logger.info('  yarn global add @nexus-framework/cli');
    logger.info('  pnpm add -g @nexus-framework/cli');
    logger.newline();
  }
}

export type HarnessUpdateOutcome = 'not-installed' | 'linked' | 'offline' | 'up-to-date' | 'updated' | 'failed';

export interface UpdateHarnessOptions {
  projectRoot?: string;
  globalHarnessDir?: string | null;
  detectVersion?: (projectRoot: string) => Promise<string | null>;
  checkUpdate?: (current: string | null) => Promise<HarnessUpdateInfo | null>;
  download?: (installCmd: string) => Promise<boolean>;
}

/**
 * Update an installed `@nexus-framework/harness` to the latest npm release.
 *
 * Skips, with a message, when the harness is not installed (`nexus harness`
 * offers the first install) or is an `npm link` to a source checkout, where
 * the version in `package.json` says nothing about what was last built and
 * a registry install would replace the developer's link.
 */
export async function updateHarness(options: UpdateHarnessOptions = {}): Promise<HarnessUpdateOutcome> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const globalDir = options.globalHarnessDir === undefined ? resolveGlobalHarnessDir() : options.globalHarnessDir;

  logger.nexus('Checking npm registry for NEXUS Harness updates …');

  if (await isLinkedHarnessInstall(globalDir)) {
    const target = globalDir ? await fs.realpath(globalDir).catch(() => globalDir) : '';
    logger.warn(`NEXUS Harness is linked to a local checkout (${target}), so it was not updated.`);
    logger.info(`Rebuild that checkout, or switch to the npm release: npm uninstall -g ${HARNESS_NPM_PACKAGE} && npm install -g ${HARNESS_NPM_PACKAGE}`);
    return 'linked';
  }

  const detect = options.detectVersion ?? ((root: string) => detectInstalledHarnessVersion(root));
  const current = await detect(projectRoot);
  if (!current) {
    logger.info(`NEXUS Harness is not installed. Run ${chalk.cyan('nexus harness')} to install it.`);
    return 'not-installed';
  }

  const check = options.checkUpdate ?? ((v: string | null) => checkForHarnessUpdate(v, 8000));
  const info = await check(current);
  if (info === null) {
    logger.warn('Could not reach the npm registry to check NEXUS Harness.');
    logger.info(`Manual update:  npm install -g ${HARNESS_NPM_PACKAGE}`);
    return 'offline';
  }

  if (!info.hasUpdate) {
    logger.success(`NEXUS Harness is up to date: v${current}`);
    return 'up-to-date';
  }

  logger.info(`NEXUS Harness update available: v${current} → v${info.latest}`);
  const download = options.download ?? ((cmd: string) => downloadHarnessUpdate(cmd));
  const ok = await download(info.installCmd);
  if (!ok) {
    logger.info(`Run this manually:  ${info.installCmd}`);
    return 'failed';
  }
  logger.success(`NEXUS Harness updated to v${info.latest} ✨`);
  return 'updated';
}

/**
 * Print a non-intrusive update notification banner.
 * Called after every command if a newer version is detected.
 * Designed to be fast and silent on failure.
 */
export function printUpdateBanner(info: {
  current: string;
  latest: string;
  headline: string;
  highlights?: string[];
  installCmd: string;
}): void {
  const highlights = (info.highlights ?? getReleaseHighlights(info.latest)).slice(0, 3);
  const lines = [
    chalk.yellow.bold(`💡 NEXUS CLI v${info.latest} is available`)
    + chalk.dim(` (you have v${info.current})`),
    '',
    `  ${chalk.bold("What's new:")} ${info.headline}`,
    ...highlights.map((item) => `    ${chalk.cyan('•')} ${chalk.dim(item)}`),
    '',
    `  ${chalk.dim('Update:')}      ${chalk.cyan('nexus update')}  ${chalk.dim(`(or ${info.installCmd})`)}`,
    `  ${chalk.dim('Quick start:')} ${chalk.cyan('nexus harness')} ${chalk.dim('·')} ${chalk.cyan('nexus agent "<task>"')} ${chalk.dim('·')} ${chalk.cyan('nexus upgrade')}`,
  ].join('\n');

  console.log(
    boxen(lines, {
      padding: { top: 0, bottom: 0, left: 1, right: 1 },
      margin: { top: 1, bottom: 0, left: 0, right: 0 },
      borderStyle: 'round',
      borderColor: 'yellow',
      dimBorder: true,
    }),
  );
}

export { currentVersion };
