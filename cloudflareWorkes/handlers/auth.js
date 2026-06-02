import { createErrorResponse } from './http.js';
import { hashToken, now } from './crypto.js';

export async function authenticateRequest(request, env) {
  if (!env.TOKEN_SECRET) {
    return { response: createErrorResponse('服务配置缺失: TOKEN_SECRET', 500) };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { response: createErrorResponse('未登录', 401) };
  }

  const tokenHash = await hashToken(token, env.TOKEN_SECRET);
  const session = await env.DB
    .prepare(`
      SELECT s.*, u.openid
      FROM login_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > ?
        AND u.disabled_at IS NULL
      LIMIT 1
    `)
    .bind(tokenHash, now())
    .first();

  if (!session) {
    return { response: createErrorResponse('登录已过期，请重新登录', 401) };
  }

  await env.DB
    .prepare('UPDATE login_sessions SET last_seen_at = ? WHERE id = ?')
    .bind(now(), session.id)
    .run();

  return {
    userId: session.user_id,
    openid: session.openid,
    sessionId: session.id
  };
}
