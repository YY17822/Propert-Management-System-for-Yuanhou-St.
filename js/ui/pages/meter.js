/* =========================================================
   電表／水表分頁
   ========================================================= */
// 改表之前先試算會改到哪些房客的水電費；有影響就列出來確認（含已歸檔、合約已完成的）
//   what：改了什麼（標題）；ask：最後一句問句。沒有影響回傳 null（呼叫的地方自己決定要不要再問）
function meterImpactText(kind, room, change, what, ask){
  const imp = meterChangeImpact(kind, room, change);
  if(!imp.lines.length) return null;
  return `${what}，會改到這些房客的水電費：\n\n・${imp.lines.join('\n・')}\n\n`
    + (imp.archived ? '⚠ 其中有已經結清（已歸檔、合約已完成）的帳，改了之後他的帳就對不起來了，可能要補收或退款。\n\n' : '')
    + ask;
}
function confirmMeterChange(kind, room, change, what){
  const txt = meterImpactText(kind, room, change, `修改 ${room} ${kind === 'elec' ? '電表' : '水表'}的${what}`, '初始度數／初始日期只在第一次設定表的時候填。確定要修改嗎？');
  return !txt || confirm(txt);
}
const domId = (kind, id) => kind + '_' + ROOMS.concat(['公共用電','公共用水']).indexOf(id);
// 一列抄表紀錄（卡片和歷史視窗共用）
//   billed：billedReadings() 的結果（標出沒有向房客收費的期間）；inHistory：在歷史視窗裡（編輯完回到歷史視窗）
let meterBilled = null;
function readingRow(kind, id, r, inHistory){
  const b = meterBilled, free = b && ROOMS.includes(id) && r.usage > 0 && b.rooms.has(kind + '|' + id) && !b.set.has(kind + '|' + id + '|' + r.id);
  return `<tr><td>${esc(r.date)}</td><td class="num">${r.value}</td>
    <td class="num">${r.usage==null ? '—' : r.usage<0 ? '<span class="warn">比上次小</span>' : r.usage+' 度'}
      ${r.usage!=null ? `<div class="period">${periodText(r)}</div>` : ''}
      ${free ? '<div class="small muted" title="這段期間沒有房客（空房、舊房客搬走到新房客入住之間），由房東自行負擔">沒有向房客收費</div>' : ''}</td>
    <td style="white-space:nowrap"><button class="btn sm" data-act="editReading" data-kind="${kind}" data-meter="${id}" data-id="${r.id}" ${inHistory ? 'data-back="1"' : ''}>編輯</button>
      <button class="btn sm danger" data-act="deleteReading" data-kind="${kind}" data-meter="${id}" data-id="${r.id}">刪除</button></td></tr>`;
}
const readingHead = kind => `<thead><tr><th>抄表日期</th><th class="num">度數</th><th class="num">${METER_KINDS[kind].usageName}</th><th></th></tr></thead>`;
function renderMeterPage(kind){
  const K = METER_KINDS[kind];
  meterBilled = billedReadings();
  const cards = K.list.map(id => {
    const m = meterOf(kind, id), rows = meterRows(m), last = rows[rows.length-1], d = domId(kind, id);
    return `
    <div class="meter">
      <div class="meter-head">
        <div class="room-title" style="margin:0">${K.label(id)}</div>
        <button class="btn sm" data-act="meterHistory" data-kind="${kind}" data-meter="${id}">歷史紀錄</button>
      </div>

      <div class="form meter-form">
        <label>初始度數<input type="number" min="0" data-chg="initial" data-kind="${kind}" data-meter="${id}" value="${esc(m.initial)}" placeholder="例如 1200"></label>
        <label>初始日期<input type="date" data-chg="initialDate" data-kind="${kind}" data-meter="${id}" value="${esc(m.initialDate||'')}"></label>
        <label>抄表日期<input type="date" id="md_${d}" value="${today()}"></label>
        <label>抄表度數<input type="number" min="0" id="mv_${d}" data-kind="${kind}" data-meter="${id}" placeholder="輸入度數"></label>
      </div>
      ${m.initial !== '' && m.initial != null && !m.initialDate ? '<div class="warn small" style="margin-top:6px">⚠ 有初始度數但沒填初始日期：第一期不知道從哪天算起，無法計費</div>'
        : m.initial === '' && m.readings.length ? '<div class="warn small" style="margin-top:6px">⚠ 沒有初始度數：第一筆抄表算不出用量，不會計費</div>' : ''}
      <button class="btn primary sm" style="margin-top:10px;align-self:flex-end" data-act="addReading" data-kind="${kind}" data-meter="${id}">＋ 新增抄表</button>

      <div class="latest-label">最新抄表</div>
      ${last ? `<table class="mtable">${readingHead(kind)}<tbody>${readingRow(kind, id, last)}</tbody></table>`
             : '<div class="small muted" style="padding:8px 0">尚無抄表紀錄</div>'}
    </div>`;
  }).join('');
  return `
    <div class="toolbar"><h2>${K.page}</h2><span class="muted small">共 ${K.list.length} 個${K.title}</span></div>
    <div class="meter-grid">${cards}</div>`;
}
// 歷史抄表紀錄視窗
function openMeterHistory(kind, id){
  const K = METER_KINDS[kind], m = meterOf(kind, id), rows = meterRows(m);
  meterBilled = billedReadings();
  const total = rows.reduce((a,r)=> a + (r.usage>0 ? r.usage : 0), 0);
  openModal(`
    <h3>${K.label(id)} 歷史抄表紀錄</h3>
    ${rows.length ? `
      <div class="small muted" style="margin-bottom:8px">共 ${rows.length} 筆${m.initial!=='' ? `・初始度數 ${m.initial}${m.initialDate ? `（${m.initialDate}）` : ''}` : ''}・累計${K.usageName} ${total} 度</div>
      <table class="mtable">${readingHead(kind)}<tbody>${rows.slice().reverse().map(r => readingRow(kind, id, r, true)).join('')}</tbody></table>`
      : '<div class="muted" style="padding:20px 0;text-align:center">尚無抄表紀錄</div>'}
    <div class="form-actions"><button class="btn" data-act="closeModal">關閉</button></div>`);
}
function addReading(kind, id){
  const d = domId(kind, id), date = $('#md_'+d).value, val = $('#mv_'+d).value;
  if(!date){ alert('請選擇抄表日期'); return; }
  if(val === ''){ alert('請輸入抄表度數'); return; }
  const m = meterOf(kind, id), why = readingDateBlock(m, date);
  if(why){ alert(why); return; }
  const value = Number(val), warn = readingValueWarn(m, date, value);
  if(warn && !confirm(`${date} 的度數 ${value} ${warn}，可能打錯了。\n\n確定要存嗎？`)) return;
  const rec = { id:'r'+Date.now(), date, value };
  if(m.readings.some(r => r.date > date)){              // 補登在兩筆舊抄表中間：會改到已經算好的水電費，先列出影響
    const txt = meterImpactText(kind, id, () => { m.readings.push(rec); }, `補登 ${id} ${date} 的抄表（${val} 度）`, '確定要補登嗎？');
    if(txt && !confirm(txt)) return;
  }
  m.readings.push(rec);
  save(); render();
}
// 編輯抄表：改日期、度數（存檔前先檢查，並列出會改到哪些房客的水電費）
function openEditReading(kind, id, rid, back){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid);
  openModal(`
    <h3>編輯抄表・${METER_KINDS[kind].label(id)}</h3>
    <div class="small muted" style="margin-bottom:10px">改了之後，這一筆和下一筆的用量會重算；會改到房客水電費的話，存檔前會先列出來。</div>
    <div class="form">
      <label>抄表日期<input type="date" id="er_date" value="${esc(r.date)}" ${m.initialDate ? `min="${esc(addDays(m.initialDate, 1))}"` : ''}></label>
      <label>度數<input type="number" min="0" id="er_value" value="${esc(r.value)}"></label>
    </div>
    <div class="form-actions">
      <button class="btn" data-act="${back ? 'meterHistory' : 'closeModal'}" data-kind="${kind}" data-meter="${id}">取消</button>
      <button class="btn primary" data-act="saveReading" data-kind="${kind}" data-meter="${id}" data-id="${rid}" ${back ? 'data-back="1"' : ''}>儲存</button>
    </div>`);
}
function saveReading(kind, id, rid, back){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid), date = $('#er_date').value, val = $('#er_value').value;
  const done = () => { if(back) openMeterHistory(kind, id); else closeModal(); };
  if(val === ''){ alert('請輸入度數'); return; }
  const why = readingDateBlock(m, date, rid);
  if(why){ alert(why); return; }
  const value = Number(val);
  if(date === r.date && value === r.value){ done(); return; }
  const warn = readingValueWarn(m, date, value, rid);
  if(warn && !confirm(`${date} 的度數 ${value} ${warn}，可能打錯了。\n\n確定要存嗎？`)) return;
  const from = `${r.date}・${r.value} 度`;
  const edit = () => { const x = m.readings.find(x => x.id === rid); x.date = date; x.value = value; };   // 試算會換掉物件，每次重新找
  const txt = meterImpactText(kind, id, edit, `把 ${id} 的抄表 ${from} 改成 ${date}・${value} 度`, '確定要修改嗎？');
  if(txt && !confirm(txt)) return;
  edit();
  save(); render(); done();
}
function deleteReading(kind, id, rid){
  const m = meterOf(kind, id), r = m.readings.find(x => x.id === rid);
  const txt = meterImpactText(kind, id, () => { m.readings = m.readings.filter(x => x.id !== rid); },
    `刪除 ${id} ${r.date} 的抄表紀錄（${r.value} 度）`, '確定要刪除嗎？');
  if(!confirm(txt || `確定刪除 ${r.date} 的抄表紀錄（${r.value} 度）？`)) return;
  m.readings = m.readings.filter(x => x.id !== rid);
  save(); render();
  if(!$('#modal').classList.contains('hidden')) openMeterHistory(kind, id);   // 在歷史視窗裡刪除，就更新視窗
}
