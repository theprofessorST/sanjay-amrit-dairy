const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxsdg7Q_EHChIbuh7CUGH6XD8xxB3z8t-W-ssui19_5P6l0e0oMhwLyCFWo9kTGXrDY/exec';
const FALLBACK_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#1266e3"/><text x="60" y="54" text-anchor="middle" fill="#fff" font-size="38">🥛</text><text x="60" y="92" text-anchor="middle" fill="#fde68a" font-family="sans-serif" font-weight="bold" font-size="16">अमृत डेयरी</text></svg>`);

const STORE_KEY = 'sanjay_amrit_mk_v3';
const QUEUE_KEY = 'sanjay_amrit_q_v3';
const PORTAL_PHONE_KEY = 'sanjay_amrit_portal_phone';

const DAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_HI = ['जन', 'फर', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सित', 'अक्टू', 'नव', 'दिसं'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Local IST Date Helpers (No UTC shift bug)
function toLocalYMD(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseYMD(ds) {
  const [y, m, d] = String(ds || toLocalYMD()).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function fmtDayDate(ds, withYear = true) {
  const d = parseYMD(ds);
  const day = (state.lang === 'hi' ? DAYS_HI : DAYS_EN)[d.getDay()];
  const mon = (state.lang === 'hi' ? MONTHS_HI : MONTHS_EN)[d.getMonth()];
  return withYear ? `${day}, ${d.getDate()} ${mon} ${d.getFullYear()}` : `${day}, ${d.getDate()} ${mon}`;
}
function fmtMonthLabel(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  const mon = (state.lang === 'hi' ? MONTHS_HI : MONTHS_EN)[(m || 1) - 1];
  return `${mon} ${y}`;
}

let state = {
  apiUrl: DEFAULT_API_URL,
  lang: 'hi',
  role: 'owner',
  periodMode: 'daily',         // 'daily' | 'monthly'
  viewDate: toLocalYMD(),      // YYYY-MM-DD (Date & Day wise)
  viewMonth: toLocalYMD().slice(0, 7),
  homeFilter: 'all',
  customers: [], entries: [], payments: [], expenses: [],
  settings: {
    businessName: 'संजय अमृत डेयरी', tagline: 'शुद्धता हमारी पहचान',
    phone: '9140606330', address: '', upiId: '9140606330@ybl',
    receiverName: 'Sanjay Singh Kushwaha', ownerPin: '0000', deliveryPin: '1234', logoUrl: 'logo.png'
  }
};

let selectedCustomerId = null, currentSlipCustomerId = null, trendChartInst = null;
let portalData = { customers: [], entries: [], payments: [], settings: {} };
let portalActiveCustomerId = null, portalMonth = toLocalYMD().slice(0, 7);
let modalCustType = 'Sell', modalEntryMode = 'Credit', selectedExpCat = 'Khal';

const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nowTimeStr = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
const fmtRs = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));

// =========================================================================
// INIT & MODAL INJECTION (Keeps index.html tiny!)
// =========================================================================
window.addEventListener('DOMContentLoaded', () => {
  injectModals();
  loadLocalState();

  const params = new URLSearchParams(window.location.search);
  if (params.get('portal') === 'customer') return startCustomerPortalMode(null, params.get('phone'));
  if (params.get('passbook')) return startCustomerPortalMode(params.get('passbook'), null);

  applyBranding();
  applyRoleUI();
  renderAll();
  syncFromCloud();

  window.addEventListener('online', flushOfflineQueue);
  window.addEventListener('offline', () => setSyncText('Offline'));
});

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      state = { ...state, ...p, settings: { ...state.settings, ...(p.settings || {}) } };
    }
    if (!state.apiUrl) state.apiUrl = DEFAULT_API_URL;
    if (!state.viewDate) state.viewDate = toLocalYMD();
    state.viewMonth = state.viewDate.slice(0, 7);
  } catch (e) {}
}
const saveLocalState = () => localStorage.setItem(STORE_KEY, JSON.stringify(state));
const getQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
const setQueue = (q) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
const setSyncText = (t) => { const el = document.getElementById('syncText'); if (el) el.textContent = t; };

// =========================================================================
// DATE & DAY-WISE PERIOD CONTROLS
// =========================================================================
function setPeriodMode(mode) {
  state.periodMode = mode;
  saveLocalState();
  renderAll();
}

function stepPeriod(delta) {
  if (state.periodMode === 'daily') {
    const d = parseYMD(state.viewDate);
    d.setDate(d.getDate() + delta);
    state.viewDate = toLocalYMD(d);
    state.viewMonth = state.viewDate.slice(0, 7);
  } else {
    const [y, m] = state.viewMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    state.viewMonth = toLocalYMD(d).slice(0, 7);
    state.viewDate = state.viewMonth + '-01';
  }
  renderAll();
}

function jumpToDate(val) {
  if (!val) return;
  state.viewDate = val;
  state.viewMonth = val.slice(0, 7);
  state.periodMode = 'daily';
  renderAll();
}

function jumpToToday() {
  state.viewDate = toLocalYMD();
  state.viewMonth = state.viewDate.slice(0, 7);
  renderAll();
}

// =========================================================================
// CLOUD SYNC
// =========================================================================
async function pushToCloud(op) {
  saveLocalState();
  if (!navigator.onLine) { const q = getQueue(); q.push(op); setQueue(q); return setSyncText(`Q(${q.length})`); }
  setSyncText('Sync...');
  try {
    const r = await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(op) });
    const j = await r.json();
    if (j.ok) setSyncText('Synced'); else throw new Error(j.error);
  } catch (e) { const q = getQueue(); q.push(op); setQueue(q); setSyncText(`Saved(${q.length})`); }
}

async function flushOfflineQueue() {
  const q = getQueue(); if (!q.length || !navigator.onLine) return;
  try {
    const r = await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'batchSync', ops: q }) });
    if ((await r.json()).ok) { setQueue([]); syncFromCloud(); }
  } catch (e) {}
}

async function syncFromCloud() {
  if (!state.apiUrl || !navigator.onLine) return;
  await flushOfflineQueue();
  setSyncText('Sync...');
  try {
    const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
    if (j.ok) {
      state.customers = j.customers || []; state.entries = j.entries || [];
      state.payments = j.payments || []; state.expenses = j.expenses || [];
      if (j.settings && Object.keys(j.settings).length) state.settings = { ...state.settings, ...j.settings };
      saveLocalState(); applyBranding(); renderAll(); setSyncText('Synced');
    }
  } catch (e) { setSyncText('Backup'); }
}
function manualSync() { syncFromCloud(); showToast('☁️ Cloud Sync हो रहा है...'); }

// =========================================================================
// CALCULATIONS
// =========================================================================
function getCustomerRate(c, mt) {
  if (!c) return 50;
  return mt === 'Buffalo' ? Number(c.rateBuffalo || 65) : (mt === 'Other' ? Number(c.rateOther || 55) : Number(c.rateCow || 50));
}

function calcBalances(customers, entries, payments, custId, ym) {
  const c = customers.find(x => String(x.id) === String(custId));
  const opening = Number(c?.openingBal || 0);
  let prevBill = 0, prevPaid = 0, monthQty = 0, monthAmt = 0, monthPaid = 0, monthCash = 0;
  entries.forEach(e => {
    if (String(e.customerId) !== String(custId)) return;
    const m = String(e.date).slice(0, 7), tot = Number(e.total || 0);
    if (m < ym) { prevBill += tot; if (e.mode === 'Cash') prevPaid += tot; }
    else if (m === ym) { monthQty += Number(e.qty || 0); monthAmt += tot; if (e.mode === 'Cash') monthCash += tot; }
  });
  payments.forEach(p => {
    if (String(p.customerId) !== String(custId)) return;
    const m = String(p.date).slice(0, 7), amt = Number(p.amount || 0);
    if (m < ym) prevPaid += amt; else if (m === ym) monthPaid += amt;
  });
  const prevBalance = opening + prevBill - prevPaid;
  const totalPaidThisMonth = monthPaid + monthCash;
  const netDue = prevBalance + (monthAmt - totalPaidThisMonth);
  return { prevBalance, monthQty, monthAmt, totalPaidThisMonth, monthDue: monthAmt - totalPaidThisMonth, netDue };
}
const getCustomerBalances = (cid, ym) => calcBalances(state.customers, state.entries, state.payments, cid, ym);

// =========================================================================
// RENDERING
// =========================================================================
function renderAll() {
  renderHome();
  if (selectedCustomerId) renderCustomerDetail(selectedCustomerId);
  renderReports();
  renderExpenses();
  fillSettingsForm();
}

function applyBranding() {
  const s = state.settings, logo = s.logoUrl || 'logo.png';
  ['headerLogo', 'drawerLogo', 'slipLogo', 'plLogo', 'pbLogo'].forEach(id => { const el = document.getElementById(id); if (el) el.src = logo; });
  ['hdrBizName', 'drwBizName', 'plBizName'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = s.businessName; });
  ['drwTagline', 'plTagline'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = s.tagline; });
}

function setHomeFilter(f, btn) {
  state.homeFilter = f;
  btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderHome();
}

function renderHome() {
  const isDaily = state.periodMode === 'daily';
  const vd = state.viewDate, ym = state.viewMonth, today = toLocalYMD();

  document.getElementById('periodModeSelect').value = state.periodMode;
  document.getElementById('periodPicker').value = vd;
  document.getElementById('periodLabel').textContent = isDaily ? fmtDayDate(vd, true) : fmtMonthLabel(ym);
  document.getElementById('jumpTodayBtn').style.display = (isDaily && vd !== today) ? 'inline-block' : 'none';
  document.getElementById('sumMilkLbl').textContent = isDaily ? (vd === today ? 'आज का दूध' : 'उस दिन का दूध') : 'माह का दूध';
  document.getElementById('sumAmtLbl').textContent = isDaily ? (vd === today ? 'आज का बिल' : 'उस दिन का बिल') : 'माह का बिल';
  document.getElementById('userCountBadge').textContent = `${state.customers.length} Users`;

  // Compute totals (Daily or Monthly) + Overall Outstanding
  let totMilk = 0, totAmt = 0, totPaid = 0, totOut = 0;
  state.customers.forEach(c => {
    const b = getCustomerBalances(c.id, ym);
    totOut += b.netDue;
    if (!isDaily) { totMilk += b.monthQty; totAmt += b.monthAmt; totPaid += b.totalPaidThisMonth; }
  });

  if (isDaily) {
    state.entries.forEach(e => {
      if (e.date !== vd) return;
      totMilk += Number(e.qty || 0);
      totAmt += Number(e.total || 0);
      if (e.mode === 'Cash') totPaid += Number(e.total || 0);
    });
    state.payments.forEach(p => { if (p.date === vd) totPaid += Number(p.amount || 0); });
  }

  document.getElementById('sumMilk').textContent = totMilk.toFixed(2) + ' L';
  document.getElementById('sumAmount').textContent = fmtRs(totAmt);
  document.getElementById('sumPaid').textContent = fmtRs(totPaid);
  document.getElementById('sumDue').textContent = fmtRs(Math.max(0, totAmt - totPaid));
  document.getElementById('sumOutstanding').textContent = fmtRs(totOut);

  // Selected Date Buy vs Sell strip
  let tBuy = 0, tSell = 0;
  state.entries.forEach(e => {
    if (e.date !== vd || e.category !== 'Milk') return;
    const c = state.customers.find(x => String(x.id) === String(e.customerId));
    if (c?.type === 'Buy') tBuy += Number(e.qty || 0); else tSell += Number(e.qty || 0);
  });
  document.getElementById('balDateLbl').textContent = vd === today ? 'आज' : fmtDayDate(vd, false);
  document.getElementById('todayBuyL').textContent = tBuy.toFixed(1) + 'L';
  document.getElementById('todaySellL').textContent = tSell.toFixed(1) + 'L';

  // Filter & Sort Customers
  const q = (document.getElementById('homeSearch').value || '').toLowerCase();
  const sortMode = document.getElementById('homeSort').value;
  let list = state.customers.filter(c => {
    if (state.homeFilter !== 'all' && c.type !== state.homeFilter) return false;
    return (c.name || '').toLowerCase().includes(q) || String(c.phone || '').includes(q);
  }).map(c => {
    const b = getCustomerBalances(c.id, ym);
    const dayEns = state.entries.filter(e => String(e.customerId) === String(c.id) && e.date === vd);
    const lastEn = state.entries.filter(e => String(e.customerId) === String(c.id)).sort((a,b) => (b.date+(b.createdAt||'')).localeCompare(a.date+(a.createdAt||'')))[0];
    return { c, b, dayEns, lastEn };
  });

  if (sortMode === 'due') list.sort((a,b) => b.b.netDue - a.b.netDue);
  else if (sortMode === 'name') list.sort((a,b) => (a.c.name||'').localeCompare(b.c.name||''));
  else list.sort((a,b) => (b.lastEn?.createdAt || b.c.createdAt || '').localeCompare(a.lastEn?.createdAt || a.c.createdAt || ''));

  const box = document.getElementById('customerList');
  if (!list.length) { box.innerHTML = `<div style="text-align:center;padding:28px;color:var(--muted);font-size:13px">कोई ग्राहक नहीं मिला। नीचे <strong>+ Add User</strong> दबाएं।</div>`; return; }

  box.innerHTML = list.map(({ c, b, dayEns, lastEn }) => {
    const isPaused = c.status === 'Paused';
    let subLine = '';
    if (isDaily) {
      if (dayEns.length) {
        const dQty = dayEns.reduce((s, e) => s + Number(e.qty || 0), 0);
        const dTot = dayEns.reduce((s, e) => s + Number(e.total || 0), 0);
        const parts = dayEns.map(e => `${e.shift === 'Morning' ? '☀️' : '🌙'}${e.qty}L`).join(' ');
        subLine = `<span class="c-green" style="font-weight:700">${parts} (${fmtRs(dTot)})</span>`;
      } else {
        subLine = isPaused ? `<span class="c-amber">⏸ छुट्टी पर</span>` : `<span>${fmtDayDate(vd, false)}: एंट्री बाकी</span>`;
      }
    } else {
      subLine = lastEn ? `${fmtDayDate(lastEn.date, false)} • ${lastEn.qty}L` : (c.phone || 'New User');
    }

    return `<div class="mk-cust-row">
      <div class="mk-cust-left" onclick="openCustomerDetail('${c.id}')">
        <div class="mk-avatar ${c.type === 'Buy' ? 'buy' : ''} ${isPaused ? 'paused' : ''}">
          ${(c.name || '?').charAt(0).toUpperCase()}<span class="mk-dot ${isPaused ? 'paused' : ''}"></span>
        </div>
        <div class="min-w0">
          <div class="mk-cust-name">${escapeHtml(c.name)}</div>
          <div class="mk-cust-time">${subLine}</div>
        </div>
      </div>
      <div class="mk-cust-right">
        <div class="mk-due-lbl ${b.netDue <= 0 ? 'adv' : ''}">${b.netDue >= 0 ? 'Due: ' : 'Adv: '}${fmtRs(Math.abs(b.netDue))}</div>
        <button class="mk-add-btn" onclick="openEntryModal('${c.id}', null, '${vd}')">+ Add</button>
      </div>
    </div>`;
  }).join('');
}

// 1-Click Auto Entry for Selected Date!
function runAutoEntry(shift) {
  const vd = state.viewDate, tm = nowTimeStr(), created = [];
  state.customers.forEach(c => {
    if (c.status === 'Paused') return;
    const qty = Number(shift === 'Morning' ? c.morningQty : c.eveningQty);
    if (!qty || qty <= 0) return;
    if (state.entries.some(e => String(e.customerId) === String(c.id) && e.date === vd && e.shift === shift && e.category === 'Milk')) return;
    const rate = getCustomerRate(c, c.milkType);
    const entry = {
      id: uid('en'), customerId: c.id, date: vd, time: tm, shift, mode: 'Credit',
      category: 'Milk', milkType: c.milkType || 'Cow', qty, rate,
      total: Number((qty * rate).toFixed(2)), remarks: `Auto Entry (${shift})`, isAuto: true, createdAt: new Date().toISOString()
    };
    state.entries.push(entry); created.push(entry);
  });
  if (!created.length) return showToast(`${fmtDayDate(vd, false)} की ${shift} ऑटो-एंट्री पहले से हो चुकी है`);
  pushToCloud({ action: 'bulkEntries', data: created });
  renderAll();
  showToast(`⚡ ${fmtDayDate(vd, false)}: ${created.length} ऑटो-एंट्री हो गईं!`);
}

// =========================================================================
// CUSTOMER DETAIL
// =========================================================================
function openCustomerDetail(cid) { selectedCustomerId = cid; switchView('customer'); renderCustomerDetail(cid); }
function setCustSubTab(tab, btn) {
  btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  ['list', 'calendar', 'payments'].forEach(t => document.getElementById('custTab-' + t).style.display = (t === tab) ? 'block' : 'none');
}
function renderCustomerDetail(cid) {
  const c = state.customers.find(x => String(x.id) === String(cid));
  if (!c) return switchView('home');
  const ym = state.viewMonth, b = getCustomerBalances(cid, ym);
  document.getElementById('detAvatar').textContent = (c.name || '?').charAt(0).toUpperCase();
  document.getElementById('detName').textContent = c.name;
  document.getElementById('detRateChip').textContent = `${c.milkType} ₹${getCustomerRate(c, c.milkType)} ✎`;
  document.getElementById('detCallLink').href = c.phone ? 'tel:+91' + c.phone : '#';
  document.getElementById('detTypeBadge').textContent = c.type === 'Buy' ? '• Milk Seller (Buy)' : '• Milk Buyer (Sell)';
  document.getElementById('detPeriodLabel').textContent = fmtMonthLabel(ym);
  document.getElementById('custStatusToggleBtn').textContent = c.status === 'Paused' ? '▶ चालू' : '⏸ छुट्टी';

  document.getElementById('detMonthQty').textContent = b.monthQty.toFixed(2) + ' L';
  document.getElementById('detMonthAmt').textContent = fmtRs(b.monthAmt);
  document.getElementById('detNetDue').textContent = fmtRs(b.netDue);
  document.getElementById('detMonthPaid').textContent = fmtRs(b.totalPaidThisMonth);
  document.getElementById('detPrevBal').textContent = fmtRs(b.prevBalance);
  document.getElementById('detOutPill').textContent = fmtRs(b.netDue);

  const entries = state.entries.filter(e => String(e.customerId) === String(cid) && String(e.date).startsWith(ym))
    .sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
  document.getElementById('detEntryCount').textContent = entries.length;
  document.getElementById('custTab-list').innerHTML = entries.length ? entries.map(e => renderEntryRowHTML(e, cid, true)).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस माह कोई एंट्री नहीं</div>`;

  renderVisualCalendar('visualCalendar', state.customers, state.entries, cid, ym, true);
  const pays = state.payments.filter(p => String(p.customerId) === String(cid)).sort((a,b) => b.date.localeCompare(a.date));
  document.getElementById('custTab-payments').innerHTML = pays.length ? pays.map(p => `
    <div class="mk-entry-row">
      <div><div class="c-green" style="font-weight:800">+ ${fmtRs(p.amount)} (${p.mode})</div><div class="muted-xs">${fmtDayDate(p.date, true)} ${p.note ? '• ' + escapeHtml(p.note) : ''}</div></div>
      <button class="btn btn-soft-red btn-sm owner-only" onclick="deletePayment('${p.id}')">🗑</button>
    </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">कोई पेमेंट नहीं</div>`;
}

function renderEntryRowHTML(e, cid, editable) {
  const ribCls = e.milkType === 'Buffalo' ? 'buf' : (e.milkType === 'Other' ? 'oth' : '');
  const ribText = e.category === 'Milk' ? (e.milkType || 'COW').slice(0, 3).toUpperCase() : e.category.slice(0, 4).toUpperCase();
  const clk = editable ? `onclick="openEntryModal('${cid}', '${e.id}')"` : '';
  return `<div class="mk-entry-row">
    <div class="row-flex" style="flex:1">
      <div class="mk-qty-tile" ${clk}>
        <span class="mk-ribbon ${ribCls}">${ribText}</span>
        <div class="mk-qty-big">${e.qty} L</div><div class="mk-qty-rate">₹${e.rate}/L</div>
      </div>
      <div class="min-w0" style="cursor:pointer" ${clk}>
        <div style="font-size:14px;font-weight:800">${fmtDayDate(e.date, false)} <span class="muted-xs">| ${e.time || ''}</span></div>
        <div><span class="mk-shift-chip">${e.shift === 'Morning' ? '☀️ सुबह' : '🌙 शाम'}</span>${e.isAuto ? '<span class="mk-auto-tag">Auto</span>' : ''}</div>
        ${e.remarks ? `<div class="muted-xs">${escapeHtml(e.remarks)}</div>` : ''}
      </div>
    </div>
    <div style="text-align:right;flex-shrink:0">
      <div class="c-green" style="font-size:15.5px;font-weight:800">${fmtRs(e.total)}</div>
      ${editable ? `<button class="mk-pill-act wa" style="margin-top:5px;padding:3px 8px;font-size:11px" onclick="shareSingleEntryWA('${e.id}')">Share</button>` : ''}
    </div>
  </div>`;
}

function renderVisualCalendar(containerId, customers, entries, cid, ym, clickable) {
  const c = customers.find(x => String(x.id) === String(cid));
  const fixedTotal = Number(c?.morningQty || 0) + Number(c?.eveningQty || 0);
  const [y, m] = ym.split('-').map(Number);
  const firstDay = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
  const dayMap = {};
  entries.forEach(e => {
    if (String(e.customerId) !== String(cid) || !String(e.date).startsWith(ym)) return;
    const d = Number(e.date.slice(8, 10)); dayMap[d] = (dayMap[d] || 0) + Number(e.qty || 0);
  });
  let html = DAYS_HI.map(h => `<div class="cal-head">${h}</div>`).join('');
  for (let i = 0; i < firstDay; i++) html += `<div></div>`;
  const td = toLocalYMD();
  for (let d = 1; d <= days; d++) {
    const dStr = `${ym}-${String(d).padStart(2, '0')}`, hasKey = d in dayMap, qty = dayMap[d] || 0;
    let cls = '';
    if (hasKey && qty > 0) cls = (fixedTotal > 0 && Math.abs(qty - fixedTotal) > 0.01) ? 'yellow' : 'green';
    else if ((hasKey && qty === 0) || (dStr < td && !hasKey && fixedTotal > 0)) cls = 'red';
    html += `<div class="cal-day ${cls}" ${clickable ? `onclick="openEntryModal('${cid}', null, '${dStr}')"` : ''}><span class="d-num">${d}</span><span class="d-qty">${hasKey ? (qty > 0 ? qty + 'L' : 'नागा') : ''}</span></div>`;
  }
  document.getElementById(containerId).innerHTML = html;
}

function toggleCustomerPause() {
  const c = state.customers.find(x => String(x.id) === String(selectedCustomerId)); if (!c) return;
  c.status = c.status === 'Paused' ? 'Active' : 'Paused';
  pushToCloud({ action: 'saveCustomer', data: c }); renderAll();
  showToast(c.status === 'Paused' ? 'ग्राहक छुट्टी पर सेट हुआ' : 'ग्राहक फिर चालू हुआ');
}

// =========================================================================
// CUSTOMER PASSBOOK PORTAL (1-LINK + MOBILE LOGIN)
// =========================================================================
const getUniversalPortalUrl = () => `${window.location.origin}${window.location.pathname}?portal=customer`;
function openPassbookPortalLinkModal() {
  const url = getUniversalPortalUrl();
  document.getElementById('universalPortalUrl').value = url;
  const box = document.getElementById('portalQR'); box.innerHTML = '';
  new QRCode(box, { text: url, width: 165, height: 165 });
  openModal('modal-portal-share');
}
function copyUniversalPortalLink() { navigator.clipboard.writeText(getUniversalPortalUrl()); showToast('📋 पासबुक लिंक कॉपी हो गया!'); }
function shareUniversalPortalWA() {
  openWhatsApp('', `*${state.settings.businessName}* (${state.settings.tagline})\n\n📖 *अपना दूध खाता व दैनिक हिसाब ऑनलाइन देखें!*\nइस लिंक पर क्लिक करके अपना 10 अंकों का मोबाइल नंबर डालें:\n${getUniversalPortalUrl()}`);
}

async function startCustomerPortalMode(directCid, presetPhone) {
  document.getElementById('mainBottomNav').style.display = 'none';
  document.querySelectorAll('.mk-icon-action').forEach(b => b.style.display = 'none');
  switchView('passbook');

  if (directCid) {
    document.getElementById('pbSwitchBtn').style.display = 'none';
    try {
      const j = await (await fetch(`${state.apiUrl}?action=passbook&cid=${encodeURIComponent(directCid)}&t=${Date.now()}`)).json();
      if (j.ok) return loadPortalResponse(j);
    } catch (e) {}
  }
  const saved = presetPhone || localStorage.getItem(PORTAL_PHONE_KEY) || '';
  document.getElementById('portalLoginBox').style.display = 'block';
  if (saved) { document.getElementById('portalPhoneInput').value = saved; lookupPassbookByPhone(); }
}

async function lookupPassbookByPhone() {
  const phone = document.getElementById('portalPhoneInput').value.replace(/\D/g, '').slice(-10);
  const errEl = document.getElementById('portalLoginErr'), btn = document.getElementById('portalLoginBtn');
  errEl.style.display = 'none';
  if (phone.length < 10) { errEl.textContent = '10 अंकों का सही मोबाइल नंबर डालें'; errEl.style.display = 'block'; return; }
  btn.textContent = 'खाता खोजा जा रहा है...'; btn.disabled = true;
  try {
    const j = await (await fetch(`${state.apiUrl}?action=passbookByPhone&phone=${phone}&t=${Date.now()}`)).json();
    if (!j.ok) { errEl.textContent = j.error || 'इस नंबर से कोई खाता नहीं मिला'; errEl.style.display = 'block'; }
    else { localStorage.setItem(PORTAL_PHONE_KEY, phone); loadPortalResponse(j); }
  } catch (e) { errEl.textContent = 'नेटवर्क समस्या! दोबारा प्रयास करें।'; errEl.style.display = 'block'; }
  finally { btn.textContent = '📖 मेरा खाता देखें'; btn.disabled = false; }
}

function loadPortalResponse(j) {
  portalData = { customers: j.customers || [], entries: j.entries || [], payments: j.payments || [], settings: { ...state.settings, ...(j.settings || {}) } };
  state.settings = portalData.settings; applyBranding();
  document.getElementById('portalLoginBox').style.display = 'none';
  document.getElementById('portalDashBox').style.display = 'block';
  const multi = document.getElementById('pbMultiSelectWrap'), sel = document.getElementById('pbAccountSelect');
  if (portalData.customers.length > 1) { multi.style.display = 'block'; sel.innerHTML = portalData.customers.map(c => `<option value="${c.id}">${escapeHtml(c.name)} (${c.type})</option>`).join(''); }
  else multi.style.display = 'none';
  portalActiveCustomerId = portalData.customers[0].id;
  renderPortalDashboard();
}
function selectPortalAccount(cid) { portalActiveCustomerId = cid; renderPortalDashboard(); }
function changePortalMonth(delta) {
  const [y, m] = portalMonth.split('-').map(Number);
  portalMonth = toLocalYMD(new Date(y, m - 1 + delta, 1)).slice(0, 7);
  renderPortalDashboard();
}
function setPbTab(tab, btn) {
  btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  ['entries', 'cal', 'pays'].forEach(t => document.getElementById('pbTab-' + t).style.display = (t === tab) ? 'block' : 'none');
}
function logoutPortal() {
  localStorage.removeItem(PORTAL_PHONE_KEY);
  document.getElementById('portalDashBox').style.display = 'none';
  document.getElementById('portalLoginBox').style.display = 'block';
  document.getElementById('portalPhoneInput').value = '';
}
function renderPortalDashboard() {
  const c = portalData.customers.find(x => String(x.id) === String(portalActiveCustomerId)); if (!c) return;
  const b = calcBalances(portalData.customers, portalData.entries, portalData.payments, c.id, portalMonth);
  document.getElementById('pbCustName').textContent = c.name;
  document.getElementById('pbCustSub').textContent = `📞 ${c.phone} • ${c.milkType} ₹${getCustomerRate(c, c.milkType)}/L`;
  document.getElementById('pbMonthLabel').textContent = fmtMonthLabel(portalMonth);
  document.getElementById('pbMilk').textContent = b.monthQty.toFixed(2) + ' L';
  document.getElementById('pbAmt').textContent = fmtRs(b.monthAmt);
  document.getElementById('pbDue').textContent = fmtRs(b.netDue);
  document.getElementById('pbPrev').textContent = fmtRs(b.prevBalance);
  document.getElementById('pbPaid').textContent = fmtRs(b.totalPaidThisMonth);

  state.customers = portalData.customers; state.entries = portalData.entries; state.payments = portalData.payments; state.viewMonth = portalMonth;
  const upi = buildUpiUrl(b.netDue > 0 ? b.netDue : 0, `Milk Bill ${c.name}`);
  document.getElementById('pbUpiPayBtn').href = upi;
  const qr = document.getElementById('pbQR'); qr.innerHTML = '';
  if (state.settings.upiId && b.netDue > 0) new QRCode(qr, { text: upi, width: 125, height: 125 });

  const entries = portalData.entries.filter(e => String(e.customerId) === String(c.id) && String(e.date).startsWith(portalMonth)).sort((a,b) => b.date.localeCompare(a.date));
  document.getElementById('pbTab-entries').innerHTML = entries.length ? entries.map(e => renderEntryRowHTML(e, c.id, false)).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस माह कोई लेन-देन नहीं</div>`;
  renderVisualCalendar('pbCalendar', portalData.customers, portalData.entries, c.id, portalMonth, false);
  const pays = portalData.payments.filter(p => String(p.customerId) === String(c.id)).sort((a,b) => b.date.localeCompare(a.date));
  document.getElementById('pbTab-pays').innerHTML = pays.length ? pays.map(p => `<div class="mk-entry-row"><div><strong class="c-green">+ ${fmtRs(p.amount)}</strong> (${p.mode})</div><div class="muted-xs">${fmtDayDate(p.date, true)}</div></div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">कोई जमा एंट्री नहीं</div>`;
}

// =========================================================================
// CRUD: CUSTOMERS, ENTRIES, PAYMENTS, EXPENSES
// =========================================================================
function setCustType(t) { modalCustType = t; document.getElementById('cTypeSell').classList.toggle('active', t === 'Sell'); document.getElementById('cTypeBuy').classList.toggle('active', t === 'Buy'); }
function openCustomerModal(cid = null) {
  const c = cid ? state.customers.find(x => String(x.id) === String(cid)) : null;
  document.getElementById('custModalTitle').textContent = c ? 'Edit Profile' : 'Add New User';
  document.getElementById('cId').value = c ? c.id : ''; setCustType(c ? c.type : 'Sell');
  document.getElementById('cName').value = c ? c.name : ''; document.getElementById('cPhone').value = c ? c.phone : '';
  document.getElementById('cRateCow').value = c ? c.rateCow : 50; document.getElementById('cRateBuf').value = c ? c.rateBuffalo : 65;
  document.getElementById('cRateOther').value = c ? c.rateOther : 55; document.getElementById('cMilkType').value = c ? c.milkType : 'Cow';
  document.getElementById('cMornQty').value = c ? c.morningQty : 0; document.getElementById('cEveQty').value = c ? c.eveningQty : 0;
  document.getElementById('cOpenBal').value = c ? c.openingBal : 0; document.getElementById('cStatus').value = c ? c.status : 'Active';
  openModal('modal-customer');
}
function saveCustomerForm() {
  const name = document.getElementById('cName').value.trim(); if (!name) return showToast('नाम लिखें');
  const id = document.getElementById('cId').value || uid('c');
  const rec = {
    id, name, phone: document.getElementById('cPhone').value.replace(/\D/g, '').slice(-10),
    type: modalCustType, milkType: document.getElementById('cMilkType').value,
    rateCow: Number(document.getElementById('cRateCow').value || 50), rateBuffalo: Number(document.getElementById('cRateBuf').value || 65),
    rateOther: Number(document.getElementById('cRateOther').value || 55), morningQty: Number(document.getElementById('cMornQty').value || 0),
    eveningQty: Number(document.getElementById('cEveQty').value || 0), openingBal: Number(document.getElementById('cOpenBal').value || 0),
    status: document.getElementById('cStatus').value, address: '', createdAt: new Date().toISOString()
  };
  const i = state.customers.findIndex(x => String(x.id) === String(id));
  if (i >= 0) state.customers[i] = rec; else state.customers.push(rec);
  pushToCloud({ action: 'saveCustomer', data: rec }); closeModal('modal-customer'); renderAll(); showToast('✅ ग्राहक सेव हुआ');
}
function deleteCurrentCustomer() {
  if (!confirm('ग्राहक हटाएं?')) return;
  state.customers = state.customers.filter(x => String(x.id) !== String(selectedCustomerId));
  pushToCloud({ action: 'deleteCustomer', id: selectedCustomerId }); selectedCustomerId = null; switchView('home'); renderAll();
}

function setEntryMode(m) { modalEntryMode = m; document.getElementById('eModeCredit').classList.toggle('active', m === 'Credit'); document.getElementById('eModeCash').classList.toggle('active', m === 'Cash'); }
function openEntryModal(cid, entryId = null, presetDate = null) {
  const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
  const e = entryId ? state.entries.find(x => String(x.id) === String(entryId)) : null;
  document.getElementById('entryModalTitle').textContent = e ? 'Edit Entry' : 'Add Entry';
  document.getElementById('entryCustLabel').textContent = `${c.name} • ₹${getCustomerRate(c, c.milkType)}/L`;
  document.getElementById('eId').value = e ? e.id : ''; document.getElementById('eCustId').value = cid;
  setEntryMode(e ? e.mode : 'Credit');
  const hr = new Date().getHours();
  document.getElementById('eDate').value = e ? e.date : (presetDate || state.viewDate || toLocalYMD());
  updateEntryDayPreview();
  document.getElementById('eShift').value = e ? e.shift : (hr < 14 ? 'Morning' : 'Evening');
  document.getElementById('eCategory').value = e ? e.category : 'Milk';
  document.getElementById('eMilkType').value = e ? e.milkType : (c.milkType || 'Cow');
  document.getElementById('eQty').value = e ? e.qty : ((hr < 14 ? c.morningQty : c.eveningQty) || 1);
  document.getElementById('eRate').value = e ? e.rate : getCustomerRate(c, c.milkType);
  document.getElementById('eRemarks').value = e ? (e.remarks || '') : '';
  document.getElementById('eSendWA').checked = false;
  document.getElementById('eDeleteBtn').style.display = e ? 'inline-flex' : 'none';
  onEntryItemChange(true); calcEntryTotal(); openModal('modal-entry');
}
function updateEntryDayPreview() {
  const ds = document.getElementById('eDate').value;
  document.getElementById('eDayPreview').textContent = ds ? fmtDayDate(ds, true) : '';
}
function onEntryItemChange(keepRate = false) {
  const cat = document.getElementById('eCategory').value;
  document.getElementById('eMilkTypeWrap').style.display = cat === 'Milk' ? 'block' : 'none';
  if (!keepRate) {
    if (cat === 'Milk') onEntryMilkTypeChange();
    else document.getElementById('eRate').value = { Curd: 80, Ghee: 700, Paneer: 360, Khoya: 400 }[cat] || 100;
    calcEntryTotal();
  }
}
function onEntryMilkTypeChange() {
  const c = state.customers.find(x => String(x.id) === String(document.getElementById('eCustId').value));
  document.getElementById('eRate').value = getCustomerRate(c, document.getElementById('eMilkType').value);
  calcEntryTotal();
}
function setQuickQty(v) { document.getElementById('eQty').value = v; if (v === 0) document.getElementById('eRemarks').value = 'नागा (Absent)'; calcEntryTotal(); }
function calcEntryTotal() { document.getElementById('eTotal').value = (Number(document.getElementById('eQty').value || 0) * Number(document.getElementById('eRate').value || 0)).toFixed(2); }
function saveEntryForm() {
  const id = document.getElementById('eId').value || uid('en');
  const qty = Number(document.getElementById('eQty').value || 0), rate = Number(document.getElementById('eRate').value || 0);
  const rec = {
    id, customerId: document.getElementById('eCustId').value, date: document.getElementById('eDate').value,
    time: nowTimeStr(), shift: document.getElementById('eShift').value, mode: modalEntryMode,
    category: document.getElementById('eCategory').value, milkType: document.getElementById('eMilkType').value,
    qty, rate, total: Number((qty * rate).toFixed(2)), remarks: document.getElementById('eRemarks').value.trim(),
    isAuto: false, createdAt: new Date().toISOString()
  };
  const i = state.entries.findIndex(x => String(x.id) === String(id));
  if (i >= 0) state.entries[i] = rec; else state.entries.push(rec);
  pushToCloud({ action: 'saveEntry', data: rec }); closeModal('modal-entry'); renderAll(); showToast('✅ एंट्री सेव हुई');
  if (document.getElementById('eSendWA').checked) shareSingleEntryWA(id);
}
function deleteEditingEntry() {
  const id = document.getElementById('eId').value; if (!id || !confirm('एंट्री हटाएं?')) return;
  state.entries = state.entries.filter(x => String(x.id) !== String(id));
  pushToCloud({ action: 'deleteEntry', id }); closeModal('modal-entry'); renderAll();
}

function openPaymentModal(cid) {
  const b = getCustomerBalances(cid, state.viewMonth);
  document.getElementById('pCustId').value = cid;
  document.getElementById('payDueBadge').textContent = `Due: ${fmtRs(b.netDue)}`;
  document.getElementById('pAmount').value = b.netDue > 0 ? Math.round(b.netDue) : '';
  document.getElementById('pDate').value = state.viewDate || toLocalYMD();
  document.getElementById('pNote').value = ''; openModal('modal-payment');
}
function savePaymentForm() {
  const amt = Number(document.getElementById('pAmount').value || 0); if (amt <= 0) return showToast('सही राशि डालें');
  const cid = document.getElementById('pCustId').value;
  const rec = { id: uid('pay'), customerId: cid, date: document.getElementById('pDate').value, month: state.viewMonth, amount: amt, mode: document.getElementById('pMode').value, note: document.getElementById('pNote').value.trim(), createdAt: new Date().toISOString() };
  state.payments.push(rec); pushToCloud({ action: 'savePayment', data: rec }); closeModal('modal-payment'); renderAll(); showToast('✅ पेमेंट सेव हुआ');
  if (document.getElementById('pSendWA').checked) {
    const c = state.customers.find(x => String(x.id) === String(cid)), b = getCustomerBalances(cid, state.viewMonth);
    openWhatsApp(c.phone, `*${state.settings.businessName}*\nपेमेंट रसीद ✅\nनाम: ${c.name}\nदिनांक: ${fmtDayDate(rec.date, true)}\nजमा: *₹${amt}* (${rec.mode})\nशेष बकाया: *${fmtRs(b.netDue)}*`);
  }
}
function deletePayment(pid) { if (!confirm('पेमेंट हटाएं?')) return; state.payments = state.payments.filter(x => String(x.id) !== String(pid)); pushToCloud({ action: 'deletePayment', id: pid }); renderAll(); }

function openExpenseModal() { document.getElementById('exAmount').value = ''; document.getElementById('exDate').value = state.viewDate || toLocalYMD(); openModal('modal-expense'); }
function addExpQuick(v) { const el = document.getElementById('exAmount'); el.value = Number(el.value || 0) + v; }
function pickExpCat(cat, btn) { selectedExpCat = cat; document.getElementById('exTitle').value = cat; btn.parentElement.querySelectorAll('.chip').forEach(c => c.classList.remove('active')); btn.classList.add('active'); }
function saveExpenseForm() {
  const amt = Number(document.getElementById('exAmount').value || 0); if (amt <= 0) return showToast('राशि डालें');
  const rec = { id: uid('exp'), date: document.getElementById('exDate').value, category: selectedExpCat, title: document.getElementById('exTitle').value.trim() || selectedExpCat, amount: amt, mode: document.getElementById('exMode').value, note: document.getElementById('exNote').value.trim(), createdAt: new Date().toISOString() };
  state.expenses.push(rec); pushToCloud({ action: 'saveExpense', data: rec }); closeModal('modal-expense'); renderExpenses(); renderReports(); showToast('✅ खर्च सेव हुआ');
}
function renderExpenses() {
  const list = state.expenses.filter(x => String(x.date).startsWith(state.viewMonth)).sort((a,b) => b.date.localeCompare(a.date));
  document.getElementById('totalMonthExp').textContent = fmtRs(list.reduce((a, b) => a + Number(b.amount || 0), 0));
  document.getElementById('expenseList').innerHTML = list.length ? list.map(e => `
    <div class="mk-entry-row">
      <div><div style="font-weight:700">${escapeHtml(e.title)}</div><div class="muted-xs">${fmtDayDate(e.date, true)} • ${e.mode}</div></div>
      <div class="row-gap"><strong class="c-red">-${fmtRs(e.amount)}</strong><button class="btn btn-soft-red btn-sm" onclick="deleteExpense('${e.id}')">🗑</button></div>
    </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस माह कोई खर्च नहीं</div>`;
}
function deleteExpense(id) { if (!confirm('खर्च हटाएं?')) return; state.expenses = state.expenses.filter(x => String(x.id) !== String(id)); pushToCloud({ action: 'deleteExpense', id }); renderExpenses(); renderReports(); }

// =========================================================================
// REPORTS, SLIP, WHATSAPP, SETTINGS
// =========================================================================
function setReportTab(tab, btn) {
  btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  document.getElementById('rep-buysell').style.display = tab === 'buysell' ? 'block' : 'none';
  document.getElementById('rep-pnl').style.display = tab === 'pnl' ? 'block' : 'none';
}
function renderReports() {
  const vd = state.viewDate, ym = state.viewMonth;
  const labels = [], buyData = [], sellData = [];
  for (let i = 6; i >= 0; i--) {
    const d = parseYMD(vd); d.setDate(d.getDate() - i); const ds = toLocalYMD(d);
    labels.push(fmtDayDate(ds, false));
    let bA = 0, sA = 0;
    state.entries.forEach(e => {
      if (e.date !== ds) return;
      const c = state.customers.find(x => String(x.id) === String(e.customerId));
      if (c?.type === 'Buy') bA += Number(e.total || 0); else sA += Number(e.total || 0);
    });
    buyData.push(bA); sellData.push(sA);
  }
  const ctx = document.getElementById('trendChart');
  if (ctx) {
    if (trendChartInst) trendChartInst.destroy();
    trendChartInst = new Chart(ctx, {
      type: 'bar', data: { labels, datasets: [{ label: 'Sell (₹)', data: sellData, backgroundColor: '#16a34a', borderRadius: 5 }, { label: 'Buy (₹)', data: buyData, backgroundColor: '#1266e3', borderRadius: 5 }] },
      options: { responsive: true, plugins: { legend: { position: 'bottom' } } }
    });
  }
  document.getElementById('repDayTitle').textContent = `${fmtDayDate(vd, true)} की एंट्रीज`;
  const tdList = state.entries.filter(e => e.date === vd);
  document.getElementById('todayEntriesReport').innerHTML = tdList.length ? tdList.map(e => {
    const c = state.customers.find(x => String(x.id) === String(e.customerId));
    return `<div class="mk-entry-row" style="padding:9px 2px"><div><strong>${escapeHtml(c?.name || '')}</strong><div class="muted-xs">${e.qty}L @ ₹${e.rate} • ${e.shift}</div></div><strong class="c-blue">${fmtRs(e.total)}</strong></div>`;
  }).join('') : `<div style="text-align:center;color:var(--muted);padding:12px">इस दिन कोई एंट्री नहीं</div>`;

  const calcPnL = (mStr) => {
    let sell = 0, buy = 0, exp = 0;
    state.entries.forEach(e => { if (!String(e.date).startsWith(mStr)) return; const c = state.customers.find(x => String(x.id) === String(e.customerId)); if (c?.type === 'Buy') buy += Number(e.total || 0); else sell += Number(e.total || 0); });
    state.expenses.forEach(ex => { if (String(ex.date).startsWith(mStr)) exp += Number(ex.amount || 0); });
    return { sell, buy, exp, net: sell - buy - exp };
  };
  const cur = calcPnL(ym);
  document.getElementById('pnlSell').textContent = fmtRs(cur.sell);
  document.getElementById('pnlCost').textContent = fmtRs(cur.buy + cur.exp);
  document.getElementById('pnlNet').textContent = fmtRs(cur.net);
  document.getElementById('pnlMargin').textContent = cur.sell > 0 ? ((cur.net / cur.sell) * 100).toFixed(1) + '%' : '0%';
  document.getElementById('pnlExpRatio').textContent = cur.sell > 0 ? ((cur.exp / cur.sell) * 100).toFixed(1) + '%' : '0%';
  let html = ''; const [cy, cm] = ym.split('-').map(Number);
  for (let i = 0; i < 6; i++) {
    const ms = toLocalYMD(new Date(cy, cm - 1 - i, 1)).slice(0, 7), r = calcPnL(ms);
    html += `<div class="mk-entry-row" style="padding:9px 2px"><div><strong>${fmtMonthLabel(ms)}</strong><div class="muted-xs">Sell: ${fmtRs(r.sell)} | Exp: ${fmtRs(r.exp)}</div></div><strong class="${r.net >= 0 ? 'c-green' : 'c-red'}">${r.net >= 0 ? '+' : ''}${fmtRs(r.net)}</strong></div>`;
  }
  document.getElementById('pnlMonthlyLedger').innerHTML = html;
}

function openSlipModal(cid) {
  currentSlipCustomerId = cid;
  const c = state.customers.find(x => String(x.id) === String(cid)), ym = state.viewMonth, b = getCustomerBalances(cid, ym), s = state.settings;
  document.getElementById('slBiz').textContent = s.businessName; document.getElementById('slTag').textContent = s.tagline;
  document.getElementById('slPhone').textContent = 'TEL: +91 ' + s.phone; document.getElementById('slMonth').textContent = fmtMonthLabel(ym);
  document.getElementById('slCust').textContent = c.name; document.getElementById('slCustPh').textContent = c.phone || '-';
  const entries = state.entries.filter(e => String(e.customerId) === String(cid) && String(e.date).startsWith(ym)).sort((a,b) => a.date.localeCompare(b.date));
  document.getElementById('slRows').innerHTML = entries.map(e => `<div class="slip-row"><span>${fmtDayDate(e.date, false)} ${e.shift[0]}</span><span>${e.qty}</span><span>${Number(e.total).toFixed(1)}</span></div>`).join('') || '<div class="slip-center">No entries</div>';
  document.getElementById('slTotMilk').textContent = b.monthQty.toFixed(2) + ' L'; document.getElementById('slMonthAmt').textContent = fmtRs(b.monthAmt);
  document.getElementById('slPrevBal').textContent = fmtRs(b.prevBalance); document.getElementById('slPaid').textContent = fmtRs(b.totalPaidThisMonth);
  document.getElementById('slNetDue').textContent = fmtRs(b.netDue); document.getElementById('slUpiId').textContent = s.upiId;
  const qr = document.getElementById('slipQR'); qr.innerHTML = '';
  if (s.upiId) new QRCode(qr, { text: buildUpiUrl(b.netDue > 0 ? b.netDue : 0, `Milk Bill ${c.name}`), width: 105, height: 105 });
  openModal('modal-slip');
}
function setSlipWidth(mm, btn) { btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); document.getElementById('slipRenderArea').className = 'slip-paper ' + (mm === '80' ? 'slip-80' : 'slip-58'); }
async function downloadSlipPNG() { const c = await html2canvas(document.getElementById('slipRenderArea'), { scale: 2, backgroundColor: '#fff' }); const a = document.createElement('a'); a.download = `MilkBill_${state.viewMonth}.png`; a.href = c.toDataURL('image/png'); a.click(); }
async function downloadSlipPDF() { const c = await html2canvas(document.getElementById('slipRenderArea'), { scale: 2, backgroundColor: '#fff' }); const { jsPDF } = window.jspdf; const h = (c.height * 76) / c.width; const p = new jsPDF({ unit: 'mm', format: [80, Math.max(140, h + 10)] }); p.addImage(c.toDataURL('image/png'), 'PNG', 2, 4, 76, h); p.save(`MilkBill_${state.viewMonth}.pdf`); }
async function printBluetoothThermal() {
  if (!navigator.bluetooth) return showToast('Bluetooth केवल Android Chrome में चलता है');
  try {
    const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb'] });
    const ch = await (await (await dev.gatt.connect()).getPrimaryService('000018f0-0000-1000-8000-00805f9b34fb')).getCharacteristic('00002af1-0000-1000-8000-00805f9b34fb');
    const c = state.customers.find(x => String(x.id) === String(currentSlipCustomerId)), b = getCustomerBalances(currentSlipCustomerId, state.viewMonth);
    const data = new TextEncoder().encode(`\nSANJAY AMRIT DAIRY\nTEL: +91 ${state.settings.phone}\n------------------------\nMonth: ${state.viewMonth}\nName: ${c.name}\nMilk: ${b.monthQty.toFixed(2)} L\nNET DUE: Rs.${b.netDue}\nUPI: ${state.settings.upiId}\n\n\n`);
    for (let i = 0; i < data.length; i += 20) await ch.writeValue(data.slice(i, i + 20));
    showToast('✅ स्लिप प्रिंट हो गई!');
  } catch (e) { showToast('Bluetooth प्रिंटर कनेक्ट नहीं हुआ'); }
}

function buildUpiUrl(amt, note) {
  const s = state.settings;
  return `upi://pay?pa=${encodeURIComponent(s.upiId)}&pn=${encodeURIComponent(s.receiverName || s.businessName)}&cu=INR${amt > 0 ? '&am=' + Number(amt).toFixed(2) : ''}${note ? '&tn=' + encodeURIComponent(note) : ''}`;
}
function openWhatsApp(ph, msg) { const c = String(ph || '').replace(/\D/g, '').slice(-10); window.open(c.length === 10 ? `https://wa.me/91${c}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank'); }
function shareSingleEntryWA(id) {
  const e = state.entries.find(x => String(x.id) === String(id)), c = state.customers.find(x => String(x.id) === String(e.customerId)), b = getCustomerBalances(c.id, state.viewMonth);
  openWhatsApp(c.phone, `*${state.settings.businessName}*\n🥛 दैनिक रसीद\nनाम: ${c.name}\nदिनांक: ${fmtDayDate(e.date, true)} (${e.shift === 'Morning' ? 'सुबह' : 'शाम'})\nमात्रा: *${e.qty} L* × ₹${e.rate} = *₹${e.total}*\nकुल बकाया: *${fmtRs(b.netDue)}*\n📖 पासबुक देखें: ${getUniversalPortalUrl()}`);
}
function shareMonthlyWhatsApp(cid) {
  const c = state.customers.find(x => String(x.id) === String(cid)), b = getCustomerBalances(cid, state.viewMonth);
  openWhatsApp(c.phone, `*${state.settings.businessName}*\n📄 मासिक बिल (${fmtMonthLabel(state.viewMonth)})\nनाम: *${c.name}*\nकुल दूध: *${b.monthQty.toFixed(2)} L*\nमाह बिल: ${fmtRs(b.monthAmt)}\nपिछला बाकी: ${fmtRs(b.prevBalance)}\nजमा: ${fmtRs(b.totalPaidThisMonth)}\n*कुल देय: ${fmtRs(b.netDue)}*\n💳 UPI: ${state.settings.upiId}\n📖 लाइव पासबुक: ${getUniversalPortalUrl()}`);
}
function sendPaymentReminder(cid) {
  const c = state.customers.find(x => String(x.id) === String(cid)), b = getCustomerBalances(cid, state.viewMonth);
  openWhatsApp(c.phone, `नमस्ते *${c.name}* जी,\n*${state.settings.businessName}* से आपका कुल बकाया *${fmtRs(b.netDue)}* है।\n💳 UPI: ${state.settings.upiId}\n📖 हिसाब देखें: ${getUniversalPortalUrl()}`);
}
function shareDailyReportWA() { openWhatsApp('', `*${state.settings.businessName}* (${fmtDayDate(state.viewDate, true)})\nBuy: ${document.getElementById('todayBuyL').textContent} | Sell: ${document.getElementById('todaySellL').textContent}`); }

function openPassbookShareModal(cid) {
  const url = `${window.location.origin}${window.location.pathname}?passbook=${encodeURIComponent(cid)}`;
  document.getElementById('sharePbUrl').value = url;
  const b = document.getElementById('sharePbQR'); b.innerHTML = ''; new QRCode(b, { text: url, width: 160, height: 160 });
  openModal('modal-passbook-share');
}
function copyPassbookLink() { navigator.clipboard.writeText(document.getElementById('sharePbUrl').value); showToast('📋 लिंक कॉपी हुआ'); }
function sendPassbookWA() { const c = state.customers.find(x => String(x.id) === String(selectedCustomerId)); openWhatsApp(c?.phone, `नमस्ते ${c?.name || ''} जी,\n*${state.settings.businessName}* की आपकी पासबुक:\n${document.getElementById('sharePbUrl').value}`); }

function openSNFModal() { calcSNF(); openModal('modal-snf'); }
function calcSNF() {
  const fat = Number(document.getElementById('snfFat').value || 0), clr = Number(document.getElementById('snfClr').value || 0), fr = Number(document.getElementById('snfFatRate').value || 0), qty = Number(document.getElementById('snfQty').value || 0);
  const snf = (clr / 4) + (0.2 * fat) + 0.36, rate = fat * fr;
  document.getElementById('resSnf').textContent = snf.toFixed(2) + '%'; document.getElementById('resTs').textContent = (fat + snf).toFixed(2) + '%';
  document.getElementById('resRate').textContent = '₹' + rate.toFixed(1); document.getElementById('resTotal').textContent = fmtRs(rate * qty);
}
function exportAllCSV() {
  let csv = 'Date,Day,Customer,Type,Shift,Category,MilkType,Qty,Rate,Total,Mode,Remarks\n';
  state.entries.forEach(e => { const c = state.customers.find(x => String(x.id) === String(e.customerId)); csv += `"${e.date}","${DAYS_EN[parseYMD(e.date).getDay()]}","${c?.name||''}","${c?.type||''}","${e.shift}","${e.category}","${e.milkType}",${e.qty},${e.rate},${e.total},"${e.mode}","${e.remarks||''}"\n`; });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })); a.download = `SanjayAmritDairy_${state.viewMonth}.csv`; a.click();
}
function openRoleModal() { document.getElementById('rolePinInput').value = ''; openModal('modal-role'); }
function switchRoleWithPin(r) {
  const pin = document.getElementById('rolePinInput').value.trim(), valid = r === 'owner' ? String(state.settings.ownerPin || '0000') : String(state.settings.deliveryPin || '1234');
  if (pin !== valid) return showToast('❌ गलत PIN');
  state.role = r; saveLocalState(); applyRoleUI(); closeModal('modal-role'); switchView('home');
}
function applyRoleUI() { document.body.classList.toggle('delivery-mode', state.role === 'delivery'); document.getElementById('drwModeLabel').textContent = state.role === 'owner' ? 'Owner Mode' : 'Delivery Mode'; }

function fillSettingsForm() {
  const s = state.settings;
  document.getElementById('setPortalLinkBox').value = getUniversalPortalUrl();
  document.getElementById('setApiUrl').value = state.apiUrl || DEFAULT_API_URL;
  document.getElementById('setBizName').value = s.businessName || ''; document.getElementById('setTagline').value = s.tagline || '';
  document.getElementById('setPhone').value = s.phone || ''; document.getElementById('setUpiId').value = s.upiId || '';
  document.getElementById('setReceiver').value = s.receiverName || ''; document.getElementById('setAddress').value = s.address || '';
  document.getElementById('setOwnerPin').value = s.ownerPin || '0000'; document.getElementById('setDeliveryPin').value = s.deliveryPin || '1234';
}
function saveApiUrlAndSync() { state.apiUrl = document.getElementById('setApiUrl').value.trim(); saveLocalState(); syncFromCloud(); }
function handleLogoUpload(ev) { const f = ev.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = (e) => { state.settings.logoUrl = e.target.result; applyBranding(); showToast('लोगो लोड हुआ — Save दबाएं'); }; r.readAsDataURL(f); }
function saveAppSettings() {
  state.settings = {
    ...state.settings, businessName: document.getElementById('setBizName').value.trim(), tagline: document.getElementById('setTagline').value.trim(),
    phone: document.getElementById('setPhone').value.trim(), upiId: document.getElementById('setUpiId').value.trim(),
    receiverName: document.getElementById('setReceiver').value.trim(), address: document.getElementById('setAddress').value.trim(),
    ownerPin: document.getElementById('setOwnerPin').value.trim() || '0000', deliveryPin: document.getElementById('setDeliveryPin').value.trim() || '1234'
  };
  applyBranding(); pushToCloud({ action: 'saveSettings', data: state.settings }); showToast('✅ Settings Saved');
}
function toggleLang() { state.lang = state.lang === 'hi' ? 'en' : 'hi'; document.getElementById('langBtn').textContent = state.lang === 'hi' ? 'EN' : 'हिं'; saveLocalState(); renderAll(); }

function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active')); document.getElementById('view-' + name)?.classList.add('active');
  document.querySelectorAll('.mk-bnav-btn').forEach(b => b.classList.remove('active')); document.getElementById('nav-' + name)?.classList.add('active');
  const isCust = name === 'customer';
  document.getElementById('homeTopBar').style.display = isCust ? 'none' : 'flex';
  document.getElementById('custTopBar').style.display = isCust ? 'flex' : 'none';
  document.getElementById('custAddEntryFab').style.display = isCust ? 'inline-flex' : 'none';
  if (name === 'reports') renderReports(); if (name === 'expenses') renderExpenses();
  window.scrollTo(0, 0);
}
const openDrawer = () => document.getElementById('drawerBackdrop').classList.add('open');
const closeDrawer = () => document.getElementById('drawerBackdrop').classList.remove('open');
const openModal = (id) => document.getElementById(id).classList.add('open');
const closeModal = (id) => document.getElementById(id).classList.remove('open');
function showToast(m) { const t = document.getElementById('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._tm); t._tm = setTimeout(() => t.style.display = 'none', 2500); }

// Dynamic Modals HTML
function injectModals() {
  document.getElementById('modalsRoot').innerHTML = `
  <div class="modal-backdrop" id="modal-customer"><div class="modal-sheet">
    <div class="modal-header"><div class="modal-title" id="custModalTitle">Add User</div><button class="close-btn" onclick="closeModal('modal-customer')">×</button></div>
    <input type="hidden" id="cId" />
    <div class="mk-seg-tabs two-col"><button class="mk-seg-btn active" id="cTypeSell" onclick="setCustType('Sell')">Sell Milk (ग्राहक)</button><button class="mk-seg-btn" id="cTypeBuy" onclick="setCustType('Buy')">Buy Milk (पशुपालक)</button></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">नाम *</label><input class="form-input" id="cName" /></div><div class="form-group"><label class="form-label">मोबाइल (पासबुक के लिए) *</label><input class="form-input" id="cPhone" type="tel" maxlength="10" /></div></div>
    <div class="grid-3"><div class="form-group"><label class="form-label">गाय रेट</label><input class="form-input" id="cRateCow" type="number" value="50" /></div><div class="form-group"><label class="form-label">भैंस रेट</label><input class="form-input" id="cRateBuf" type="number" value="65" /></div><div class="form-group"><label class="form-label">अन्य रेट</label><input class="form-input" id="cRateOther" type="number" value="55" /></div></div>
    <div class="grid-3"><div class="form-group"><label class="form-label">दूध प्रकार</label><select class="form-select" id="cMilkType"><option value="Cow">Cow</option><option value="Buffalo">Buffalo</option><option value="Other">Other</option></select></div><div class="form-group"><label class="form-label">सुबह फिक्स (L)</label><input class="form-input" id="cMornQty" type="number" step="0.25" value="0" /></div><div class="form-group"><label class="form-label">शाम फिक्स (L)</label><input class="form-input" id="cEveQty" type="number" step="0.25" value="0" /></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">पिछला बकाया (₹)</label><input class="form-input" id="cOpenBal" type="number" value="0" /></div><div class="form-group"><label class="form-label">स्टेटस</label><select class="form-select" id="cStatus"><option value="Active">Active</option><option value="Paused">Paused (छुट्टी)</option></select></div></div>
    <button class="btn btn-primary full" onclick="saveCustomerForm()">Save Customer</button>
  </div></div>

  <div class="modal-backdrop" id="modal-entry"><div class="modal-sheet">
    <div class="modal-header"><div><div class="modal-title" id="entryModalTitle">Add Entry</div><div class="muted-xs" id="entryCustLabel"></div></div><button class="close-btn" onclick="closeModal('modal-entry')">×</button></div>
    <input type="hidden" id="eId" /><input type="hidden" id="eCustId" />
    <div class="mk-seg-tabs two-col"><button class="mk-seg-btn active" id="eModeCredit" onclick="setEntryMode('Credit')">Credit (उधार)</button><button class="mk-seg-btn" id="eModeCash" onclick="setEntryMode('Cash')">Cash (नकद)</button></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Date (<span id="eDayPreview" class="c-blue"></span>)</label><input class="form-input" type="date" id="eDate" onchange="updateEntryDayPreview()" /></div><div class="form-group"><label class="form-label">Shift</label><select class="form-select" id="eShift"><option value="Morning">☀️ सुबह (Morning)</option><option value="Evening">🌙 शाम (Evening)</option></select></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Item</label><select class="form-select" id="eCategory" onchange="onEntryItemChange()"><option value="Milk">Milk</option><option value="Curd">Curd (दही)</option><option value="Ghee">Ghee (घी)</option><option value="Paneer">Paneer</option><option value="Khoya">Khoya</option></select></div><div class="form-group" id="eMilkTypeWrap"><label class="form-label">Milk Type</label><select class="form-select" id="eMilkType" onchange="onEntryMilkTypeChange()"><option value="Cow">Cow</option><option value="Buffalo">Buffalo</option><option value="Other">Other</option></select></div></div>
    <div class="grid-3"><div class="form-group"><label class="form-label">Qty (L)</label><input class="form-input" type="number" step="0.05" id="eQty" oninput="calcEntryTotal()" /></div><div class="form-group"><label class="form-label">Rate (₹)</label><input class="form-input" type="number" step="0.5" id="eRate" oninput="calcEntryTotal()" /></div><div class="form-group"><label class="form-label">Total (₹)</label><input class="form-input c-blue" style="font-weight:800" type="number" id="eTotal" readonly /></div></div>
    <div class="chips mb10"><button type="button" class="chip" onclick="setQuickQty(0)">नागा(0)</button><button type="button" class="chip" onclick="setQuickQty(0.25)">250ml</button><button type="button" class="chip" onclick="setQuickQty(0.5)">500ml</button><button type="button" class="chip" onclick="setQuickQty(0.75)">750ml</button><button type="button" class="chip" onclick="setQuickQty(1)">1L</button><button type="button" class="chip" onclick="setQuickQty(2)">2L</button><button type="button" class="chip" onclick="setQuickQty(5)">5L</button></div>
    <div class="form-group"><label class="form-label">Remarks</label><input class="form-input" id="eRemarks" placeholder="Optional" /></div>
    <label style="display:flex;gap:8px;font-size:13px;font-weight:700;margin-bottom:10px;background:#f0fdf4;padding:9px;border-radius:10px"><input type="checkbox" id="eSendWA" /> Send WhatsApp Receipt</label>
    <div class="row-gap"><button class="btn btn-soft-red owner-only" id="eDeleteBtn" style="display:none" onclick="deleteEditingEntry()">🗑</button><button class="btn btn-primary" style="flex:1" onclick="saveEntryForm()">Save Entry</button></div>
  </div></div>

  <div class="modal-backdrop" id="modal-payment"><div class="modal-sheet">
    <div class="modal-header"><div><div class="modal-title">Pay Money</div><div class="c-red" style="font-size:12px;font-weight:700" id="payDueBadge">Due: ₹0</div></div><button class="close-btn" onclick="closeModal('modal-payment')">×</button></div>
    <input type="hidden" id="pCustId" />
    <div class="grid-2"><div class="form-group"><label class="form-label">Amount Paid (₹)</label><input class="form-input" type="number" id="pAmount" style="font-size:18px;font-weight:800" /></div><div class="form-group"><label class="form-label">Date</label><input class="form-input" type="date" id="pDate" /></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Mode</label><select class="form-select" id="pMode"><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option></select></div><div class="form-group"><label class="form-label">Note</label><input class="form-input" id="pNote" /></div></div>
    <label style="display:flex;gap:8px;font-size:13px;font-weight:700;margin-bottom:10px;background:#f0fdf4;padding:9px;border-radius:10px"><input type="checkbox" id="pSendWA" checked /> Send Receipt on WhatsApp</label>
    <button class="btn btn-primary full" onclick="savePaymentForm()">Save Payment</button>
  </div></div>

  <div class="modal-backdrop" id="modal-expense"><div class="modal-sheet">
    <div class="modal-header"><div class="modal-title">Add Expense</div><button class="close-btn" onclick="closeModal('modal-expense')">×</button></div>
    <div class="form-group"><label class="form-label">Amount (₹)</label><input class="form-input" type="number" id="exAmount" style="font-size:19px;font-weight:800" /><div class="chips"><button type="button" class="chip" onclick="addExpQuick(100)">+100</button><button type="button" class="chip" onclick="addExpQuick(500)">+500</button><button type="button" class="chip" onclick="addExpQuick(1000)">+1k</button><button type="button" class="chip" onclick="addExpQuick(2000)">+2k</button></div></div>
    <div class="form-group"><label class="form-label">Category</label><div class="chips"><button type="button" class="chip active" onclick="pickExpCat('Khal', this)">Khal</button><button type="button" class="chip" onclick="pickExpCat('Chokar', this)">Chokar</button><button type="button" class="chip" onclick="pickExpCat('Green Grass', this)">Green Grass</button><button type="button" class="chip" onclick="pickExpCat('Medicine', this)">Medicine</button><button type="button" class="chip" onclick="pickExpCat('Other', this)">Other</button></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Title</label><input class="form-input" id="exTitle" value="Khal" /></div><div class="form-group"><label class="form-label">Date</label><input class="form-input" type="date" id="exDate" /></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Mode</label><select class="form-select" id="exMode"><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option><option value="Credit">Credit</option></select></div><div class="form-group"><label class="form-label">Note</label><input class="form-input" id="exNote" /></div></div>
    <button class="btn btn-primary full" onclick="saveExpenseForm()">Save Expense</button>
  </div></div>

  <div class="modal-backdrop" id="modal-slip"><div class="modal-sheet">
    <div class="modal-header"><div class="modal-title">Print Slip / PDF / PNG</div><button class="close-btn" onclick="closeModal('modal-slip')">×</button></div>
    <div class="mk-seg-tabs two-col"><button class="mk-seg-btn active" onclick="setSlipWidth('58', this)">58 mm</button><button class="mk-seg-btn" onclick="setSlipWidth('80', this)">80 mm</button></div>
    <div id="slipRenderArea" class="slip-paper slip-58">
      <img id="slipLogo" class="slip-logo" src="logo.png" onerror="this.src=FALLBACK_LOGO" />
      <div class="slip-center" style="font-weight:800;font-size:15px" id="slBiz"></div>
      <div class="slip-center" style="font-size:11px" id="slTag"></div>
      <div class="slip-center" style="font-size:11px" id="slPhone"></div><div class="slip-hr"></div>
      <div class="slip-row"><span>MONTH:</span><strong id="slMonth"></strong></div>
      <div class="slip-row"><span>NAME:</span><strong id="slCust"></strong></div>
      <div class="slip-row"><span>MOBILE:</span><span id="slCustPh"></span></div><div class="slip-hr"></div>
      <div class="slip-row" style="font-weight:800"><span>DAY/DATE</span><span>QTY</span><span>AMT</span></div><div class="slip-hr"></div>
      <div id="slRows"></div><div class="slip-hr"></div>
      <div class="slip-row"><span>TOTAL MILK:</span><strong id="slTotMilk"></strong></div>
      <div class="slip-row"><span>MONTH AMT:</span><span id="slMonthAmt"></span></div>
      <div class="slip-row"><span>PREV BAL:</span><span id="slPrevBal"></span></div>
      <div class="slip-row"><span>PAID:</span><span id="slPaid"></span></div><div class="slip-hr"></div>
      <div class="slip-row" style="font-size:14px;font-weight:800"><span>NET DUE:</span><span id="slNetDue"></span></div><div class="slip-hr"></div>
      <div class="slip-center" style="font-size:11px;font-weight:700">Scan UPI to Pay</div>
      <div id="slipQR" class="slip-center"></div><div class="slip-center" style="font-size:10px" id="slUpiId"></div>
    </div>
    <div class="grid-2 mt10"><button class="btn btn-soft-green" onclick="downloadSlipPNG()">Save PNG</button><button class="btn btn-soft-red" onclick="downloadSlipPDF()">Save PDF</button><button class="btn btn-outline" onclick="window.print()">Print</button><button class="btn btn-primary" onclick="printBluetoothThermal()">Bluetooth</button></div>
  </div></div>

  <div class="modal-backdrop" id="modal-portal-share"><div class="modal-sheet center-box">
    <div class="modal-header"><div class="modal-title">📖 ग्राहक पासबुक (Mobile Login)</div><button class="close-btn" onclick="closeModal('modal-portal-share')">×</button></div>
    <p class="muted-sm mb8">कोई भी ग्राहक इस लिंक पर अपना मोबाइल नंबर डालकर अपना पूरा लेन-देन देख सकता है:</p>
    <div id="portalQR"></div><input class="form-input mb8" id="universalPortalUrl" readonly />
    <div class="grid-2 mb8"><button class="btn btn-outline" onclick="copyUniversalPortalLink()">📋 कॉपी</button><button class="btn btn-green" onclick="shareUniversalPortalWA()">💬 WhatsApp</button></div>
    <button class="btn btn-primary full" onclick="window.open(getUniversalPortalUrl(), '_blank')">👁️ पोर्टल टेस्ट करें</button>
  </div></div>

  <div class="modal-backdrop" id="modal-passbook-share"><div class="modal-sheet center-box">
    <div class="modal-header"><div class="modal-title">🔗 डायरेक्ट ग्राहक पासबुक</div><button class="close-btn" onclick="closeModal('modal-passbook-share')">×</button></div>
    <div id="sharePbQR"></div><input class="form-input mb8" id="sharePbUrl" readonly />
    <div class="grid-2"><button class="btn btn-outline" onclick="copyPassbookLink()">📋 कॉपी</button><button class="btn btn-green" onclick="sendPassbookWA()">💬 WhatsApp</button></div>
  </div></div>

  <div class="modal-backdrop" id="modal-snf"><div class="modal-sheet">
    <div class="modal-header"><div class="modal-title">SNF / Fat Calculator</div><button class="close-btn" onclick="closeModal('modal-snf')">×</button></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Fat (%)</label><input class="form-input" type="number" step="0.1" id="snfFat" value="4.5" oninput="calcSNF()" /></div><div class="form-group"><label class="form-label">CLR</label><input class="form-input" type="number" step="0.5" id="snfClr" value="28" oninput="calcSNF()" /></div></div>
    <div class="grid-2"><div class="form-group"><label class="form-label">Fat Rate (₹)</label><input class="form-input" type="number" step="0.5" id="snfFatRate" value="8" oninput="calcSNF()" /></div><div class="form-group"><label class="form-label">Qty (L)</label><input class="form-input" type="number" step="0.5" id="snfQty" value="10" oninput="calcSNF()" /></div></div>
    <div class="mk-summary-card" style="background:#f8fafc;box-shadow:none;border:1px solid var(--line)"><div class="mk-metrics-3"><div><div class="mk-metric-lbl">SNF %</div><div class="mk-metric-val c-blue" id="resSnf">8.26%</div></div><div><div class="mk-metric-lbl">TS %</div><div class="mk-metric-val c-green" id="resTs">12.76%</div></div><div><div class="mk-metric-lbl">Rate/L</div><div class="mk-metric-val c-amber" id="resRate">₹36</div></div></div><div class="center-box" style="font-weight:800">Total: <span class="c-green" id="resTotal">₹360</span></div></div>
  </div></div>

  <div class="modal-backdrop" id="modal-role"><div class="modal-sheet">
    <div class="modal-header"><div class="modal-title">Owner / Delivery Mode</div><button class="close-btn" onclick="closeModal('modal-role')">×</button></div>
    <div class="form-group"><label class="form-label">PIN (Owner=0000, Delivery=1234)</label><input class="form-input" type="password" id="rolePinInput" style="text-align:center;font-size:20px;letter-spacing:6px" /></div>
    <div class="grid-2"><button class="btn btn-outline" onclick="switchRoleWithPin('delivery')">🛵 Delivery</button><button class="btn btn-primary" onclick="switchRoleWithPin('owner')">👑 Owner</button></div>
  </div></div>`;
}
