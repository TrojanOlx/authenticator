import { TotpAccount, TotpDisplayAccount } from '../../models/totp'
import { TotpService } from '../../services/totpService'
import { generateTotp } from '../../utils/totp'

interface IndexData {
  displayAccounts: TotpDisplayAccount[]
  query: string
  loading: boolean
  lastSyncText: string
}

let timer: number | undefined
let accountStore: TotpAccount[] = []

Page<IndexData, WechatMiniprogram.IAnyObject>({
  data: {
    displayAccounts: [],
    query: '',
    loading: false,
    lastSyncText: '',
  },

  onShow() {
    void this.loadAccounts()
    this.startTicker()
  },

  onHide() {
    this.stopTicker()
  },

  onUnload() {
    this.stopTicker()
  },

  onPullDownRefresh() {
    this.loadAccounts().finally(() => wx.stopPullDownRefresh())
  },

  async loadAccounts() {
    this.setData({ loading: true })
    try {
      const accounts = await TotpService.list()
      accountStore = accounts
      this.setData({
        lastSyncText: `已同步 ${formatClock(new Date())}`,
      })
      this.refreshCodes()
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
    this.refreshCodes()
    timer = setInterval(() => this.refreshCodes(), 1000) as unknown as number
  },

  stopTicker() {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  },

  refreshCodes() {
    const query = this.data.query.trim().toLowerCase()
    const displayAccounts = accountStore
      .filter(account => {
        if (!query) return true
        return `${account.issuer} ${account.accountName}`.toLowerCase().includes(query)
      })
      .map(account => {
        try {
          const code = generateTotp(account)
          return {
            id: account.id,
            issuer: account.issuer,
            accountName: account.accountName,
            code: code.code,
            groupedCode: code.groupedCode,
            remaining: code.remaining,
            dotDegrees: getCountdownDegrees(account.period, code.remaining),
            expiring: code.remaining <= 5,
          }
        } catch (_error) {
          return {
            id: account.id,
            issuer: account.issuer,
            accountName: account.accountName,
            code: '------',
            groupedCode: '------',
            remaining: 0,
            dotDegrees: 0,
            expiring: true,
          }
        }
      })

    this.setData({ displayAccounts })
  },

  onSearchInput(event: WechatMiniprogram.Input) {
    this.setData({ query: String(event.detail.value || '') })
    this.refreshCodes()
  },

  goAdd() {
    wx.navigateTo({ url: '/pages/add/add' })
  },

  goSettings() {
    wx.switchTab({ url: '/pages/settings/settings' })
  },

  copyCode(event: WechatMiniprogram.TouchEvent) {
    const code = String(event.currentTarget.dataset.code || '')
    if (!code || code.includes('-')) {
      wx.showToast({ title: '验证码暂不可用', icon: 'none' })
      return
    }
    wx.setClipboardData({
      data: code,
      success: () => wx.showToast({ title: '已复制', icon: 'success' }),
    })
  },

  editAccount(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || '')
    wx.navigateTo({ url: `/pages/add/add?id=${encodeURIComponent(id)}` })
  },

  confirmDelete(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || '')
    const account = accountStore.find(item => item.id === id)
    if (!account) return

    wx.showModal({
      title: '删除验证码',
      content: `确定删除 ${account.issuer} 的验证码？`,
      confirmText: '删除',
      confirmColor: '#dc2626',
      success: result => {
        if (!result.confirm) return
        this.deleteAccount(id)
      },
    })
  },

  async deleteAccount(id: string) {
    try {
      await TotpService.remove(id)
      accountStore = accountStore.filter(item => item.id !== id)
      this.refreshCodes()
      wx.showToast({ title: '已删除', icon: 'success' })
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '删除失败',
        icon: 'none',
      })
    }
  },
})

function formatClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

function getCountdownDegrees(period: number, remaining: number): number {
  return Math.round(((period - remaining) / period) * 360)
}
