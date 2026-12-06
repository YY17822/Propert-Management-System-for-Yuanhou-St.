/* =========================================================
   小工具：DOM、格式、日期
   ========================================================= */
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (n === '' || n == null) ? '—' : '$' + Number(n).toLocaleString();
const show = v => (v === '' || v == null) ? '—' : esc(v);
const today = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const daysBetween = (a,b) => Math.round((new Date(b+'T00:00:00') - new Date(a+'T00:00:00')) / 86400000);
const md = d => d ? d.slice(5).replace('-','/') : '';
// 日期加幾個月（1/31 加一個月會變 2/28，不會跳到 3 月）
function addMonths(dateStr, n){
  const [y,m,d] = dateStr.split('-').map(Number);
  const last = new Date(y, m-1+n+1, 0).getDate();
  const dt = new Date(y, m-1+n, Math.min(d, last));
  return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
}
const addDays = (dateStr, n) => { const dt = new Date(dateStr+'T00:00:00'); dt.setDate(dt.getDate()+n);
  return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0'); };   // 帳款分頁目前看的月份（YYYY-MM）
const shiftMonth = (ym, n) => addMonths(ym + '-01', n).slice(0,7);
const ymText = ym => { const [y,m] = ym.split('-'); return `${y} 年 ${Number(m)} 月`; };    // 購入金額合計的日期區間（空白＝不限）

// 日期區間共用工具
const inRange = (d, from, to) => (!from && !to) ? true : (!!d && (!from || d >= from) && (!to || d <= to));
const rangeText = (from, to) => (!from && !to) ? '全部期間' : `${from || '最早'} ～ ${to || '今天以後'}`;
function presetRange(key){
  const t = today(), y = t.slice(0,4), m = t.slice(0,7);
  if(key === 'month')    return [m + '-01', addDays(addMonths(m + '-01', 1), -1)];
  if(key === 'year')     return [y + '-01-01', y + '-12-31'];
  if(key === 'lastYear') return [(y-1) + '-01-01', (y-1) + '-12-31'];
  return ['', ''];
}
