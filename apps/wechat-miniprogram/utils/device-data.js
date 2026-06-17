const mock = require('./mock.js')

const bluetoothConfig = {
  useRealBluetooth: true,
  discoveryDuration: 1800,
  serviceId: '000000FF-0000-1000-8000-00805F9B34FB',
  characteristicId: '0000FF01-0000-1000-8000-00805F9B34FB',
  controlCharacteristicId: '0000FF01-0000-1000-8000-00805F9B34FB',
  deviceInfoCharacteristicId: '0000FF01-0000-1000-8000-00805F9B34FB',
  stateWaitTimeout: 2500
}

const bleState = {
  connectedDeviceId: '',
  connectedDeviceName: '',
  serviceId: '',
  notifyCharacteristicId: '',
  controlCharacteristicId: '',
  listenerReady: false,
  protocolState: {},
  lastAck: null,
  lastError: null,
  lastMessage: null,
  stateWaiters: [],
  ackWaiters: []
}

const bluetoothMockDevices = [
  { id: 'ble-024', name: 'ESP_GPS_BLE-024', rssi: -42, distance: '约 1.8m', status: '可连接' },
  { id: 'ble-025', name: 'ESP_GPS_BLE-025', rssi: -56, distance: '约 3.4m', status: '可连接' },
  { id: 'ble-031', name: 'ESP_GPS_BLE-031', rssi: -71, distance: '约 6.2m', status: '信号弱' }
]

const networkMockDevices = [
  { id: 'net-5g-024', name: 'STC-5G-CONE-024', rssi: -61, distance: '公网在线', status: '待入网', imei: '861536040002401' },
  { id: 'net-5g-025', name: 'STC-5G-CONE-025', rssi: -68, distance: '公网在线', status: '待入网', imei: '861536040002402' },
  { id: 'net-nb-031', name: 'STC-NB-CONE-031', rssi: -76, distance: 'NB-IoT', status: '信号弱', imei: '861536040002403' }
]

function cloneList(list) {
  return list.map(item => ({ ...item }))
}

function resolveLater(data, delay) {
  return new Promise(resolve => {
    setTimeout(() => resolve(data), delay)
  })
}

function wxPromise(method, options) {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || typeof wx[method] !== 'function') {
      reject(new Error(method + ' is not available'))
      return
    }
    wx[method]({
      ...(options || {}),
      success: resolve,
      fail: reject
    })
  })
}

function wait(delay) {
  return new Promise(resolve => {
    setTimeout(resolve, delay)
  })
}

function normalizeUuid(uuid) {
  return String(uuid || '').toUpperCase()
}

function distanceFromRssi(rssi) {
  if (typeof rssi !== 'number') return '未知'
  if (rssi >= -50) return '约 1m'
  if (rssi >= -65) return '约 3m'
  return '约 6m+'
}

function isConeBleDevice(device) {
  const name = device && (device.name || device.localName || '')
  return name.indexOf('ESP_GPS_BLE') !== -1 ||
    name.indexOf('ESP_GPS') !== -1
}

function normalizeBluetoothDevice(device) {
  const name = device.name || device.localName || '未知蓝牙设备'
  const rssi = typeof device.RSSI === 'number' ? device.RSSI : device.rssi
  return {
    id: device.deviceId || device.id,
    deviceId: device.deviceId || device.id,
    name,
    rssi,
    distance: device.distance || distanceFromRssi(rssi),
    status: rssi < -70 ? '信号弱' : '可连接',
    raw: device
  }
}

function ab2str(buffer) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(buffer)
  }
  return decodeURIComponent(escape(String.fromCharCode.apply(null, new Uint8Array(buffer))))
}

function str2ab(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).buffer
  }
  const encoded = unescape(encodeURIComponent(str))
  const buffer = new ArrayBuffer(encoded.length)
  const dataView = new Uint8Array(buffer)
  for (let i = 0; i < encoded.length; i += 1) dataView[i] = encoded.charCodeAt(i)
  return buffer
}

function getGlobalData() {
  const app = typeof getApp === 'function' ? getApp() : null
  return app ? app.globalData : null
}

function ensureGlobalBleStore() {
  const globalData = getGlobalData()
  if (!globalData) return null
  if (!globalData.deviceGpsData) globalData.deviceGpsData = {}
  return globalData
}

function updateConnectionState(connected, deviceId) {
  const globalData = ensureGlobalBleStore()
  if (!globalData) return
  globalData.bleConnected = connected
  if (!connected && deviceId && globalData.deviceGpsData[deviceId]) {
    globalData.deviceGpsData[deviceId] = {
      ...globalData.deviceGpsData[deviceId],
      online: false,
      locating: false,
      updatedAt: Date.now()
    }
  }
}

function saveGpsData(deviceId, payload) {
  const globalData = ensureGlobalBleStore()
  if (!globalData || !deviceId) return
  const hasFix = payload.fix === 'A' && typeof payload.lat === 'number' && typeof payload.lon === 'number'
  globalData.deviceGpsData[deviceId] = {
    ...(globalData.deviceGpsData[deviceId] || {}),
    deviceId,
    name: bleState.connectedDeviceName,
    lat: payload.lat,
    lon: payload.lon,
    fix: payload.fix || 'V',
    bat: typeof payload.bat === 'number' ? payload.bat : undefined,
    online: true,
    locating: !hasFix,
    updatedAt: Date.now()
  }
}

function parseKeyValuePayload(parts) {
  const payload = {}
  ;(parts || []).forEach(item => {
    const index = item.indexOf('=')
    if (index <= 0) return
    payload[item.slice(0, index)] = item.slice(index + 1)
  })
  return payload
}

function normalizeCommandKey(command) {
  return String(command || '').trim().split(/[=:]/)[0]
}

function parseLegacyGpsPayload(value) {
  const match = String(value || '').match(/^LAT:([+-]?\d+(?:\.\d+)?),LON:([+-]?\d+(?:\.\d+)?)$/i)
  if (!match) return null
  const lat = Number(match[1])
  const lon = Number(match[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return { lat, lon, fix: 'A' }
}

function parseBleMessage(text) {
  const value = String(text || '').trim()
  if (!value) return { type: 'EMPTY', raw: value }
  if (value[0] === '{') {
    try {
      return { type: 'GPS_JSON', raw: value, payload: JSON.parse(value) }
    } catch (error) {
      return { type: 'INVALID_JSON', raw: value, error }
    }
  }

  const parts = value.split('|')
  if (parts[0] === 'ACK') {
    return {
      type: 'ACK',
      raw: value,
      command: parts[1] || '',
      status: parts[2] || ''
    }
  }
  if (parts[0] === 'STATE') {
    return {
      type: 'STATE',
      raw: value,
      state: parseKeyValuePayload(parts.slice(1))
    }
  }
  if (parts[0] === 'ERR') {
    return {
      type: 'ERR',
      raw: value,
      code: parts[1] || '',
      reason: parts[2] || ''
    }
  }
  const legacyGps = parseLegacyGpsPayload(value)
  if (legacyGps) {
    return { type: 'GPS_JSON', raw: value, payload: legacyGps }
  }
  return { type: 'UNKNOWN', raw: value }
}

function saveProtocolMessage(deviceId, message) {
  const globalData = ensureGlobalBleStore()
  if (!globalData) return
  bleState.lastMessage = message
  globalData.bleLastMessage = message
  if (message.type === 'ACK') {
    bleState.lastAck = message
    globalData.bleLastAck = message
    resolveAckWaiters(message)
  } else if (message.type === 'ERR') {
    bleState.lastError = message
    globalData.bleLastError = message
  } else if (message.type === 'STATE') {
    bleState.protocolState = {
      ...(bleState.protocolState || {}),
      ...(message.state || {})
    }
    globalData.bleProtocolState = { ...bleState.protocolState }
    if (deviceId) {
      globalData.deviceGpsData[deviceId] = {
        ...(globalData.deviceGpsData[deviceId] || {}),
        deviceId,
        name: bleState.connectedDeviceName,
        online: true,
        locating: false,
        protocolState: { ...bleState.protocolState },
        updatedAt: Date.now()
      }
    }
    resolveStateWaiters(message)
  }
}

function resolveStateWaiters(message) {
  const waiters = bleState.stateWaiters.splice(0)
  waiters.forEach(item => {
    clearTimeout(item.timer)
    item.resolve(message)
  })
}

function resolveAckWaiters(message) {
  const command = normalizeCommandKey(message && message.command)
  const matched = []
  bleState.ackWaiters = bleState.ackWaiters.filter(item => {
    if (item.command !== command) return true
    matched.push(item)
    return false
  })
  matched.forEach(item => {
    clearTimeout(item.timer)
    item.resolve(message)
  })
}

function waitForState(timeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      bleState.stateWaiters = bleState.stateWaiters.filter(item => item.resolve !== resolve)
      reject(new Error('BLE state response timeout'))
    }, timeout || bluetoothConfig.stateWaitTimeout)
    bleState.stateWaiters.push({ resolve, reject, timer })
  })
}

function waitForAck(command, timeout) {
  return new Promise((resolve, reject) => {
    const item = {
      command: normalizeCommandKey(command),
      resolve,
      timer: setTimeout(() => {
        bleState.ackWaiters = bleState.ackWaiters.filter(waiter => waiter.resolve !== resolve)
        reject(new Error('BLE ACK timeout: ' + command))
      }, timeout || bluetoothConfig.stateWaitTimeout)
    }
    bleState.ackWaiters.push(item)
  })
}

function requestStateWithRetry(deviceId, maxAttempts = 2) {
  const run = attempt => {
    const statePromise = waitForState(bluetoothConfig.stateWaitTimeout)
    return wait(350)
      .then(() => writeControlCommand('GET_STATE', deviceId))
      .then(() => statePromise)
      .catch(error => {
        if (attempt + 1 >= maxAttempts) throw error
        console.warn('[BLE] GET_STATE retry', attempt + 1, error && error.message)
        return wait(400).then(() => run(attempt + 1))
      })
  }
  return run(0)
}

function buildControlCommand(uiState) {
  const state = uiState || {}
  if (state.command) return String(state.command)
  const commands = []
  if (state.chassisStop) {
    commands.push('CHASSIS_STOP')
  }
  if (state.chassisMotion) {
    const directionMap = {
      forward: 'FORWARD',
      backward: 'BACKWARD',
      left: 'LEFT',
      right: 'RIGHT',
      turnLeft: 'TURN_LEFT',
      turnRight: 'TURN_RIGHT'
    }
    const speedMap = {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH'
    }
    const direction = directionMap[state.chassisMotion]
    if (direction) {
      const speed = speedMap[state.chassisSpeed] || speedMap.low
      commands.push('CHASSIS_MOVE=' + direction + ',' + speed)
    }
  }
  if (Object.prototype.hasOwnProperty.call(state, 'ledOn')) {
    commands.push(state.ledOn ? 'RELAY_ON' : 'RELAY_OFF')
  }
  if (Object.prototype.hasOwnProperty.call(state, 'soundOn')) {
    if (state.soundOn) {
      commands.push('VOICE_PLAY')
      commands.push('VOICE_REPEAT_ON')
    } else {
      commands.push('VOICE_REPEAT_OFF')
    }
  }
  if (state.voiceInterval) {
    commands.push('VOICE_INTERVAL=' + Number(state.voiceInterval))
  } else if (state.flashRate) {
    const intervalMap = { slow: 8000, medium: 5000, fast: 3000 }
    commands.push('VOICE_INTERVAL=' + (intervalMap[state.flashRate] || intervalMap.medium))
  }
  return commands.length ? commands : ['GET_STATE']
}

function stateToUi(state) {
  const value = state || bleState.protocolState || {}
  return {
    ledOn: value.RELAY ? value.RELAY === 'ON' : undefined,
    soundOn: value.VOICE_REPEAT ? value.VOICE_REPEAT === 'ON' : undefined,
    voiceInterval: value.VOICE_INTERVAL ? Number(value.VOICE_INTERVAL) : undefined,
    chassisMotion: value.CHASSIS,
    chassisSpeed: value.CHASSIS_SPEED
  }
}

function setupBleListeners() {
  if (bleState.listenerReady || typeof wx === 'undefined') return
  if (typeof wx.onBLECharacteristicValueChange === 'function') {
    wx.onBLECharacteristicValueChange(res => {
      if (!res || normalizeUuid(res.characteristicId) !== normalizeUuid(bleState.notifyCharacteristicId)) return
      try {
        const text = ab2str(res.value)
        console.log('[BLE RX]', text)
        const message = parseBleMessage(text)
        if (message.type === 'GPS_JSON') {
          saveGpsData(res.deviceId || bleState.connectedDeviceId, message.payload)
          return
        }
        saveProtocolMessage(res.deviceId || bleState.connectedDeviceId, message)
      } catch (error) {
        console.warn('parse ble message failed', error)
      }
    })
  }
  if (typeof wx.onBLEConnectionStateChange === 'function') {
    wx.onBLEConnectionStateChange(res => {
      if (!res || res.deviceId !== bleState.connectedDeviceId) return
      updateConnectionState(!!res.connected, res.deviceId)
      if (!res.connected) {
        bleState.connectedDeviceId = ''
      }
    })
  }
  bleState.listenerReady = true
}

function configureDeviceData(options) {
  Object.assign(bluetoothConfig, options || {})
}

function getBluetoothConfig() {
  return { ...bluetoothConfig }
}

function getBoundBleDevice() {
  const globalData = getGlobalData()
  const realtimeMap = globalData && globalData.deviceGpsData ? globalData.deviceGpsData : {}
  const lastBoundDevice = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function'
    ? (wx.getStorageSync('lastBoundDevice') || {})
    : {}
  const deviceId = bleState.connectedDeviceId || lastBoundDevice.deviceId || Object.keys(realtimeMap)[0] || ''
  const realtime = deviceId ? (realtimeMap[deviceId] || {}) : {}
  const name = realtime.name || bleState.connectedDeviceName || lastBoundDevice.name || ''
  if (!deviceId && !name) return null

  const suffix = String(name || '').match(/(\d{1,2})$/)
  const fallback = mock.cones[0]
  const mappedId = suffix ? ('C' + suffix[1].padStart(2, '0').slice(-2)) : fallback.id
  const base = mock.cones.find(item => item.id === mappedId) || fallback

  return {
    ...base,
    id: base.id,
    deviceId: deviceId || base.id,
    name,
    displayName: name || base.id,
    online: typeof realtime.online === 'boolean' ? realtime.online : !!(globalData && globalData.bleConnected),
    battery: typeof realtime.bat === 'number' ? realtime.bat : base.battery,
    signal: deviceId ? 5 : base.signal,
    status: typeof realtime.online === 'boolean' && !realtime.online ? 'offline' : 'normal'
  }
}

function getDevices() {
  const boundDevice = getBoundBleDevice()
  if (!boundDevice) return cloneList(mock.cones).map(item => ({ ...item, displayName: item.id }))
  return cloneList(mock.cones).map(item => item.id === boundDevice.id
    ? boundDevice
    : { ...item, displayName: item.id })
}

function scanBluetoothDevices() {
  if (bluetoothConfig.useRealBluetooth) {
    return scanRealBluetoothDevices()
  }
  return resolveLater(cloneList(bluetoothMockDevices), 700)
}

function bindBluetoothDevice(device) {
  if (bluetoothConfig.useRealBluetooth) {
    return connectRealBluetoothDevice(device)
  }
  return resolveLater({
    success: true,
    deviceId: device && device.id,
    message: '蓝牙设备已绑定'
  }, 260)
}

function scanNetworkDevices() {
  return resolveLater(cloneList(networkMockDevices), 760)
}

function bindNetworkDevice(device) {
  return resolveLater({
    success: true,
    deviceId: device && device.id,
    imei: device && device.imei,
    message: '5G/NB 设备已绑定'
  }, 320)
}

function scanRealBluetoothDevices() {
  return wxPromise('openBluetoothAdapter')
    .then(() => wxPromise('startBluetoothDevicesDiscovery', {
      allowDuplicatesKey: false,
      services: bluetoothConfig.serviceId ? [bluetoothConfig.serviceId] : []
    }))
    .then(() => wait(bluetoothConfig.discoveryDuration))
    .then(() => wxPromise('getBluetoothDevices'))
    .then(result => {
      wxPromise('stopBluetoothDevicesDiscovery').catch(() => {})
      return (result.devices || [])
        .filter(item => (item.name || item.localName) && isConeBleDevice(item))
        .map(item => normalizeBluetoothDevice(item))
    })
    .catch(error => {
      wxPromise('stopBluetoothDevicesDiscovery').catch(() => {})
      throw error
    })
}

function findService(services) {
  const targetId = normalizeUuid(bluetoothConfig.serviceId)
  return (services || []).find(item => normalizeUuid(item.uuid) === targetId)
}

function findCharacteristic(characteristics, uuid, propName) {
  const targetId = normalizeUuid(uuid)
  return (characteristics || []).find(item => normalizeUuid(item.uuid) === targetId)
    || (characteristics || []).find(item => item.properties && item.properties[propName])
}

function connectRealBluetoothDevice(device) {
  const target = normalizeBluetoothDevice(device || {})
  if (!target.deviceId) {
    return Promise.reject(new Error('missing bluetooth deviceId'))
  }

  setupBleListeners()
  return wxPromise('openBluetoothAdapter')
    .then(() => wxPromise('createBLEConnection', { deviceId: target.deviceId }))
    .then(() => wxPromise('getBLEDeviceServices', { deviceId: target.deviceId }))
    .then(serviceResult => {
      const service = findService(serviceResult.services)
      if (!service) throw new Error('target BLE service not found')
      bleState.serviceId = service.uuid
      return wxPromise('getBLEDeviceCharacteristics', {
        deviceId: target.deviceId,
        serviceId: service.uuid
      })
    })
    .then(charResult => {
      const protocolChar = findCharacteristic(charResult.characteristics, bluetoothConfig.characteristicId, 'notify')
        || findCharacteristic(charResult.characteristics, bluetoothConfig.characteristicId, 'write')
      if (!protocolChar) throw new Error('protocol characteristic not found')
      bleState.connectedDeviceId = target.deviceId
      bleState.connectedDeviceName = target.name
      bleState.notifyCharacteristicId = protocolChar.uuid
      bleState.controlCharacteristicId = protocolChar.uuid
      return wxPromise('notifyBLECharacteristicValueChange', {
        deviceId: target.deviceId,
        serviceId: bleState.serviceId,
        characteristicId: protocolChar.uuid,
        state: true
      })
    })
    .then(() => requestStateWithRetry(target.deviceId))
    .then(() => {
      const globalData = ensureGlobalBleStore()
      const bindResult = {
        success: true,
        deviceId: target.deviceId,
        serviceId: bleState.serviceId,
        characteristicId: bleState.notifyCharacteristicId,
        controlCharacteristicId: bleState.controlCharacteristicId,
        protocolState: { ...bleState.protocolState },
        boundAt: Date.now(),
        message: '蓝牙设备已连接'
      }
      if (globalData) {
        globalData.deviceGpsData[target.deviceId] = {
          ...(globalData.deviceGpsData[target.deviceId] || {}),
          deviceId: target.deviceId,
          name: target.name,
          online: true,
          locating: false,
          protocolState: { ...bleState.protocolState },
          updatedAt: Date.now()
        }
      }
      wx.setStorageSync('lastBoundDevice', bindResult)
      updateConnectionState(true, target.deviceId)
      return bindResult
    })
}

function writeBleCommand(command, deviceId) {
  if (!bluetoothConfig.useRealBluetooth) {
    return resolveLater({ success: true, mock: true, payload: command }, 120)
  }
  const targetDeviceId = deviceId || bleState.connectedDeviceId
  if (!targetDeviceId || !bleState.serviceId || !bleState.controlCharacteristicId) {
    return Promise.reject(new Error('BLE device is not connected'))
  }
  const payload = typeof command === 'string' ? command : String(command)
  console.log('[BLE TX]', payload)
  return wxPromise('writeBLECharacteristicValue', {
    deviceId: targetDeviceId,
    serviceId: bleState.serviceId,
    characteristicId: bleState.controlCharacteristicId,
    value: str2ab(payload)
  }).then(() => ({ success: true, deviceId: targetDeviceId, payload }))
}

function writeControlCommand(command, deviceId) {
  const commands = Array.isArray(command) ? command : buildControlCommand(command)
  const queue = Array.isArray(commands) ? commands : [commands]
  return queue.reduce((promise, item) => {
    return promise.then(results => {
      const replyPromise = normalizeCommandKey(item) === 'GET_STATE' ? waitForState(bluetoothConfig.stateWaitTimeout) : waitForAck(item, bluetoothConfig.stateWaitTimeout)
      return writeBleCommand(item, deviceId)
        .then(result => replyPromise.then(reply => results.concat({ ...result, reply })))
    })
  }, Promise.resolve([])).then(results => ({
    success: true,
    deviceId: deviceId || bleState.connectedDeviceId,
    results,
    payload: results.map(item => item.payload).join(',')
  }))
}

function syncBleState() {
  if (!bluetoothConfig.useRealBluetooth) {
    return resolveLater({ success: true, mock: true, state: {} }, 120)
  }
  const statePromise = waitForState(bluetoothConfig.stateWaitTimeout)
  return writeBleCommand('GET_STATE')
    .then(() => statePromise)
    .then(message => ({ success: true, state: message.state, uiState: stateToUi(message.state) }))
}

function runNearbyDiagnosis() {
  return resolveLater({
    nearbyCount: bluetoothMockDevices.length,
    bluetooth: '已开启',
    network: '在线',
    location: '定位正常',
    cloud: '已同步',
    healthText: '链路正常',
    checkedAt: '刚刚'
  }, 520)
}

module.exports = {
  configureDeviceData,
  getBluetoothConfig,
  getDevices,
  scanBluetoothDevices,
  bindBluetoothDevice,
  scanNetworkDevices,
  bindNetworkDevice,
  scanRealBluetoothDevices,
  connectRealBluetoothDevice,
  parseBleMessage,
  buildControlCommand,
  stateToUi,
  writeBleCommand,
  writeControlCommand,
  syncBleState,
  runNearbyDiagnosis,
  ab2str
}
