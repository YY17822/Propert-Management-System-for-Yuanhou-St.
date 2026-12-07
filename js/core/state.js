/* =========================================================
   目前載入的資料（app.js 啟動時由 storage 讀入）
   ========================================================= */
let data;   // 由 ui/app.js 啟動時從儲存層讀入：data = await load();

/* ---------------------------------------------------------
   計算快取：只在「一次畫面更新」裡有效（render、打開帳款明細）
     畫面更新的過程不會改資料，所以同一位房客的帳、同一份合約的房租期別算一次就好；
     更新完就整個丟掉。改資料、試算（改完再還原）的時候沒有快取，一律重新算 → 結果跟沒有快取完全一樣
   --------------------------------------------------------- */
let calcCache = null;
function withCalcCache(fn){
  if(calcCache) return fn();                       // 已經在快取裡（巢狀呼叫）
  calcCache = new Map();
  try{ return fn(); } finally{ calcCache = null; }
}
// 有快取就用快取（key 可以是文字或物件）；沒有快取就直接算
function cached(key, fn){
  if(!calcCache) return fn();
  if(calcCache.has(key)) return calcCache.get(key);
  const v = fn(); calcCache.set(key, v); return v;
}
// 索引：data[list] 裡 field＝val 的那幾筆（保持原本的順序）
//   有快取時整張表只分組一次，之後直接拿；沒有快取時直接篩選。回傳新的陣列（呼叫的地方可以排序、修改陣列本身）
function rowsWhere(list, field, val){
  const arr = data[list] || [];
  if(!calcCache) return arr.filter(x => x[field] === val);
  const g = cached('idx|' + list + '|' + field, () => {
    const m = new Map();
    arr.forEach(x => { const k = x[field]; if(!m.has(k)) m.set(k, []); m.get(k).push(x); });
    return m;
  });
  return (g.get(val) || []).slice();
}
