import { API_BASE_URL } from '../config'
import { clearLogin, ensureLogin } from './authService'

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

interface RequestOptions {
  url: string
  method?: Method
  data?: Record<string, unknown>
  retry?: boolean
}

export async function get<T>(url: string, data?: Record<string, unknown>): Promise<T> {
  return request<T>({ url, method: 'GET', data, retry: true })
}

export async function post<T>(url: string, data?: Record<string, unknown>): Promise<T> {
  return request<T>({ url, method: 'POST', data, retry: true })
}

export async function put<T>(url: string, data?: Record<string, unknown>): Promise<T> {
  return request<T>({ url, method: 'PUT', data, retry: true })
}

export async function del<T>(url: string, data?: Record<string, unknown>): Promise<T> {
  return request<T>({ url, method: 'DELETE', data, retry: true })
}

async function request<T>(options: RequestOptions): Promise<T> {
  const token = await ensureLogin()
  try {
    return await rawRequest<T>(options, token)
  } catch (error) {
    if (options.retry && error instanceof HttpError && error.statusCode === 401) {
      clearLogin()
      const refreshedToken = await ensureLogin()
      return rawRequest<T>({ ...options, retry: false }, refreshedToken)
    }
    throw error
  }
}

function rawRequest<T>(options: RequestOptions, token: string): Promise<T> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: buildUrl(options.url, options.method || 'GET', options.data),
      method: options.method || 'GET',
      data: options.method === 'GET' ? undefined : options.data,
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      success: result => {
        const data = result.data as { error?: boolean; message?: string }
        if (result.statusCode >= 200 && result.statusCode < 300) {
          resolve(result.data as T)
          return
        }
        reject(new HttpError(data && data.message ? data.message : '请求失败', result.statusCode))
      },
      fail: err => {
        reject(new Error(err.errMsg || '网络错误'))
      },
    })
  })
}

function buildUrl(path: string, method: Method, data?: Record<string, unknown>): string {
  const base = `${API_BASE_URL}${path}`
  if (method !== 'GET' && method !== 'DELETE') {
    return base
  }

  const pairs = Object.entries(data || {})
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)

  if (pairs.length === 0) {
    return base
  }
  return `${base}${base.includes('?') ? '&' : '?'}${pairs.join('&')}`
}

class HttpError extends Error {
  statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.statusCode = statusCode
  }
}
