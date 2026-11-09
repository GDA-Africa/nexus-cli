/**
 * NEXUS CLI - Logger Utility
 *
 * Pretty, color-coded terminal output using Chalk, gradient-string, and boxen.
 */

import boxen from 'boxen';
import chalk from 'chalk';
import gradient from 'gradient-string';

/** NEXUS brand gradient (cyan → blue → purple) */
const nexusGradient = gradient(['#00f2ff', '#0090ff', '#7b61ff']);

/** Brand colors */
const COLORS = {
  primary: chalk.cyan,
  success: chalk.green,
  warning: chalk.yellow,
  error: chalk.red,
  info: chalk.blue,
  dim: chalk.dim,
  bold: chalk.bold,
};

/** Log an informational message */
export function info(message: string): void {
  console.log(COLORS.info('ℹ'), message);
}

/** Log a success message */
export function success(message: string): void {
  console.log(COLORS.success('✔'), message);
}

/** Log a warning message */
export function warn(message: string): void {
  console.log(COLORS.warning('⚠'), message);
}

/** Log an error message */
export function error(message: string): void {
  console.log(COLORS.error('✖'), message);
}

/** Log a branded NEXUS message */
export function nexus(message: string): void {
  console.log(COLORS.primary('▸ NEXUS'), message);
}

/** Print a blank line */
export function newline(): void {
  console.log();
}

/** Print a horizontal rule */
export function divider(): void {
  console.log(COLORS.dim('━'.repeat(50)));
}

/** Print the NEXUS banner with gradient and capability summary */
export function banner(version: string): void {
  newline();
  const title = nexusGradient('  🔮 NEXUS CLI');
  console.log(title + COLORS.dim(` v${version} — AI-Native Project Brain & Autonomous Harness`));
  console.log(
    COLORS.dim('  23 MCP Brain Tools  ·  16 Doctor Checks  ·  Multi-Framework Skills  ·  Provable Done'),
  );
  divider();
  newline();
}

/** Print final success with features scaffolded and quick-start steps */
export function complete(projectName: string, displayName?: string): void {
  const prettyName = displayName ?? projectName;
  newline();

  const message = [
    COLORS.success.bold('✅ Project created successfully!'),
    '',
    `${COLORS.bold(prettyName)} ${COLORS.dim(`(./${projectName})`)}`,
    '',
    COLORS.bold('What NEXUS Scaffolded:'),
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/docs/')}        ${COLORS.dim('Project Brain (index.md, knowledge.md, 01_vision..08_deployment)')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.mcp.json')}           ${COLORS.dim('23 MCP Brain tools pre-wired for Claude, Cursor, Windsurf & Harness')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/skills/')}      ${COLORS.dim('Multi-framework SKILL_SPEC v2 packs & gated procedure skills')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/verify.json')}  ${COLORS.dim('Provable Done pipeline (typecheck, test, lint & build tiers)')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('AGENTS.md & rules')}   ${COLORS.dim('Zero-config orientation & session handshake rules')}`,
    '',
    COLORS.bold('Quick Start — Next Steps:'),
    `  ${COLORS.primary(`cd ${projectName}`)}`,
    `  ${COLORS.primary('nexus harness')}                 ${COLORS.dim('# Launch Web IDE & Agent Cockpit (http://localhost:3080)')}`,
    `  ${COLORS.primary('nexus agent "<task>"')}          ${COLORS.dim('# Run an autonomous engineering task in your terminal')}`,
    `  ${COLORS.primary('nexus plan new "<feature>"')}    ${COLORS.dim('# Create a gated implementation plan')}`,
    `  ${COLORS.primary('nexus doctor')}                  ${COLORS.dim('# Run 16 brain health & drift checks')}`,
    `  ${COLORS.primary('npm run dev')}                   ${COLORS.dim('# Start your application dev server')}`,
    '',
    COLORS.dim('Tip: Open .nexus/docs/index.md or launch `nexus harness` to start building with full project memory.'),
  ].join('\n');

  console.log(boxen(message, {
    padding: 1,
    margin: 0,
    borderStyle: 'round',
    borderColor: 'cyan',
  }));

  newline();
}

/** Print adopt-mode completion with features configured and quick-start steps */
export function adoptComplete(displayName: string): void {
  newline();

  const message = [
    COLORS.success.bold('✅ NEXUS adopted successfully!'),
    '',
    COLORS.bold(`"${displayName}" is now powered by the NEXUS Project Brain & MCP Engine.`),
    '',
    COLORS.bold('What NEXUS Configured:'),
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/docs/')}        ${COLORS.dim('8 structured spec docs (status: template) + index.md + knowledge.md')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.mcp.json')}           ${COLORS.dim('23 MCP Brain tools pre-wired (nexus_get_context, nexus_wake, plans...)')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/skills/')}      ${COLORS.dim('Stack-matched & core SKILL_SPEC v2 packs (grilling, tdd, debugging...)')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('.nexus/verify.json')}  ${COLORS.dim('Provable Done verification commands & coverage tier tracking')}`,
    `  ${COLORS.success('✔')} ${COLORS.bold('AGENTS.md & rules')}   ${COLORS.dim('Synced pointers for Claude Code, Cursor, Windsurf, Cline & Copilot')}`,
    '',
    COLORS.bold('Quick Start — Launch & Build:'),
    `  ${COLORS.primary('nexus harness')}                 ${COLORS.dim('# Launch the Web IDE & Agent Cockpit (http://localhost:3080)')}`,
    `  ${COLORS.primary('nexus agent "populate docs"')}   ${COLORS.dim('# Auto-scan codebase & populate your .nexus/docs/ specs')}`,
    `  ${COLORS.primary('nexus wake')}                    ${COLORS.dim('# Run session handshake & inspect active plan / gates')}`,
    `  ${COLORS.primary('nexus plan new "<feature>"')}    ${COLORS.dim('# Create a gated implementation plan in .nexus/plans/')}`,
    `  ${COLORS.primary('nexus doctor')}                  ${COLORS.dim('# Run 16 project brain health & alignment checks')}`,
    '',
    COLORS.dim('How Onboarding Works: Any NEXUS-connected agent automatically detects `status: template`'),
    COLORS.dim('in .nexus/docs/, scans your codebase to infer architecture, and asks only about your product vision.'),
  ].join('\n');

  console.log(boxen(message, {
    padding: 1,
    margin: 0,
    borderStyle: 'round',
    borderColor: 'cyan',
  }));

  newline();
}

export const logger = {
  info,
  success,
  warn,
  error,
  nexus,
  newline,
  divider,
  banner,
  complete,
  adoptComplete,
};
