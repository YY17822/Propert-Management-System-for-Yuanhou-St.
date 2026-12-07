/* =========================================================
   儲存層：規格＋共用流程
   ---------------------------------------------------------
   其他程式（計算、畫面）只能透過這裡讀寫資料：
     load()        啟動時讀入全部資料，回傳記憶體裡用的 data（非同步）
     save()        改完 data 後呼叫：跟「確定已存進去」的內容比對，只存有變動的幾筆（非同步，不用等）
     Files         上傳的檔案：Files.put(id, blob) / Files.get(id) / Files.del(id)
     StoreState    目前的儲存狀態（畫面依它顯示「已儲存／唯讀／失敗…」），變動時呼叫 onStoreChange()

   換資料庫：寫一個新的實作（例如 storage/supabase.js），在 config.js 把 storage 改成它的名字。
   每個實作要提供（全部是 async，失敗就丟出錯誤）：
     init()                       連線、準備
     listTables()                 有哪些資料表（名字的陣列）
     loadTable(name)              讀一張表：回傳每一筆的陣列（每一筆都有 id；依「新增的順序」）
     rawTable(name)               讀一張表的原始內容（文字），讀不進來時備份用；拿不到回傳 null
     upsert(table, rows, opts)    新增或整筆覆蓋（依 id）
     remove(table, ids, opts)     刪除
     files: { put(id, blob), get(id), del(id) }
   可以另外提供：
     onExternalChange(cb)         資料被「別的地方」改了（另一個分頁、另一台裝置）時呼叫 cb()
   多人／多裝置（例如 Supabase）：每筆資料記「最後修改時間」，upsert／remove 時比對；
     如果別人先改了，丟出錯誤並加上 err.conflict = { table, ids }，畫面會讓使用者選「重新載入」或「用我的覆蓋」；
     選覆蓋時會再呼叫一次，opts.force = true。
   ========================================================= */
const STORAGE_ADAPTERS = {};   // 各實作在自己的檔案裡登記：STORAGE_ADAPTERS.local = {...}

// 資料表的中文名稱（通知使用者時用）
const TABLE_LABELS = {
  tenants:'房客', leases:'租約', stays:'入住紀錄', payments:'收款', refunds:'退款', equipment:'設備', maintenance:'維護整修',
  maintTemplates:'維護整修樣板', opex:'管銷', opexTemplates:'管銷樣板', bills:'帳單', bankAdj:'對帳調整',
  recons:'對帳紀錄', notes:'備忘錄', contracts:'合約書', misc:'雜項檔案', meters:'電表／水表', readings:'抄表',
  docs:'設定（收款帳號、銀行期初、提醒、已讀紀錄等）', _tables:'資料表清單', _legacy:'舊格式資料（整包）'
};
const tableLabel = t => TABLE_LABELS[t] || t;

// ---------- 記憶體裡的 data ⇄ 資料表 ----------
// 一般資料表：data 裡的陣列，每一筆有 id
const ARRAY_TABLES = ['tenants','leases','stays','payments','refunds','equipment','maintenance','maintTemplates',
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

// 讀進來之後補齊欄位、做舊資料轉換（每種實作共用）
function normalizeData(d){
  d.tenants = d.tenants || [];
  ['meters','waterMeters','settings','msgRead','bank'].forEach(k => { d[k] = d[k] || {}; });
  ['payments','equipment','maintenance','maintTemplates','opex','opexTemplates','bills','bankAdj','recons',
   'reconCleared','refunds','notes','contracts','misc'].forEach(k => { d[k] = d[k] || []; });
  migrateStays(d); migratePayDeposit(d); migrateLeases(d);   // 舊資料轉換（順序不能換：後面的要用到前面轉好的）
  migrateBillTypes(d);
  ['meters','waterMeters'].forEach(k => { const m = d[k]['']; if(m && !(m.readings||[]).length) delete d[k]['']; });
  return d;
}
const emptyData = () => ({ tenants: [], meters: {}, waterMeters: {}, payments: [], equipment: [], maintenance: [], maintTemplates: [],
  opex: [], opexTemplates: [], settings: {}, msgRead: {}, bills: [], bank: {}, bankAdj: [], recons: [], reconCleared: [],
  refunds: [], notes: [], contracts: [], misc: [], stays: [], leases: [], payDepositV: 1 });

// ---------- 內容檢查：讀得進來，但內容不合理的，也當成損毀 ----------
const FIELD_LABELS = { amount:'金額', payout:'退款金額', value:'度數', meterId:'所屬的表', date:'日期', kind:'種類',
                       room:'房號', tenantId:'房客', roomId:'房間' };
const TABLE_RULES = {
  payments: { num:['amount'], str:['tenantId','date'] },
  refunds:  { num:['payout'], str:['tenantId','date'] },
  readings: { num:['value'],  str:['meterId','date'] },
  meters:   { str:['kind','room'] },
  stays:    { str:['tenantId','roomId'] },
  leases:   { str:['tenantId','startDate'] }
};
function validateTable(name, rows){
  if(!Array.isArray(rows)) return '內容不是資料列表';
  const rule = TABLE_RULES[name] || {}, seen = new Set();
  for(let i = 0; i < rows.length; i++){
    const r = rows[i], at = `第 ${i + 1} 筆`;
    if(!r || typeof r !== 'object' || Array.isArray(r)) return `${at}不是正確的資料`;
    if(r.id == null || r.id === '') return `${at}沒有編號（id）`;
    if(seen.has(r.id)) return `編號重複：${r.id}`;
    seen.add(r.id);
    for(const f of rule.num || []) if(typeof r[f] !== 'number' || !isFinite(r[f])) return `${at}（${r.id}）的${FIELD_LABELS[f] || f}不是數字：${JSON.stringify(r[f])}`;
    for(const f of rule.str || []) if(typeof r[f] !== 'string' || !r[f]) return `${at}（${r.id}）缺少${FIELD_LABELS[f] || f}`;
    if(name === 'meters' && !METER_STORES[r.kind]) return `${at}（${r.id}）的種類不對：${JSON.stringify(r.kind)}`;
  }
  return '';
}

// ---------- 狀態 ----------
//   mode：normal 正常／readonly 唯讀（有資料表讀不進來）／paused 暫停（資料在別的地方被改了）
const StoreState = {
  mode: 'normal',
  broken: [],          // 讀不進來的表：[{ table, label, error, raw }]
  loadedTables: {},    // 讀得進來的表（原樣，備份用）
  saving: false,
  saveError: null,     // 最近一次存檔失敗的錯誤（存成功就清掉）
  conflict: null,      // { table, label, ids, error }：別人先改了
  lastSavedAt: null
};
let onStoreChange = () => {};                 // 畫面在 status.js 設定
const notifyStore = () => { try{ onStoreChange(); }catch(e){ console.error(e); } };
const canWrite = () => StoreState.mode === 'normal';

// ---------- 讀取：每張表各自讀、各自檢查，一張壞掉不影響其他張 ----------
let storeAdapter = null;
let confirmed = {};     // 確定已存進去的內容：表名 → Map(id → JSON)；save() 跟它比
const snapOf = tb => { const s = {}; Object.entries(tb).forEach(([t, rows]) => { s[t] = new Map(rows.map(r => [r.id, JSON.stringify(r)])); }); return s; };
const errText = e => (e && (e.name && e.name !== 'Error' ? e.name + '：' : '') + (e.message || String(e))) || '未知的錯誤';

async function load(){
  Object.assign(StoreState, { mode:'normal', broken:[], loadedTables:{}, saving:false, saveError:null, conflict:null });
  confirmed = {};
  storeAdapter = STORAGE_ADAPTERS[CONFIG.storage];
  const fail = (table, e, raw) => StoreState.broken.push({ table, label: tableLabel(table), error: errText(e), raw: raw == null ? null : raw });
  if(!storeAdapter){ fail('_tables', new Error('找不到儲存方式：' + CONFIG.storage + '（請檢查 config.js）')); }
  else{
    let names = null;
    try{ await storeAdapter.init(); names = await storeAdapter.listTables(); }
    catch(e){ fail(e.table || '_tables', e, e.raw); }
    for(const t of names || []){
      try{
        const rows = await storeAdapter.loadTable(t);
        const problem = validateTable(t, rows);
        if(problem) throw new Error(problem);
        StoreState.loadedTables[t] = rows;
      }catch(e){
        let raw = null; try{ raw = await storeAdapter.rawTable(t); }catch(e2){}
        fail(t, e, raw);
      }
    }
    if(storeAdapter.onExternalChange) storeAdapter.onExternalChange(() => {
      if(StoreState.mode !== 'normal') return;
      StoreState.mode = 'paused'; notifyStore();
    });
  }
  const tb = StoreState.loadedTables;
  confirmed = snapOf(tb);
  if(StoreState.broken.length) StoreState.mode = 'readonly';     // 有表讀不進來：唯讀，不存任何東西（避免把那張表覆蓋掉）
  notifyStore();
  const empty = !Object.values(tb).some(rows => rows.length);
  if(empty && !StoreState.broken.length) return emptyData();
  const d = fromTables(JSON.parse(JSON.stringify(tb)));   // 複製一份：畫面改 data 不會動到讀進來的原樣（備份用）
  // 入住紀錄表讀不進來：不要用舊資料轉換「重建」一份看起來像真的入住紀錄（唯讀畫面寧可空著）
  if(StoreState.broken.some(b => b.table === 'stays' || b.table === '_tables' || b.table === '_legacy')) d.stays = d.stays || [];
  if(StoreState.broken.some(b => b.table === 'leases' || b.table === '_tables' || b.table === '_legacy')) d.leases = d.leases || [];
  return normalizeData(d);
}

// ---------- 存檔：待存清單＋自動重試 ----------
//   永遠拿「目前的 data」跟「確定已存進去的內容」比對 → 失敗的修改會一直留在待存清單，存成功才算數
const SAVE_RETRY_MS = 5000;
let flushPromise = null, flushing = false, flushAgain = false, retryTimer = null, forceNext = false;

function pendingOps(){
  if(!data) return { ops: [], count: 0, byTable: {} };
  const tb = toTables(data), ops = [], byTable = {};
  let count = 0;
  const names = new Set([...Object.keys(tb), ...Object.keys(confirmed)]);
  names.forEach(t => {
    const prev = confirmed[t] || new Map(), rows = tb[t] || [], cur = new Set(), up = [];
    rows.forEach(r => {
      if(cur.has(r.id)) console.warn('資料表 ' + t + ' 有重複的 id：' + r.id);
      cur.add(r.id);
      const j = JSON.stringify(r);
      if(prev.get(r.id) !== j) up.push({ row: r, json: j });
    });
    const gone = [...prev.keys()].filter(id => !cur.has(id));
    if(gone.length) ops.push({ op:'remove', t, ids: gone });
    if(up.length) ops.push({ op:'upsert', t, items: up });
    const n = gone.length + up.length;
    if(n){ byTable[t] = n; count += n; }
  });
  return { ops, count, byTable };
}
const pendingCount = () => pendingOps().count;

function save(){
  if(!storeAdapter || !data) return Promise.resolve();
  if(!canWrite() || StoreState.conflict){ notifyStore(); return Promise.resolve(); }   // 唯讀／暫停／有衝突：一律不寫入（最後一道防線）
  return flushSave(true);
}
// start = true：開始存；沒給：只等目前這一輪存完（測試、登出、匯出前用）
function flushSave(start){
  if(!start) return flushPromise || Promise.resolve();
  // 正在存：記下「存完再存一輪」。用獨立的旗標判斷（沒東西要存時這一輪會當場結束，不能用 flushPromise 判斷）
  if(flushing){ flushAgain = true; return flushPromise; }
  flushing = true;
  clearTimeout(retryTimer);
  StoreState.saving = true;
  flushPromise = (async () => {
    try{
      do{
        flushAgain = false;
        const { ops } = pendingOps();                        // 這一輪要存的（先算好，存的時候 data 再變也不影響）
        const opts = { force: forceNext };
        for(const o of ops.filter(o => o.op === 'remove')){
          await storeAdapter.remove(o.t, o.ids, opts);
          o.ids.forEach(id => confirmed[o.t] && confirmed[o.t].delete(id));
        }
        for(const o of ops.filter(o => o.op === 'upsert')){
          await storeAdapter.upsert(o.t, o.items.map(x => x.row), opts);
          confirmed[o.t] = confirmed[o.t] || new Map();
          o.items.forEach(x => confirmed[o.t].set(x.row.id, x.json));
        }
        forceNext = false;
      }while(flushAgain && canWrite());
      StoreState.saveError = null;
      if(!pendingOps().count) StoreState.lastSavedAt = new Date();
    }catch(e){
      console.error(e);
      if(e && e.conflict){
        StoreState.conflict = { table: e.conflict.table, label: tableLabel(e.conflict.table), ids: e.conflict.ids || [], error: errText(e) };
      }else{
        StoreState.saveError = e;
        retryTimer = setTimeout(() => { if(canWrite() && !StoreState.conflict) flushSave(true); }, SAVE_RETRY_MS);   // 每隔幾秒自動重試
      }
    }finally{
      StoreState.saving = false; flushing = false;
      notifyStore();
    }
  })();
  notifyStore();
  return flushPromise;
}
const retrySaveNow = () => { if(canWrite() && !StoreState.conflict) return flushSave(true); return Promise.resolve(); };
// 衝突：用我的覆蓋
function resolveConflictOverwrite(){ StoreState.conflict = null; forceNext = true; return flushSave(true); }

// ---------- 還原：用備份整個取代已存的資料 ----------
//   每張表先清空、再照備份裡的順序寫入（一般存檔只寫有變的那幾筆，刪掉又加回來的會排到最後，順序就跟備份不同了）
//   不管別的裝置有沒有改過（force）；中途失敗：記憶體裡已經是備份的內容，之後照常自動重試存檔
async function replaceAllTables(tb){
  await flushSave();                                     // 等目前這一輪存完
  const names = new Set([...Object.keys(confirmed), ...Object.keys(tb)]);
  try{
    for(const t of names){
      const old = [...(confirmed[t] || new Map()).keys()];
      if(old.length){ await storeAdapter.remove(t, old, { force: true }); confirmed[t] = new Map(); }
      const rows = tb[t] || [];
      if(rows.length){ await storeAdapter.upsert(t, rows, { force: true }); confirmed[t] = new Map(rows.map(r => [r.id, JSON.stringify(r)])); }
    }
    StoreState.saveError = null; StoreState.conflict = null; StoreState.lastSavedAt = new Date();
  }catch(e){
    console.error(e); StoreState.saveError = e;
    retryTimer = setTimeout(() => { if(canWrite() && !StoreState.conflict) flushSave(true); }, SAVE_RETRY_MS);
  }
  notifyStore();
}

// ---------- 備份：讀得到的資料＋讀不進來那幾張表的原始內容 ----------
function buildBackup(){
  return {
    app: '園後街套房管理', version: APP_VERSION, storage: CONFIG.storage, exportedAt: new Date().toISOString(),
    note: StoreState.broken.length ? '有資料表讀不進來：tables 是讀得到的資料，broken 是讀不進來那幾張表的原始內容' : '目前畫面上的資料（含還沒存進去的修改）',
    tables: StoreState.mode === 'readonly' || !data ? StoreState.loadedTables : toTables(data),
    broken: StoreState.broken.map(b => ({ table: b.table, label: b.label, error: b.error, raw: b.raw }))
  };
}

// ---------- 上傳的檔案 ----------
const Files = {
  put: (id, blob) => storeAdapter.files.put(id, blob),
  get: id => storeAdapter.files.get(id),
  del: id => storeAdapter.files.del(id)
};
