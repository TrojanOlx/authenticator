import { TotpAccount, TotpAlgorithm, TotpFormData } from '../../models/totp'
import { TotpService } from '../../services/totpService'
import { generateTotp, parseOtpAuthUri, validateBase32Secret } from '../../utils/totp'

interface AddData {
  id: string
  issuer: string
  accountName: string
  secret: string
  algorithm: TotpAlgorithm
  digits: 6 | 7 | 8
  period: 30 | 60
  previewCode: string
  saving: boolean
  isEdit: boolean
}

Page<AddData, WechatMiniprogram.IAnyObject>({
  data: {
    id: '',
    issuer: '',
    accountName: '',
    secret: '',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    previewCode: '------',
    saving: false,
    isEdit: false,
  },

  onLoad(query: Record<string, string | undefined>) {
    const id = query.id || ''
    if (id) {
      void this.loadForEdit(id)
    }
  },

  async loadForEdit(id: string) {
    try {
      const list = await TotpService.list()
      const account = list.find(item => item.id === id)
      if (!account) {
        wx.showToast({ title: '账号不存在', icon: 'none' })
        return
      }
      this.setData({
        id: account.id,
        issuer: account.issuer,
        accountName: account.accountName,
        secret: account.secret,
        algorithm: account.algorithm,
        digits: account.digits,
        period: account.period,
        isEdit: true,
      })
      this.updatePreview()
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '加载失败',
        icon: 'none',
      })
    }
  },

  scanQrCode() {
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode'],
      success: result => {
        try {
          const parsed = parseOtpAuthUri(result.result)
          this.setData({
            issuer: parsed.issuer,
            accountName: parsed.accountName,
            secret: parsed.secret,
            algorithm: parsed.algorithm,
            digits: parsed.digits,
            period: parsed.period,
          })
          this.updatePreview()
        } catch (error) {
          wx.showToast({
            title: error instanceof Error ? error.message : '二维码无效',
            icon: 'none',
          })
        }
      },
    })
  },

  onIssuerInput(event: WechatMiniprogram.Input) {
    this.setData({ issuer: String(event.detail.value || '') })
  },

  onAccountInput(event: WechatMiniprogram.Input) {
    this.setData({ accountName: String(event.detail.value || '') })
  },

  onSecretInput(event: WechatMiniprogram.Input) {
    this.setData({ secret: String(event.detail.value || '').replace(/\s+/g, '').toUpperCase() })
    this.updatePreview()
  },

  chooseAlgorithm(event: WechatMiniprogram.TouchEvent) {
    const value = String(event.currentTarget.dataset.value || 'SHA1') as TotpAlgorithm
    this.setData({ algorithm: value })
    this.updatePreview()
  },

  chooseDigits(event: WechatMiniprogram.TouchEvent) {
    const digits = Number(event.currentTarget.dataset.value || 6) as 6 | 7 | 8
    this.setData({ digits })
    this.updatePreview()
  },

  choosePeriod(event: WechatMiniprogram.TouchEvent) {
    const period = Number(event.currentTarget.dataset.value || 30) as 30 | 60
    this.setData({ period })
    this.updatePreview()
  },

  updatePreview() {
    try {
      if (!this.data.secret || !validateBase32Secret(this.data.secret)) {
        this.setData({ previewCode: '------' })
        return
      }
      const account = this.buildFormAccount('preview')
      const preview = generateTotp(account)
      this.setData({ previewCode: preview.groupedCode })
    } catch (_error) {
      this.setData({ previewCode: '------' })
    }
  },

  async saveAccount() {
    const issuer = this.data.issuer.trim()
    const accountName = this.data.accountName.trim()
    const secret = this.data.secret.replace(/\s+/g, '').toUpperCase()

    if (!issuer || !accountName || !secret) {
      wx.showToast({ title: '请补全服务、账号和密钥', icon: 'none' })
      return
    }
    if (!validateBase32Secret(secret)) {
      wx.showToast({ title: '密钥必须是 Base32 格式', icon: 'none' })
      return
    }
    if (this.data.algorithm !== 'SHA1') {
      wx.showToast({ title: '小程序端当前仅支持 SHA1', icon: 'none' })
      return
    }

    this.setData({ saving: true })
    try {
      const form = this.buildFormData()
      if (this.data.isEdit) {
        await TotpService.update(form)
      } else {
        await TotpService.create(form)
      }
      wx.showToast({ title: '已保存', icon: 'success' })
      setTimeout(() => wx.navigateBack(), 500)
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '保存失败',
        icon: 'none',
      })
    } finally {
      this.setData({ saving: false })
    }
  },

  buildFormData(): TotpFormData {
    return {
      id: this.data.id || undefined,
      issuer: this.data.issuer,
      accountName: this.data.accountName,
      secret: this.data.secret,
      algorithm: this.data.algorithm,
      digits: this.data.digits,
      period: this.data.period,
    }
  },

  buildFormAccount(id: string): TotpAccount {
    return {
      id,
      issuer: this.data.issuer || 'Preview',
      accountName: this.data.accountName || 'Account',
      secret: this.data.secret,
      algorithm: this.data.algorithm,
      digits: this.data.digits,
      period: this.data.period,
      sortOrder: 0,
    }
  },
})
