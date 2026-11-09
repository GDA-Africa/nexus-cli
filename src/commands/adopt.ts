/**
 * NEXUS CLI - Adopt Command
 *
 * The `nexus adopt [path]` command that adds NEXUS documentation and
 * AI configuration to an existing project — without touching source code.
 *
 * Also reachable via `nexus init --adopt` for convenience.
 *
 * Flow:
 *   1. Detect the project (package.json, framework, test runner, PM)
 *   2. Generate .nexus/docs/ (8 docs with `status: template` frontmatter)
 *   3. Generate .nexus/ai/  (AI agent master instructions)
 *   4. Write AI tool pointers (.cursorrules, AGENTS.md, etc.)
 *
 * AI agents will auto-populate the template docs on the user's next
 * interaction — reading the codebase and asking targeted questions.
 */

import path from 'node:path';

import { adoptProject } from '../generators/index.js';
import { promptAdoption } from '../prompts/adoption.js';
import { logger } from '../utils/logger.js';
import { detectProject } from '../utils/project-detector.js';
import { version } from '../version.js';

export interface AdoptOptions {
  force?: boolean;
  yes?: boolean;
}

/**
 * Handler for `nexus adopt [path]`.
 *
 * @param targetPath - Optional path to the project to adopt (defaults to cwd)
 * @param options    - Command options (--force to skip project detection, --yes for headless defaults)
 */
export async function adoptCommand(
  targetPath?: string,
  options: AdoptOptions = {},
): Promise<void> {
  logger.banner(version);

  const targetDir = targetPath
    ? path.resolve(process.cwd(), targetPath)
    : process.cwd();

  const isHeadless = Boolean(options.yes) || !process.stdin.isTTY;
  const allowEmptyDir = Boolean(options.force) || Boolean(options.yes) || isHeadless;

  // Detect the existing project, falling back to default metadata when forced or headless
  const detectedInfo = await detectProject(targetDir);
  const projectInfo =
    !detectedInfo.detected && allowEmptyDir
      ? {
          ...detectedInfo,
          detected: true,
          name: detectedInfo.name ?? path.basename(targetDir),
          framework: detectedInfo.framework ?? 'unknown',
          packageManager: detectedInfo.packageManager ?? 'npm',
        }
      : detectedInfo;

  if (!projectInfo.detected && !allowEmptyDir) {
    logger.error('No existing project detected in this directory.');
    logger.newline();
    logger.info('NEXUS adopt works with:');
    logger.info('  • Node.js projects (package.json)');
    logger.info('  • Spring Boot projects (pom.xml, build.gradle)');
    logger.info('  • Cloud Functions (firebase.json)');
    logger.info('  • Go projects (go.mod)');
    logger.info('  • Rust projects (Cargo.toml)');
    logger.info('  • Python projects (pyproject.toml)');
    logger.info('  • Monorepos (workspace structure)');
    logger.newline();
    logger.info('To force adoption of any directory:');
    logger.nexus('  nexus adopt --force');
    logger.newline();
    logger.info('To create a brand-new project:');
    logger.nexus('  nexus init <project-name>');
    logger.newline();
    process.exit(1);
  }

  if (projectInfo.hasNexus) {
    logger.warn('This project already has a .nexus/ directory.');
    logger.info(
      'NEXUS documentation is already set up. Your AI agent will auto-populate template docs on next use.',
    );
    process.exit(0);
  }

  const displayName = projectInfo.name ?? path.basename(targetDir);
  const framework = projectInfo.framework ?? 'unknown';
  const testFw = projectInfo.testFramework ?? 'none';
  const pm = projectInfo.packageManager ?? 'npm';

  logger.nexus(`Adopting "${displayName}" into the NEXUS ecosystem...`);
  logger.newline();
  logger.info(`Detected framework: ${framework}`);
  logger.info(`Detected test framework: ${testFw}`);
  logger.info(`Detected package manager: ${pm}`);
  logger.newline();

  // Run pre-adoption interview (or defaults in headless / --yes mode)
  const adoptionContext = await promptAdoption(projectInfo, { yes: isHeadless });

  try {
    await adoptProject(targetDir, projectInfo, adoptionContext);
    logger.adoptComplete(displayName);
  } catch (err) {
    logger.error('Failed to adopt project.');
    if (err instanceof Error) {
      logger.error(err.message);
    }
    process.exit(1);
  }
}
