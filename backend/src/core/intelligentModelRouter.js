/**
 * IntelligentModelRouter
 *
 * Selects a configured provider by task characteristics. This module is deliberately
 * deterministic: it does not let model output choose arbitrary providers or tools.
 */
const DEFAULT_RULES = [
  { task: 'code', patterns: [/\b(code|codigo|program|debug|refactor|typescript|javascript|python|repo|repository|github)\b/i] },
  { task: 'research', patterns: [/\b(research|investig|fuentes|sources|latest|actualidad|buscar|web)\b/i] },
  { task: 'reasoning', patterns: [/\b(compare|compar|analy|analiz|architecture|arquitectura|plan|strategy|estrategia|reason)\b/i] },
  { task: 'simple', patterns: [/^.{0,100}$/s] },
];

export class IntelligentModelRouter {
  constructor({ routes = {}, providerHealth = null, rules = DEFAULT_RULES } = {}) {
    this.routes = routes;
    this.providerHealth = providerHealth;
    this.rules = rules;
  }

  classify(input = {}) {
    const query = String(input.query || input.prompt || '');
    const explicitTask = input.task;
    if (explicitTask && this.routes[explicitTask]) return explicitTask;

    for (const rule of this.rules) {
      if (rule.patterns.some(pattern => pattern.test(query))) return rule.task;
    }
    return 'default';
  }

  async select(input = {}) {
    const task = this.classify(input);
    const route = this.routes[task] || this.routes.default;
    if (!route) throw new Error(`No hay una ruta de modelo configurada para la tarea: ${task}`);

    const candidates = [route.primary, ...(route.fallbacks || [])].filter(Boolean);
    for (const provider of candidates) {
      if (!this.providerHealth || await this.providerHealth(provider)) {
        return { task, provider, candidates, reason: task === 'simple' ? 'low_complexity' : 'task_match' };
      }
    }
    throw new Error(`Ningún proveedor disponible para la tarea: ${task}`);
  }
}

export default IntelligentModelRouter;
