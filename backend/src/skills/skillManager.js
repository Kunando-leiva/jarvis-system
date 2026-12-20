import fs from 'node:fs/promises';
import path from 'node:path';

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ALLOWED_CAPABILITIES = Object.freeze([
  'memory:read', 'memory:write', 'network:fetch',
  'filesystem:read', 'filesystem:write', 'shell:execute',
  'instagram:publish', 'engine:inference'
]);
const CAPABILITY_SET = new Set(ALLOWED_CAPABILITIES);

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error('SKILL.md debe comenzar con YAML frontmatter delimitado por ---');
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    if (Object.hasOwn(data, key)) throw new Error(`Campo duplicado en frontmatter: ${key}`);
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  }
  return { metadata: data, instructions: markdown.slice(match[0].length).trim() };
}

/**
 * Discovers Skills as inert instruction packages. It never imports or executes
 * code from a Skill directory. Declared capabilities are not granted automatically.
 */
export class SkillManager {
  constructor({ directories = [], approvedSkills = {} } = {}) {
    this.directories = directories.map(dir => path.resolve(dir));
    this.approvedSkills = approvedSkills && typeof approvedSkills === 'object' ? approvedSkills : Object.create(null);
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
        const unknown = capabilities.filter(value => !CAPABILITY_SET.has(value));
        if (unknown.length) throw new Error(`Capacidades desconocidas en ${name}: ${unknown.join(', ')}`);

        discovered.set(name, Object.freeze({
          name,
          description: metadata.description,
          version: metadata.version || '0.1.0',
          capabilities: Object.freeze([...new Set(capabilities)]),
          directory: skillPath,
          instructions
        }));
      }
    }
    this.skills = discovered;
    return this.list();
  }

  isAuthorized(name, capability) {
    const skill = this.skills.get(name);
    if (!skill || !CAPABILITY_SET.has(capability) || !skill.capabilities.includes(capability)) return false;

    const approval = Object.hasOwn(this.approvedSkills, name) ? this.approvedSkills[name] : undefined;
    if (approval === true) return true;
    if (Array.isArray(approval)) return approval.includes(capability);
    return false;
  }

  list() {
    return [...this.skills.values()].map(({ name, description, version, capabilities }) => ({
      name,
      description,
      version,
      capabilities: [...capabilities],
      approved: Object.hasOwn(this.approvedSkills, name) && (this.approvedSkills[name] === true || (Array.isArray(this.approvedSkills[name]) && this.approvedSkills[name].length > 0))
    }));
  }

  get(name) {
    return this.skills.get(name) || null;
  }
}

export default SkillManager;
