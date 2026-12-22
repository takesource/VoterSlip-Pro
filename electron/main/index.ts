import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import * as path from 'path';
import { spawn, ChildProcess } from 'child_process';

let mainWindow: BrowserWindow | null = null;
let engineProcess: ChildProcess | null = null;
let requestId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
let buffer = '';

function getEnginePath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'engine', 'voterslip_engine.exe');
  return path.join(app.getAppPath(), 'python-engine', 'run_engine.py');
}

function getPythonCommand(): string {
  return process.env.VOTERSLIP_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

function startEngine() {
  const enginePath = getEnginePath();
  if (app.isPackaged) {
    engineProcess = spawn(enginePath, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  } else {
    engineProcess = spawn(getPythonCommand(), [enginePath], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  }

  engineProcess.stdout?.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        const cb = pending.get(msg.id);
        if (cb) {
          pending.delete(msg.id);
          if (msg.error) cb.reject(new Error(msg.error));
          else cb.resolve(msg.result);
        }
      } catch (err) {
        console.error('RPC parse error:', err, line);
      }
    }
  });

  engineProcess.stderr?.on('data', (data) => {
    console.error('[Python Engine]:', data.toString('utf8'));
  });

  engineProcess.on('error', (error) => {
    console.error('[Python Engine] failed to start:', error);
    for (const [, cb] of pending.entries()) cb.reject(error);
    pending.clear();
    engineProcess = null;
  });

  engineProcess.on('exit', () => {
    engineProcess = null;
    for (const [, cb] of pending.entries()) {
      cb.reject(new Error('Python engine restarted; please retry.'));
    }
    pending.clear();
  });
}

function callEngine(method: string, params: any = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!engineProcess || !engineProcess.stdin) startEngine();
    if (!engineProcess || !engineProcess.stdin) {
      return reject(new Error('Python engine is not running'));
    }
    const id = ++requestId;
    const timeout = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`Engine request timed out: ${method}`)); }
    }, 30 * 60 * 1000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timeout); resolve(value); },
      reject: (error) => { clearTimeout(timeout); reject(error); }
    });
    engineProcess.stdin.write(JSON.stringify({ id, method, params }) + '\n', 'utf8', (error) => {
      if (error && pending.has(id)) { pending.delete(id); clearTimeout(timeout); reject(error); }
    });
  });
}

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.ico')
    : path.join(app.getAppPath(), 'build/icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 740,
    title: 'VoterSlip Pro v5.0 – Enterprise Quality Edition',
    icon: iconPath,
    backgroundColor: '#060913',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (app.isPackaged) {
    mainWindow.loadFile(path.join(app.getAppPath(), 'dist/index.html'));
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }
}

app.whenReady().then(() => {
  startEngine();
  createWindow();

  ipcMain.handle('rpc', async (event, method: string, params: any) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('অননুমোদিত IPC অনুরোধ');
    if (typeof method !== 'string' || !method.trim()) throw new Error('Invalid RPC method');
    if (params !== undefined && (params === null || typeof params !== 'object' || Array.isArray(params))) throw new Error('Invalid RPC parameters');
    return callEngine(method, params || {});
  });
  ipcMain.handle('pick-pdf', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'PDF Files', extensions: ['pdf'] }] });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pick-image', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pick-save-pdf', async (_e, defaultName: string) => {
    const res = await dialog.showSaveDialog({ defaultPath: defaultName || 'voter_slips.pdf', filters: [{ name: 'PDF Document', extensions: ['pdf'] }] });
    return res.canceled ? null : res.filePath;
  });
  ipcMain.handle('pick-save-backup', async () => {
    const res = await dialog.showSaveDialog({
      defaultPath: 'voterslip-backup.sqlite3',
      filters: [{ name: 'VoterSlip Database Backup', extensions: ['sqlite3', 'db'] }]
    });
    return res.canceled ? null : res.filePath;
  });
  ipcMain.handle('pick-database-backup', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'VoterSlip Database Backup', extensions: ['sqlite3', 'db'] }]
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pick-folder', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('open-path', async (_e, filePath: string) => {
    if (filePath) await shell.showItemInFolder(filePath);
  });
});

app.on('window-all-closed', () => {
  if (engineProcess) engineProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});
