/**
 * NEXUS CLI — MCP Tool Handler Unit Tests
 *
 * Tests for src/mcp/tools.ts + src/mcp/context.ts + src/mcp/server.ts
 *
 * Covers:
 *   - resolveBrainContext: error when no .nexus/ exists
 *   - wakeTool: token format, session.json written, doctor counts present
 *   - queryKnowledgeTool: keyword filter, category filter, limit, newest-first
 *   - getActivePlanTool: no active plan, active plan with next unchecked step
 *   - planTickTool: ticks a step, out-of-range rejection, missing plan rejection
 *   - planNoteTool: appends timestamped note
 *   - addKnowledgeEntryTool: appends before footer, duplicate rejection
 *   - listSkillsTool / getSkillTool: custom > core > community precedence
 *   - server end-to-end over InMemoryTransport: tools list + calls + isError
 */

import os from 'node:os';
import path from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import fs from 'fs-extra';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { McpToolError, resolveBrainContext, type BrainContext } from '../../src/mcp/context.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import {
  addKnowledgeEntryTool,
  getActivePlanTool,
  getContextTool,
  getSkillTool,
  listSkillsTool,
  planCreateTool,
  planDoneTool,
  planNoteTool,
  planRecordAlignmentTool,
  planStartTool,
  planTickTool,
  queryKnowledgeTool,
  wakeTool,
} from '../../src/mcp/tools.js';

/* ──────────────────────────────────────────────────────────────
 * Fixture
 * ────────────────────────────────────────────────────────────── */

let tmpDir: string;
let ctx: BrainContext;

const KNOWLEDGE_FIXTURE = `# Test Knowledge Base

> Append-only log.

## Entries

### [gotcha] Mount renames break npm
**2026-06-01** — npm install fails with ENOTEMPTY on mounted filesystems.

### [architecture] Markdown is the source of truth
**2026-06-02** — No database, no daemon. Everything lives in .nexus/.

### [gotcha] Hardcoded versions in tests
**2026-06-03** — Version-relative assertions survive releases; absolute ones break.

---

*Test footer — last entry 2026-06-03*
`;

const PLAN_FIXTURE = `---
nexus_plan: true
id: "test-plan"
title: "A test plan"
status: "in_progress"
created: "2026-06-10"
updated: "2026-06-10"
owner: "tester"
phase: "test"
---

## Goal
Test things.

## Steps
- [x] 1. First step
- [ ] 2. Second step
- [ ] 3. Third step

## Notes

## Evidence
`;

async function makeBrain(dir: string): Promise<void> {
  await fs.ensureDir(path.join(dir, '.nexus', 'docs'));
  await fs.ensureDir(path.join(dir, '.nexus', 'plans'));
  await fs.ensureDir(path.join(dir, '.nexus', 'state'));
  for (const sub of ['core', 'custom', 'community']) {
    await fs.ensureDir(path.join(dir, '.nexus', 'skills', sub));
  }

  await fs.writeFile(path.join(dir, '.nexus', 'docs', 'index.md'), '# Test Brain\n\n## ⏭️ What\'s Next\n');
  await fs.writeFile(path.join(dir, '.nexus', 'docs', 'knowledge.md'), KNOWLEDGE_FIXTURE);
  await fs.writeFile(path.join(dir, '.nexus', 'plans', 'test-plan.md'), PLAN_FIXTURE);
  await fs.writeJson(path.join(dir, '.nexus', 'plans', '_active.json'), {
    active: ['test-plan'],
    set_at: '2026-06-10T00:00:00.000Z',
    by: 'test',
  });

  await fs.writeFile(
    path.join(dir, '.nexus', 'skills', 'core', 'database.md'),
    '---\nname: "database"\ndescription: "Core database skill"\ntriggers: ["db", "query"]\n---\n\nCore content.\n',
  );
  await fs.writeFile(
    path.join(dir, '.nexus', 'skills', 'custom', 'database.md'),
    '---\nname: "database"\ndescription: "Custom override"\n---\n\nCustom content wins.\n',
  );
  await fs.writeFile(
    path.join(dir, '.nexus', 'skills', 'community', 'stripe.md'),
    '---\nname: "stripe"\ndescription: "Community stripe skill"\n---\n\nStripe content.\n',
  );
}

beforeEach(async () => {
  tmpDir = path.join(os.tmpdir(), `nexus-mcp-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await makeBrain(tmpDir);
  ctx = resolveBrainContext(tmpDir);
});

afterEach(async () => {
  await fs.remove(tmpDir);
});

/* ──────────────────────────────────────────────────────────────
 * Context
 * ────────────────────────────────────────────────────────────── */

describe('resolveBrainContext', () => {
  it('throws McpToolError when no .nexus exists', async () => {
    const bare = path.join(os.tmpdir(), `nexus-mcp-bare-${Date.now()}`);
    await fs.ensureDir(bare);
    try {
      expect(() => resolveBrainContext(bare)).toThrow(McpToolError);
    } finally {
      await fs.remove(bare);
    }
  });

  it('resolves all brain paths', () => {
    expect(ctx.projectRoot).toBe(tmpDir);
    expect(ctx.nexusDir).toBe(path.join(tmpDir, '.nexus'));
    expect(ctx.plansDir).toBe(path.join(tmpDir, '.nexus', 'plans'));
  });

  it('throws McpToolError when stopAtDir prevents climbing to parent .nexus', async () => {
    const nested = path.join(tmpDir, 'packages', 'sub-project');
    await fs.ensureDir(nested);
    expect(() => resolveBrainContext(nested, { stopAtDir: nested })).toThrow(McpToolError);
  });
});

/* ──────────────────────────────────────────────────────────────
 * Read tools
 * ────────────────────────────────────────────────────────────── */

describe('wakeTool', () => {
  it('issues a token, records the session, and includes plan + doctor info', async () => {
    const result = await wakeTool(ctx);

    expect(result.token).toMatch(/^NX-WAKE-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-\d{4}-\d{2}-\d{2}$/);
    expect(result.activePlan).toBe('test-plan');
    expect(result.nextStep).toContain('Second step');
    expect(typeof result.doctorErrors).toBe('number');
    expect(typeof result.doctorWarnings).toBe('number');

    const session = await fs.readJson(path.join(ctx.nexusDir, 'state', 'session.json'));
    expect(session.token).toBe(result.token);
    expect(session.issued_by).toBe('nexus mcp (nexus_wake)');
  });
});

describe('queryKnowledgeTool', () => {
  it('filters by keyword across title and body', async () => {
    const result = await queryKnowledgeTool(ctx, { query: 'npm ENOTEMPTY' });
    expect(result.returned).toBe(1);
    expect(result.entries[0]?.title).toBe('Mount renames break npm');
  });

  it('filters by category and returns newest first', async () => {
    const result = await queryKnowledgeTool(ctx, { category: 'gotcha' });
    expect(result.returned).toBe(2);
    expect(result.entries[0]?.title).toBe('Hardcoded versions in tests');
  });

  it('respects limit', async () => {
    const result = await queryKnowledgeTool(ctx, { limit: 1 });
    expect(result.returned).toBe(1);
    expect(result.total).toBe(3);
  });
});

describe('getActivePlanTool', () => {
  it('returns the active plan with steps and next step', async () => {
    const result = await getActivePlanTool(ctx);
    expect(result.id).toBe('test-plan');
    expect(result.status).toBe('in_progress');
    expect(result.steps).toHaveLength(3);
    expect(result.nextStep).toContain('Second step');
    expect(result.markdown).toContain('A test plan');
  });

  it('reports gracefully when no plan is active', async () => {
    await fs.writeJson(path.join(ctx.plansDir, '_active.json'), { active: [], set_at: '', by: 'test' });
    const result = await getActivePlanTool(ctx);
    expect(result.id).toBeNull();
    expect(result.note).toContain('No active plan');
  });
});

/* ──────────────────────────────────────────────────────────────
 * Write tools
 * ────────────────────────────────────────────────────────────── */

describe('planTickTool', () => {
  it('ticks a step and reports the next unchecked step', async () => {
    const result = await planTickTool(ctx, { id: 'test-plan', step: 2 });
    expect(result.checked).toBe(true);
    expect(result.nextStep).toContain('Third step');

    const content = await fs.readFile(path.join(ctx.plansDir, 'test-plan.md'), 'utf-8');
    expect(content).toContain('- [x] 2. Second step');
  });

  it('rejects out-of-range steps with a clean error', async () => {
    await expect(planTickTool(ctx, { id: 'test-plan', step: 9 })).rejects.toThrow(/out of range/);
  });

  it('falls back to the single active plan when id is omitted or not found on disk', async () => {
    const omitted = await planTickTool(ctx, { step: 2 });
    expect(omitted.id).toBe('test-plan');
    expect(omitted.checked).toBe(true);

    const wrongId = await planTickTool(ctx, { id: 'wrong-plan-id', step: 3 });
    expect(wrongId.id).toBe('test-plan');
    expect(wrongId.checked).toBe(true);
  });

  it('rejects unknown plan ids when no single active plan exists', async () => {
    await fs.writeJson(path.join(ctx.plansDir, '_active.json'), { active: [], set_at: '', by: 'test' });
    await expect(planTickTool(ctx, { id: 'nope', step: 1 })).rejects.toThrow(/not found/i);
  });
});

describe('planNoteTool', () => {
  it('appends a timestamped note and self-heals omitted id via single active plan', async () => {
    await planNoteTool(ctx, { message: 'hello from mcp' });
    const content = await fs.readFile(path.join(ctx.plansDir, 'test-plan.md'), 'utf-8');
    expect(content).toMatch(/## Notes\n[\s\S]*hello from mcp/);
  });
});

describe('plan lifecycle tools (create, start, record_alignment, done)', () => {
  it('creates, starts, records alignment, and completes a plan end-to-end', async () => {
    const created = await planCreateTool(ctx, {
      title: 'Lifecycle Feature Plan',
      type: 'feature',
      owner: 'agent',
    });
    expect(created.id).toBe('lifecycle-feature-plan');
    expect(created.status).toBe('draft');
    expect(created.gated).toBe(true);
    expect(created.active).toBe(false);

    const started = await planStartTool(ctx, { id: created.id });
    expect(started.status).toBe('in_progress');
    expect(started.active).toBe(true);
    expect(started.gated).toBe(true);
    expect(started.gateSatisfied).toBe(false);

    const aligned = await planRecordAlignmentTool(ctx, {
      ask: 'Build the lifecycle feature plan cleanly.',
      resolved: ['Storage — markdown in .nexus/plans/'],
      outOfScope: ['External database'],
      mode: 'autopilot',
    });
    expect(aligned.id).toBe(created.id);
    expect(aligned.recorded).toBe(true);
    expect(aligned.satisfied).toBe(true);

    const done = await planDoneTool(ctx, { note: 'WAIVER: unit test lifecycle check' });
    expect(done.id).toBe(created.id);
    expect(done.status).toBe('done');
    expect(done.waived).toBe(true);
    expect(done.verified).toBe(true);
  });
});

describe('addKnowledgeEntryTool', () => {
  it('appends a formatted entry before the footer', async () => {
    await addKnowledgeEntryTool(ctx, {
      category: 'pattern',
      title: 'MCP tools beat file reads',
      body: 'Targeted retrieval avoids context pollution.',
      why: 'Smaller payloads, fewer missed gotchas.',
      howToApply: 'Use nexus_query_knowledge before tasks.',
    });

    const content = await fs.readFile(path.join(ctx.docsDir, 'knowledge.md'), 'utf-8');
    expect(content).toContain('### [pattern] MCP tools beat file reads');
    expect(content).toContain('**Why:** Smaller payloads');
    // Footer still last
    expect(content.trimEnd().endsWith('*Test footer — last entry 2026-06-03*')).toBe(true);
    console.log("TEST CONTENT:\\n", content);
    // New entry is parseable
    const result = await queryKnowledgeTool(ctx, { category: 'pattern' });
    expect(result.entries[0]?.title).toBe('MCP tools beat file reads');
  });

  it('rejects duplicate entries (append-only discipline)', async () => {
    await expect(
      addKnowledgeEntryTool(ctx, {
        category: 'gotcha',
        title: 'Mount renames break npm',
        body: 'Duplicate of an existing entry.',
      }),
    ).rejects.toThrow(/already exists/);
  });
});

/* ──────────────────────────────────────────────────────────────
 * Skills tools
 * ────────────────────────────────────────────────────────────── */

describe('skills tools', () => {
  it('lists skills with custom > core > community precedence (deduped)', async () => {
    const { skills } = await listSkillsTool(ctx);
    const names = skills.map((s) => `${s.name}:${s.source}`);
    expect(names).toContain('database:custom');
    expect(names).toContain('stripe:community');
    expect(names).not.toContain('database:core');
  });

  it('reads a skill honoring precedence', async () => {
    const skill = await getSkillTool(ctx, { name: 'database' });
    expect(skill.source).toBe('custom');
    expect(skill.markdown).toContain('Custom content wins.');
  });

  it('normalizes common skill aliases like "grill" -> "grilling"', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.nexus', 'skills', 'core', 'grilling.md'),
      '---\nskill: grilling\n---\n\n# Grilling Skill\n',
    );
    const skill = await getSkillTool(ctx, { name: 'grill' });
    expect(skill.name).toBe('grilling');
    expect(skill.source).toBe('core');
    expect(skill.markdown).toContain('# Grilling Skill');
  });

  it('errors cleanly on unknown skills', async () => {
    await expect(getSkillTool(ctx, { name: 'missing' })).rejects.toThrow(/not found/);
  });
});

/* ──────────────────────────────────────────────────────────────
 * Server end-to-end (InMemoryTransport)
 * ────────────────────────────────────────────────────────────── */

/* ──────────────────────────────────────────────────────────────
 * getContextTool — budget discipline
 *
 * v1.4 (P0): the budget is a token budget, not a char budget — chars cannot
 * express a model's context window, and dense/repetitive content tokenizes
 * far better than the ~4-chars-per-token heuristic used only to map the
 * deprecated `maxChars` onto tokens. So these assert against `result.budget`
 * (the authoritative token accounting the pack itself reports) rather than
 * the raw JSON char length the old char-budget tests used.
 *
 * Regression cover for the v1.2 Track A defect underneath all of this: the
 * budget used to be subtracted only AFTER plan/knowledge/skills/vitals were
 * fully composed, and `truncated` was only ever set inside the docs loop. So
 * a pack could blow past budget and still report `truncated: false` — which
 * is worse than being over budget, because callers trust that flag.
 * ────────────────────────────────────────────────────────────── */

/** Knowledge file with `count` entries whose bodies are `bodyChars` long. */
function bigKnowledge(count: number, bodyChars: number): string {
  const entries = Array.from({ length: count }, (_, i) =>
    `### [gotcha] Budget overflow entry ${i}\n**2026-06-0${(i % 9) + 1}** — ${'x'.repeat(bodyChars)}\n`,
  ).join('\n');

  return `# Test Knowledge Base\n\n## Entries\n\n${entries}\n---\n\n*footer*\n`;
}

describe('getContextTool budget', () => {
  it('keeps the composed pack within its token budget even when knowledge is huge', async () => {
    await fs.writeFile(path.join(ctx.docsDir, 'knowledge.md'), bigKnowledge(5, 8000));

    const result = await getContextTool(ctx, { task: 'budget overflow', maxTokens: 1000 });

    expect(result.budget.maxTokens).toBe(1000);
    expect(result.budget.used).toBeLessThanOrEqual(1000);
    expect(result.budget.remaining).toBeGreaterThanOrEqual(0);
  });

  it('maps the deprecated maxChars onto maxTokens (÷4) when maxTokens is not given', async () => {
    const result = await getContextTool(ctx, { task: 'budget overflow', maxChars: 4000 });
    expect(result.budget.maxTokens).toBe(1000);
  });

  it('reports truncated:true and lists an eviction when knowledge was dropped and no docs were requested', async () => {
    // The exact v1.2 defect: with no agent recipe there are no docs, so the
    // old implementation never reached the only line that set `truncated`.
    await fs.writeFile(path.join(ctx.docsDir, 'knowledge.md'), bigKnowledge(5, 8000));

    const result = await getContextTool(ctx, { task: 'budget overflow', maxTokens: 500 });

    expect(result.docs).toHaveLength(0);
    expect(result.truncated).toBe(true);
    expect(result.evicted.length).toBeGreaterThan(0);
    expect(result.evicted.every((e) => e.reason === 'budget' || e.reason === 'floor')).toBe(true);
  });

  it('caps an individual knowledge body instead of letting one entry eat the pack', async () => {
    await fs.writeFile(path.join(ctx.docsDir, 'knowledge.md'), bigKnowledge(1, 9000));

    const result = await getContextTool(ctx, { task: 'budget overflow', maxTokens: 15000 });

    expect(result.knowledge).toHaveLength(1);
    // 1200-char cap plus the ellipsis marker.
    expect(result.knowledge[0].body.length).toBeLessThanOrEqual(1201);
    expect(result.truncated).toBe(true);
    expect(result.evicted.some((e) => e.section.startsWith('knowledge:'))).toBe(true);
  });

  it('does not claim truncation when everything fits', async () => {
    const result = await getContextTool(ctx, { task: 'markdown source of truth', maxTokens: 15000 });

    expect(result.truncated).toBe(false);
    expect(result.evicted).toHaveLength(0);
    expect(result.budget.used).toBeLessThanOrEqual(15000);
  });

  it('still composes the plan slice under a tight budget (skills do not crowd it out here)', async () => {
    await fs.writeFile(path.join(ctx.docsDir, 'knowledge.md'), bigKnowledge(5, 8000));

    const result = await getContextTool(ctx, { task: 'budget overflow', maxTokens: 500 });

    // Plan is charged through admit() like every other section now — it
    // survives here because nothing ahead of it in priority order (task,
    // gate, skills) consumes enough of a 500-token budget to crowd it out.
    expect(result.plan).not.toBeNull();
    expect(result.plan?.id).toBe('test-plan');
  });
});

describe('buildMcpServer (end-to-end)', () => {
  it('registers all tools and serves calls over a transport', async () => {
    const server = buildMcpServer({ rootDir: tmpDir });
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(23);
    const toolNames = tools.map((t) => t.name);
    for (const name of [
      'nexus_list_agents',
      'nexus_get_agent',
      'nexus_get_context',
      'nexus_get_handoff',
      'nexus_project_graph',
      'nexus_wake',
      'nexus_get_vital_signs',
      'nexus_query_knowledge',
      'nexus_get_active_plan',
      'nexus_list_plans',
      'nexus_get_plan',
      'nexus_brief',
      'nexus_doctor',
      'nexus_list_skills',
      'nexus_get_skill',
      'nexus_plan_create',
      'nexus_plan_start',
      'nexus_plan_done',
      'nexus_plan_record_alignment',
      'nexus_plan_tick',
      'nexus_plan_note',
      'nexus_plan_verify',
      'nexus_add_knowledge_entry',
    ]) {
      expect(toolNames).toContain(name);
    }

    // Read call round-trip
    const wake = await client.callTool({ name: 'nexus_wake', arguments: {} });
    const wakeText = (wake.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
    expect(wakeText).toContain('NX-WAKE-');

    // Write call round-trip
    const tick = await client.callTool({
      name: 'nexus_plan_tick',
      arguments: { id: 'test-plan', step: 2 },
    });
    expect(tick.isError ?? false).toBe(false);

    // Handler errors surface as isError, not protocol crashes
    const bad = await client.callTool({ name: 'nexus_get_plan', arguments: { id: 'nope' } });
    expect(bad.isError).toBe(true);

    // v1.1: composed context round-trip
    const ctxCall = await client.callTool({
      name: 'nexus_get_context',
      arguments: { task: 'fix the npm mount ENOTEMPTY problem' },
    });
    expect(ctxCall.isError ?? false).toBe(false);
    const ctxText = (ctxCall.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
    const composed = JSON.parse(ctxText);
    expect(composed.plan?.id).toBe('test-plan');
    expect(composed.knowledge.some((e: { title: string }) => e.title.includes('Mount renames'))).toBe(true);

    // Fix #3: handoff orchestration round-trip — main-thread driven, never crashes
    const handoff = await client.callTool({
      name: 'nexus_get_handoff',
      arguments: { agent: 'nexus-implementer' },
    });
    expect(handoff.isError ?? false).toBe(false);
    const handoffText = (handoff.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
    expect(JSON.parse(handoffText).orchestration).toBe('main-thread');

    await client.close();
    await server.close();
  });
});
