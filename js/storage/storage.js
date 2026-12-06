/* =========================================================
   儲存層：規格＋共用流程
   ---------------------------------------------------------
   其他程式（計算、畫面）只能透過這裡讀寫資料：
     load()   啟動時讀入全部資料，回傳記憶體裡用的 data（非同步）
     save()   改完 data 後呼叫：和上次存的內容比對，只把變動的那幾筆交給實作去存（非同步，不用等）
     Files    上傳的檔案：Files.put(id, blob) / Files.get(id) / Files.del(id)

   換資料庫：寫一個新的實作（例如 storage/supabase.js），在 config.js 把 storage 改成它的名字。
   每個實作要提供（全部是 async）：
     init()                     連線、準備
     loadTables()               回傳 { 表名: [每一筆], ... }；每一筆都有 id；同一張表要依「新增的順序」回傳
     upsert(table, rows)        新增或整筆覆蓋（依 id）
     remove(table, ids)         刪除
     files: { put(id, blob), get(id), del(id) }
   ========================================================= */
const STORAGE_ADAPTERS = {};   // 各實作在自己的檔案裡登記：STORAGE_ADAPTERS.local = {...}

// ---------- 記憶體裡的 data ⇄ 資料表 ----------
// 一般資料表：data 裡的陣列，每一筆有 id
const ARRAY_TABLES = ['tenants','stays','payments','refunds','equipment','maintenance','maintTemplates',
                      'opex','opexTemplates','bills','bankAdj','recons','notes','contracts','misc'];
// 電表／水表：data.meters / data.waterMeters 是 { 房號: { initial, initialDate, readings:[...] } }
//   存成兩張表：meters（每個表一筆）、readings（每次抄表一筆）
const METER_STORES = { elec:'meters', water:'waterMeters' };
// 其他（settings、bank、msgRead、reconCleared、payDepositV …）：存在 docs 表，一個名字一筆 { id:名字, value }

function toTables(d){
  const tb = { meters: [], readings: [], docs: [] };
  ARRAY_TABLES.forEach(t => { tb[t] = (d[t] || []).slice(); });
  Object.entries(METER_STORES).forEach(([kind, store]) => {
    Object.entries(d[store] || {}).forEach(([room, m]) => {
      const { readings, ...rest } = m || {}, meterId = kind + ':' + room;
      // 畫面讀表時會順手建立空的表（meterOf），沒有任何內容的不用存，需要時會再建立
      if((rest.initial === '' || rest.initial == null) && !rest.initialDate && !(readings || []).length && Object.keys(rest).length <= 1) return;
      tb.meters.push({ id: meterId, kind, room, ...rest });
      (readings || []).forEach(r => { const { id, ...rr } = r; tb.readings.push({ id: meterId + '|' + id, meterId, readingId: id, ...rr }); });
    });
  });
  Object.keys(d).forEach(k => {
    if(ARRAY_TABLES.includes(k) || Object.values(METER_STORES).includes(k) || d[k] === undefined) return;
    tb.docs.push({ id: k, value: d[k] });
  });
  return tb;
}
function fromTables(tb){
  const d = {};
  ARRAY_TABLES.forEach(t => { if(tb[t]) d[t] = tb[t]; });
  const meters = { elec: {}, water: {} }, byId = {};
  (tb.meters || []).forEach(row => { const { id, kind, room, ...rest } = row; byId[id] = meters[kind][room] = { ...rest, readings: [] }; });
  (tb.readings || []).forEach(row => { const { id, meterId, readingId, ...rr } = row; if(byId[meterId]) byId[meterId].readings.push({ id: readingId, ...rr }); });
  if((tb.meters || []).length){ d.meters = meters.elec; d.waterMeters = meters.water; }
  (tb.docs || []).forEach(row => { d[row.id] = row.value; });
  return d;
}

// 讀進來之後補齊欄位、做舊資料轉換（原本 load() 裡的動作，每種實作共用）
function normalizeData(d){
  ['meters','waterMeters','settings','msgRead','bank'].forEach(k => { d[k] = d[k] || {}; });
  ['payments','equipment','maintenance','maintTemplates','opex','opexTemplates','bills','bankAdj','recons',
   'reconCleared','refunds','notes','contracts','misc'].forEach(k => { d[k] = d[k] || []; });
  migrateStays(d); migratePayDeposit(d);
  ['meters','waterMeters'].forEach(k => { const m = d[k]['']; if(m && !(m.readings||[]).length) delete d[k]['']; });
  return d;
}
const emptyData = () => ({ tenants: [], meters: {}, waterMeters: {}, payments: [], equipment: [], maintenance: [], maintTemplates: [],
  opex: [], opexTemplates: [], settings: {}, msgRead: {}, bills: [], bank: {}, bankAdj: [], recons: [], reconCleared: [],
  refunds: [], notes: [], contracts: [], misc: [], stays: [] });

// ---------- 讀取 ----------
let storeAdapter = null, savedSnap = {}, saveQueue = Promise.resolve(), saveErrorShown = false;
const snapOf = tb => { const s = {}; Object.entries(tb).forEach(([t, rows]) => { s[t] = new Map(rows.map(r => [r.id, JSON.stringify(r)])); }); return s; };

async function load(){
  storeAdapter = STORAGE_ADAPTERS[CONFIG.storage];
  if(!storeAdapter){ alert('找不到儲存方式：' + CONFIG.storage + '（請檢查 config.js）'); return emptyData(); }
  try{
    await storeAdapter.init();
    const tb = await storeAdapter.loadTables();
    savedSnap = snapOf(tb);                                            // 目前存著的樣子，之後 save() 跟它比
    const empty = !Object.values(tb).some(rows => rows.length);
    return empty ? emptyData() : normalizeData(fromTables(tb));        // 全新的：跟原本一樣給空資料
  }catch(e){
    console.error(e); alert('讀取資料失敗：' + (e.message || e));
    return emptyData();
  }
}

// ---------- 存檔 ----------
// 跟上次存的內容比對，只存有變動的那幾筆（先刪除、再新增／修改）
function save(){
  if(!storeAdapter) return saveQueue;
  const tb = toTables(data), next = {}, ops = [];
  Object.entries(tb).forEach(([t, rows]) => {
    const prev = savedSnap[t] || new Map(), cur = new Map(), up = [];
    rows.forEach(r => {
      if(cur.has(r.id)) console.warn('資料表 ' + t + ' 有重複的 id：' + r.id);
      const j = JSON.stringify(r); cur.set(r.id, j);
      if(prev.get(r.id) !== j) up.push(r);
    });
    const gone = [...prev.keys()].filter(id => !cur.has(id));
    if(gone.length) ops.push(['remove', t, gone]);
    if(up.length) ops.push(['upsert', t, up]);
    next[t] = cur;
  });
  savedSnap = next;
  if(!ops.length) return saveQueue;
  saveQueue = saveQueue.then(async () => {
    for(const [op, t, x] of ops.filter(o => o[0] === 'remove')) await storeAdapter.remove(t, x);
    for(const [op, t, x] of ops.filter(o => o[0] === 'upsert')) await storeAdapter.upsert(t, x);
  }).catch(e => {
    console.error(e);
    if(!saveErrorShown){ saveErrorShown = true; alert('資料儲存失敗：' + (e.message || e) + '\n剛才的修改可能沒有存起來。'); }
  });
  return saveQueue;
}
const flushSave = () => saveQueue;   // 等目前排隊中的存檔都完成（測試、匯出時用）

// ---------- 上傳的檔案 ----------
const Files = {
  put: (id, blob) => storeAdapter.files.put(id, blob),
  get: id => storeAdapter.files.get(id),
  del: id => storeAdapter.files.del(id)
};
