/**
 * IntelligentModelRouter
 *
 * Deterministic task classification and provider selection. Model output is never
 * allowed to choose providers, tools, or permissions.
 */
const DEFAULT_RULES = [
  { task: 'code', patterns: [/\b(code|codigo|código|program|debug|refactor|typescript|javascript|python|repo|repository|github)\b/i] },
  { task: 'research', patterns: [/\b(research|investig|fuentes|sources|latest|actualidad|buscar|busqueda|búsqueda|web)\b/i] },
  { task: 'reasoning', patterns: [/\b(compare|compar|analy|analiz|architecture|arquitectura|plan|strategy|estrategia|reason|razonamiento)\b/i] },
];

export class IntelligentModelRouter {
  constructor({ routes = {}, providerHealth = null, rules = DEFAULT_RULES, simpleMaxLength = 100 } = {}) {
    this.routes = routes;
    this.providerHealth = providerHealth;
    this.rules = rules;
    this.simpleMaxLength = simpleMaxLength;
  }

  classify(input = {}) {
    const query = String(input.query || input.prompt || '').trim();
    const explicitTask = typeof input.task === 'string' ? input.task.trim() : '';
    if (explicitTask && this.routes[explicitTask]) return explicitTask;

    for (const rule of this.rules) {
      if (rule.patterns.some(pattern => pattern.test(query))) return rule.task;
    }

    if (query.length > 0 && query.length <= this.simpleMaxLength && this.routes.simple) {
      return 'simple';
    }
    return 'default';
  }

  async select(input = {}) {
    const task = this.classify(input);
    const route = this.routes[task] || this.routes.default;
    if (!route) throw new Error(`No hay una ruta de modelo configurada para la tarea: ${task}`);

    const candidates = [...new Set([route.primary, ...(route.fallbacks || [])].filter(Boolean))];
    for (const provider of candidates) {
      let healthy = true;
      if (this.providerHealth) {
        try { healthy = await this.providerHealth(provider); }
        catch { healthy = false; }
      }
      if (healthy) {
        return {
          task,
          provider,
          candidates,
          reason: task === 'simple' ? 'low_complexity' : 'task_match'
        };
      }
    }
    throw new Error(`Ningún proveedor disponible para la tarea: ${task}`);
  }
}

export default IntelligentModelRouter;
