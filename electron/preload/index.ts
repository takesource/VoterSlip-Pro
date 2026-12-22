import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  rpc: (method: string, params?: any) => ipcRenderer.invoke('rpc', method, params),
  pickPdf: () => ipcRenderer.invoke('pick-pdf'),
  pickImage: () => ipcRenderer.invoke('pick-image'),
  pickSavePdf: (defaultName?: string) => ipcRenderer.invoke('pick-save-pdf', defaultName),
  pickSaveBackup: () => ipcRenderer.invoke('pick-save-backup'),
  pickDatabaseBackup: () => ipcRenderer.invoke('pick-database-backup'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  openInFolder: (filePath: string) => ipcRenderer.invoke('open-path', filePath)
});
