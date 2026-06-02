import { createErrorResponse, createJsonResponse, readJson, requireEnv } from './http.js';
import { decryptString, encryptString, now, randomId } from './crypto.js';
import { getVaultAesKey } from './vault.js';

const MAX_ACCOUNTS_PER_USER = 100;
const ALGORITHMS = new Set(['SHA1']);

export async function handleListTotp(_request, env, auth) {
  const configError = requireEnv(env, ['DB', 'VAULT_MASTER_KEY']);
  if (configError) {
    return configError;
  }

  const vaultKey = await getVaultAesKey(env, auth.userId);
  const result = await env.DB
    .prepare(`
      SELECT *
      FROM totp_accounts
      WHERE user_id = ? AND deleted_at IS NULL
      ORDER BY sort_order ASC, created_at DESC
    `)
    .bind(auth.userId)
    .all();

  const accounts = [];
  for (const row of result.results || []) {
    accounts.push(await exposeAccount(row, vaultKey));
  }

  return createJsonResponse({ list: accounts });
}

export async function handleCreateTotp(request, env, auth) {
  const configError = requireEnv(env, ['DB', 'VAULT_MASTER_KEY']);
  if (configError) {
    return configError;
  }

  const count = await env.DB
    .prepare('SELECT COUNT(*) AS total FROM totp_accounts WHERE user_id = ? AND deleted_at IS NULL')
    .bind(auth.userId)
    .first();
  if ((count && count.total) >= MAX_ACCOUNTS_PER_USER) {
    return createErrorResponse(`最多只能保存 ${MAX_ACCOUNTS_PER_USER} 个验证码账号`, 400);
  }

  const data = await readJson(request);
  const validation = validateAccountPayload(data, false);
  if (validation.error) {
    return createErrorResponse(validation.error, 400);
  }

  const vaultKey = await getVaultAesKey(env, auth.userId);
  const encrypted = await encryptString(validation.account.secret, vaultKey);
  const timestamp = now();
  const id = randomId();

  await env.DB
    .prepare(`
      INSERT INTO totp_accounts (
        id, user_id, issuer, account_name, encrypted_secret, secret_iv,
        algorithm, digits, period, sort_order, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id,
      auth.userId,
      validation.account.issuer,
      validation.account.accountName,
      encrypted.ciphertext,
      encrypted.iv,
      validation.account.algorithm,
      validation.account.digits,
      validation.account.period,
      validation.account.sortOrder,
      timestamp,
      timestamp
    )
    .run();

  const row = await env.DB
    .prepare('SELECT * FROM totp_accounts WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(id, auth.userId)
    .first();

  return createJsonResponse(await exposeAccount(row, vaultKey), 201);
}

export async function handleUpdateTotp(request, env, auth) {
  const configError = requireEnv(env, ['DB', 'VAULT_MASTER_KEY']);
  if (configError) {
    return configError;
  }

  const data = await readJson(request);
  const id = data && typeof data.id === 'string' ? data.id.trim() : '';
  if (!id) {
    return createErrorResponse('缺少 id 参数', 400);
  }

  const existing = await env.DB
    .prepare('SELECT * FROM totp_accounts WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(id, auth.userId)
    .first();
  if (!existing) {
    return createErrorResponse('验证码账号不存在', 404);
  }

  const validation = validateAccountPayload(data, true);
  if (validation.error) {
    return createErrorResponse(validation.error, 400);
  }

  const vaultKey = await getVaultAesKey(env, auth.userId);
  const secret = validation.account.secret || await decryptString(
    existing.encrypted_secret,
    existing.secret_iv,
    vaultKey
  );
  const encrypted = await encryptString(secret, vaultKey);
  const timestamp = now();

  await env.DB
    .prepare(`
      UPDATE totp_accounts
      SET issuer = ?,
          account_name = ?,
          encrypted_secret = ?,
          secret_iv = ?,
          algorithm = ?,
          digits = ?,
          period = ?,
          sort_order = ?,
          updated_at = ?
      WHERE id = ? AND user_id = ? AND deleted_at IS NULL
    `)
    .bind(
      validation.account.issuer,
      validation.account.accountName,
      encrypted.ciphertext,
      encrypted.iv,
      validation.account.algorithm,
      validation.account.digits,
      validation.account.period,
      validation.account.sortOrder,
      timestamp,
      id,
      auth.userId
    )
    .run();

  const row = await env.DB
    .prepare('SELECT * FROM totp_accounts WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(id, auth.userId)
    .first();

  return createJsonResponse(await exposeAccount(row, vaultKey));
}

export async function handleDeleteTotp(request, env, auth) {
  const configError = requireEnv(env, ['DB']);
  if (configError) {
    return configError;
  }

  const id = new URL(request.url).searchParams.get('id');
  if (!id) {
    return createErrorResponse('缺少 id 参数', 400);
  }

  const timestamp = now();
  const result = await env.DB
    .prepare(`
      UPDATE totp_accounts
      SET deleted_at = ?, updated_at = ?
      WHERE id = ? AND user_id = ? AND deleted_at IS NULL
    `)
    .bind(timestamp, timestamp, id, auth.userId)
    .run();

  if (!result.meta || result.meta.changes === 0) {
    return createErrorResponse('验证码账号不存在', 404);
  }

  return createJsonResponse({ success: true });
}

function validateAccountPayload(data, allowMissingSecret) {
  if (!data || typeof data !== 'object') {
    return { error: '请求数据格式错误' };
  }

  const issuer = normalizeText(data.issuer, 1, 60, '服务名称');
  if (issuer.error) return issuer;

  const accountName = normalizeText(data.accountName, 1, 120, '账号名称');
  if (accountName.error) return accountName;

  const secret = typeof data.secret === 'string'
    ? data.secret.replace(/\s+/g, '').toUpperCase()
    : '';
  if (!allowMissingSecret && !secret) {
    return { error: '缺少密钥' };
  }
  if (secret && !/^[A-Z2-7]+=*$/.test(secret)) {
    return { error: '密钥必须是 Base32 格式' };
  }
  if (secret && secret.length > 256) {
    return { error: '密钥过长' };
  }

  const algorithm = String(data.algorithm || 'SHA1').toUpperCase();
  if (!ALGORITHMS.has(algorithm)) {
    return { error: '当前仅支持 SHA1 算法' };
  }

  const digits = Number(data.digits || 6);
  if (![6, 7, 8].includes(digits)) {
    return { error: '验证码位数只能是 6、7 或 8' };
  }

  const period = Number(data.period || 30);
  if (![30, 60].includes(period)) {
    return { error: '刷新周期只能是 30 或 60 秒' };
  }

  const sortOrder = Number.isFinite(Number(data.sortOrder)) ? Number(data.sortOrder) : 0;

  return {
    account: {
      issuer: issuer.value,
      accountName: accountName.value,
      secret,
      algorithm,
      digits,
      period,
      sortOrder
    }
  };
}

function normalizeText(value, minLength, maxLength, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < minLength) {
    return { error: `${label}不能为空` };
  }
  if (text.length > maxLength) {
    return { error: `${label}不能超过 ${maxLength} 个字符` };
  }
  return { value: text };
}

async function exposeAccount(row, vaultKey) {
  const secret = await decryptString(row.encrypted_secret, row.secret_iv, vaultKey);
  return {
    id: row.id,
    issuer: row.issuer,
    accountName: row.account_name,
    secret,
    algorithm: row.algorithm,
    digits: row.digits,
    period: row.period,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
