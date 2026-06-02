import { handleLogin } from './handlers/userHandler.js';
import {
  handleCreateTotp,
  handleDeleteTotp,
  handleListTotp,
  handleUpdateTotp
} from './handlers/totpHandler.js';
import { authenticateRequest } from './handlers/auth.js';
import { createErrorResponse, withCors } from './handlers/http.js';

const routes = {
  '/api/user/login': { POST: handleLogin },
  '/api/totp/list': { GET: handleListTotp, auth: true },
  '/api/totp/create': { POST: handleCreateTotp, auth: true },
  '/api/totp/update': { PUT: handleUpdateTotp, auth: true },
  '/api/totp/delete': { DELETE: handleDeleteTotp, auth: true }
};

async function handleRequest(request, env) {
  const url = new URL(request.url);
  const method = request.method;

  if (method === 'OPTIONS') {
    return withCors(new Response(null, { status: 204 }));
  }

  if (url.pathname === '/api/health') {
    return withCors(new Response(JSON.stringify({ ok: true }), {
      headers: { 'Content-Type': 'application/json' }
    }));
  }

  const route = routes[url.pathname];
  const handler = route && route[method];
  if (!handler) {
    return withCors(createErrorResponse('Not Found', 404));
  }

  try {
    let auth = null;
    if (route.auth) {
      auth = await authenticateRequest(request, env);
      if (auth.response) {
        return withCors(auth.response);
      }
    }

    return withCors(await handler(request, env, auth));
  } catch (error) {
    console.error(`${method} ${url.pathname} failed`, error && error.message);
    return withCors(createErrorResponse('服务器错误', 500));
  }
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  }
};
