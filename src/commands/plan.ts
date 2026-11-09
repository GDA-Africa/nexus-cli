import path from 'node:path';

import fs from 'fs-extra';

import { computeBrainHash } from '../utils/brain.js';
import { getNexusDir } from '../utils/brain.js';
import { logger } from '../utils/logger.js';
import { removeActivePlan, setActivePlan } from '../utils/plans/active.js';
import { rebuildPlansIndex, collectPlanSummaries } from '../utils/plans/index-builder.js';
import { transitionFrontmatter } from '../utils/plans/lifecycle.js';
import {
  appendSectionEntry,
  getSection,
  parsePlanContent,
  setSection,
  updateChecklistItem,
  writePlanFile,
} from '../utils/plans/parser.js';
import type { PlanStatus } from '../utils/plans/types.js';
import {
  DEFAULT_GATED_PLAN_TYPES,
  GRILLING_PENDING_MARKER,
  planTypeOf,
  recordIsSatisfied,
} from '../utils/skills/gate.js';
import { toSlug } from '../utils/validator.js';
import {
  computeVerificationCoverage,
  formatEvidenceBlock,
  generateDefaultVerifyManifest,
  loadVerifyManifest,
  parseEvidenceBlock,
  runVerifyChecks,
  saveVerifyManifest,
  type VerifyEvidenceBlock,
} from '../utils/verify/index.js';

export interface PlanNewOptions {
  type?: 'feature' | 'bug' | 'refactor' | 'spike' | 'chore';
  owner?: string;
  phase?: string;
  estimate?: string;
  /**
   * Marks a `bug` plan as a major fix, opting it into the alignment gate.
   *
   * Plan type alone cannot tell a data-loss regression from a typo, and the
   * person creating the plan already knows which it is. Ignored for other
   * types, which are gated (or not) by type.
   */
  major?: boolean;
}

export interface PlanListOptions {
  status?: PlanStatus;
}

export async function planNewCommand(title: string, options: PlanNewOptions = {}): Promise<void> {
  const { plansDir } = await resolvePlansContext();

  const id = toSlug(title);
  const filePath = path.join(plansDir, `${id}.md`);
  if (await fs.pathExists(filePath)) {
    logger.error(`Plan already exists: .nexus/plans/${id}.md`);
    process.exit(1);
  }

  const today = new Date().toISOString().split('T')[0] ?? '';
  const planType = options.type ?? 'feature';
  const major = planType === 'bug' && options.major === true;
  const content = renderPlanTemplate({
    id,
    title,
    type: planType,
    owner: options.owner ?? 'unassigned',
    phase: options.phase ?? inferPhaseFromType(planType),
    estimate: options.estimate ?? inferEstimateFromType(planType),
    today,
    major,
  });

  await fs.writeFile(filePath, content, 'utf-8');
  await rebuildPlansIndex(plansDir);

  logger.success(`Plan created: .nexus/plans/${id}.md`);

  if (isGatedType(planType) || major) {
    logger.warn(
      `This is a ${major ? 'major ' : ''}${planType} plan — it needs a "## Grilling" record before implementation.`,
    );
    logger.info('Run the `grilling` skill, then fill the section. `nexus doctor` (D13) checks it.');
  }

  logger.info('Next: run `nexus plan start <id>` when you begin implementation.');
}

export async function planListCommand(options: PlanListOptions = {}): Promise<void> {
  const { plansDir } = await resolvePlansContext();
  const summaries = await collectPlanSummaries(plansDir);

  const filtered = options.status
    ? summaries.filter((summary) => summary.status === options.status)
    : summaries;

  if (filtered.length === 0) {
    logger.info('No plans found. Create one with `nexus plan new "<title>"`.');
    return;
  }

  logger.nexus('Plans');
  for (const plan of filtered) {
    logger.info(`${statusIcon(plan.status)} ${plan.id} — ${plan.title} (${plan.status})`);
  }
}

export async function planShowCommand(id: string): Promise<void> {
  const { plansDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);

  if (!(await fs.pathExists(filePath))) {
    logger.error(`Plan not found: .nexus/plans/${id}.md`);
    process.exit(1);
  }

  const content = await fs.readFile(filePath, 'utf-8');
  console.log(content);
}

export async function planStartCommand(id: string): Promise<void> {
  const { plansDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);
  const plan = await readPlanById(filePath, id);

  plan.frontmatter = transitionFrontmatter(plan.frontmatter, 'in_progress');
  await writePlanFile(filePath, plan);
  await setActivePlan(plansDir, id);
  await rebuildPlansIndex(plansDir);

  logger.success(`Plan started: ${id}`);

  // The alignment gate is advisory here by design. It reports and moves on; it
  // never refuses. A wall would just push work outside the plan, where nothing
  // can see it — and taking that control is precisely what NEXUS argues against
  // in `docs/v1_3_skills_ii.md` §3. D13 is what makes a miss visible afterwards.
  const type = planTypeOf(plan.frontmatter);
  const gated =
    type !== null &&
    ((DEFAULT_GATED_PLAN_TYPES as readonly string[]).includes(type) ||
      (type === 'bug' && plan.frontmatter.major === true));

  if (gated && !recordIsSatisfied(plan, { planTypes: [], record: '## Grilling' })) {
    logger.warn(`Gated: this is a ${type} plan with no "## Grilling" record.`);
    logger.info('Run the `grilling` skill and fill the section before implementing. Proceeding anyway.');
  }
}

export async function planTickCommand(id: string, stepIndex: number, checked = true): Promise<void> {
  const { plansDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);
  const plan = await readPlanById(filePath, id);

  const stepsSection = getSection(plan, 'Steps');
  if (!stepsSection) {
    logger.error('This plan has no "Steps" section.');
    process.exit(1);
  }

  const updatedSteps = updateChecklistItem(stepsSection.content, stepIndex, checked);
  const next = setSection(plan, 'Steps', updatedSteps);
  next.frontmatter.updated = new Date().toISOString().split('T')[0] ?? '';

  await writePlanFile(filePath, next);
  await rebuildPlansIndex(plansDir);

  logger.success(`Updated step ${stepIndex} in ${id}.`);
}

export async function planNoteCommand(id: string, message: string): Promise<void> {
  const { plansDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);
  const plan = await readPlanById(filePath, id);

  const stamp = new Date().toISOString();
  const entry = `- ${stamp} — ${message}`;
  const next = appendSectionEntry(plan, 'Notes', entry);
  next.frontmatter.updated = stamp.split('T')[0] ?? '';

  await writePlanFile(filePath, next);
  await rebuildPlansIndex(plansDir);
  logger.success(`Note added to ${id}.`);
}

export interface PlanVerifyOptions {
  waiver?: string;
  timeoutMs?: number;
}

export interface PlanDoneOptions {
  summary?: string;
  strict?: boolean;
}

export async function planVerifyCommand(
  id: string,
  options: PlanVerifyOptions = {},
): Promise<{ success: boolean; evidence: VerifyEvidenceBlock }> {
  const { plansDir, nexusDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);
  const plan = await readPlanById(filePath, id);

  const projectRoot = path.dirname(nexusDir);
  let manifest = await loadVerifyManifest(nexusDir);
  if (!manifest) {
    manifest = await generateDefaultVerifyManifest(projectRoot);
    await saveVerifyManifest(nexusDir, manifest);
    logger.info(`Generated initial .nexus/verify.json with ${manifest.checks.length} check(s).`);
  }

  logger.info(`Running ${manifest.checks.length} verification check(s) for plan "${id}"...`);
  const checkResults = await runVerifyChecks(manifest, projectRoot, options.timeoutMs);

  const brainHash = await computeBrainHash(nexusDir);
  let wakeToken: string | undefined;
  const sessionPath = path.join(nexusDir, 'state', 'session.json');
  if (await fs.pathExists(sessionPath)) {
    try {
      const parsed = await fs.readJson(sessionPath);
      if (typeof parsed?.token === 'string') {
        wakeToken = parsed.token;
      }
    } catch {
      // Ignore session read errors
    }
  }

  const coverage = computeVerificationCoverage(checkResults);
  const evidenceBlock: VerifyEvidenceBlock = {
    verified_at: new Date().toISOString(),
    brain_hash: brainHash,
    wake_token: wakeToken,
    checks: checkResults,
    verified_tiers: coverage.verified_tiers,
    not_verified: coverage.not_verified,
    ...(options.waiver ? { waiver: options.waiver } : {}),
  };

  const formattedBlock = formatEvidenceBlock(evidenceBlock);
  const nextPlan = setSection(plan, 'Evidence', formattedBlock);
  await writePlanFile(filePath, nextPlan);

  const allPassed = checkResults.every((c) => c.exit === 0);
  for (const c of checkResults) {
    if (c.exit === 0) {
      logger.success(`✔ [${c.id}] ${c.run} (${c.duration_ms}ms) — ${c.summary}`);
    } else {
      logger.error(`✖ [${c.id}] ${c.run} (${c.duration_ms}ms) — ${c.summary}`);
    }
  }

  if (allPassed || options.waiver) {
    logger.success(`Machine verification evidence recorded in .nexus/plans/${id}.md`);
  } else {
    logger.warn(`Verification recorded failures. Plan remains unverified until checks pass.`);
  }

  return { success: allPassed || !!options.waiver, evidence: evidenceBlock };
}

export async function planDoneCommand(
  id: string,
  optionsOrSummary?: PlanDoneOptions | string,
): Promise<void> {
  const options: PlanDoneOptions =
    typeof optionsOrSummary === 'string'
      ? { summary: optionsOrSummary }
      : optionsOrSummary ?? {};
  const { plansDir, nexusDir } = await resolvePlansContext();
  const filePath = path.join(plansDir, `${id}.md`);
  const plan = await readPlanById(filePath, id);

  let nextPlan = plan;
  if (plan.frontmatter.status !== 'done') {
    nextPlan = {
      ...plan,
      frontmatter: transitionFrontmatter(plan.frontmatter, 'done'),
    };
  }

  if (options.summary) {
    const entry = `- ${new Date().toISOString()} — ${options.summary}`;
    nextPlan = appendSectionEntry(nextPlan, 'Evidence', entry);
  }

  // v1.2 verification gate: check machine evidence or explicit waiver
  const evidenceSection = getSection(nextPlan, 'Evidence');
  const evidenceBody = (evidenceSection?.content ?? '').trim();
  const evidenceBlock = parseEvidenceBlock(evidenceBody);
  const isWaived = /\bWAIVER:\s*.+/i.test(evidenceBody) || !!evidenceBlock?.waiver;
  const isVerified = (evidenceBlock && evidenceBlock.checks.length > 0 && evidenceBlock.checks.every((c) => c.exit === 0)) || isWaived;

  if (!isVerified) {
    if (options.strict) {
      logger.error('Cannot mark plan done under strict mode: missing passing machine verification evidence or explicit waiver.');
      logger.info(`Run verification:  nexus plan verify ${id}`);
      logger.info(`Or record waiver:  nexus plan note ${id} "WAIVER: <reason>"`);
      process.exit(1);
    }
    logger.warn('⚠ Evidence section lacks valid machine verification — this plan completes UNVERIFIED.');
    logger.info(`Run verification:  nexus plan verify ${id}`);
    logger.info(`Or record waiver:  nexus plan note ${id} "WAIVER: <reason>"  (doctor D11 flags unverified done plans)`);
  }

  await writePlanFile(filePath, nextPlan);
  await removeActivePlan(plansDir, id);
  await rebuildPlansIndex(plansDir);
  await appendProgressLog(nexusDir, id, nextPlan.frontmatter.title);

  logger.success(`Plan marked done: ${id}`);
  logger.info('Tip: if you learned something non-obvious, append it to `.nexus/docs/knowledge.md`.');
}

async function resolvePlansContext(targetPath?: string): Promise<{ nexusDir: string; plansDir: string }> {
  const cwd = targetPath ? path.resolve(targetPath) : process.cwd();
  const nexusDir = getNexusDir(cwd);

  if (!nexusDir) {
    logger.error('Could not find .nexus/ directory in this path or any parent directory.');
    logger.info('Run `nexus init` or `nexus adopt` first.');
    process.exit(1);
  }

  const plansDir = path.join(nexusDir, 'plans');
  await fs.ensureDir(plansDir);
  return { nexusDir, plansDir };
}

async function readPlanById(filePath: string, id: string) {
  if (!(await fs.pathExists(filePath))) {
    logger.error(`Plan not found: .nexus/plans/${id}.md`);
    process.exit(1);
  }

  const raw = await fs.readFile(filePath, 'utf-8');
  return parsePlanContent(raw);
}

async function appendProgressLog(nexusDir: string, id: string, title: string): Promise<void> {
  const indexPath = path.join(nexusDir, 'docs', 'index.md');
  if (!(await fs.pathExists(indexPath))) {
    return;
  }

  const today = new Date().toISOString().split('T')[0] ?? '';
  const entry = `- ${today} — ✅ Completed plan \`${id}\`: ${title}`;

  const indexContent = await fs.readFile(indexPath, 'utf-8');
  const marker = '## ⏭️ What\'s Next';
  if (!indexContent.includes(entry) && indexContent.includes(marker)) {
    const updated = indexContent.replace(marker, `## ✅ Progress Log\n\n${entry}\n\n${marker}`);
    await fs.writeFile(indexPath, updated, 'utf-8');
    return;
  }

  if (!indexContent.includes(entry)) {
    await fs.writeFile(indexPath, `${indexContent.trimEnd()}\n\n${entry}\n`, 'utf-8');
  }
}

function renderPlanTemplate(input: {
  id: string;
  title: string;
  type: string;
  owner: string;
  phase: string;
  estimate: string;
  today: string;
  major?: boolean;
}): string {
  const gated = isGatedType(input.type) || input.major === true;

  const lines = [
    '---',
    'nexus_plan: true',
    `id: "${input.id}"`,
    `title: "${input.title}"`,
    'status: "draft"',
    `created: "${input.today}"`,
    `updated: "${input.today}"`,
    `owner: "${input.owner}"`,
    `source: "manual:${input.type}"`,
    `type: "${input.type}"`,
  ];

  if (input.major) lines.push('major: true');

  lines.push(
    'parent: null',
    `estimate: "${input.estimate}"`,
    `phase: "${input.phase}"`,
    `tags: ["${input.type}"]`,
    '---',
    '',
    '## Goal',
    `Describe the desired outcome for "${input.title}".`,
    '',
    '## Why',
    'Explain why this work matters now.',
    '',
  );

  // The gate record. Seeded with a pending marker so an untouched template can
  // never satisfy the gate — an empty section that counted as done would defeat
  // the whole mechanism.
  if (gated) {
    lines.push(
      '## Grilling',
      `<!-- ${GRILLING_PENDING_MARKER} — run the \`grilling\` skill, then replace this block. -->`,
      '',
      '**Ask:** (one-sentence restatement of what is being built, confirmed by the human)',
      '',
      '**Resolved**',
      '- (branch — decision, and why the alternative was rejected)',
      '',
      '**Out of scope**',
      '- (what was explicitly ruled out, so it is not re-litigated later)',
      '',
    );
  }

  lines.push(
    '## Acceptance Criteria',
    '- [ ] Criterion 1',
    '- [ ] Criterion 2',
    '',
    '## Steps',
    '- [ ] Step 1',
    '- [ ] Step 2',
    '- [ ] Step 3',
    '',
    '## Notes',
    '- (none yet)',
    '',
    '## Evidence',
    '- (to be filled)',
    '',
  );

  return lines.join('\n');
}

/** Types gated by the alignment gate on type alone. `bug` opts in via --major. */
function isGatedType(type: string): boolean {
  return (DEFAULT_GATED_PLAN_TYPES as readonly string[]).includes(type);
}

function inferPhaseFromType(type: string): string {
  const map: Record<string, string> = {
    feature: 'feature-delivery',
    bug: 'stabilization',
    refactor: 'refactor',
    spike: 'research',
    chore: 'maintenance',
  };

  return map[type] ?? 'feature-delivery';
}

function inferEstimateFromType(type: string): string {
  const map: Record<string, string> = {
    feature: '3d',
    bug: '1d',
    refactor: '2d',
    spike: '1d',
    chore: '0.5d',
  };

  return map[type] ?? '2d';
}

function statusIcon(status: PlanStatus): string {
  const icons: Record<PlanStatus, string> = {
    draft: '📝',
    approved: '📋',
    in_progress: '🟢',
    blocked: '⏸',
    done: '✅',
    abandoned: '🚫',
  };

  return icons[status];
}

export async function ensurePlansScaffold(cwd = process.cwd()): Promise<void> {
  const { plansDir } = await resolvePlansContext(cwd);

  if (!(await fs.pathExists(path.join(plansDir, '_active.json')))) {
    await fs.writeJson(
      path.join(plansDir, '_active.json'),
      {
        active: [],
        set_at: new Date().toISOString(),
        by: 'nexus plan scaffold',
      },
      { spaces: 2 },
    );
  }

  await rebuildPlansIndex(plansDir);
}
