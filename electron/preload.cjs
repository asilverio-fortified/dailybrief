const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagelight', {
  isDesktop: true,
  getDisplays: () => ipcRenderer.invoke('stagelight:displays'),
  network: {
    set: (opts) => ipcRenderer.invoke('stagelight:network:set', opts),
  },
});
