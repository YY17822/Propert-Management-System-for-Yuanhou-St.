/* =========================================================
   設定分頁
   ========================================================= */
function renderSettings(){
  const st = settingsOf();
  const sample = data.tenants.find(t => !t.archived && t.roomId);
  const chips = PLACEHOLDERS.map(([k,d]) => `<button class="ph-chip" data-act="insertPh" data-v="${k}" title="${d}">${k}</button>`).join('');
  return `
    <div class="toolbar"><h2>設定</h2></div>
    <div class="person-grid settings-grid">
      <div class="person">
        <div class="section" style="margin-top:0">收款帳號（會放進訊息的 {收款帳號}）</div>
        <div class="form">
          <label>銀行<input data-set="bankName" value="${esc(st.bankName)}" placeholder="例如：台灣銀行（004）"></label>
          <label>帳號<input data-set="bankAccount" value="${esc(st.bankAccount)}"></label>
          <label class="full">戶名<input data-set="bankHolder" value="${esc(st.bankHolder)}"></label>
        </div>
        <div class="section">提醒時機</div>
        <div class="form">
          <label>應收日前幾天開始提醒<input type="number" min="0" data-set="remindDaysBefore" value="${esc(st.remindDaysBefore)}"></label>
          <label>超過應收日幾天開始催繳<input type="number" min="1" data-set="overdueDaysAfter" value="${esc(st.overdueDaysAfter)}"></label>
          <label>租約到期前幾天開始提醒<input type="number" min="0" data-set="leaseRemindDays" value="${esc(st.leaseRemindDays)}"></label>
        </div>
        <div class="small muted" style="margin-top:8px">例如設 3 和 1：12/05 要收的錢，12/02 起出現「繳費提醒」；12/06 還沒收到就出現「催繳」。</div>
      </div>
      <div class="person">
        <div class="section" style="margin-top:0">訊息內容</div>
        <div class="small muted">點下面的標籤，可以插入到游標位置：</div>
        <div class="ph-row">${chips}</div>
        <label class="tpl-label">⏰ 繳費提醒（即將到期）<textarea data-set="tplUpcoming" class="tpl-area">${esc(st.tplUpcoming)}</textarea></label>
        <label class="tpl-label">⚠ 催繳（逾期未付）<textarea data-set="tplOverdue" class="tpl-area">${esc(st.tplOverdue)}</textarea></label>
        <div class="form-actions" style="margin-top:8px">
          <button class="btn sm" data-act="resetTemplates">恢復預設內容</button>
          ${sample ? `<button class="btn sm primary" data-act="openMessage" data-id="${sample.id}">用 ${esc(sample.name)} 預覽</button>` : ''}
        </div>
      </div>
      <div class="person">
        <div class="section" style="margin-top:0">帳單類別（「帳單」分頁用）</div>
        <div class="small muted">新增帳單時可以選的類別，順序就是下拉選單的順序。</div>
        <div class="type-list">${billTypesOf().map((tp, i, arr) => `
          <div class="type-row">${billChip(tp)}
            <span class="type-row-act">
              <button class="btn sm" data-act="moveBillType" data-v="${esc(tp)}" data-dir="-1" ${i===0?'disabled':''} title="上移">↑</button>
              <button class="btn sm" data-act="moveBillType" data-v="${esc(tp)}" data-dir="1" ${i===arr.length-1?'disabled':''} title="下移">↓</button>
              <button class="btn sm danger" data-act="removeBillType" data-v="${esc(tp)}">刪除</button></span></div>`).join('')}</div>
        <div class="inline-field" style="margin-top:8px"><input id="newBillType" class="tool-select" placeholder="新類別，例如：瓦斯費、網路費" style="flex:1">
          <button class="btn sm primary" data-act="addBillType">＋ 新增類別</button></div>
      </div>
    </div>`;
}
let lastTplArea = null;
function insertPlaceholder(ph){
  const ta = lastTplArea || $('[data-set=tplUpcoming]');
  const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0,s) + ph + ta.value.slice(e);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + ph.length;
  saveSetting(ta);
}
function saveSetting(el){
  data.settings = data.settings || {};
  const k = el.dataset.set, num = ['remindDaysBefore','overdueDaysAfter','leaseRemindDays'].includes(k);
  data.settings[k] = num ? Math.max(0, Number(el.value)||0) : el.value;
  save();
}
