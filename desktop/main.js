// 홍반 모아보기: 매장관리와 사장님 사이트를 탭으로 모아 보는 윈도우·맥 프로그램.
// 진짜 사이트를 그대로 띄우기만 한다. 아이디·비밀번호 저장, 자동 로그인, 자동 클릭, 데이터 수집은 하지 않는다.
const { app, BaseWindow, WebContentsView, ipcMain, session, Menu } = require('electron')
const fs = require('fs')
const path = require('path')

const BAR = 64
const SITES = [
  { id: 'store', name: '매장관리', url: 'https://hongkong-one.vercel.app' },
  { id: 'baemin', name: '배민', url: 'https://self.baemin.com' },
  { id: 'coupang', name: '쿠팡이츠', url: 'https://store.coupangeats.com' },
  { id: 'yogiyo', name: '요기요', url: 'https://ceo.yogiyo.co.kr' },
  { id: 'ddangyo', name: '땡겨요', url: 'https://boss.ddangyo.com' },
  { id: 'foodist', name: '푸디스트', url: '' },
]

let win, bar
const views = {}   // 한 번 연 탭은 살려 둬서 입력하던 내용이 남는다
const status = {}  // 탭별 열기 실패 안내
let config = { urls: {}, zoom: {}, split: false, left: 'store', right: 'baemin' }
let focused = 'left'
let settingsOpen = false

const configFile = () => path.join(app.getPath('userData'), 'config.json')
const load = () => { try { config = { ...config, ...JSON.parse(fs.readFileSync(configFile(), 'utf8')) } } catch { /* 처음 실행 */ } }
const save = () => { try { fs.writeFileSync(configFile(), JSON.stringify(config)) } catch { /* 저장 못 해도 계속 쓴다 */ } }
const urlOf = id => config.urls[id] ?? SITES.find(s => s.id === id).url
const zoomOf = id => config.zoom[id] ?? (id === 'store' ? 1 : 0.9)

function viewOf(id) {
  if (views[id]) return views[id]
  if (!urlOf(id)) return null
  const partition = `persist:${id}`   // 사이트마다 로그인 보관함을 따로, 껐다 켜도 남는다
  const ses = session.fromPartition(partition)
  // 사이트 알림은 꺼 둔다(주문 접수 프로그램 알림과 섞이지 않게). 매장관리만 허용.
  const allow = p => id === 'store' && p === 'notifications'
  ses.setPermissionRequestHandler((wc, p, done) => done(allow(p) || p === 'clipboard-sanitized-write'))
  ses.setPermissionCheckHandler((wc, p) => allow(p) || p === 'clipboard-sanitized-write')
  const view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, plugins: true } })
  const wc = view.webContents
  // 로그인·본인인증·인쇄 팝업 허용 (같은 로그인 보관함을 쓴다)
  wc.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: { width: 900, height: 700, autoHideMenuBar: true, webPreferences: { partition, sandbox: true, plugins: true } },
  }))
  wc.on('did-navigate', (e, url, code) => {
    status[id] = code >= 400 ? `사이트가 열기를 거절했어요 (오류 ${code})` : ''
    send()
  })
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return
    status[id] = `화면을 열지 못했어요 (${desc})`
    send()
  })
  wc.on('did-navigate-in-page', () => send())
  wc.on('focus', () => {
    const side = config.split && config.right === id ? 'right' : 'left'
    if (side !== focused) { focused = side; send() }
  })
  wc.on('did-finish-load', () => wc.setZoomFactor(zoomOf(id)))
  wc.loadURL(urlOf(id)).catch(() => {})
  views[id] = view
  win.contentView.addChildView(view)
  return view
}

const current = () => (config.split && focused === 'right' ? config.right : config.left)

function layout() {
  const { width, height } = win.getContentBounds()
  bar.setBounds({ x: 0, y: 0, width, height: settingsOpen ? height : BAR })
  Object.values(views).forEach(v => v.setVisible(false))
  if (settingsOpen) return
  const shown = config.split ? [config.left, config.right] : [config.left]
  const w = Math.floor(width / shown.length)
  shown.forEach((id, i) => {
    const v = viewOf(id)
    if (!v) return
    v.setBounds({ x: i * w, y: BAR, width: i ? width - w : w - (shown.length > 1 ? 3 : 0), height: height - BAR })
    v.setVisible(true)
  })
}

function send() {
  if (!bar || bar.webContents.isDestroyed()) return
  const id = current()
  const wc = views[id]?.webContents
  bar.webContents.send('state', {
    sites: SITES.map(s => ({ id: s.id, name: s.name, url: urlOf(s.id), home: s.url, open: !!views[s.id] })),
    left: config.left, right: config.right, split: config.split, focused, settingsOpen,
    message: urlOf(id) ? status[id] || '' : '주소가 없어요. 설정에서 넣어 주세요.',
    canBack: !!wc?.navigationHistory.canGoBack(),
    canForward: !!wc?.navigationHistory.canGoForward(),
    zoom: Math.round(zoomOf(id) * 100),
  })
}

function refresh() { layout(); send(); save() }

function drop(id) {
  const v = views[id]
  if (!v) return
  win.contentView.removeChildView(v)
  v.webContents.close()
  delete views[id]
  delete status[id]
}

ipcMain.handle('act', (e, name, arg) => {
  if (e.sender !== bar.webContents) return
  const id = current()
  const wc = views[id]?.webContents
  if (name === 'tab') {
    const side = config.split && focused === 'right' ? 'right' : 'left'
    const other = side === 'left' ? 'right' : 'left'
    // 다른 쪽에 이미 있는 탭을 누르면 좌우를 바꾼다
    if (config.split && config[other] === arg) config[other] = config[side]
    config[side] = arg
    settingsOpen = false
  }
  if (name === 'back') wc?.navigationHistory.goBack()
  if (name === 'forward') wc?.navigationHistory.goForward()
  if (name === 'reload') { status[id] = ''; wc?.reload() }
  if (name === 'home') { status[id] = ''; wc?.loadURL(urlOf(id)).catch(() => {}) }
  if (name === 'zoom') {
    config.zoom[id] = Math.min(1.6, Math.max(0.6, Math.round((zoomOf(id) + arg) * 10) / 10))
    wc?.setZoomFactor(config.zoom[id])
  }
  if (name === 'split') {
    config.split = !config.split
    if (config.split && config.right === config.left) config.right = SITES.find(s => s.id !== config.left).id
    focused = 'left'
  }
  if (name === 'settings') settingsOpen = !settingsOpen
  if (name === 'saveUrls') {
    for (const s of SITES) {
      const next = String(arg[s.id] ?? '').trim()
      if (next && !/^https:\/\//i.test(next)) continue
      if (next !== urlOf(s.id)) drop(s.id)
      if (next === s.url) delete config.urls[s.id]
      else config.urls[s.id] = next
    }
    settingsOpen = false
  }
  if (name === 'rest') SITES.forEach(s => { if (s.id !== config.left && !(config.split && s.id === config.right)) drop(s.id) })
  refresh()
})

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.whenReady().then(() => {
    load()
    // 맥은 메뉴가 있어야 복사·붙여넣기(⌘C/⌘V)와 종료(⌘Q)가 된다. 윈도우는 메뉴를 숨긴다.
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
    win = new BaseWindow({ width: 1024, height: 728, title: '홍반 모아보기', backgroundColor: '#FAF9F6' })
    win.maximize()
    bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } })
    win.contentView.addChildView(bar)
    bar.webContents.loadFile(path.join(__dirname, 'bar.html'))
    bar.webContents.on('did-finish-load', refresh)
    win.on('resize', layout)
  })
  app.on('window-all-closed', () => app.quit())
}
