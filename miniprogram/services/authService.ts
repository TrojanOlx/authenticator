import { API_BASE_URL } from '../config'

const TOKEN_KEY = 'authenticator_token'
const TOKEN_EXPIRES_AT_KEY = 'authenticator_token_expires_at'

interface LoginResponse {
  token: string
  expiresIn: number
}

export function getStoredToken(): string {
  const token = wx.getStorageSync(TOKEN_KEY) as string
  const expiresAt = Number(wx.getStorageSync(TOKEN_EXPIRES_AT_KEY) || 0)
  if (!token || !expiresAt || expiresAt <= Date.now()) {
    clearLogin()
    return ''
  }
  return token
}

export function clearLogin() {
  wx.removeStorageSync(TOKEN_KEY)
  wx.removeStorageSync(TOKEN_EXPIRES_AT_KEY)
}

export async function ensureLogin(): Promise<string> {
  const stored = getStoredToken()
  if (stored) {
    return stored
  }

  const code = await wxLogin()
  const response = await loginWithCode(code)
  wx.setStorageSync(TOKEN_KEY, response.token)
  wx.setStorageSync(TOKEN_EXPIRES_AT_KEY, Date.now() + response.expiresIn * 1000)
  return response.token
}

function loginWithCode(code: string): Promise<LoginResponse> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}/api/user/login`,
      method: 'POST',
      data: { code },
      header: { 'Content-Type': 'application/json' },
      success: result => {
        const data = result.data as { token?: string; expiresIn?: number; message?: string }
        if (result.statusCode >= 200 && result.statusCode < 300 && data.token && data.expiresIn) {
          resolve({ token: data.token, expiresIn: data.expiresIn })
          return
        }
        reject(new Error(data.message || '登录失败'))
      },
      fail: err => {
        reject(new Error(err.errMsg || '登录失败'))
      },
    })
  })
}

function wxLogin(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success: result => {
        if (result.code) {
          resolve(result.code)
          return
        }
        reject(new Error('微信登录失败'))
      },
      fail: reject,
    })
  })
}
