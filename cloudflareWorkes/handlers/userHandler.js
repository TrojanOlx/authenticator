import { createErrorResponse, createJsonResponse, readJson, requireEnv } from './http.js';
import { hashToken, now, randomId, randomToken } from './crypto.js';
import { ensureUserVault } from './vault.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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

  return createJsonResponse({
    token,
    expiresIn: Math.floor(SESSION_TTL_MS / 1000),
    user: {
      id: user.id,
      openid: user.openid
    }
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
