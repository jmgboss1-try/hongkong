const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('hk', {
  act: (name, arg) => ipcRenderer.invoke('act', name, arg),
  onState: fn => ipcRenderer.on('state', (e, state) => fn(state)),
})
