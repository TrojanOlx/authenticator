import { clearLogin, ensureLogin, getStoredToken } from '../../services/authService'

interface SettingsData {
  loggedIn: boolean
}

Page<SettingsData, WechatMiniprogram.IAnyObject>({
  data: {
    loggedIn: false,
  },

  onShow() {
    this.setData({ loggedIn: !!getStoredToken() })
  },

  async relogin() {
    try {
      clearLogin()
      await ensureLogin()
      this.setData({ loggedIn: true })
      wx.showToast({ title: '已重新登录', icon: 'success' })
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : '登录失败',
        icon: 'none',
      })
    }
  },

  clearSession() {
    wx.showModal({
      title: '清除本地登录态',
      content: '不会删除云端验证码数据，下次访问会重新使用微信登录。',
      confirmText: '清除',
      confirmColor: '#dc2626',
      success: result => {
        if (!result.confirm) return
        clearLogin()
        this.setData({ loggedIn: false })
        wx.showToast({ title: '已清除', icon: 'success' })
      },
    })
  },
})
