App<IAppOption>({
  globalData: {},
  onLaunch() {
    checkForAppUpdate()
  },
})

function checkForAppUpdate() {
  if (!wx.canIUse || !wx.canIUse('getUpdateManager')) {
    return
  }

  const updateManager = wx.getUpdateManager()
  updateManager.onUpdateReady(() => {
    wx.showModal({
      title: '发现新版本',
      content: '新版本已准备好，是否重启更新？',
      confirmText: '重启更新',
      cancelText: '稍后',
      success: res => {
        if (res.confirm) {
          updateManager.applyUpdate()
        }
      },
    })
  })
}
