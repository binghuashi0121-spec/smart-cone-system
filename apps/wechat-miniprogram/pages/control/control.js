const mock = require('../../utils/mock.js')
const deviceData = require('../../utils/device-data.js')

const navItems = mock.navItems.map(item => ({
  ...item,
  iconPath: `/assets/icons/pages/control/nav-${item.page === 'index' ? 'home' : item.page === 'control' ? 'control' : 'device'}.svg`
}))

const modeLabels = {
  normal: '常规施工',
  night: '夜间增强',
  fog: '雨雾警示',
  emergency: '事故应急',
  silent: '静音警示'
}

const modeToneClasses = {
  normal: 'neutral',
  night: 'night',
  fog: 'fog',
  emergency: 'danger',
  silent: 'neutral'
}

const chassisMotionLabels = {
  stop: '待机',
  stopping: '停止中',
  emergency: '急停',
  forward: '前进',
  backward: '后退',
  left: '左移',
  right: '右移',
  turnLeft: '左转',
  turnRight: '右转'
}

const chassisMotionCommandMap = {
  forward: 'FORWARD',
  backward: 'BACKWARD',
  left: 'LEFT',
  right: 'RIGHT',
  turnLeft: 'TURN_LEFT',
  turnRight: 'TURN_RIGHT'
}

const chassisSpeedCommandMap = {
  low: 'LOW',
  medium: 'MEDIUM',
  high: 'HIGH'
}

const chassisSpeedLabels = {
  low: '低速',
  medium: '中速',
  high: '高速'
}

function modeMeta(key) {
  return {
    key,
    label: modeLabels[key] || modeLabels.night,
    toneClass: modeToneClasses[key] || modeToneClasses.night
  }
}

function deviceTone(item) {
  if (!item.online) return 'offline'
  if (item.status === 'tilted') return 'tilted'
  if (item.id === 'C07' || item.status === 'alert') return 'shifted'
  if (item.status === 'lowBattery' && item.battery > 0 && item.battery < 20) return 'low'
  return 'normal'
}

function deviceStatusMeta(item) {
  const tone = deviceTone(item)
  const map = {
    normal: { statusLabel: '正常', healthLabel: '正常', healthClass: 'normal' },
    low: { statusLabel: '低电量', healthLabel: '异常', healthClass: 'abnormal' },
    shifted: { statusLabel: '位置偏移', healthLabel: '异常', healthClass: 'abnormal' },
    tilted: { statusLabel: '倾倒异常', healthLabel: '异常', healthClass: 'abnormal' },
    offline: { statusLabel: '离线', healthLabel: '异常', healthClass: 'abnormal' }
  }
  return {
    tone,
    ...(map[tone] || map.normal)
  }
}

function controlDevice(item) {
  const meta = deviceStatusMeta(item)
  return {
    ...item,
    ...meta,
    iconPath: '/assets/icons/pages/control/single-device.svg',
    onlineLabel: item.online ? '在线' : '离线',
    batteryLabel: item.battery + '%',
    signalLabel: item.signal + '格',
    groupArea: item.group + ' · ' + item.area
  }
}

const controlDevices = mock.cones.map(item => controlDevice(item))

const deviceFilters = [
  { key: 'all', label: '全部' },
  { key: 'normal', label: '正常' },
  { key: 'abnormal', label: '异常' },
  { key: 'low', label: '低电量' },
  { key: 'shifted', label: '位置偏移' },
  { key: 'tilted', label: '倾倒' },
  { key: 'offline', label: '离线' }
]

function filterControlDevices(filterKey) {
  if (filterKey === 'normal') return controlDevices.filter(item => item.tone === 'normal')
  if (filterKey === 'abnormal') return controlDevices.filter(item => item.tone !== 'normal' && item.tone !== 'offline')
  if (filterKey === 'low') return controlDevices.filter(item => item.tone === 'low')
  if (filterKey === 'shifted') return controlDevices.filter(item => item.tone === 'shifted')
  if (filterKey === 'tilted') return controlDevices.filter(item => item.tone === 'tilted')
  if (filterKey === 'offline') return controlDevices.filter(item => item.tone === 'offline')
  return controlDevices
}

function deviceStats() {
  const normal = controlDevices.filter(item => item.tone === 'normal').length
  const offline = controlDevices.filter(item => item.tone === 'offline').length
  return {
    total: controlDevices.length,
    normal,
    abnormal: controlDevices.length - normal - offline,
    offline
  }
}

function findDevice(id) {
  return controlDevices.find(item => item.id === id) || controlDevices.find(item => item.id === 'C07') || controlDevices[0]
}

function deviceMeta(id) {
  const device = findDevice(id)
  if (!device) {
    return {
      selectedDevice: null,
      selectedDeviceId: '',
      selectedDeviceStatus: '未选择设备',
      selectedDeviceBattery: '--'
    }
  }
  return {
    selectedDevice: device,
    selectedDeviceId: device.id,
    selectedDeviceStatus: device.online ? '在线 · ' + device.statusLabel : '离线 · ' + device.statusLabel,
    selectedDeviceBattery: device.batteryLabel
  }
}

function initialWarningMode() {
  const appMode = getApp().globalData.warningMode
  const storageMode = wx.getStorageSync('warningMode')
  return modeLabels[appMode] ? appMode : modeLabels[storageMode] ? storageMode : 'night'
}

function bleWriteDeviceId(id) {
  return /^C\d{2}$/.test(id || '') ? '' : id
}

function canWriteBle() {
  return deviceData.getBluetoothConfig().useRealBluetooth && getApp().globalData.bleConnected
}

function applyBleUiState(page, uiState) {
  const next = {}
  if (typeof uiState.ledOn === 'boolean') next.ledOn = uiState.ledOn
  if (typeof uiState.soundOn === 'boolean') next.soundOn = uiState.soundOn
  if (uiState.chassisSpeed) next.chassisSpeed = String(uiState.chassisSpeed).toLowerCase()
  if (uiState.chassisMotion) {
    const commandToMotion = {
      FORWARD: 'forward',
      BACKWARD: 'backward',
      LEFT: 'left',
      RIGHT: 'right',
      TURN_LEFT: 'turnLeft',
      TURN_RIGHT: 'turnRight',
      STOP: 'stop'
    }
    const motion = commandToMotion[String(uiState.chassisMotion).toUpperCase()] || 'stop'
    next.chassisMotion = motion
    next.chassisMotionLabel = chassisMotionLabels[motion] || chassisMotionLabels.stop
  }
  if (uiState.voiceInterval) {
    if (uiState.voiceInterval <= 3000) next.flashRate = 'fast'
    else if (uiState.voiceInterval >= 8000) next.flashRate = 'slow'
    else next.flashRate = 'medium'
  }
  if (Object.keys(next).length) page.setData(next)
}

function buildCurrentBleCommand(data) {
  return deviceData.buildControlCommand({
    ledOn: data.ledOn,
    soundOn: data.soundOn,
    flashRate: data.flashRate
  })
}

Page({
  data: {
    currentPage: 'control',
    navItems,
    task: mock.task,
    selectedScope: 'all',
    selectedMode: initialWarningMode(),
    selectedModeMeta: modeMeta(initialWarningMode()),
    showDevicePicker: false,
    showDeviceFilterPanel: false,
    deviceFilter: 'all',
    deviceFilters,
    controlDevices,
    filteredControlDevices: filterControlDevices('all'),
    deviceStats: deviceStats(),
    ledOn: true,
    brightness: 80,
    flashRate: 'medium',
    strobeOn: true,
    soundOn: true,
    volume: 70,
    chassisSpeed: 'low',
    chassisMotion: 'stop',
    chassisMotionLabel: chassisMotionLabels.stop,
    chassisBusy: false,
    chassisEmergencyLocked: false,
    lastChassisCommand: '',
    soundTypes: ['警笛声', '蜂鸣声', '语音提示', '短促警报'],
    soundIndex: 0,
    noiseReduce: true,
    feedback: '已向18台设备发送指令',
    feedbackSub: '17台执行成功，1台离线',
    ...deviceMeta('C07'),
    scopes: [
      { key: 'all', iconPath: '/assets/icons/pages/control/all-cones.svg', title: '全部路锥', sub: '' },
      { key: 'single', iconPath: '/assets/icons/pages/control/single-device.svg', title: '单设备', sub: '' }
    ],
    modes: [
      { key: 'normal', iconPath: '/assets/icons/pages/control/normal-work.svg', title: '常规施工', sub: '白天施工常规警示' },
      { key: 'night', iconPath: '/assets/icons/pages/control/night-mode.svg', title: '夜间增强', sub: '夜间可视增强模式' },
      { key: 'fog', iconPath: '/assets/icons/pages/control/rain-fog.svg', title: '雨雾警示', sub: '雨雾天气高亮警示' },
      { key: 'emergency', iconPath: '/assets/icons/pages/control/accident-emergency.svg', title: '事故应急', sub: '紧急事故高强度警示', danger: true },
      { key: 'silent', iconPath: '/assets/icons/pages/control/silent-mode.svg', title: '静音警示', sub: '仅灯光警示，静音模式' }
    ]
  },

  onLoad(options) {
    const device = options.device || getApp().globalData.selectedDeviceId
    if (device) {
      this.setData({
        ...deviceMeta(device),
        selectedDeviceId: device,
        selectedScope: 'single',
        feedback: '已进入' + device + '单设备控制',
        feedbackSub: '当前仅调整该设备参数'
      })
    }
    if (canWriteBle()) {
      deviceData.syncBleState().then(result => {
        applyBleUiState(this, result.uiState || {})
        this.setData({
          feedback: '已同步 ESP 当前状态',
          feedbackSub: '页面参数以 BLE STATE 回包为准'
        })
      }).catch(() => {
        this.setData({
          feedback: 'BLE 状态同步失败',
          feedbackSub: '请确认设备仍在连接范围内'
        })
      })
    }
  },

  switchTab(e) {
    const url = e.currentTarget.dataset.url
    if (url && url !== '/pages/control/control') {
      wx.redirectTo({ url })
    }
  },

  selectScope(e) {
    const key = e.currentTarget.dataset.key
    this.setData({
      selectedScope: key,
      showDevicePicker: key === 'single',
      showDeviceFilterPanel: false,
      deviceFilter: 'all',
      filteredControlDevices: filterControlDevices('all'),
      feedback: key === 'single' ? '已进入' + this.data.selectedDeviceId + '单设备控制' : '已向18台设备发送指令',
      feedbackSub: key === 'single' ? '当前仅调整该设备参数' : '17台执行成功，1台离线'
    })
  },

  openDevicePicker() {
    this.setData({
      showDevicePicker: true,
      showDeviceFilterPanel: false,
      deviceFilter: 'all',
      filteredControlDevices: filterControlDevices('all')
    })
  },

  closeDevicePicker() {
    this.setData({
      showDevicePicker: false,
      showDeviceFilterPanel: false
    })
  },

  onDevicePickerTouchStart(e) {
    const touch = e.touches && e.touches[0]
    if (!touch) return
    this.devicePickerTouch = {
      startX: touch.clientX,
      startY: touch.clientY,
      currentX: touch.clientX,
      currentY: touch.clientY
    }
  },

  onDevicePickerTouchMove(e) {
    const touch = e.touches && e.touches[0]
    if (!touch || !this.devicePickerTouch) return
    this.devicePickerTouch.currentX = touch.clientX
    this.devicePickerTouch.currentY = touch.clientY
  },

  onDevicePickerTouchEnd() {
    const touch = this.devicePickerTouch
    this.devicePickerTouch = null
    if (!touch) return
    const deltaX = touch.currentX - touch.startX
    const deltaY = Math.abs(touch.currentY - touch.startY)
    if (touch.startX <= 120 && deltaX > 90 && deltaX > deltaY * 1.4) {
      this.closeDevicePicker()
    }
  },

  toggleDeviceFilterPanel() {
    this.setData({
      showDeviceFilterPanel: !this.data.showDeviceFilterPanel
    })
  },

  selectDeviceFilter(e) {
    const key = e.currentTarget.dataset.key || 'all'
    this.setData({
      deviceFilter: key,
      filteredControlDevices: filterControlDevices(key)
    })
  },

  selectDevice(e) {
    const id = e.currentTarget.dataset.id
    const meta = deviceMeta(id)
    getApp().globalData.selectedDeviceId = meta.selectedDeviceId
    this.setData({
      ...meta,
      selectedScope: 'single',
      showDevicePicker: false,
      showDeviceFilterPanel: false,
      feedback: '已选择' + meta.selectedDeviceId + '单设备控制',
      feedbackSub: meta.selectedDevice && !meta.selectedDevice.online ? '设备离线，参数将暂存并在恢复连接后同步' : '当前仅调整该设备参数'
    })
  },

  selectMode(e) {
    const key = e.currentTarget.dataset.key
    const mode = this.data.modes.find(item => item.key === key)
    this.setData({
      selectedMode: key,
      selectedModeMeta: modeMeta(key)
    })
    wx.showToast({ title: '已切换至' + mode.title, icon: 'none' })
  },

  syncCurrentBleCommand(triggerText) {
    const selectedMode = this.data.selectedMode
    const command = buildCurrentBleCommand(this.data)
    if (canWriteBle()) {
      return deviceData.writeControlCommand(command, bleWriteDeviceId(this.data.selectedDeviceId)).then(() => {
        getApp().globalData.warningMode = selectedMode
        wx.setStorageSync('warningMode', selectedMode)
        this.setData({
          feedback: triggerText || (this.data.selectedScope === 'single' ? '已自动同步单设备指令' : '已自动同步控制指令'),
          feedbackSub: command.join(' / ')
        })
      }).catch(() => {
        this.setData({
          feedback: 'BLE 指令自动下发失败',
          feedbackSub: '请确认设备仍在连接范围内后重试'
        })
        wx.showToast({ title: 'BLE 自动下发失败', icon: 'none' })
      })
    }
    this.setData({
      feedback: '当前未连接 BLE，设置仅保留在页面',
      feedbackSub: command.join(' / ')
    })
    return Promise.resolve()
  },

  onLedChange(e) {
    const ledOn = e.detail.value
    this.setData({ ledOn }, () => {
      this.syncCurrentBleCommand(ledOn ? '已自动开启灯光' : '已自动关闭灯光')
    })
  },

  onBrightness(e) {
    this.setData({ brightness: e.detail.value })
  },

  selectFlash(e) {
    const flashRate = e.currentTarget.dataset.rate
    if (flashRate === this.data.flashRate) return
    this.setData({ flashRate }, () => {
      this.syncCurrentBleCommand('已自动同步闪烁频率')
    })
  },

  onStrobeChange(e) {
    this.setData({ strobeOn: e.detail.value })
  },

  onSoundChange(e) {
    const soundOn = e.detail.value
    this.setData({ soundOn }, () => {
      this.syncCurrentBleCommand(soundOn ? '已自动开启声音播报' : '已自动关闭声音播报')
    })
  },

  onVolume(e) {
    this.setData({ volume: e.detail.value })
  },

  onSoundType(e) {
    this.setData({ soundIndex: Number(e.detail.value) })
  },

  onNoiseChange(e) {
    this.setData({ noiseReduce: e.detail.value })
  },

  selectChassisSpeed(e) {
    const speed = e.currentTarget.dataset.speed
    if (!chassisSpeedCommandMap[speed] || speed === this.data.chassisSpeed) return
    this.setData({
      chassisSpeed: speed,
      feedback: '底盘速度已切换为' + chassisSpeedLabels[speed],
      feedbackSub: this.data.chassisMotion === 'stop' ? '当前底盘待机' : '松手后下次移动生效'
    })
  },

  startChassisMove(e) {
    const motion = e.currentTarget.dataset.motion
    const direction = chassisMotionCommandMap[motion]
    if (!direction) return
    if (this.data.chassisEmergencyLocked) return
    if (this.data.selectedDevice && !this.data.selectedDevice.online) return
    if (this.data.chassisMotion === motion && this.data.lastChassisCommand === motion) return
    if (this.data.lastChassisCommand && this.data.lastChassisCommand !== motion) return

    const speed = chassisSpeedCommandMap[this.data.chassisSpeed] || chassisSpeedCommandMap.low
    const command = deviceData.buildControlCommand({
      chassisMotion: motion,
      chassisSpeed: this.data.chassisSpeed
    })
    const commandText = Array.isArray(command) ? command.join(' / ') : command
    const deviceOnline = this.data.selectedDevice && this.data.selectedDevice.online

    this.setData({
      chassisBusy: true,
      chassisMotion: motion,
      chassisMotionLabel: chassisMotionLabels[motion] || chassisMotionLabels.stop,
      chassisEmergencyLocked: false,
      lastChassisCommand: motion
    })

    if (!deviceOnline || !canWriteBle()) {
      this.setData({
        chassisBusy: false,
        feedback: '当前未连接 BLE，底盘命令未实际下发',
        feedbackSub: commandText
      })
      return
    }

    deviceData.writeControlCommand(command, bleWriteDeviceId(this.data.selectedDeviceId)).then(() => {
      if (this.data.chassisMotion !== motion || this.data.lastChassisCommand !== motion) return
      this.setData({
        chassisBusy: false,
        feedback: '已下发底盘' + (chassisMotionLabels[motion] || '') + '命令',
        feedbackSub: '方向 ' + direction + ' / 速度 ' + speed
      })
    }).catch(() => {
      if (this.data.chassisMotion !== motion || this.data.lastChassisCommand !== motion) return
      this.setData({
        chassisBusy: false,
        feedback: 'BLE 底盘命令下发失败',
        feedbackSub: '请确认设备仍在连接范围内，必要时点击急停'
      })
      wx.showToast({ title: '底盘命令下发失败', icon: 'none' })
    })
  },

  stopChassisMove() {
    if (this.data.chassisEmergencyLocked) return
    if (this.data.chassisMotion === 'stop' && !this.data.lastChassisCommand) return
    this.sendChassisStop({ normalRelease: true })
  },

  sendChassisStop(options) {
    if (this.data.chassisEmergencyLocked) {
      this.setData({
        chassisBusy: false,
        chassisEmergencyLocked: false,
        chassisMotion: 'stop',
        chassisMotionLabel: chassisMotionLabels.stop,
        lastChassisCommand: '',
        feedback: '已解除底盘急停锁定',
        feedbackSub: '底盘保持待机，按住方向键可重新移动'
      })
      return
    }

    const command = deviceData.buildControlCommand({ chassisStop: true })
    const commandText = Array.isArray(command) ? command.join(' / ') : command
    const deviceOnline = this.data.selectedDevice && this.data.selectedDevice.online
    const emergencyLock = !(options && options.normalRelease)

    this.setData({
      chassisBusy: true,
      chassisEmergencyLocked: emergencyLock,
      chassisMotion: emergencyLock ? 'emergency' : 'stopping',
      chassisMotionLabel: emergencyLock ? chassisMotionLabels.emergency : chassisMotionLabels.stopping,
      lastChassisCommand: ''
    })

    const finishLocalStop = feedback => {
      this.setData({
        chassisBusy: false,
        chassisEmergencyLocked: emergencyLock,
        chassisMotion: emergencyLock ? 'emergency' : 'stop',
        chassisMotionLabel: emergencyLock ? chassisMotionLabels.emergency : chassisMotionLabels.stop,
        lastChassisCommand: '',
        feedback,
        feedbackSub: commandText
      })
    }

    if (!deviceOnline || !canWriteBle()) {
      finishLocalStop(emergencyLock ? '当前未连接 BLE，急停命令未实际下发' : '当前未连接 BLE，底盘停止命令未实际下发')
      return
    }

    deviceData.writeControlCommand(command, bleWriteDeviceId(this.data.selectedDeviceId)).then(() => {
      finishLocalStop(emergencyLock ? '已下发底盘急停命令' : '已下发底盘停止命令')
    }).catch(() => {
      this.setData({
        chassisBusy: false,
        chassisEmergencyLocked: emergencyLock,
        chassisMotion: emergencyLock ? 'emergency' : 'stop',
        chassisMotionLabel: emergencyLock ? chassisMotionLabels.emergency : chassisMotionLabels.stop,
        lastChassisCommand: '',
        feedback: emergencyLock ? 'BLE 底盘急停下发失败' : 'BLE 底盘停止下发失败',
        feedbackSub: '请确认设备连接状态'
      })
      wx.showToast({ title: emergencyLock ? '底盘急停下发失败' : '底盘停止下发失败', icon: 'none' })
    })
  },

  sendCommand() {
    return this.syncCurrentBleCommand(this.data.selectedScope === 'single' ? '已手动同步单设备指令' : '已手动同步控制指令')
  },

  viewFeedback() {
    wx.showToast({ title: '正在查看执行明细', icon: 'none' })
  }
})
