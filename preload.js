// The window is frameless, so the page draws its own title bar. This is the only bridge it gets:
// four window commands and the maximize state, nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cl', {
  platform: process.platform,
  min: () => ipcRenderer.send('cl:win', 'min'),
  max: () => ipcRenderer.send('cl:win', 'max'),
  close: () => ipcRenderer.send('cl:win', 'close'),
  onState: cb => ipcRenderer.on('cl:state', (_e, v) => cb(!!v))
});
