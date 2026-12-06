/* =========================================================
   儲存層實作：local（瀏覽器）
     資料：localStorage，每張資料表存一個項目（suite:表名）
     檔案：IndexedDB（suiteDemo2Files）
   第一次開啟時，若有舊格式（整包存在 suiteDemo2）的資料，會自動轉成資料表（舊的那包保留不刪）
   ========================================================= */
const LOCAL_PREFIX = 'suite:', LOCAL_LEGACY_KEY = 'suiteDemo2';

STORAGE_ADAPTERS.local = {
  cache: {},                                             // 表名 → 陣列（跟 localStorage 同步）
  key: t => LOCAL_PREFIX + t,
  readIndex(){ try{ return JSON.parse(localStorage.getItem(LOCAL_PREFIX + '_tables') || '[]'); }catch(e){ return []; } },
  write(t, rows){
    localStorage.setItem(this.key(t), JSON.stringify(rows));
    const idx = this.readIndex();
    if(!idx.includes(t)){ idx.push(t); localStorage.setItem(LOCAL_PREFIX + '_tables', JSON.stringify(idx)); }
    this.cache[t] = rows;
  },

  async init(){
    // 舊格式轉換：還沒有資料表、但有舊的整包資料
    if(!localStorage.getItem(LOCAL_PREFIX + '_tables')){
      const old = localStorage.getItem(LOCAL_LEGACY_KEY);
      if(old){
        const tb = toTables(JSON.parse(old));
        Object.entries(tb).forEach(([t, rows]) => this.write(t, rows));
      }
    }
  },
  async loadTables(){
    const out = {};
    this.readIndex().forEach(t => { out[t] = this.cache[t] = JSON.parse(localStorage.getItem(this.key(t)) || '[]'); });
    return out;
  },
  async upsert(t, rows){
    const arr = (this.cache[t] || []).slice();
    rows.forEach(r => { const i = arr.findIndex(x => x.id === r.id); if(i >= 0) arr[i] = r; else arr.push(r); });
    this.write(t, arr);
  },
  async remove(t, ids){
    const gone = new Set(ids);
    this.write(t, (this.cache[t] || []).filter(x => !gone.has(x.id)));
  },

  // 上傳的檔案：IndexedDB
  files: {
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
  }
};
