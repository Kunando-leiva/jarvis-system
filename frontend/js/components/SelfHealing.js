// Self-healing: propuesta, revisión y aprobación humana usando el socket existente.

export class SelfHealing {
  constructor(socket) {
    if (!socket || typeof socket.emit !== 'function' || typeof socket.on !== 'function') {
      throw new TypeError('SelfHealing necesita una conexión Socket.IO autenticada.');
    }
    this.socket = socket;
    this.panel = null;
    this.proposal = null;
    this.setupListeners();
  }

  setupListeners() {
    this.socket.on('skills-content', ({ code } = {}) => {
      this.showCurrent(typeof code === 'string' ? code : '');
    });
    this.socket.on('patch-proposed', (proposal) => {
      this.proposal = proposal;
      this.showProposal(proposal);
    });
    this.socket.on('patch-applied', (result) => {
      this.proposal = null;
      this.notify('Parche aplicado: ' + result.message);
      this.hidePanel();
    });
    this.socket.on('healing-error', (error) => {
      this.proposal = null;
      this.notify('Self-healing bloqueado: ' + error.message);
      this.hidePanel();
    });
    this.socket.on('rollback-result', (result) => {
      this.notify(result.success ? result.message : 'Rollback rechazado: ' + result.message);
    });
  }

  notify(message) {
    console.info('[Self-Healing]', message);
    window.dispatchEvent(new CustomEvent('jarvis:notice', { detail: { message } }));
  }

  buildPanel() {
    if (this.panel) return;
    this.panel = document.createElement('section');
    this.panel.id = 'self-healing-review';
    this.panel.style.cssText = [
      'position:fixed', 'inset:50% auto auto 50%', 'transform:translate(-50%,-50%)',
      'z-index:9999', 'width:min(92vw,900px)', 'max-height:86vh', 'display:none',
      'flex-direction:column', 'gap:14px', 'padding:22px', 'overflow:hidden',
      'background:#0a0f1e', 'color:#c9d1e0', 'border:1px solid #00e5ff',
      'border-radius:12px', 'box-shadow:0 0 40px rgba(0,229,255,.2)'
    ].join(';');
    this.panel.innerHTML = `
      <header style="display:flex;justify-content:space-between;align-items:center">
        <strong id="sh-title">Self-Healing</strong>
        <span style="color:#ffb86b;font-size:12px">HUMAN-IN-THE-LOOP</span>
      </header>
      <textarea id="sh-code" spellcheck="false" style="width:100%;min-height:48vh;resize:vertical;overflow:auto;padding:14px;background:#050914;color:#7efff5;border:1px solid #24334a;border-radius:8px;font:12px/1.5 monospace;white-space:pre;tab-size:2"></textarea>
      <p id="sh-meta" style="font-size:12px;color:#9ba8bd;overflow-wrap:anywhere"></p>
      <p style="font-size:12px;color:#ffb86b">Archivo objetivo: backend/src/services/skills.js. El servidor exige SHA-256, aprobación de un solo uso, backup atómico y validación antes de escribir.</p>
      <footer style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
        <button id="sh-close" type="button">CERRAR / RECHAZAR</button>
        <button id="sh-propose" type="button">PROPONER CAMBIOS</button>
        <button id="sh-approve" type="button" hidden>APROBAR Y APLICAR</button>
      </footer>
    `;
    document.body.appendChild(this.panel);
    this.panel.querySelector('#sh-close').addEventListener('click', () => this.reject());
    this.panel.querySelector('#sh-propose').addEventListener('click', () => {
      const code = this.panel.querySelector('#sh-code').value;
      this.proposePatch(code);
    });
    this.panel.querySelector('#sh-approve').addEventListener('click', () => this.approve());
  }

  showCurrent(code) {
    this.buildPanel();
    this.proposal = null;
    this.panel.querySelector('#sh-title').textContent = 'Código actual · revisión y edición';
    const editor = this.panel.querySelector('#sh-code');
    editor.readOnly = false;
    editor.value = code;
    this.panel.querySelector('#sh-meta').textContent =
      'Esta vista no modifica el archivo. Editá el contenido y enviá una propuesta para validación.';
    this.panel.querySelector('#sh-propose').hidden = false;
    this.panel.querySelector('#sh-approve').hidden = true;
    this.panel.style.display = 'flex';
  }

  showProposal(proposal = {}) {
    this.buildPanel();
    this.panel.querySelector('#sh-title').textContent = 'Propuesta pendiente de aprobación';
    const editor = this.panel.querySelector('#sh-code');
    editor.readOnly = true;
    editor.value = proposal.preview || '';
    this.panel.querySelector('#sh-meta').textContent =
      `SHA-256: ${proposal.digest || 'no disponible'} · Vence: ${new Date(proposal.expiresAt).toLocaleTimeString()}${proposal.previewTruncated ? ' · Vista previa truncada; el servidor conserva el contenido completo.' : ''}`;
    this.panel.querySelector('#sh-propose').hidden = true;
    this.panel.querySelector('#sh-approve').hidden = false;
    this.panel.style.display = 'flex';
  }

  requestSkills() {
    this.socket.emit('request-skills');
  }

  proposePatch(code) {
    if (typeof code !== 'string' || !code.trim()) {
      this.notify('No hay código para proponer.');
      return;
    }
    this.socket.emit('propose-patch', { code });
    this.panel.querySelector('#sh-meta').textContent = 'Validando propuesta en el servidor…';
    this.panel.querySelector('#sh-propose').disabled = true;
  }

  approve() {
    if (!this.proposal?.proposalId || !this.proposal?.digest) return;
    if (!window.confirm('¿Revisaste el código y autorizás aplicar exactamente esta propuesta?')) return;
    this.socket.emit('approve-patch', {
      proposalId: this.proposal.proposalId,
      digest: this.proposal.digest
    });
    this.panel.querySelector('#sh-approve').disabled = true;
  }

  reject() {
    this.proposal = null;
    this.hidePanel();
  }

  hidePanel() {
    if (this.panel) {
      this.panel.style.display = 'none';
      this.panel.querySelector('#sh-propose').disabled = false;
      this.panel.querySelector('#sh-approve').disabled = false;
    }
  }
}
