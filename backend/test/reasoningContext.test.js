import test from 'node:test';
import assert from 'node:assert/strict';
import { ReasoningService } from '../src/services/reasoningService.js';

test('ReasoningService preserves recent turns when interpreting a short follow-up', async () => { // regression: short replies must retain their antecedent
  const history = [
    { role: 'user', content: '¿Cuál es tu color favorito?' },
    { role: 'assistant', content: 'Todavía no tengo ese dato. ¿Cuál es?' },
    { role: 'user', content: 'el amarillo' }
  ];

  let capturedMessages = null;
  let capturedWindowContext = null;
  let capturedWindowOptions = null;

  const contextResult = {
    session: { id: 'session-test', context: {} },
    history,
    memory: { episodic: [], semantic: [], procedural: [] },
    system: { project: null, state: { mode: 'JARVIS' } },
    query: { text: 'el amarillo' },
    metadata: { sourcesUsed: ['history'] }
  };

  const service = new ReasoningService({
    contextService: {
      async getContext() {
        return contextResult;
      }
    },
    contextWindowManager: {
      buildWindow(context, options) {
        capturedWindowContext = context;
        capturedWindowOptions = options;
        return { messages: history.map(({ role, content }) => ({ role, content })) };
      }
    },
    aiProvider: {
      async chat({ messages }) {
        capturedMessages = messages;
        return 'Entendido, te referís al color amarillo.';
      }
    },
    config: { enableCognitiveMemory: false, maxTokens: 4096 }
  });

  const result = await service.createPlan('el amarillo', 'user-test', 'session-test');

  assert.equal(capturedWindowContext, contextResult);
  assert.equal(capturedWindowOptions.maxTokens, 4096);
  assert.ok(capturedMessages.some(message =>
    message.role === 'user' && message.content === '¿Cuál es tu color favorito?'
  ));
  assert.ok(capturedMessages.some(message =>
    message.role === 'assistant' && message.content.includes('¿Cuál es?')
  ));
  assert.equal(
    capturedMessages.filter(message =>
      message.role === 'user' && message.content === 'el amarillo'
    ).length,
    1,
    'the current message must not be duplicated in the prompt'
  );
  assert.match(capturedMessages[0].content, /CONTINUIDAD CONVERSACIONAL/);
  assert.match(capturedMessages[0].content, /no inventes/i);
  assert.equal(result.plan.steps[0].output, 'Entendido, te referís al color amarillo.');
});
