// frontend/js/components/SelfHealing.js
// Revisión humana de propuestas de cambios sobre skills.js.

import { socketManager } from '../core/socket.js';
import { toast } from '../utils/dom.js';

export class SelfHealing {
  constructor() {
    this.panel = null;
    this.proposal = null;
    this.setupListeners();
  }

  setupListeners() {
    socketManager.on('skillsContent', ({ code }) => {
      this.showPanel({
        title: 'Código actual · solo lectura',
        code: typeof code === 'string' ? code : '',
        readOnly: true
      });
    });

    socketManager.on('patchProposed', (proposal) => {
      this.proposal = proposal;
      this.showPanel({
        title: 'Propuesta pendiente de aprobación',
        code: proposal.preview || '',
        readOnly: false,
        digest: proposal.digest,
        expiresAt: proposal.expiresAt,
        truncated: proposal.previewTruncated
      });
    });

    socketManager.on('patchApplied', (result) => {
      this.proposal = null;
      toast('Parche aplicado. ' + result.message);
      this.hidePanel();
    });

    socketManager.on('healingError', (error) => {
      toast('Error de self-healing: ' + error.message);
      this.proposal = null;
      this.hidePanel();
    });

    socketManager.on('rollbackResult', (result) => {
      toast(result.success ? result.message : 'Rollback rechazado: ' + result.message);
    });
  }

  proposePatch(code) {
    if (typeof code !== 'string' || !code.trim()) {
      toast('No hay código para proponer.');
      return;
    }
    socketManager.proposePatch(code);
  }

  showPanel({ title, code, readOnly, digest, expiresAt, truncated }) {
    this.buildPanel();
    const titleEl = this.panel.querySelector('#sh-title');
    const codeEl = this.panel.querySelector('#sh-code');
    const metaEl = this.panel.querySelector('#sh-meta');
    const approveBtn = this.panel.querySelector('#sh-approve');
    const rejectBtn = this.panel.querySelector('#sh-reject');

    titleEl.textContent = title;
    codeEl.textContent = code;
    metaEl.textContent = readOnly
      ? 'Vista de solo lectura. No se modifica ningún archivo.'
      : `SHA-256: ${digest} · Vence: ${new Date(expiresAt).toLocaleTimeString()}${truncated ? ' · Vista previa truncada; el servidor conserva el contenido completo.' : ''}`;

    approveBtn.hidden = readOnly;
    rejectBtn.textContent = readOnly ? 'CERRAR' : 'RECHAZAR';
    this.panel.style.display = 'flex';
  }

  buildPanel() {
    if (this.panel) return;

    this.panel = document.createElement('section');
    this.panel.id = 'self-healing-review';
    this.panel.style.cssText = [
      'position:fixed', 'inset:50% auto auto 50%', 'transform:translate(-50%,-50%)',
      'z-index:9999', 'width:min(92vw,820px)', 'max-height:82vh', 'display:none',
      'flex-direction:column', 'gap:14px', 'padding:22px', 'overflow:hidden',
      'background:#0a0f1e', 'color:#c9d1e0', 'border:1px solid #00e5ff',
      'border-radius:12px', 'box-shadow:0 0 40px rgba(0,229,255,.2)'
    ].join(';');

    this.panel.innerHTML = `
      <header style="display:flex;justify-content:space-between;align-items:center">
        <strong id="sh-title">Revisión de código</strong>
        <span style="color:#ffb86b;font-size:12px">HUMAN-IN-THE-LOOP</span>
      </header>
      <pre id="sh-code" style="margin:0;padding:14px;overflow:auto;max-height:55vh;background:#050914;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere"></pre>
      <p id="sh-meta" style="font-size:12px;color:#9ba8bd;overflow-wrap:anywhere"></p>
      <p style="font-size:12px;color:#ffb86b">El archivo objetivo es backend/src/services/skills.js. El servidor exige backup previo y aprobación de un solo uso vinculada a esta conexión.</p>
      <footer style="display:flex;justify-content:flex-end;gap:10px">
        <button id="sh-reject" type="button">RECHAZAR</button>
        <button id="sh-approve" type="button">APROBAR Y APLICAR</button>
      </footer>
    `;

    document.body.appendChild(this.panel);
    this.panel.querySelector('#sh-approve').addEventListener('click', () => this.approve());
    this.panel.querySelector('#sh-reject').addEventListener('click', () => this.reject());
  }

  approve() {
    if (!this.proposal?.proposalId || !this.proposal?.digest) return;
    const approved = window.confirm('¿Revisaste el código y autorizás aplicar exactamente esta propuesta?');
    if (!approved) return;

    socketManager.approvePatch(this.proposal.proposalId, this.proposal.digest);
  }

  reject() {
    this.proposal = null;
    this.hidePanel();
  }

  rollbackSkills() {
    const approved = window.confirm('Esto reemplazará skills.js por su backup anterior. ¿Confirmás el rollback?');
    if (approved) {
      socketManager.rollbackSkills('CONFIRM_ROLLBACK_SKILLS');
    }
  }

  hidePanel() {
    if (this.panel) this.panel.style.display = 'none';
  }

  requestSkills() {
    socketManager.requestSkills();
  }
}
