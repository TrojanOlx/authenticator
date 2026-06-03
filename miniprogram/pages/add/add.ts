import { TotpAccount, TotpAlgorithm, TotpFormData } from '../../models/totp'
import { TotpService } from '../../services/totpService'
import { generateTotp, parseOtpAuthUri, validateBase32Secret } from '../../utils/totp'

interface AddData {
  id: string
  issuer: string
  accountName: string
  hasSecret: boolean
  algorithm: TotpAlgorithm
  digits: 6 | 7 | 8
  period: 30 | 60
  previewCode: string
  saving: boolean
  isEdit: boolean
}

let formSecret = ''
let existingSecret = ''
let previewTimer: number | undefined

Page<AddData, WechatMiniprogram.IAnyObject>({
  data: {
    id: '',
    issuer: '',
    accountName: '',
    hasSecret: false,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    previewCode: '------',
    saving: false,
    isEdit: false,
  },

  onLoad(query: Record<string, string | undefined>) {
    formSecret = ''
    existingSecret = ''
    const id = query.id || ''
    if (id) {
      void this.loadForEdit(id)
    }
  },

  onShow() {
    this.startPreviewTicker()
  },

  onHide() {
    this.stopPreviewTicker()
  },

  onUnload() {
    this.stopPreviewTicker()
    formSecret = ''
    existingSecret = ''
  },

  async loadForEdit(id: string) {
    try {
      const list = await TotpService.list()
      const account = list.find(item => item.id === id)
      if (!account) {
        wx.showToast({ title: '账号不存在', icon: 'none' })
        return
      }
      existingSecret = account.secret
      this.setData({
        id: account.id,
        issuer: account.issuer,
        accountName: account.accountName,
        algorithm: account.algorithm,
        digits: account.digits,
        period: account.period,
        hasSecret: false,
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
          formSecret = parsed.secret
          existingSecret = ''
          this.setData({
            issuer: parsed.issuer,
            accountName: parsed.accountName,
            algorithm: parsed.algorithm,
            digits: parsed.digits,
            period: parsed.period,
            hasSecret: true,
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
    formSecret = String(event.detail.value || '').replace(/\s+/g, '').toUpperCase()
    this.setData({ hasSecret: !!formSecret })
    this.updatePreview()
  },

  startPreviewTicker() {
    this.stopPreviewTicker()
    this.updatePreview()
    previewTimer = setInterval(() => this.updatePreview(), 1000) as unknown as number
  },

  stopPreviewTicker() {
    if (previewTimer !== undefined) {
      clearInterval(previewTimer)
      previewTimer = undefined
    }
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
      const previewSecret = formSecret || existingSecret
      if (!previewSecret || !validateBase32Secret(previewSecret)) {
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
    const secret = formSecret.replace(/\s+/g, '').toUpperCase()

    if (!issuer || !accountName || (!this.data.isEdit && !secret)) {
      wx.showToast({ title: this.data.isEdit ? '请补全服务和账号' : '请补全服务、账号和密钥', icon: 'none' })
      return
    }
    if (secret && !validateBase32Secret(secret)) {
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
      secret: formSecret,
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
      secret: formSecret || existingSecret,
      algorithm: this.data.algorithm,
      digits: this.data.digits,
      period: this.data.period,
      sortOrder: 0,
    }
  },
})
