/* =========================================================
   備份與匯出（設定分頁）
   ---------------------------------------------------------
   匯出備份（JSON）：每一張資料表原封不動（附版本號、匯出時間），之後可以用來還原
   匯出 Excel：給人看的。算好的帳（帳款總覽、應收明細、每月收支）＋每一張原始資料表
     程式打不開時也能查帳；不拿來還原（Excel 容易改到格式，例如日期、0 開頭的帳號）
   從備份還原：選 JSON 備份檔，確認後取代目前的資料（檔案最後面）
   上傳的檔案（合約書、照片）只匯出清單，不含檔案本身
   Excel 用 ExcelJS（js/vendor/exceljs.min.js，MIT 授權），按下匯出時才載入
   ========================================================= */
const EXCELJS_SRC = 'js/vendor/exceljs.min.js';
function loadExcelJS(){
  if(window.ExcelJS) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = EXCELJS_SRC; s.onload = () => ok(); s.onerror = () => bad(new Error('載入 Excel 元件失敗（' + EXCELJS_SRC + '）'));
    document.head.appendChild(s);
  });
}
const stampName = () => { const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
function downloadBlob(blob, name){
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 原始資料表的工作表名稱（Excel 的工作表名稱最多 31 字，不能有 : \ / ? * [ ]）
const EXPORT_SHEET_NAMES = {
  tenants:'房客', leases:'租約', stays:'入住紀錄', payments:'收款', refunds:'退款', meters:'電表水表', readings:'抄表',
  equipment:'設備', maintenance:'維護整修', maintTemplates:'維護整修樣板', opex:'管銷', opexTemplates:'管銷樣板', bills:'帳單',
  bankAdj:'對帳調整', recons:'對帳紀錄', notes:'備忘錄', contracts:'合約書清單', misc:'雜項檔案清單', docs:'設定與其他'
};
// 常用欄位的中文名稱（沒有列在這裡的用原本的欄位名）
const EXPORT_FIELD_LABELS = {
  id:'編號', tenantId:'房客編號', leaseId:'合約編號', roomId:'房號', name:'姓名', phone:'電話', archived:'已移到歷史', archivedAt:'移到歷史日',
  lastRoomId:'最後住的房間', startDate:'起租日', endDate:'到期日', rent:'月租', payCycle:'繳費週期', deposit:'押金', elecRate:'電費單價',
  waterRate:'水費單價', utilMode:'水電收費方式', terminatedAt:'解約日', terminateFee:'違約金', terminateNote:'解約說明', completedAt:'完成合約日',
  rateChanges:'單價調整', rentAdjust:'自訂期別金額', renewals:'續約紀錄', corrections:'更正紀錄', moveIn:'入住日', moveOut:'退租日',
  date:'日期', amount:'金額', method:'方式', note:'備註', kind:'種類', payout:'實際退還', deduct:'扣款', deductNote:'扣款說明', offset:'抵扣欠款',
  room:'房號', initial:'初始度數', initialDate:'初始日期', meterId:'表', readingId:'抄表編號', value:'度數', type:'類別', location:'位置',
  item:'項目', paid:'已付金額', from:'起', to:'迄', price:'金額', purchaseDate:'購入日', title:'標題'
};
const cellValue = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v;

// 寫一張表：第一列標題（粗體、凍結）、金額欄千分位、欄寬依內容
function addSheet(wb, name, headers, rows, moneyCols = []){
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers).font = { bold: true };
  rows.forEach(r => ws.addRow(r));
  headers.forEach((h, k) => {
    const col = ws.getColumn(k + 1), len = Math.max(String(h).length * 2, ...rows.slice(0, 300).map(r => String(r[k] ?? '').length));
    col.width = Math.min(50, Math.max(8, len + 2));
    if(moneyCols.includes(k)) col.numFmt = '#,##0';
  });
  return ws;
}
// 每月收支（某一種看法）：月份 × 房租、水電、其他收入、支出各類
function monthRows(basis){
  const list = reportEntries(basis).filter(e => e.date && e.date <= today()), byM = {};
  list.forEach(e => { const m = e.date.slice(0, 7); (byM[m] = byM[m] || []).push(e); });
  return Object.keys(byM).sort().map(m => {
    const s = f => Math.round(byM[m].filter(f).reduce((a, e) => a + e.amount, 0));
    const rent = s(e => e.kind === 'rent'), util = s(e => e.kind === 'util'), other = s(e => e.kind === 'other' || e.kind === 'prepaid');
    const exp = EXP_KINDS.map(([k]) => s(e => e.kind === k)), inc = rent + util + other, out = exp.reduce((a, x) => a + x, 0);
    return [m, rent, util, other, inc, ...exp, out, inc - out];
  });
}
function buildExportWorkbook(){
  return withCalcCache(() => {
    const wb = new ExcelJS.Workbook(); wb.creator = '園後街套房管理'; wb.created = new Date();
    const tables = toTables(data);
    const sheetOrder = ['tenants','leases','stays','payments','refunds','meters','readings','bills','opex','maintenance','equipment',
                        'bankAdj','recons','notes','contracts','misc','maintTemplates','opexTemplates','docs'];
    // 說明
    addSheet(wb, '說明', ['項目', '內容'], [
      ['匯出時間', new Date().toLocaleString()], ['程式版本', 'v' + APP_VERSION],
      ['用途', '給人看的帳務資料。要還原到程式，請用「匯出備份（JSON）」的檔案。'],
      ['帳款總覽、應收明細', '依匯出當天計算：「到期」＝應收日在今天或之前'],
      ['每月收支', '權責（按月攤提）、現金（實收實付）兩種看法，算到今天為止'],
      ['其他工作表', '程式裡每一張原始資料表；有好幾個值的欄位（例如續約紀錄）以文字（JSON）呈現'],
      ['上傳的檔案', '合約書、雜項檔案只有清單，不含檔案本身，請另外保存原檔'],
      ...sheetOrder.map(t => ['資料表：' + EXPORT_SHEET_NAMES[t], (tables[t] || []).length + ' 筆'])
    ]);
    // 帳款總覽
    const stateText = t => t.archived ? '歷史房客' : t.roomId ? '住在 ' + t.roomId : (STATE_TAG[tenantState(t)] || '');
    addSheet(wb, '帳款總覽', ['房號', '姓名', '狀態', '到期應收', '已收（已扣退款）', '尚欠', '預收', '押金', '押金已收', '押金已退還'],
      data.tenants.map(t => { const a = accountOf(t), dep = a.items.filter(i => i.deposit);
        return [lastRoomOf(t), t.name, stateText(t), a.dueTotal, a.paid, Math.max(0, a.balance), Math.max(0, -a.balance),
                dep.reduce((x, i) => x + (i.origAmount ?? i.amount), 0), dep.reduce((x, i) => x + (i.refunded ? i.origAmount : i.covered), 0),
                dep.filter(i => i.refunded).map(i => i.refunded).join('、')]; }), [3,4,5,6,7,8]);
    // 應收明細
    const now = today();
    addSheet(wb, '應收明細', ['房客', '房號', '應收日', '項目', '說明', '金額', '已收', '未收', '已到期'],
      data.tenants.flatMap(t => accountOf(t).items.map(i => [t.name, (leaseById(i.leaseId) || {}).roomId || lastRoomOf(t), i.due, i.type, i.desc,
        i.amount, i.covered, i.amount - i.covered, i.due <= now ? '是' : ''])), [5,6,7]);
    // 每月收支
    const mh = ['月份', '房租', '水電收入', '其他收入', '收入合計', ...EXP_KINDS.map(([, n]) => n), '支出合計', '淨額'];
    const mcols = mh.map((_, k) => k).slice(1);
    addSheet(wb, '每月收支（權責）', mh, monthRows('accrual'), mcols);
    addSheet(wb, '每月收支（現金）', mh.map(h => h === '其他收入' ? '其他收入／預收' : h), monthRows('cash'), mcols);
    // 原始資料表
    sheetOrder.forEach(t => {
      const rows = tables[t] || [];
      const keys = [...new Set(rows.flatMap(r => Object.keys(r)))];
      addSheet(wb, EXPORT_SHEET_NAMES[t], keys.map(k => EXPORT_FIELD_LABELS[k] ? `${EXPORT_FIELD_LABELS[k]}（${k}）` : k), rows.map(r => keys.map(k => cellValue(r[k]))));
    });
    return wb;
  });
}
function exportJson(){
  const name = downloadBackup();
  alert(`已下載「${name}」。\n\n這是完整的備份，之後可以用來還原。建議電腦和雲端硬碟各存一份。`);
}
async function exportExcel(){
  try{
    await loadExcelJS();
    const wb = buildExportWorkbook(), buf = await wb.xlsx.writeBuffer(), name = `套房管理_匯出_${stampName()}.xlsx`;
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  }catch(e){ console.error(e); alert('匯出 Excel 失敗：' + (e.message || e) + '\n\n可以先用「匯出備份（JSON）」保存資料。'); }
}

// ---------- 從備份還原 ----------
//   選「匯出備份（JSON）」的檔案 → 檢查（跟開啟程式時同一套資料檢查）→ 列出備份和目前的筆數讓使用者確認
//   → 用備份取代目前的資料、存檔（備份裡沒有的刪掉、不同的覆蓋）；舊版本的備份會照常做舊資料轉換
let pendingRestore = null;
const RESTORE_TABLES = ['tenants','leases','stays','payments','refunds','meters','readings','bills','opex','maintenance','equipment',
                        'bankAdj','recons','notes','contracts','misc','maintTemplates','opexTemplates'];
function pickRestoreFile(){
  if(!canWrite()){ alert('目前是唯讀或暫停狀態，不能還原。'); return; }
  $('#restoreFile').click();
}
const readFileText = file => new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => bad(fr.error); fr.readAsText(file); });
// 檢查備份檔：回傳不能用的原因；可以用回傳 ''
function checkBackup(b){
  if(!b || typeof b !== 'object' || !b.tables || typeof b.tables !== 'object' || Array.isArray(b.tables))
    return '找不到資料表，可能不是這個程式「匯出備份（JSON）」的檔案';
  if(b.app && b.app !== '園後街套房管理') return `這是「${b.app}」的備份`;
  for(const [t, rows] of Object.entries(b.tables)){ const p = validateTable(t, rows); if(p) return `${tableLabel(t)}：${p}`; }
  if(!Object.values(b.tables).some(rows => Array.isArray(rows) && rows.length)) return '備份裡沒有任何資料';
  return '';
}
async function readRestoreFile(file){
  if(!file) return;
  let b;
  try{ b = JSON.parse(await readFileText(file)); }
  catch(e){ alert(`「${file.name}」不是正確的備份檔（讀不懂內容）。`); return; }
  const why = checkBackup(b);
  if(why){ alert(`不能用「${file.name}」還原：\n\n${why}`); return; }
  pendingRestore = { b, name: file.name };
  openRestoreConfirm();
}
function openRestoreConfirm(){
  const { b, name } = pendingRestore, cur = toTables(data);
  const n = (tb, t) => (tb[t] || []).length;
  const rows = RESTORE_TABLES.filter(t => n(b.tables, t) || n(cur, t)).map(t => `<tr><td>${esc(EXPORT_SHEET_NAMES[t] || tableLabel(t))}</td>
    <td class="num">${n(b.tables, t)}</td><td class="num">${n(cur, t)}</td><td class="small ${n(b.tables, t) < n(cur, t) ? 'warn' : 'muted'}">${n(b.tables, t) === n(cur, t) ? '' : n(b.tables, t) < n(cur, t) ? `少 ${n(cur, t) - n(b.tables, t)} 筆` : `多 ${n(b.tables, t) - n(cur, t)} 筆`}</td></tr>`).join('');
  const when = b.exportedAt ? new Date(b.exportedAt).toLocaleString() : '（沒有記錄）';
  const broken = (b.broken || []).map(x => x.label || tableLabel(x.table));
  openModal(`
    <h3>從備份還原</h3>
    <div class="small" style="margin-bottom:8px;line-height:1.7">檔案：${esc(name)}<br>備份時間：${esc(when)}　程式版本：${b.version ? 'v' + esc(b.version) : '（沒有記錄）'}</div>
    <div class="hint-box" style="border-color:var(--bad);margin-bottom:10px"><b class="warn">目前的資料會整個被備份的內容取代</b>：備份之後新增、修改的資料都會不見。
      還原前建議先按「匯出目前的備份」留一份。</div>
    ${b.version > APP_VERSION ? `<div class="warn small" style="margin-bottom:8px">⚠ 這份備份來自比較新的程式版本（v${esc(b.version)}，目前 v${APP_VERSION}），有些資料可能用不到。</div>` : ''}
    ${broken.length ? `<div class="warn small" style="margin-bottom:8px">⚠ 這份備份當時有資料表讀不進來（${esc(broken.join('、'))}），還原後這些資料會是空的。</div>` : ''}
    <table class="mtable"><thead><tr><th>資料</th><th class="num">備份</th><th class="num">目前</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="small muted" style="margin-top:8px">上傳的合約書、照片不在備份裡：這台電腦原本就有的檔案照常可以打開，沒有的只剩清單。</div>
    <div class="form-actions">
      <button class="btn" data-act="closeModal">取消</button>
      <button class="btn" data-act="exportJson">⬇ 匯出目前的備份</button>
      <button class="btn danger" data-act="doRestore">確定還原</button>
    </div>`, true);
}
async function doRestore(){
  if(!pendingRestore) return;
  if(!canWrite()){ alert('目前是唯讀或暫停狀態，不能還原。'); return; }
  if(!confirm('最後確認：目前的資料會整個被備份的內容取代，確定還原？')) return;
  const { b, name } = pendingRestore;
  data = normalizeData(fromTables(JSON.parse(JSON.stringify(b.tables))));   // 複製一份，舊版本的備份照常做舊資料轉換
  pendingRestore = null;
  closeModal(); currentPage = 'settings'; render();
  await replaceAllTables(toTables(data));         // 整個取代已存的資料（保留備份裡的順序；備份裡沒有的刪掉）
  render();
  if(StoreState.saveError) alert('已經換成備份的資料，但存檔失敗，系統會自動重試。請看畫面上方的提示，存好之前不要關閉頁面。');
  else alert(`已從「${name}」還原。`);
}
