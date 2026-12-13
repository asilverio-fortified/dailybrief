const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagelight', {
  isDesktop: true,
  getDisplays: () => ipcRenderer.invoke('stagelight:displays'),
});
