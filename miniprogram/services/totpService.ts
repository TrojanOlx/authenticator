import { TotpAccount, TotpFormData } from '../models/totp'
import { del, get, post, put } from './http'

interface ListResponse {
  list: TotpAccount[]
}

export class TotpService {
  static async list(): Promise<TotpAccount[]> {
    const response = await get<ListResponse>('/api/totp/list')
    return response.list || []
  }

  static create(data: TotpFormData): Promise<TotpAccount> {
    return post<TotpAccount>('/api/totp/create', normalizePayload(data))
  }

  static update(data: TotpFormData): Promise<TotpAccount> {
    return put<TotpAccount>('/api/totp/update', normalizePayload(data))
  }

  static remove(id: string): Promise<{ success: boolean }> {
    return del<{ success: boolean }>('/api/totp/delete', { id })
  }
}

function normalizePayload(data: TotpFormData): Record<string, unknown> {
  return {
    id: data.id,
    issuer: data.issuer.trim(),
    accountName: data.accountName.trim(),
    secret: data.secret.replace(/\s+/g, '').toUpperCase(),
    algorithm: data.algorithm,
    digits: data.digits,
    period: data.period,
    sortOrder: data.sortOrder || 0,
  }
}
