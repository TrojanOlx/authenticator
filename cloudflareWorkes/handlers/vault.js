import {
  decryptBytes,
  encryptBytes,
  importAesKeyFromBytes,
  importAesKeyFromSecret,
  now,
  randomBytes
} from './crypto.js';

export async function ensureUserVault(env, userId) {
  const existing = await env.DB
    .prepare('SELECT * FROM user_vaults WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first();

  if (existing) {
    return existing;
  }

  const masterKey = await importAesKeyFromSecret(env.VAULT_MASTER_KEY);
  const vaultKeyBytes = randomBytes(32);
  const encrypted = await encryptBytes(vaultKeyBytes, masterKey);
  const timestamp = now();

  await env.DB
    .prepare(`
      INSERT INTO user_vaults (
        user_id, encrypted_vault_key, vault_key_iv, key_version, created_at, updated_at
      )
      VALUES (?, ?, ?, 1, ?, ?)
    `)
    .bind(userId, encrypted.ciphertext, encrypted.iv, timestamp, timestamp)
    .run();

  return {
    user_id: userId,
    encrypted_vault_key: encrypted.ciphertext,
    vault_key_iv: encrypted.iv,
    key_version: 1
  };
}

export async function getVaultAesKey(env, userId) {
  const vault = await ensureUserVault(env, userId);
  const masterKey = await importAesKeyFromSecret(env.VAULT_MASTER_KEY);
  const vaultKeyBytes = await decryptBytes(
    vault.encrypted_vault_key,
    vault.vault_key_iv,
    masterKey
  );
  return importAesKeyFromBytes(vaultKeyBytes);
}
