import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerAuthRoutes,
  requireAuth,
  requireSocketAuth
} from '../src/middleware/auth.js';

test('admin login issues an HttpOnly session accepted by REST and Socket.IO', () => {
  process.env.JARVIS_ADMIN_PASSWORD = 'test-only-password';
  const handlers = {};
  registerAuthRoutes({
    post: (route, handler) => { handlers[`POST ${route}`] = handler; },
    get: (route, handler) => { handlers[`GET ${route}`] = handler; }
  });

  let responseBody;
  let statusCode = 200;
  const headers = {};
  const response = {
    setHeader: (name, value) => { headers[name] = value; },
    status: (code) => { statusCode = code; return response; },
    json: (body) => { responseBody = body; return response; }
  };

  handlers['POST /api/auth/login']({
    body: { password: 'test-only-password' },
    ip: '127.0.0.1',
    socket: {},
    headers: {}
  }, response);

  assert.equal(statusCode, 200);
  assert.equal(responseBody.success, true);
  assert.match(headers['Set-Cookie'], /HttpOnly/);
  assert.match(headers['Set-Cookie'], /SameSite=Strict/);

  const cookie = headers['Set-Cookie'].split(';')[0];
  const sessionRequest = { headers: { cookie } };
  handlers['GET /api/auth/session'](sessionRequest, response);
  assert.equal(responseBody.authenticated, true);

  let nextCalled = false;
  requireAuth(sessionRequest, response, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(sessionRequest.auth.userId, 'admin');

  let socketNextCalled = false;
  const socket = { handshake: { headers: { cookie } }, data: {} };
  requireSocketAuth(socket, (error) => {
    assert.equal(error, undefined);
    socketNextCalled = true;
  });
  assert.equal(socketNextCalled, true);
  assert.equal(socket.data.auth.role, 'admin');

  delete process.env.JARVIS_ADMIN_PASSWORD;
});
