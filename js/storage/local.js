/* =========================================================
   儲存層：瀏覽器 localStorage（資料）＋ IndexedDB（上傳的檔案）
   之後換資料庫時，只換掉這一層
   ========================================================= */
const STORAGE_KEY = 'suiteDemo2';
function load(){
  try{
    const saved = localStorage.getItem(STORAGE_KEY);
    if(saved){ const d = JSON.parse(saved); d.meters = d.meters || {}; d.waterMeters = d.waterMeters || {}; d.payments = d.payments || []; d.equipment = d.equipment || []; d.maintenance = d.maintenance || []; d.maintTemplates = d.maintTemplates || []; d.opex = d.opex || []; d.opexTemplates = d.opexTemplates || []; d.settings = d.settings || {}; d.msgRead = d.msgRead || {}; d.bills = d.bills || []; d.bank = d.bank || {}; d.bankAdj = d.bankAdj || []; d.recons = d.recons || []; d.reconCleared = d.reconCleared || []; d.refunds = d.refunds || []; d.notes = d.notes || []; d.contracts = d.contracts || []; d.misc = d.misc || []; migrateStays(d); migratePayDeposit(d); ['meters','waterMeters'].forEach(k => { const m = d[k]['']; if(m && !(m.readings||[]).length) delete d[k]['']; }); return d; }
  }catch(e){}
  return { tenants: [], meters: {}, waterMeters: {}, payments: [], equipment: [], maintenance: [], maintTemplates: [], opex: [], opexTemplates: [], settings: {}, msgRead: {}, bills: [], bank: {}, bankAdj: [], recons: [], reconCleared: [], refunds: [], notes: [], contracts: [], misc: [], stays: [] };
}
function save(){
  try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }catch(e){}
}   // 和 Supabase 免費版單檔上限一樣
const FileStore = {
  db: null,
  open(){
    if(this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('suiteDemo2Files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async put(id, blob){ const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('files','readwrite'); tx.objectStore('files').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); },
  async get(id){ const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get(id); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async del(id){ const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('files','readwrite'); tx.objectStore('files').delete(id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
};
