/**
 * NEXUS CLI - Update Command
 *
 * `nexus update`
 *
 * Checks npm for the latest @nexus-framework/cli, shows what's new,
 * and runs the correct package-manager install command automatically
 * so the user never has to remember the full install command.
 */

import { execSync } from 'node:child_process';

import boxen from 'boxen';
import chalk from 'chalk';

import { logger } from '../utils/logger.js';
import { checkForUpdate, getReleaseHighlights } from '../utils/update-check.js';
import { version as currentVersion } from '../version.js';

export async function updateCommand(): Promise<void> {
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
