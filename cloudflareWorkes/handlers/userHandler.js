import { createErrorResponse, createJsonResponse, readJson, requireEnv } from './http.js';
import { hashToken, now, randomId, randomToken } from './crypto.js';
import { ensureUserVault } from './vault.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_SESSIONS_PER_USER = 5;

export async function handleLogin(request, env) {
  const configError = requireEnv(env, ['DB', 'WX_APPID', 'WX_SECRET', 'TOKEN_SECRET', 'VAULT_MASTER_KEY']);
  if (configError) {
    return configError;
  }

  const data = await readJson(request);
  const code = data && typeof data.code === 'string' ? data.code.trim() : '';
  if (!code) {
    return createErrorResponse('缺少 code 参数', 400);
  }

  const wxResult = await code2Session(env, code);
  if (wxResult.error) {
    return createErrorResponse(wxResult.message, 401);
  }

  const timestamp = now();
  const user = await upsertUser(env.DB, wxResult, timestamp);
  await ensureUserVault(env, user.id);
  await cleanupExpiredSessions(env.DB, user.id, timestamp);

  const token = randomToken();
  const tokenHash = await hashToken(token, env.TOKEN_SECRET);
  const sessionId = randomId();
  const expiresAt = timestamp + SESSION_TTL_MS;

  await env.DB
    .prepare(`
      INSERT INTO login_sessions (
        id, user_id, token_hash, expires_at, created_at, last_seen_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .bind(sessionId, user.id, tokenHash, expiresAt, timestamp, timestamp)
    .run();
  await pruneActiveSessions(env.DB, user.id);

  return createJsonResponse({
    token,
    expiresIn: Math.floor(SESSION_TTL_MS / 1000)
  });
}

async function code2Session(env, code) {
  const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
  url.searchParams.set('appid', env.WX_APPID);
  url.searchParams.set('secret', env.WX_SECRET);
  url.searchParams.set('js_code', code);
  url.searchParams.set('grant_type', 'authorization_code');

  const response = await fetch(url);
  const result = await response.json();

  if (result.errcode) {
    console.warn('wx jscode2session failed', result.errcode, result.errmsg);
    return { error: true, message: '微信登录失败，请稍后重试' };
  }

  if (!result.openid) {
    return { error: true, message: '微信登录失败，请稍后重试' };
  }

  return result;
}

async function upsertUser(db, wxResult, timestamp) {
  const existing = await db
    .prepare('SELECT * FROM users WHERE openid = ? LIMIT 1')
    .bind(wxResult.openid)
    .first();

  if (existing) {
    await db
      .prepare('UPDATE users SET unionid = COALESCE(?, unionid), updated_at = ? WHERE id = ?')
      .bind(wxResult.unionid || null, timestamp, existing.id)
      .run();
    return existing;
  }

  const user = {
    id: randomId(),
    openid: wxResult.openid,
    unionid: wxResult.unionid || null
  };

  await db
    .prepare(`
      INSERT INTO users (id, openid, unionid, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `)
    .bind(user.id, user.openid, user.unionid, timestamp, timestamp)
    .run();

  return user;
}

async function cleanupExpiredSessions(db, userId, timestamp) {
  await db
    .prepare('DELETE FROM login_sessions WHERE user_id = ? AND (expires_at <= ? OR revoked_at IS NOT NULL)')
    .bind(userId, timestamp)
    .run();
}

async function pruneActiveSessions(db, userId) {
  const result = await db
    .prepare(`
      SELECT id
      FROM login_sessions
      WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
      ORDER BY last_seen_at DESC, created_at DESC
    `)
    .bind(userId, now())
    .all();

  const sessions = result.results || [];
  if (sessions.length <= MAX_ACTIVE_SESSIONS_PER_USER) {
    return;
  }

  const staleIds = sessions
    .slice(MAX_ACTIVE_SESSIONS_PER_USER)
    .map((session) => session.id);

  await Promise.all(staleIds.map((id) => (
    db.prepare('DELETE FROM login_sessions WHERE id = ? AND user_id = ?')
      .bind(id, userId)
      .run()
  )));
}
