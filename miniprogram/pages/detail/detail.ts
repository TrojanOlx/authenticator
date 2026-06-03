import { TotpAccount } from '../../models/totp'
import { TotpService } from '../../services/totpService'
import { generateTotp } from '../../utils/totp'

interface DetailData {
  id: string
  issuer: string
  accountName: string
  algorithm: string
  digits: number
  period: number
  code: string
  groupedCode: string
  remaining: number
  dotDegrees: number
  expiring: boolean
  loading: boolean
}

let detailTimer: number | undefined
let currentAccount: TotpAccount | null = null

Page<DetailData, WechatMiniprogram.IAnyObject>({
  data: {
    id: '',
    issuer: '',
    accountName: '',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    code: '',
    groupedCode: '------',
    remaining: 0,
    dotDegrees: 0,
    expiring: false,
    loading: false,
  },

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ id: query.id || '' })
  },

  onShow() {
    void this.loadAccount()
    this.startTicker()
  },

  onHide() {
    this.stopTicker()
  },

  onUnload() {
    this.stopTicker()
    currentAccount = null
  },

  async loadAccount() {
    if (!this.data.id) {
      wx.showToast({ title: '缺少账号信息', icon: 'none' })
      return
    }

    this.setData({ loading: true })
    try {
      const list = await TotpService.list()
      const account = list.find(item => item.id === this.data.id)
      if (!account) {
        wx.showToast({ title: '账号不存在', icon: 'none' })
        setTimeout(() => wx.navigateBack(), 500)
        return
      }
      currentAccount = account
      this.setData({
        issuer: account.issuer,
        accountName: account.accountName,
        algorithm: account.algorithm,
        digits: account.digits,
        period: account.period,
      })
      this.refreshCode()
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '加载失败',
        icon: 'none',
      })
    } finally {
      this.setData({ loading: false })
    }
  },

  startTicker() {
    this.stopTicker()
    this.refreshCode()
    detailTimer = setInterval(() => this.refreshCode(), 1000) as unknown as number
  },

  stopTicker() {
    if (detailTimer !== undefined) {
      clearInterval(detailTimer)
      detailTimer = undefined
    }
  },

  refreshCode() {
    if (!currentAccount) return

    try {
      const code = generateTotp(currentAccount)
      this.setData({
        code: code.code,
        groupedCode: code.groupedCode,
        remaining: code.remaining,
        dotDegrees: getCountdownDegrees(currentAccount.period, code.remaining),
        expiring: code.remaining <= 5,
      })
    } catch (_error) {
      this.setData({
        code: '',
        groupedCode: '------',
        remaining: 0,
        dotDegrees: 0,
        expiring: true,
      })
    }
  },

  copyCode() {
    if (!this.data.code) {
      wx.showToast({ title: '验证码暂不可用', icon: 'none' })
      return
    }
    wx.setClipboardData({
      data: this.data.code,
      success: () => wx.showToast({ title: '已复制', icon: 'success' }),
    })
  },

  editAccount() {
    if (!this.data.id) return
    wx.navigateTo({ url: `/pages/add/add?id=${encodeURIComponent(this.data.id)}` })
  },

  confirmDelete() {
    if (!this.data.id) return

    wx.showModal({
      title: '删除动态口令',
      content: `确定删除 ${this.data.issuer || '该账号'} 的动态口令？`,
      confirmText: '删除',
      confirmColor: '#dc2626',
      success: result => {
        if (!result.confirm) return
        void this.deleteAccount()
      },
    })
  },

  async deleteAccount() {
    try {
      await TotpService.remove(this.data.id)
      wx.showToast({ title: '已删除', icon: 'success' })
      setTimeout(() => wx.navigateBack(), 500)
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '删除失败',
        icon: 'none',
      })
    }
  },
})

function getCountdownDegrees(period: number, remaining: number): number {
  return Math.round(((period - remaining) / period) * 360)
}
