import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { IntelligentModelRouter } from '../src/core/intelligentModelRouter.js';
import { SkillManager } from '../src/skills/skillManager.js';

test('router classifies explicit task and code/research/reasoning prompts', () => {
  const router = new IntelligentModelRouter({ routes: {
    code: { primary: 'groq' }, research: { primary: 'gemini' },
    reasoning: { primary: 'openrouter' }, simple: { primary: 'groq' }, default: { primary: 'gemini' }
  }});
  assert.equal(router.classify({ task: 'reasoning', prompt: 'hola' }), 'reasoning');
  assert.equal(router.classify({ prompt: 'Necesito refactorizar este código' }), 'code');
  assert.equal(router.classify({ prompt: 'Busca fuentes recientes en la web' }), 'research');
  assert.equal(router.classify({ prompt: 'Compara ambas arquitecturas' }), 'reasoning');
  assert.equal(router.classify({ prompt: 'Hola' }), 'simple');
  assert.equal(router.classify({ prompt: 'x'.repeat(150) }), 'default');
});

test('router selects first healthy provider and fails closed when all are unavailable', async () => {
  const router = new IntelligentModelRouter({
    routes: { default: { primary: 'down', fallbacks: ['up'] } },
    providerHealth: async provider => provider === 'up'
  });
  assert.equal((await router.select({ prompt: 'x'.repeat(150) })).provider, 'up');
  const unavailable = new IntelligentModelRouter({
    routes: { default: { primary: 'down' } },
    providerHealth: async () => { throw new Error('health check failed'); }
  });
  await assert.rejects(unavailable.select({ prompt: 'x'.repeat(150) }), /Ningún proveedor disponible/);
});

test('skills are discovered as inert manifests and require explicit capability approval', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-skills-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const skillDir = path.join(root, 'demo-skill');
  await fs.mkdir(skillDir);
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), [
    '---',
    'name: demo-skill',
    'description: Skill de prueba',
    'capabilities: filesystem:read, instagram:publish',
    '---',
    'Instrucciones inertes.'
  ].join('\n'));

  const manager = new SkillManager({ directories: [root] });
  const found = await manager.discover();
  assert.equal(found.length, 1);
  assert.equal(manager.isAuthorized('demo-skill', 'filesystem:read'), false);
  assert.equal(manager.isAuthorized('demo-skill', 'instagram:publish'), false);

  const approved = new SkillManager({
    directories: [root],
    approvedSkills: { 'demo-skill': ['filesystem:read'] }
  });
  await approved.discover();
  assert.equal(approved.isAuthorized('demo-skill', 'filesystem:read'), true);
  assert.equal(approved.isAuthorized('demo-skill', 'instagram:publish'), false);
  assert.equal(approved.isAuthorized('missing-skill', 'filesystem:read'), false);
});

test('skills reject unknown capabilities', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-skills-invalid-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const skillDir = path.join(root, 'bad-skill');
  await fs.mkdir(skillDir);
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), [
    '---', 'name: bad-skill', 'description: Bad', 'capabilities: root:access', '---', 'No ejecutar.'
  ].join('\n'));
  const manager = new SkillManager({ directories: [root] });
  await assert.rejects(manager.discover(), /Capacidades desconocidas/);
});

test('skills reject duplicate frontmatter keys', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-skills-duplicate-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const skillDir = path.join(root, 'duplicate-skill');
  await fs.mkdir(skillDir);
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), [
    '---', 'name: duplicate-skill', 'description: First', 'description: Second',
    'capabilities: filesystem:read', '---', 'No ejecutar.'
  ].join('\\n'));
  const manager = new SkillManager({ directories: [root] });
  await assert.rejects(manager.discover(), /Campo duplicado en frontmatter: description/);
});
