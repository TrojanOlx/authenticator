export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512'

export interface TotpAccount {
  id: string
  issuer: string
  accountName: string
  secret: string
  algorithm: TotpAlgorithm
  digits: 6 | 7 | 8
  period: 30 | 60
  sortOrder: number
  createdAt?: number
  updatedAt?: number
}

export interface TotpFormData {
  id?: string
  issuer: string
  accountName: string
  secret: string
  algorithm: TotpAlgorithm
  digits: 6 | 7 | 8
  period: 30 | 60
  sortOrder?: number
}

export interface TotpDisplayAccount {
  id: string
  issuer: string
  accountName: string
  code: string
  groupedCode: string
  remaining: number
  dotDegrees: number
  expiring: boolean
}
