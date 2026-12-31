// The only things the page can ask the app to do. No Node, no file system, just these named requests.
const { contextBridge, ipcRenderer } = require('electron');
const call = (channel) => (arg) => ipcRenderer.invoke(channel, arg);
contextBridge.exposeInMainWorld('a11y', {
  info: call('app:info'),
  startAudit: call('audit:start'),
  stopAudit: call('audit:stop'),
  onEvent: (cb) => {
    const h = (_e, ev) => cb(ev);
    ipcRenderer.on('audit:event', h);
    return () => ipcRenderer.removeListener('audit:event', h);
  },
  runs: call('runs:list'),
  summary: call('runs:summary'),
  readingPages: call('reading:pages'),
  readingPage: call('reading:page'),
  openReport: call('report:open'),
  openFolder: call('folder:open'),
  openCsv: call('csv:open'),
  savePdf: call('report:pdf'),
  getSession: call('session:get'),
  setStep: call('session:set'),
  attachPhoto: call('session:photo'),
  rebuildReport: call('report:rebuild'),
  getChecks: call('checks:get'),
  getCheckPicture: call('checks:picture'),
  setCheck: call('checks:set'),
  openLink: call('link:open'),
  saveFeedback: call('feedback:save'),
  feedbackInfo: call('feedback:preview'),
  aiGet: call('ai:get'),
  aiSave: call('ai:save'),
  aiRemoveKey: call('ai:removeKey'),
  aiKeyStatus: call('ai:keystatus'),
  aiModels: call('ai:models'),
  aiTest: call('ai:test'),
  ollamaStatus: call('ollama:status'),
  pullModel: call('ollama:pull'),
  cancelPull: call('ollama:cancel'),
  onPullEvent: (cb) => { const h = (_e, ev) => cb(ev); ipcRenderer.on('ai:pull', h); return () => ipcRenderer.removeListener('ai:pull', h); },
});
