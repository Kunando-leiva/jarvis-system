import fs from 'node:fs/promises';
import path from 'node:path';

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_CAPABILITIES = new Set([
  'memory:read', 'memory:write', 'network:fetch',
  'filesystem:read', 'filesystem:write', 'shell:execute',
  'instagram:publish', 'engine:inference'
]);

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error('SKILL.md debe comenzar con YAML frontmatter delimitado por ---');
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  }
  return { metadata: data, instructions: markdown.slice(match[0].length).trim() };
}

/**
 * Discovers skills as inert instruction packages. Discovery never imports or runs
 * JavaScript, shell scripts, or other code contained in a skill directory.
 */
export class SkillManager {
  constructor({ directories = [] } = {}) {
    this.directories = directories.map(dir => path.resolve(dir));
    this.skills = new Map();
  }

  async discover() {
    const discovered = new Map();
    for (const directory of this.directories) {
      let entries;
      try { entries = await fs.readdir(directory, { withFileTypes: true }); }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || !NAME_PATTERN.test(entry.name)) continue;
        const skillPath = path.resolve(directory, entry.name);
        const manifestPath = path.join(skillPath, 'SKILL.md');
        let markdown;
        try { markdown = await fs.readFile(manifestPath, 'utf8'); }
        catch (error) {
          if (error.code === 'ENOENT') continue;
          throw error;
        }

        const { metadata, instructions } = parseFrontmatter(markdown);
        const name = metadata.name || entry.name;
        if (!NAME_PATTERN.test(name) || name !== entry.name) {
          throw new Error(`Nombre de Skill inválido o distinto al directorio: ${entry.name}`);
        }
        if (!metadata.description) throw new Error(`La Skill ${name} no declara description`);

        const capabilities = String(metadata.capabilities || '')
          .split(',').map(value => value.trim()).filter(Boolean);
        const unknown = capabilities.filter(value => !ALLOWED_CAPABILITIES.has(value));
        if (unknown.length) throw new Error(`Capacidades desconocidas en ${name}: ${unknown.join(', ')}`);

        discovered.set(name, Object.freeze({
          name,
          description: metadata.description,
          version: metadata.version || '0.1.0',
          capabilities,
          directory: skillPath,
          instructions
        }));
      }
    }
    this.skills = discovered;
    return this.list();
  }

  list() {
    return [...this.skills.values()].map(({ name, description, version, capabilities }) => ({
      name, description, version, capabilities: [...capabilities]
    }));
  }

  get(name) {
    return this.skills.get(name) || null;
  }
}

export default SkillManager;
