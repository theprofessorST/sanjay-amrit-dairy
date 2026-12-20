/**
 * संजय अमृत डेयरी — Addons Module v3 (v5.0 Complete)
 * #1 Hindi Voice Entry           #5 Event Bulk Order Book
 * #7 Buy Milk Fat/SNF Auto Rate  #8 Cattle Profit & Milk Drop Alert
 * #10 A4 Counter Poster & Evening WA Closing
 * #11 Walk-in Quick Sale         #12 Customer QR Card & Camera Scanner
 * #13 Credit Limit Guard         #14 Suppliers & Bag Stock Ledger
 * #15 Billing Cycle (W/10d/M)    #16 Inactive Alert, MoM & Top-10
 * #17 Combined Family/Shop Group Bill & Payment
 * #18 Full JSON Backup/Restore & Yearly Archive
 */
(function () {
  const WALKIN_ID = 'WALKIN_COUNTER';
  const ITEM_RATES = { Milk: 50, Curd: 80, Paneer: 360, Ghee: 700, Khoya: 400 };
  const ITEM_HI = { Milk: 'दूध', Curd: 'दही', Paneer: 'पनीर', Ghee: 'घी', Khoya: 'खोया', Other: 'अन्य' };
  const CYCLE_HI = { monthly: 'मासिक', '10days': '10-दिन', weekly: 'साप्ताहिक' };
  const BAG_ITEMS = ['Khal', 'Chokar', 'Bhusa', 'Dana', 'Other'];
  const BAG_HI = { Khal: 'खल', Chokar: 'चोकर', Bhusa: 'भूसा', Dana: 'दाना', Other: 'अन्य' };

  let booted = false;
  let scanStream = null;
  let scanRaf = null;
  let activeVoiceRec = null;
  let walkinPayMode = 'Cash';
  let supTab = 'suppliers';
  let evFilter = 'booked';
  let insTab = 'inactive';
  let activeGroupBillName = null;
  let activeGroupPayName = null;

  function ensureV5Arrays() {
    ['cattle', 'milking', 'requests', 'stockLog', 'cashClose', 'suppliers', 'supplierTx', 'eventOrders', 'trash', 'auditLog'].forEach(k => {
      if (!Array.isArray(state[k])) state[k] = [];
    });
  }
  function isPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function addDaysL(ds, n) {
    const d = parseYMD(ds); d.setDate(d.getDate() + n); return toLocalYMD(d);
  }
  function daysDiff(a, b) {
    return Math.round((parseYMD(b) - parseYMD(a)) / 86400000);
  }
  function isViewActive(name) {
    return document.getElementById('view-' + name)?.classList.contains('active');
  }
  function makeAudit(action, entityType, entityId, summary, oldVal, newVal) {
    const rec = {
      id: uid('aud'), timestamp: new Date().toISOString(),
      actor: state.role === 'delivery' ? 'Delivery' : 'Owner',
      action, entityType, entityId: String(entityId || ''),
      summary: summary || '', oldVal: oldVal || '', newVal: newVal || ''
    };
    state.auditLog.push(rec);
    if (state.auditLog.length > 200) state.auditLog = state.auditLog.slice(-200);
    return rec;
  }
  function makeTrash(entityType, item, label) {
    return {
      id: uid('tr'), entityType, originalId: String(item.id), label,
      payload: JSON.stringify(item), deletedAt: new Date().toISOString(),
      deletedBy: state.role === 'delivery' ? 'Delivery' : 'Owner',
      expiresAt: addDaysL(toLocalYMD(), 30)
    };
  }
  function getAvgSellMilkRate() {
    const ens = state.entries.filter(e => e.category === 'Milk' && e.customerId !== WALKIN_ID);
    const sell = ens.filter(e => (state.customers.find(c => String(c.id) === String(e.customerId))?.type || 'Sell') !== 'Buy');
    const totalL = sell.reduce((s, e) => s + Number(e.qty || 0), 0);
    const totalRs = sell.reduce((s, e) => s + Number(e.total || 0), 0);
    return totalL > 0 ? totalRs / totalL : 50;
  }

  // =========================================================================
  // 1. BOOTSTRAP
  // =========================================================================
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureV5Arrays();

    if (isPortalUrl()) {
      hookPortalQRCard();
      if (typeof portalActiveCustomerId !== 'undefined' && portalActiveCustomerId) renderPortalQRCard();
      return;
    }

    injectQuickHubsAndDrawer();
    injectV5Views();
    injectV5Modals();
    injectSettingsV5Cards();
    enhanceCustomerModalV5();
    enhanceEntryModalV5();
    hookCoreV5();

    setTimeout(() => {
      if (navigator.onLine && state.apiUrl) window.syncFromCloud();
    }, 200);
  });

  // =========================================================================
  // 2. HOOKS
  // =========================================================================
  function hookCoreV5() {
    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          ['customers', 'entries', 'payments', 'expenses', 'cattle', 'milking', 'requests', 'stockLog', 'cashClose', 'suppliers', 'supplierTx', 'eventOrders', 'trash', 'auditLog'].forEach(k => {
            if (Array.isArray(j[k])) state[k] = j[k];
          });
          if (j.settings && Object.keys(j.settings).length) state.settings = { ...state.settings, ...j.settings };
          saveLocalState();
          applyBranding();
          const lb = document.getElementById('lockBizName'); if (lb) lb.textContent = state.settings.businessName;
          const lt = document.getElementById('lockTagline'); if (lt) lt.textContent = state.settings.tagline;
          const ll = document.getElementById('lockLogo'); if (ll) ll.src = state.settings.logoUrl || 'logo.png';
          renderAll();
          setSyncText('Synced');
        }
      } catch (e) { setSyncText('Backup'); }
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureV5Arrays();
      origRenderAll();
      renderHomeV5Decorations();
      if (selectedCustomerId) renderDetailCreditBar(selectedCustomerId);
      if (isViewActive('events')) renderEventsView();
      if (isViewActive('suppliers')) renderSuppliersView();
      if (isViewActive('insights')) renderInsightsView();
      if (isViewActive('cattle')) enhanceCattleProfitAndAlerts();
      if (isViewActive('dues')) enhanceDuesViewV5();
      fillSettingsV5Fields();
    };

    const origRenderHome = window.renderHome;
    window.renderHome = function () {
      origRenderHome();
      renderHomeV5Decorations();
    };

    const origRenderDetail = window.renderCustomerDetail;
    window.renderCustomerDetail = function (cid) {
      origRenderDetail(cid);
      renderDetailCreditBar(cid);
    };

    const origSwitchView = window.switchView;
    window.switchView = function (name) {
      origSwitchView(name);
      if (name === 'events') renderEventsView();
      if (name === 'suppliers') renderSuppliersView();
      if (name === 'insights') renderInsightsView();
      if (name === 'cattle') enhanceCattleProfitAndAlerts();
      if (name === 'dues') enhanceDuesViewV5();
      if (name === 'settings') fillSettingsV5Fields();
    };

    // Cattle form extension (#8 dailyFeedCost)
    const origOpenCat = window.openCattleForm;
    window.openCattleForm = function (id = null) {
      origOpenCat(id);
      ensureCattleFeedInput();
      const ct = id ? state.cattle.find(x => String(x.id) === String(id)) : null;
      const inp = document.getElementById('catFeedCost');
      if (inp) inp.value = ct ? Number(ct.dailyFeedCost || 0) : '';
    };
    const origSaveCat = window.saveCattleForm;
    window.saveCattleForm = function () {
      const feedCost = Number(document.getElementById('catFeedCost')?.value || 0);
      const idVal = document.getElementById('catId')?.value;
      const nameVal = document.getElementById('catName')?.value.trim();
      origSaveCat();
      if (!nameVal) return;
      const target = idVal
        ? state.cattle.find(x => String(x.id) === String(idVal))
        : [...state.cattle].reverse().find(x => x.name === nameVal);
      if (target) {
        target.dailyFeedCost = feedCost;
        pushToCloud({ action: 'saveCattle', data: target });
      }
      enhanceCattleProfitAndAlerts();
    };
    const origRenderCat = window.renderCattleView;
    if (typeof origRenderCat === 'function') {
      window.renderCattleView = function () {
        origRenderCat();
        enhanceCattleProfitAndAlerts();
      };
    }

    // Customer Modal + Save (#13 Credit Limit, #15 Billing Cycle, #17 Group Name)
    const origOpenCust = window.openCustomerModal;
    window.openCustomerModal = function (cid = null) {
      origOpenCust(cid);
      enhanceCustomerModalV5();
      const c = cid ? state.customers.find(x => String(x.id) === String(cid)) : null;
      document.getElementById('cCreditLimit').value = c?.creditLimit ? Number(c.creditLimit) : '';
      document.getElementById('cBillingCycle').value = c?.billingCycle || 'monthly';
      document.getElementById('cGroupName').value = c?.groupName || '';
    };
    window.saveCustomerForm = function () {
      const name = document.getElementById('cName').value.trim();
      if (!name) return showToast('नाम लिखें');
      const id = document.getElementById('cId').value || uid('c');
      const old = state.customers.find(x => String(x.id) === String(id));
      const rec = {
        id, name,
        phone: document.getElementById('cPhone').value.replace(/\D/g, '').slice(-10),
        type: document.getElementById('cTypeBuy').classList.contains('active') ? 'Buy' : 'Sell',
        milkType: document.getElementById('cMilkType').value,
        rateCow: Number(document.getElementById('cRateCow').value || 50),
        rateBuffalo: Number(document.getElementById('cRateBuf').value || 65),
        rateOther: Number(document.getElementById('cRateOther').value || 55),
        morningQty: Number(document.getElementById('cMornQty').value || 0),
        eveningQty: Number(document.getElementById('cEveQty').value || 0),
        openingBal: Number(document.getElementById('cOpenBal').value || 0),
        status: document.getElementById('cStatus').value,
        address: old?.address || '',
        deliveryType: document.getElementById('cDeliveryType')?.value || 'Counter',
        routeOrder: Number(document.getElementById('cRouteOrder')?.value || (state.customers.length + 1)),
        containerBal: Number(old?.containerBal || 0),
        creditLimit: Number(document.getElementById('cCreditLimit')?.value || 0),
        billingCycle: document.getElementById('cBillingCycle')?.value || 'monthly',
        groupName: (document.getElementById('cGroupName')?.value || '').trim(),
        createdAt: old?.createdAt || new Date().toISOString()
      };
      const i = state.customers.findIndex(x => String(x.id) === String(id));
      if (i >= 0) state.customers[i] = rec; else state.customers.push(rec);
      const ops = [{ action: 'saveCustomer', data: rec }];
      if (old) ops.push({ action: 'saveAudit', data: makeAudit('Edit', 'Customer', id, `${rec.name} प्रोफाइल बदली`, old.name, `${rec.name} | Limit:₹${rec.creditLimit}`) });
      pushToCloud({ action: 'batchSync', ops });
      closeModal('modal-customer');
      renderAll();
      showToast('✅ ग्राहक सेव हो गया');
    };

    // Entry Modal + Save (#1 Voice, #7 Buy Fat/SNF, #13 Credit Limit Guard)
    const origOpenEntry = window.openEntryModal;
    window.openEntryModal = function (cid, entryId = null, presetDate = null) {
      origOpenEntry(cid, entryId, presetDate);
      enhanceEntryModalV5();
      const c = state.customers.find(x => String(x.id) === String(cid));
      const e = entryId ? state.entries.find(x => String(x.id) === String(entryId)) : null;
      document.getElementById('eFat').value = e?.fat || '';
      document.getElementById('eClr').value = e?.clr || '';
      document.getElementById('eSnf').value = e?.snf || '';
      toggleFatSnfVisibility();
      updateEntryCreditWarning();
    };
    const origItemChange = window.onEntryItemChange;
    window.onEntryItemChange = function (keepRate) {
      origItemChange(keepRate);
      toggleFatSnfVisibility();
    };
    const origMilkChange = window.onEntryMilkTypeChange;
    window.onEntryMilkTypeChange = function () {
      origMilkChange();
      if (document.getElementById('eFat')?.value) calcBuyMilkAutoRate();
    };
    window.saveEntryForm = function () {
      const id = document.getElementById('eId').value || uid('en');
      const cid = document.getElementById('eCustId').value;
      const c = state.customers.find(x => String(x.id) === String(cid));
      const old = state.entries.find(x => String(x.id) === String(id));
      const qty = Number(document.getElementById('eQty').value || 0);
      const rate = Number(document.getElementById('eRate').value || 0);
      const total = Number((qty * rate).toFixed(2));
      const mode = document.getElementById('eModeCash').classList.contains('active') ? 'Cash' : 'Credit';

      // Credit Limit Guard (#13)
      if (c && c.type === 'Sell' && mode === 'Credit' && Number(c.creditLimit || 0) > 0) {
        const curDue = getCustomerBalances(c.id, state.viewMonth).netDue;
        const oldCredit = (old && old.mode === 'Credit') ? Number(old.total || 0) : 0;
        const projected = curDue - oldCredit + total;
        if (projected > Number(c.creditLimit)) {
          if (!confirm(`⚠️ उधार सीमा चेतावनी!\n${c.name} की सीमा ${fmtRs(c.creditLimit)} है, इस एंट्री के बाद कुल उधार ${fmtRs(projected)} हो जाएगा।\nफिर भी सेव करें?`)) return;
        }
      }

      const fatBoxOpen = document.getElementById('eFatSnfBox')?.style.display !== 'none';
      const fat = fatBoxOpen ? (document.getElementById('eFat').value || '') : '';
      const clr = fatBoxOpen ? (document.getElementById('eClr').value || '') : '';
      const snf = fatBoxOpen ? (document.getElementById('eSnf').value || '') : '';
      let remarks = document.getElementById('eRemarks').value.trim();
      if (fat && !/Fat\s/i.test(remarks)) {
        const tag = `Fat ${fat}%${clr ? ' CLR ' + clr : ''}${snf ? ' SNF ' + snf + '%' : ''}`;
        remarks = remarks ? `${remarks} | ${tag}` : tag;
      }

      const rec = {
        id, customerId: cid, date: document.getElementById('eDate').value,
        time: nowTimeStr(), shift: document.getElementById('eShift').value,
        mode, category: document.getElementById('eCategory').value,
        milkType: document.getElementById('eMilkType').value,
        qty, rate, total, remarks, isAuto: false,
        fat, clr, snf, createdAt: old?.createdAt || new Date().toISOString()
      };
      const i = state.entries.findIndex(x => String(x.id) === String(id));
      if (i >= 0) state.entries[i] = rec; else state.entries.push(rec);

      const ops = [{ action: 'saveEntry', data: rec }];
      if (old) ops.push({ action: 'saveAudit', data: makeAudit('Edit', 'Entry', id, `${c?.name || ''} एंट्री बदली`, `${old.qty}L @ ₹${old.rate}`, `${rec.qty}L @ ₹${rec.rate}`) });
      pushToCloud({ action: 'batchSync', ops });
      closeModal('modal-entry');
      renderAll();
      showToast('✅ एंट्री सेव हो गई');
      if (document.getElementById('eSendWA').checked) shareSingleEntryWA(id);
    };

    // Extend Dues Hub chips (#15 Cycle Due, #17 Group Bills)
    injectDuesV5Chips();
  }

  // =========================================================================
  // 3. UI INJECTION
  // =========================================================================
  function injectQuickHubsAndDrawer() {
    const hub2 = document.getElementById('mkQuickHub2');
    if (hub2 && !document.getElementById('mkQuickHub3')) {
      hub2.insertAdjacentHTML('afterend', `
        <div class="mk-quick-hub3" id="mkQuickHub3">
          <button class="mk-hub3-btn walkin" onclick="openWalkinModal()">⚡ फुटकर</button>
          <button class="mk-hub3-btn" onclick="openQRScannerModal()">📷 स्कैन</button>
          <button class="mk-hub3-btn voice" onclick="startVoiceEntry('home')">🎙️ बोलें</button>
          <button class="mk-hub3-btn owner-only" onclick="switchView('events')">🎉 ऑर्डर<span class="mk-badge-dot" id="mkEvBadge" style="display:none">0</span></button>
        </div>
        <div class="mk-quick-hub3 owner-only" id="mkQuickHub4">
          <button class="mk-hub3-btn" onclick="switchView('suppliers')">🚚 व्यापारी</button>
          <button class="mk-hub3-btn" onclick="switchView('insights')">📈 ग्रोथ</button>
          <button class="mk-hub3-btn" onclick="openPosterModal()">🪪 पोस्टर</button>
          <button class="mk-hub3-btn" onclick="sendEveningClosingWA()">🌙 रिपोर्ट</button>
        </div>
        <div id="mkEvBannerWrap"></div>
        <div id="mkBackupBannerWrap"></div>`);
    }

    const drw = document.getElementById('drwAddon2');
    if (drw && !document.getElementById('drwAddon3')) {
      drw.insertAdjacentHTML('afterend', `
        <div id="drwAddon3">
          <button class="drawer-item" onclick="openWalkinModal();closeDrawer()">⚡ फुटकर क्विक सेल (Walk-in)</button>
          <button class="drawer-item" onclick="openQRScannerModal();closeDrawer()">📷 ग्राहक QR स्कैनर</button>
          <button class="drawer-item owner-only" onclick="switchView('events');closeDrawer()">🎉 शादी-ब्याह / त्योहार ऑर्डर बुक</button>
          <button class="drawer-item owner-only" onclick="switchView('suppliers');closeDrawer()">🚚 खल-चोकर व्यापारी व बोरी स्टॉक</button>
          <button class="drawer-item owner-only" onclick="switchView('insights');closeDrawer()">📈 छूटे ग्राहक व मासिक ग्रोथ</button>
          <button class="drawer-item owner-only" onclick="openPosterModal();closeDrawer()">🪪 A4 काउंटर पोस्टर प्रिंट</button>
          <button class="drawer-item owner-only" onclick="sendEveningClosingWA();closeDrawer()">🌙 शाम की WhatsApp क्लोजिंग रिपोर्ट</button>
        </div>`);
    }
  }

  function injectV5Views() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-events')) return;
    main.insertAdjacentHTML('beforeend', `
      <!-- #5 EVENT BULK ORDERS -->
      <section id="view-events" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">🎉 इवेंट / बल्क ऑर्डर बुक</strong>
          <button class="btn btn-primary btn-sm" onclick="openEventOrderModal()">+ नया ऑर्डर</button>
        </div>
        <div class="mk-seg-tabs">
          <button class="mk-seg-btn active" onclick="setEvFilter('booked', this)">बुक ऑर्डर</button>
          <button class="mk-seg-btn" onclick="setEvFilter('delivered', this)">पूरे हुए</button>
          <button class="mk-seg-btn" onclick="setEvFilter('cancelled', this)">रद्द</button>
        </div>
        <div class="mk-list-card" id="evList"></div>
      </section>

      <!-- #14 SUPPLIERS & BAG STOCK -->
      <section id="view-suppliers" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15px">🚚 व्यापारी व बोरी स्टॉक</strong>
          <button class="btn btn-primary btn-sm" onclick="openSupplierModal()">+ व्यापारी</button>
        </div>
        <div class="mk-bag-grid" id="supBagGrid"></div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" onclick="setSupTab('suppliers', this)">व्यापारी बकाया</button>
          <button class="mk-seg-btn" onclick="setSupTab('tx', this)">लेन-देन लॉग</button>
        </div>
        <div class="grid-2 mb8">
          <button class="btn btn-primary btn-sm" onclick="openSupTxModal('purchase')">+ माल खरीद (बोरी)</button>
          <button class="btn btn-green btn-sm" onclick="openSupTxModal('use')">- बोरी उपयोग (खोलें)</button>
        </div>
        <div id="supTab-suppliers" class="mk-list-card"></div>
        <div id="supTab-tx" class="mk-list-card" style="display:none"></div>
      </section>

      <!-- #16 INACTIVE CUSTOMERS, MoM & TOP 10 -->
      <section id="view-insights" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">📈 ग्रोथ व छूटे ग्राहक</strong>
          <span class="muted-xs" id="insMonthLbl"></span>
        </div>
        <div class="mk-seg-tabs">
          <button class="mk-seg-btn active" onclick="setInsTab('inactive', this)">⚠️ छूटे (<span id="insInactCnt">0</span>)</button>
          <button class="mk-seg-btn" onclick="setInsTab('mom', this)">📊 तुलना</button>
          <button class="mk-seg-btn" onclick="setInsTab('top', this)">🏆 Top 10</button>
        </div>
        <div id="insTab-inactive" class="mk-list-card"></div>
        <div id="insTab-mom" style="display:none"></div>
        <div id="insTab-top" class="mk-list-card" style="display:none"></div>
      </section>`);
  }

  function injectV5Modals() {
    if (document.getElementById('modal-walkin')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <!-- #11 WALK-IN QUICK SALE -->
      <div class="modal-backdrop" id="modal-walkin"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">⚡ फुटकर क्विक सेल (Walk-in)</div><button class="close-btn" onclick="closeModal('modal-walkin')">×</button></div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" id="wqCash" onclick="setWalkinMode('Cash')">💵 नकद (Cash)</button>
          <button class="mk-seg-btn" id="wqUpi" onclick="setWalkinMode('UPI')">📱 UPI</button>
        </div>
        <div class="form-group">
          <label class="form-label">सामान</label>
          <select class="form-select" id="wqItem" onchange="onWalkinItemChange()">
            <option value="Milk">🥛 दूध (Milk)</option><option value="Curd">🥣 दही (Curd)</option>
            <option value="Paneer">🧀 पनीर (Paneer)</option><option value="Ghee">🧈 घी (Ghee)</option>
            <option value="Khoya">🍮 खोया (Khoya)</option>
          </select>
        </div>
        <div class="mk-walkin-grid">
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(0.25, null)">250ml</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(0.5, null)">500ml</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(1, null)">1 L</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(2, null)">2 L</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(null, 25)">₹25</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(null, 50)">₹50</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(null, 100)">₹100</button>
          <button type="button" class="mk-wq-btn" onclick="quickWalkinSet(null, 200)">₹200</button>
        </div>
        <div class="grid-3">
          <div class="form-group"><label class="form-label">मात्रा</label><input class="form-input" type="number" step="0.05" id="wqQty" value="1" oninput="calcWalkinTotal()" /></div>
          <div class="form-group"><label class="form-label">रेट (₹)</label><input class="form-input" type="number" id="wqRate" value="50" oninput="calcWalkinTotal()" /></div>
          <div class="form-group"><label class="form-label">कुल (₹)</label><input class="form-input c-green" style="font-weight:800" type="number" id="wqTotal" value="50" oninput="calcWalkinFromTotal()" /></div>
        </div>
        <button class="btn btn-green full" onclick="saveWalkinSale()">✅ तुरंत बिक्री दर्ज करें</button>
        <div id="wqTodayList" style="margin-top:12px"></div>
      </div></div>

      <!-- #12 QR SCANNER -->
      <div class="modal-backdrop" id="modal-qr-scan"><div class="modal-sheet center-box">
        <div class="modal-header"><div class="modal-title">📷 ग्राहक QR स्कैनर</div><button class="close-btn" onclick="closeQRScannerModal()">×</button></div>
        <div class="mk-scan-wrap"><video id="qrVideo" playsinline></video><div class="mk-scan-frame"></div></div>
        <canvas id="qrCanvas" style="display:none"></canvas>
        <div class="muted-sm mb8" id="qrScanMsg">कैमरा ग्राहक के पासबुक QR के सामने रखें</div>
        <input class="form-input mb8" id="qrManualInput" placeholder="या ग्राहक नाम / मोबाइल / ID खोजें" oninput="qrManualMatch(this.value)" />
        <div id="qrManualResults"></div>
      </div></div>

      <!-- #5 EVENT ORDER FORM -->
      <div class="modal-backdrop" id="modal-event-form"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title" id="evFormTitle">नया इवेंट / बल्क ऑर्डर</div><button class="close-btn" onclick="closeModal('modal-event-form')">×</button></div>
        <input type="hidden" id="evId" />
        <div class="grid-2">
          <div class="form-group"><label class="form-label">ग्राहक नाम *</label><input class="form-input" id="evName" /></div>
          <div class="form-group"><label class="form-label">मोबाइल</label><input class="form-input" type="tel" maxlength="10" id="evPhone" /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">आइटम</label><select class="form-select" id="evItem" onchange="onEvItemChange()"><option value="Paneer">पनीर</option><option value="Khoya">खोया</option><option value="Milk">दूध</option><option value="Curd">दही</option><option value="Ghee">घी</option><option value="Other">अन्य</option></select></div>
          <div class="form-group"><label class="form-label">स्थिति</label><select class="form-select" id="evStatus"><option value="booked">बुक (Booked)</option><option value="delivered">पूरा हुआ (Delivered)</option><option value="cancelled">रद्द (Cancelled)</option></select></div>
        </div>
        <div class="grid-3">
          <div class="form-group"><label class="form-label">मात्रा</label><input class="form-input" type="number" step="0.5" id="evQty" value="10" oninput="calcEvTotal()" /></div>
          <div class="form-group"><label class="form-label">रेट (₹)</label><input class="form-input" type="number" id="evRate" value="360" oninput="calcEvTotal()" /></div>
          <div class="form-group"><label class="form-label">कुल (₹)</label><input class="form-input" type="number" id="evTotal" readonly style="font-weight:800" /></div>
        </div>
        <div class="grid-3">
          <div class="form-group"><label class="form-label">एडवांस बयाना</label><input class="form-input" type="number" id="evAdv" value="0" /></div>
          <div class="form-group"><label class="form-label">पिकअप तारीख</label><input class="form-input" type="date" id="evDate" /></div>
          <div class="form-group"><label class="form-label">समय</label><input class="form-input" type="time" id="evTime" value="09:00" /></div>
        </div>
        <div class="form-group"><label class="form-label">नोट्स</label><input class="form-input" id="evNotes" /></div>
        <div class="row-gap">
          <button class="btn btn-soft-red" id="evDelBtn" style="display:none" onclick="deleteEventOrder()">🗑</button>
          <button class="btn btn-primary" style="flex:1" onclick="saveEventOrderForm()">💾 ऑर्डर सेव करें</button>
        </div>
      </div></div>

      <!-- #14 SUPPLIER & TX MODALS -->
      <div class="modal-backdrop" id="modal-supplier"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">व्यापारी जोड़ें / एडिट करें</div><button class="close-btn" onclick="closeModal('modal-supplier')">×</button></div>
        <input type="hidden" id="supId" />
        <div class="form-group"><label class="form-label">व्यापारी / दुकान नाम *</label><input class="form-input" id="supName" /></div>
        <div class="form-group"><label class="form-label">मोबाइल</label><input class="form-input" type="tel" maxlength="10" id="supPhone" /></div>
        <div class="form-group"><label class="form-label">नोट्स</label><input class="form-input" id="supNotes" /></div>
        <button class="btn btn-primary full" onclick="saveSupplierForm()">💾 सेव करें</button>
      </div></div>

      <div class="modal-backdrop" id="modal-suptx"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title" id="stxTitle">व्यापारी लेन-देन</div><button class="close-btn" onclick="closeModal('modal-suptx')">×</button></div>
        <input type="hidden" id="stxType" />
        <div class="form-group" id="stxSupWrap"><label class="form-label">व्यापारी</label><select class="form-select" id="stxSupId"></select></div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">तारीख</label><input class="form-input" type="date" id="stxDate" /></div>
          <div class="form-group" id="stxItemWrap"><label class="form-label">आइटम</label><select class="form-select" id="stxItem"><option value="Khal">खल</option><option value="Chokar">चोकर</option><option value="Bhusa">भूसा</option><option value="Dana">दाना</option><option value="Other">अन्य</option></select></div>
        </div>
        <div class="grid-3" id="stxQtyRow">
          <div class="form-group"><label class="form-label">बोरी संख्या</label><input class="form-input" type="number" step="0.5" id="stxBags" value="1" oninput="calcStxAmt()" /></div>
          <div class="form-group"><label class="form-label">रेट/बोरी</label><input class="form-input" type="number" id="stxRate" value="0" oninput="calcStxAmt()" /></div>
          <div class="form-group"><label class="form-label">कुल (₹)</label><input class="form-input" type="number" id="stxAmt" /></div>
        </div>
        <div class="form-group" id="stxModeWrap"><label class="form-label">माध्यम</label><select class="form-select" id="stxMode"><option value="Credit">📒 उधार (Credit)</option><option value="Cash">💵 नकद (Cash)</option><option value="UPI">📱 UPI</option><option value="Bank">🏦 बैंक</option></select></div>
        <div class="form-group"><label class="form-label">नोट</label><input class="form-input" id="stxNote" /></div>
        <button class="btn btn-primary full" onclick="saveSupTxForm()">💾 दर्ज करें</button>
      </div></div>

      <!-- #17 COMBINED GROUP BILL CARD & PAYMENT -->
      <div class="modal-backdrop" id="modal-group-bill"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">👨‍👩‍👧 संयुक्त ग्रुप बिल कार्ड</div><button class="close-btn" onclick="closeModal('modal-group-bill')">×</button></div>
        <div class="mk-bill-card" id="grpBillArea">
          <div class="mk-bc-head">
            <img id="gbLogo" src="logo.png" class="mk-bc-logo" onerror="this.src=FALLBACK_LOGO" />
            <div><div class="mk-bc-biz" id="gbBiz">संजय अमृत डेयरी</div><div class="mk-bc-tag" id="gbTag">शुद्धता हमारी पहचान</div></div>
          </div>
          <div class="mk-bc-body">
            <div class="between-row mb8"><strong style="font-size:16px" id="gbName"></strong><span class="c-blue" style="font-weight:800" id="gbMonth"></span></div>
            <div class="mk-bc-ledger" id="gbMembers"></div>
            <div class="mk-bc-total" style="padding:4px 6px"><span>कुल ग्रुप देय</span><span id="gbTotalDue">₹0</span></div>
            <div class="mk-bc-pay mt10"><div id="gbQR"></div><div style="font-size:11.5px"><div style="font-weight:800;color:#0c3891">एक साथ स्कैन करके पेमेंट करें</div><div id="gbUpiId" style="font-weight:700"></div></div></div>
          </div>
          <div class="mk-bc-foot">धन्यवाद! 🙏</div>
        </div>
        <div class="grid-2 mt10">
          <button class="btn btn-green" onclick="shareGroupBillPNG()">📤 WhatsApp इमेज</button>
          <button class="btn btn-primary" onclick="downloadGroupBillPNG()">⬇️ PNG डाउनलोड</button>
        </div>
      </div></div>

      <div class="modal-backdrop" id="modal-group-pay"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title" id="gpTitle">ग्रुप पेमेंट जमा</div><button class="close-btn" onclick="closeModal('modal-group-pay')">×</button></div>
        <div class="muted-sm mb8" id="gpInfo"></div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">कुल जमा राशि (₹)</label><input class="form-input" type="number" id="gpAmt" style="font-size:18px;font-weight:800" /></div>
          <div class="form-group"><label class="form-label">तारीख</label><input class="form-input" type="date" id="gpDate" /></div>
        </div>
        <div class="form-group"><label class="form-label">माध्यम</label><select class="form-select" id="gpMode"><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option></select></div>
        <button class="btn btn-green full" onclick="saveGroupPayment()">✅ सभी खातों में समायोजित करें</button>
      </div></div>

      <!-- #10 PRINTABLE A4 COUNTER POSTER -->
      <div class="modal-backdrop" id="modal-poster"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">🪪 काउंटर पोस्टर (A4 Standee)</div><button class="close-btn" onclick="closeModal('modal-poster')">×</button></div>
        <div id="posterRenderArea" class="mk-poster-a4">
          <img id="pstLogo" src="logo.png" class="mk-poster-logo" onerror="this.src=FALLBACK_LOGO" />
          <div class="mk-poster-biz" id="pstBiz">संजय अमृत डेयरी</div>
          <div class="mk-poster-tag" id="pstTag">शुद्धता हमारी पहचान</div>
          <div style="font-size:13.5px;font-weight:700;color:#1e293b">ताज़ा व शुद्ध दूध, दही, पनीर, घी और खोया</div>
          <div class="mk-poster-qrs">
            <div class="mk-poster-qbox">
              <div class="mk-poster-qtitle">📖 अपना दूध खाता देखें</div>
              <div id="pstPassQR"></div>
              <div style="font-size:10.5px;font-weight:700">स्कैन करें व मोबाइल नं. डालें</div>
            </div>
            <div class="mk-poster-qbox" style="border-color:#86efac;background:#f0fdf4">
              <div class="mk-poster-qtitle" style="color:#15803d">💳 UPI पेमेंट करें</div>
              <div id="pstUpiQR"></div>
              <div style="font-size:10.5px;font-weight:700;word-break:break-all" id="pstUpiId"></div>
            </div>
          </div>
          <div class="mk-poster-foot">📞 संपर्क: <span id="pstPhone"></span> <span id="pstAddr"></span></div>
        </div>
        <div class="grid-2 mt10">
          <button class="btn btn-primary" onclick="printPosterA4()">🖨️ A4 प्रिंट करें</button>
          <button class="btn btn-green" onclick="downloadPosterPNG()">⬇️ PNG डाउनलोड</button>
        </div>
      </div></div>`);
  }

  function injectSettingsV5Cards() {
    const sec = document.getElementById('view-settings');
    if (!sec || document.getElementById('v5FatSettingsCard')) return;
    sec.insertAdjacentHTML('beforeend', `
      <div class="card" id="v5FatSettingsCard">
        <div class="sec-h c-blue">🧪 Buy Milk Fat-SNF ऑटो रेट सूत्र</div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">गाय Fat रेट (₹/Fat)</label><input class="form-input" type="number" step="0.1" id="setFatCow" /></div>
          <div class="form-group"><label class="form-label">भैंस Fat रेट (₹/Fat)</label><input class="form-input" type="number" step="0.1" id="setFatBuf" /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">बेस SNF (%)</label><input class="form-input" type="number" step="0.1" id="setSnfBase" /></div>
          <div class="form-group"><label class="form-label">SNF दर (₹ प्रति 1% अंतर)</label><input class="form-input" type="number" step="0.1" id="setSnfRate" /></div>
        </div>
        <button class="btn btn-primary full btn-sm" onclick="saveFatSnfSettings()">💾 रेट सूत्र सेव करें</button>
      </div>

      <div class="card" id="v5BackupCard">
        <div class="sec-h">💾 फुल बैकअप (JSON) व सालाना आर्काइव</div>
        <div class="muted-xs mb8">आखिरी बैकअप: <strong id="setLastBackup">कभी नहीं</strong></div>
        <div class="grid-2 mb8">
          <button class="btn btn-green btn-sm" onclick="downloadFullBackupJSON()">⬇️ JSON बैकअप लें</button>
          <label class="btn btn-outline btn-sm" style="cursor:pointer">⬆️ रीस्टोर करें<input type="file" accept=".json" style="display:none" onchange="restoreFullBackupJSON(event)" /></label>
        </div>
        <div class="row-gap" style="align-items:center;border-top:1px dashed #cbd5e1;padding-top:9px;margin-top:6px">
          <input class="form-input" type="number" id="archYearInp" placeholder="2025" style="width:95px" value="${new Date().getFullYear() - 1}" />
          <button class="btn btn-soft-red btn-sm" style="flex:1" onclick="runYearArchive()">📦 पुराना साल आर्काइव करें</button>
        </div>
      </div>`);
    fillSettingsV5Fields();
  }

  function fillSettingsV5Fields() {
    const s = state.settings;
    if (document.getElementById('setFatCow')) document.getElementById('setFatCow').value = s.fatRateCow ?? 8;
    if (document.getElementById('setFatBuf')) document.getElementById('setFatBuf').value = s.fatRateBuf ?? 9;
    if (document.getElementById('setSnfBase')) document.getElementById('setSnfBase').value = s.snfBonusBase ?? 8.5;
    if (document.getElementById('setSnfRate')) document.getElementById('setSnfRate').value = s.snfRatePerPoint ?? 2;
    if (document.getElementById('setLastBackup')) document.getElementById('setLastBackup').textContent = s.lastBackupDate ? fmtDayDate(s.lastBackupDate, true) : 'अभी तक नहीं';
  }

  window.saveFatSnfSettings = function () {
    const patch = {
      fatRateCow: document.getElementById('setFatCow').value || '8',
      fatRateBuf: document.getElementById('setFatBuf').value || '9',
      snfBonusBase: document.getElementById('setSnfBase').value || '8.5',
      snfRatePerPoint: document.getElementById('setSnfRate').value || '2'
    };
    state.settings = { ...state.settings, ...patch };
    pushToCloud({ action: 'saveSettings', data: patch });
    showToast('✅ Fat-SNF रेट सूत्र सेव हो गया');
  };

  function enhanceCustomerModalV5() {
    const modal = document.querySelector('#modal-customer .modal-sheet');
    if (!modal || document.getElementById('cV5Fields')) return;
    const saveBtn = modal.querySelector('button[onclick="saveCustomerForm()"]');
    if (saveBtn) {
      saveBtn.insertAdjacentHTML('beforebegin', `
        <div id="cV5Fields">
          <div class="grid-2">
            <div class="form-group"><label class="form-label">उधार सीमा (₹ — 0=कोई सीमा नहीं)</label><input class="form-input" type="number" id="cCreditLimit" placeholder="जैसे: 2000" /></div>
            <div class="form-group"><label class="form-label">बिलिंग साइकिल</label><select class="form-select" id="cBillingCycle"><option value="monthly">मासिक</option><option value="10days">10-दिन</option><option value="weekly">साप्ताहिक</option></select></div>
          </div>
          <div class="form-group"><label class="form-label">संयुक्त परिवार / दुकान ग्रुप (Optional)</label><input class="form-input" id="cGroupName" placeholder="जैसे: वर्मा परिवार (एक साथ बिल के लिए)" /></div>
        </div>`);
    }
  }

  function enhanceEntryModalV5() {
    const modal = document.querySelector('#modal-entry .modal-sheet');
    if (!modal || document.getElementById('eVoiceBar')) return;
    const tabs = modal.querySelector('.mk-seg-tabs');
    if (tabs) {
      tabs.insertAdjacentHTML('beforebegin', `
        <div class="mk-voice-bar" id="eVoiceBar">
          <span>बोलकर भरें: <em>"एक लीटर भैंस शाम"</em></span>
          <button type="button" class="mk-mic-btn" id="eMicBtn" onclick="startVoiceEntry('modal')">🎙️ बोलें</button>
        </div>
        <div id="eCreditWarn"></div>`);
    }
    const chips = modal.querySelector('.chips');
    if (chips) {
      chips.insertAdjacentHTML('beforebegin', `
        <div class="mk-fatsnf-box" id="eFatSnfBox" style="display:none">
          <div class="mk-fatsnf-title"><span>🧪 Buy Milk Fat-SNF ऑटो रेट</span><span id="eSnfPreview">SNF: -</span></div>
          <div class="grid-3">
            <input class="form-input" type="number" step="0.1" id="eFat" placeholder="Fat %" oninput="calcBuyMilkAutoRate()" />
            <input class="form-input" type="number" step="0.5" id="eClr" placeholder="CLR" oninput="calcBuyMilkAutoRate()" />
            <input class="form-input" type="text" id="eSnf" placeholder="SNF %" readonly style="font-weight:800;color:#1e40af" />
          </div>
        </div>`);
    }
    ['eQty', 'eRate'].forEach(id => document.getElementById(id)?.addEventListener('input', updateEntryCreditWarning));
    document.getElementById('eModeCash')?.addEventListener('click', updateEntryCreditWarning);
    document.getElementById('eModeCredit')?.addEventListener('click', updateEntryCreditWarning);
  }

  function toggleFatSnfVisibility() {
    const box = document.getElementById('eFatSnfBox');
    if (!box) return;
    const c = state.customers.find(x => String(x.id) === String(document.getElementById('eCustId')?.value));
    const cat = document.getElementById('eCategory')?.value;
    box.style.display = (c?.type === 'Buy' && cat === 'Milk') ? 'block' : 'none';
  }

  window.calcBuyMilkAutoRate = function () {
    const fat = Number(document.getElementById('eFat')?.value || 0);
    const clr = Number(document.getElementById('eClr')?.value || 0);
    if (fat <= 0) return;
    const snf = clr > 0 ? ((clr / 4) + (0.2 * fat) + 0.36) : 0;
    document.getElementById('eSnf').value = snf > 0 ? snf.toFixed(2) : '';
    document.getElementById('eSnfPreview').textContent = snf > 0 ? `SNF: ${snf.toFixed(2)}%` : 'CLR डालें';
    const mt = document.getElementById('eMilkType').value;
    const fatRate = Number(mt === 'Buffalo' ? (state.settings.fatRateBuf ?? 9) : (state.settings.fatRateCow ?? 8));
    const baseSnf = Number(state.settings.snfBonusBase ?? 8.5);
    const snfPt = Number(state.settings.snfRatePerPoint ?? 2);
    const rate = Math.max(1, (fat * fatRate) + (snf > 0 ? (snf - baseSnf) * snfPt : 0));
    document.getElementById('eRate').value = rate.toFixed(2);
    calcEntryTotal();
  };

  function updateEntryCreditWarning() {
    const box = document.getElementById('eCreditWarn');
    if (!box) return;
    const c = state.customers.find(x => String(x.id) === String(document.getElementById('eCustId')?.value));
    const lim = Number(c?.creditLimit || 0);
    const isCash = document.getElementById('eModeCash')?.classList.contains('active');
    if (!c || c.type !== 'Sell' || lim <= 0 || isCash) { box.innerHTML = ''; return; }
    const oldId = document.getElementById('eId')?.value;
    const old = oldId ? state.entries.find(x => String(x.id) === String(oldId)) : null;
    const oldCred = (old && old.mode === 'Credit') ? Number(old.total || 0) : 0;
    const addAmt = Number(document.getElementById('eTotal')?.value || 0);
    const proj = getCustomerBalances(c.id, state.viewMonth).netDue - oldCred + addAmt;
    const pct = Math.round((proj / lim) * 100);
    if (pct >= 100) box.innerHTML = `<div class="mk-credit-warn over">⛔ उधार सीमा पार! (${fmtRs(proj)} / ${fmtRs(lim)} — ${pct}%)</div>`;
    else if (pct >= 80) box.innerHTML = `<div class="mk-credit-warn warn">⚠️ सीमा के करीब (${fmtRs(proj)} / ${fmtRs(lim)} — ${pct}%)</div>`;
    else box.innerHTML = '';
  }

  // =========================================================================
  // 4. HOME DECORATIONS, BANNERS & CUSTOMER DETAIL CREDIT BAR
  // =========================================================================
  function renderHomeV5Decorations() {
    ensureV5Arrays();
    const td = toLocalYMD(), tmr = addDaysL(td, 1);
    const soonEv = state.eventOrders.filter(o => o.status === 'booked' && (o.pickupDate === td || o.pickupDate === tmr));
    const badge = document.getElementById('mkEvBadge');
    if (badge) { badge.textContent = soonEv.length; badge.style.display = soonEv.length ? 'flex' : 'none'; }

    const evWrap = document.getElementById('mkEvBannerWrap');
    if (evWrap) {
      evWrap.innerHTML = soonEv.length ? `
        <div class="mk-alert-banner event" onclick="switchView('events')" style="cursor:pointer">
          <span>🎉 <strong>${soonEv.length} ऑर्डर तैयार रखने हैं</strong> (${soonEv.map(o => `${o.customerName}: ${o.qty} ${ITEM_HI[o.item] || o.item}`).slice(0, 2).join(', ')})</span>
          <span style="font-weight:800">देखें ›</span>
        </div>` : '';
    }

    const bkWrap = document.getElementById('mkBackupBannerWrap');
    if (bkWrap) {
      const last = state.settings.lastBackupDate;
      const needBk = (state.entries.length >= 3 && !last) || (last && daysDiff(last, td) >= 15);
      bkWrap.innerHTML = needBk ? `
        <div class="mk-alert-banner backup">
          <span>💾 ${last ? `आखिरी बैकअप ${daysDiff(last, td)} दिन पहले` : 'सुरक्षा के लिए पहला JSON बैकअप लें'}</span>
          <button class="btn btn-primary btn-sm" style="padding:4px 9px;font-size:11px" onclick="downloadFullBackupJSON()">बैकअप</button>
        </div>` : '';
    }

    // Add Credit Limit / Billing Cycle / Group tags on home rows
    document.querySelectorAll('#customerList .mk-cust-row').forEach(row => {
      const left = row.querySelector('.mk-cust-left'); if (!left) return;
      const m = (left.getAttribute('onclick') || '').match(/openCustomerDetail\('([^']+)'\)/);
      if (!m) return;
      const c = state.customers.find(x => String(x.id) === String(m[1])); if (!c) return;
      const nameEl = row.querySelector('.mk-cust-name');
      const lim = Number(c.creditLimit || 0);
      if (nameEl && lim > 0 && c.type === 'Sell' && !nameEl.querySelector('.mk-cred-chip')) {
        const due = getCustomerBalances(c.id, state.viewMonth).netDue;
        const pct = due / lim;
        if (pct >= 1) nameEl.insertAdjacentHTML('beforeend', `<span class="mk-cred-chip over">सीमा पार</span>`);
        else if (pct >= 0.8) nameEl.insertAdjacentHTML('beforeend', `<span class="mk-cred-chip warn">~सीमा</span>`);
      }
      const timeEl = row.querySelector('.mk-cust-time');
      if (timeEl && c.billingCycle && c.billingCycle !== 'monthly' && !timeEl.querySelector('.mk-cycle-pill')) {
        timeEl.insertAdjacentHTML('beforeend', `<span class="mk-cycle-pill">${CYCLE_HI[c.billingCycle]}</span>`);
      }
    });
  }

  function renderDetailCreditBar(cid) {
    const strip = document.getElementById('detAddonStrip');
    const c = state.customers.find(x => String(x.id) === String(cid));
    if (!strip || !c) return;
    let oldBar = document.getElementById('detCredBar'); if (oldBar) oldBar.remove();
    const lim = Number(c.creditLimit || 0);
    if (c.type === 'Sell' && lim > 0) {
      const due = Math.max(0, getCustomerBalances(c.id, state.viewMonth).netDue);
      const pct = Math.min(100, Math.round((due / lim) * 100));
      const color = pct >= 100 ? '#dc2626' : (pct >= 80 ? '#d97706' : '#16a34a');
      strip.insertAdjacentHTML('beforeend', `
        <div class="mk-cred-bar" id="detCredBar">
          <div class="between-row"><span>उधार सीमा (${CYCLE_HI[c.billingCycle || 'monthly']}${c.groupName ? ' • ' + escapeHtml(c.groupName) : ''})</span><strong style="color:${color}">${fmtRs(due)} / ${fmtRs(lim)}</strong></div>
          <div class="mk-cred-track"><div class="mk-cred-fill" style="width:${pct}%;background:${color}"></div></div>
        </div>`);
    }
  }

  // =========================================================================
  // 5. #1 HINDI VOICE ENTRY
  // =========================================================================
  function normHindiDigits(str) {
    const hi = '०१२३४५६७८९';
    return String(str || '').replace(/[०-९]/g, d => hi.indexOf(d));
  }

  function parseVoiceCommand(rawText) {
    const txt = normHindiDigits(rawText).toLowerCase().trim();
    const res = { qty: null, milkType: null, category: 'Milk', shift: null, mode: null, customer: null };

    if (/दही|curd|dahi/.test(txt)) res.category = 'Curd';
    else if (/पनीर|paneer|panir/.test(txt)) res.category = 'Paneer';
    else if (/घी|ghee/.test(txt)) res.category = 'Ghee';
    else if (/खोया|मावा|khoya|mawa/.test(txt)) res.category = 'Khoya';

    if (/भैंस|buffalo|bhains|bhais/.test(txt)) res.milkType = 'Buffalo';
    else if (/गाय|cow|gay/.test(txt)) res.milkType = 'Cow';

    if (/सुबह|morning|subah/.test(txt)) res.shift = 'Morning';
    else if (/शाम|evening|shaam|sham/.test(txt)) res.shift = 'Evening';

    if (/नकद|cash|nagad/.test(txt)) res.mode = 'Cash';
    else if (/उधार|credit|udhar/.test(txt)) res.mode = 'Credit';

    // Qty parsing
    const gm = txt.match(/(\d+(?:\.\d+)?)\s*(ml|एमएल|ग्राम|gram|gm)/);
    if (gm) res.qty = Number((Number(gm[1]) / 1000).toFixed(2));
    else if (/डेढ़|डेढ|1\.5|dedh/.test(txt)) res.qty = 1.5;
    else if (/ढाई|अढाई|2\.5|dhai/.test(txt)) res.qty = 2.5;
    else if (/आधा|अधा|half|aadha/.test(txt)) res.qty = 0.5;
    else if (/पौने\s*एक|पौन|750/.test(txt)) res.qty = 0.75;
    else if (/पाव|250|paav/.test(txt)) res.qty = 0.25;
    else if (/सवा\s*एक|sawa/.test(txt)) res.qty = 1.25;
    else {
      const nm = txt.match(/(\d+(?:\.\d+)?)/);
      if (nm) res.qty = Number(nm[1]);
      else {
        const words = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'दस': 10, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5 };
        for (const w in words) { if (txt.includes(w)) { res.qty = words[w]; break; } }
      }
    }

    // Best customer name match
    const sorted = [...state.customers].sort((a, b) => (b.name || '').length - (a.name || '').length);
    for (const c of sorted) {
      const cn = (c.name || '').toLowerCase().trim();
      if (!cn) continue;
      if (txt.includes(cn) || (cn.split(/\s+/)[0].length >= 3 && txt.includes(cn.split(/\s+/)[0]))) {
        res.customer = c; break;
      }
    }
    return res;
  }

  window.startVoiceEntry = function (source) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return showToast('इस ब्राउज़र में बोलकर एंट्री उपलब्ध नहीं — Chrome उपयोग करें');
    if (activeVoiceRec) { activeVoiceRec.stop(); activeVoiceRec = null; return; }

    const rec = new SR();
    activeVoiceRec = rec;
    rec.lang = 'hi-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    const micBtn = document.getElementById('eMicBtn');
    if (micBtn) { micBtn.classList.add('listening'); micBtn.textContent = 'सुन रहा है...'; }
    showToast('🎙️ बोलिए: जैसे "भोला सिंह एक लीटर भैंस शाम"');

    rec.onresult = (ev) => {
      const transcript = ev.results[0][0].transcript;
      const p = parseVoiceCommand(transcript);
      if (source === 'home') {
        if (!p.customer) {
          showToast(`सुना: "${transcript}" — ग्राहक नहीं मिला, पहले ग्राहक चुनें`);
          return;
        }
        openEntryModal(p.customer.id);
      }
      if (p.category) { document.getElementById('eCategory').value = p.category; onEntryItemChange(false); }
      if (p.milkType && p.category === 'Milk') { document.getElementById('eMilkType').value = p.milkType; onEntryMilkTypeChange(); }
      if (p.qty !== null) document.getElementById('eQty').value = p.qty;
      if (p.shift) document.getElementById('eShift').value = p.shift;
      if (p.mode) setEntryMode(p.mode);
      calcEntryTotal();
      updateEntryCreditWarning();
      showToast(`✅ भरा गया: "${transcript}"`);
    };
    rec.onerror = () => showToast('आवाज़ साफ़ नहीं मिली — दोबारा बोलें');
    rec.onend = () => {
      activeVoiceRec = null;
      if (micBtn) { micBtn.classList.remove('listening'); micBtn.textContent = '🎙️ बोलें'; }
    };
    rec.start();
  };

  // =========================================================================
  // 6. #11 WALK-IN QUICK SALE
  // =========================================================================
  window.openWalkinModal = function () {
    setWalkinMode('Cash');
    onWalkinItemChange();
    renderWalkinTodayList();
    openModal('modal-walkin');
  };
  window.setWalkinMode = function (m) {
    walkinPayMode = m;
    document.getElementById('wqCash').classList.toggle('active', m === 'Cash');
    document.getElementById('wqUpi').classList.toggle('active', m === 'UPI');
  };
  window.onWalkinItemChange = function () {
    const it = document.getElementById('wqItem').value;
    document.getElementById('wqRate').value = ITEM_RATES[it] || 50;
    calcWalkinTotal();
  };
  window.quickWalkinSet = function (qty, rs) {
    const r = Number(document.getElementById('wqRate').value || 50);
    if (qty !== null) {
      document.getElementById('wqQty').value = qty;
      document.getElementById('wqTotal').value = (qty * r).toFixed(2);
    } else if (rs !== null) {
      document.getElementById('wqTotal').value = rs;
      document.getElementById('wqQty').value = (rs / r).toFixed(2);
    }
  };
  window.calcWalkinTotal = function () {
    document.getElementById('wqTotal').value = (Number(document.getElementById('wqQty').value || 0) * Number(document.getElementById('wqRate').value || 0)).toFixed(2);
  };
  window.calcWalkinFromTotal = function () {
    const r = Number(document.getElementById('wqRate').value || 50);
    if (r > 0) document.getElementById('wqQty').value = (Number(document.getElementById('wqTotal').value || 0) / r).toFixed(2);
  };
  window.saveWalkinSale = function () {
    const qty = Number(document.getElementById('wqQty').value || 0);
    const rate = Number(document.getElementById('wqRate').value || 0);
    const total = Number(document.getElementById('wqTotal').value || 0);
    if (total <= 0) return showToast('सही राशि/मात्रा डालें');
    const item = document.getElementById('wqItem').value;
    const ds = state.viewDate || toLocalYMD();
    const en = {
      id: uid('en'), customerId: WALKIN_ID, date: ds, time: nowTimeStr(),
      shift: new Date().getHours() < 14 ? 'Morning' : 'Evening',
      mode: walkinPayMode === 'Cash' ? 'Cash' : 'Credit',
      category: item, milkType: item === 'Milk' ? 'Cow' : 'Other',
      qty, rate, total, remarks: `Walk-in (${walkinPayMode})`, isAuto: false,
      fat: '', clr: '', snf: '', createdAt: new Date().toISOString()
    };
    state.entries.push(en);
    const ops = [{ action: 'saveEntry', data: en }];
    if (walkinPayMode === 'UPI') {
      const pay = { id: uid('pay'), customerId: WALKIN_ID, date: ds, month: ds.slice(0, 7), amount: total, mode: 'UPI', note: 'Walk-in UPI:' + en.id, createdAt: new Date().toISOString() };
      state.payments.push(pay);
      ops.push({ action: 'savePayment', data: pay });
    }
    pushToCloud({ action: 'batchSync', ops });
    renderAll();
    renderWalkinTodayList();
    showToast(`⚡ फुटकर बिक्री ₹${total} (${walkinPayMode}) दर्ज!`);
  };
  function renderWalkinTodayList() {
    const ds = state.viewDate || toLocalYMD();
    const list = state.entries.filter(e => e.customerId === WALKIN_ID && e.date === ds).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const sum = list.reduce((s, e) => s + Number(e.total || 0), 0);
    document.getElementById('wqTodayList').innerHTML = `<div class="between-row mb8"><strong style="font-size:13px">आज की फुटकर बिक्री (${list.length})</strong><strong class="c-green">${fmtRs(sum)}</strong></div>` +
      (list.slice(0, 10).map(e => `<div class="mk-entry-row" style="padding:8px 4px">
        <div><strong>${ITEM_HI[e.category] || e.category} ${e.qty}</strong> <span class="muted-xs">• ${e.remarks}</span></div>
        <div class="row-gap"><strong>${fmtRs(e.total)}</strong><button class="btn btn-soft-red btn-sm" style="padding:2px 7px" onclick="deleteWalkinSale('${e.id}')">🗑</button></div>
      </div>`).join('') || `<div class="muted-xs center-box">आज अभी कोई फुटकर बिक्री नहीं</div>`);
  }
  window.deleteWalkinSale = function (entryId) {
    const en = state.entries.find(x => String(x.id) === String(entryId)); if (!en || !confirm('फुटकर बिक्री हटाएं?')) return;
    const ops = [{ action: 'deleteEntry', id: entryId }];
    const tr = makeTrash('Entry', en, `फुटकर: ${en.category} ₹${en.total}`);
    state.trash.unshift(tr); ops.push({ action: 'saveTrash', data: tr });
    state.entries = state.entries.filter(x => String(x.id) !== String(entryId));
    const linked = state.payments.find(p => p.note === 'Walk-in UPI:' + entryId);
    if (linked) { state.payments = state.payments.filter(p => p.id !== linked.id); ops.push({ action: 'deletePayment', id: linked.id }); }
    pushToCloud({ action: 'batchSync', ops });
    renderAll(); renderWalkinTodayList();
  };

  // =========================================================================
  // 7. #12 CUSTOMER QR CARD (PORTAL) & CAMERA SCANNER (OWNER)
  // =========================================================================
  function hookPortalQRCard() {
    const origLoad = window.loadPortalResponse;
    window.loadPortalResponse = function (j) { origLoad(j); renderPortalQRCard(); };
    const origRen = window.renderPortalDashboard;
    window.renderPortalDashboard = function () { origRen(); renderPortalQRCard(); };
  }
  function renderPortalQRCard() {
    const dash = document.getElementById('portalDashBox');
    if (!dash || !portalActiveCustomerId) return;
    let card = document.getElementById('portalQRCardBox');
    if (!card) {
      card = document.createElement('div');
      card.id = 'portalQRCardBox';
      card.className = 'mk-cust-qr-card';
      dash.appendChild(card);
    }
    const c = (portalData.customers || []).find(x => String(x.id) === String(portalActiveCustomerId));
    card.innerHTML = `<div style="font-weight:800;font-size:14px;color:#1266e3">🪪 मेरा ग्राहक QR कार्ड</div>
      <div class="muted-xs">डेयरी काउंटर पर तुरंत एंट्री के लिए यह QR दिखाएं</div>
      <div id="portalMyQRBox"></div>
      <div style="font-weight:700;font-size:12.5px">${escapeHtml(c?.name || '')} • ${c?.phone || ''}</div>`;
    const box = document.getElementById('portalMyQRBox'); box.innerHTML = '';
    new QRCode(box, { text: `SAD:${portalActiveCustomerId}`, width: 140, height: 140 });
  }

  window.openQRScannerModal = async function () {
    openModal('modal-qr-scan');
    document.getElementById('qrManualInput').value = '';
    document.getElementById('qrManualResults').innerHTML = '';
    const msg = document.getElementById('qrScanMsg');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'कैमरा उपलब्ध नहीं — नीचे नाम या मोबाइल लिखकर चुनें'; return;
    }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const video = document.getElementById('qrVideo');
      video.srcObject = scanStream;
      await video.play();
      msg.textContent = 'कैमरा ग्राहक के QR कार्ड के सामने रखें...';
      scanLoop();
    } catch (e) {
      msg.textContent = 'कैमरा अनुमति नहीं मिली — नीचे नाम/मोबाइल से खोजें';
    }
  };
  function scanLoop() {
    const video = document.getElementById('qrVideo'), canvas = document.getElementById('qrCanvas');
    if (!scanStream || !video) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (window.jsQR) {
        const code = window.jsQR(imgData.data, imgData.width, imgData.height);
        if (code && code.data) { handleScannedCode(code.data); return; }
      }
    }
    scanRaf = requestAnimationFrame(scanLoop);
  }
  function handleScannedCode(raw) {
    let cid = '';
    if (raw.startsWith('SAD:')) cid = raw.slice(4).trim();
    else if (raw.includes('passbook=')) { try { cid = new URL(raw).searchParams.get('passbook') || ''; } catch {} }
    else cid = raw.trim();
    const digits = raw.replace(/\D/g, '').slice(-10);
    const c = state.customers.find(x => String(x.id) === cid || (digits.length === 10 && String(x.phone) === digits));
    if (!c) { document.getElementById('qrScanMsg').textContent = 'अज्ञात QR — दोबारा स्कैन करें'; scanRaf = requestAnimationFrame(scanLoop); return; }
    closeQRScannerModal();
    openEntryModal(c.id);
    showToast(`✅ ${c.name} खुल गया!`);
  }
  window.closeQRScannerModal = function () {
    if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = null; }
    if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
    closeModal('modal-qr-scan');
  };
  window.qrManualMatch = function (q) {
    q = (q || '').toLowerCase().trim();
    if (!q) { document.getElementById('qrManualResults').innerHTML = ''; return; }
    const hits = state.customers.filter(c => (c.name || '').toLowerCase().includes(q) || String(c.phone || '').includes(q) || String(c.id) === q).slice(0, 5);
    document.getElementById('qrManualResults').innerHTML = hits.map(c => `<div class="mk-entry-row" style="padding:8px;cursor:pointer" onclick="closeQRScannerModal();openEntryModal('${c.id}')"><strong>${escapeHtml(c.name)}</strong><span class="muted-xs">${c.phone || ''} → + Entry</span></div>`).join('');
  };

  // =========================================================================
  // 8. #5 EVENT / FESTIVAL BULK ORDER BOOK
  // =========================================================================
  window.setEvFilter = function (f, btn) {
    evFilter = f; btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    renderEventsView();
  };
  window.renderEventsView = function () {
    ensureV5Arrays();
    const td = toLocalYMD(), tmr = addDaysL(td, 1);
    const list = state.eventOrders.filter(o => o.status === evFilter).sort((a, b) => (a.pickupDate || '').localeCompare(b.pickupDate || ''));
    document.getElementById('evList').innerHTML = list.length ? list.map(o => {
      const soon = o.status === 'booked' && (o.pickupDate === td || o.pickupDate === tmr);
      const rem = Math.max(0, Number(o.total || 0) - Number(o.advance || 0));
      return `<div class="mk-ev-card ${soon ? 'soon' : ''}">
        <div class="between-row mb8">
          <div><strong>${escapeHtml(o.customerName)}</strong> ${soon ? '<span class="mk-cred-chip warn">जल्द!</span>' : ''}<div class="muted-xs">📞 ${o.phone || '-'} • ${fmtDayDate(o.pickupDate, false)} ${o.pickupTime || ''}</div></div>
          <span class="mk-ev-status ${o.status}">${o.status}</span>
        </div>
        <div style="font-size:13.5px;font-weight:700">${ITEM_HI[o.item] || o.item}: ${o.qty} @ ₹${o.rate} = ${fmtRs(o.total)}</div>
        <div class="muted-xs">एडवांस: <strong class="c-green">${fmtRs(o.advance)}</strong> • शेष लेना: <strong class="c-red">${fmtRs(rem)}</strong> ${o.notes ? '• ' + escapeHtml(o.notes) : ''}</div>
        <div class="row-gap mt10">
          <button class="btn btn-outline btn-sm" onclick="openEventOrderModal('${o.id}')">✏️ Edit</button>
          <button class="btn btn-green btn-sm" onclick="sendEventWA('${o.id}')">💬 WA</button>
          ${o.status === 'booked' ? `<button class="btn btn-primary btn-sm" style="flex:1" onclick="completeEventOrder('${o.id}')">✅ डिलीवर हुआ</button>` : ''}
        </div>
      </div>`;
    }).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस श्रेणी में कोई ऑर्डर नहीं</div>`;
  };
  window.openEventOrderModal = function (id = null) {
    const o = id ? state.eventOrders.find(x => String(x.id) === String(id)) : null;
    document.getElementById('evFormTitle').textContent = o ? 'ऑर्डर एडिट करें' : 'नया इवेंट / बल्क ऑर्डर';
    document.getElementById('evId').value = o ? o.id : '';
    document.getElementById('evName').value = o ? o.customerName : '';
    document.getElementById('evPhone').value = o ? o.phone : '';
    document.getElementById('evItem').value = o ? o.item : 'Paneer';
    document.getElementById('evStatus').value = o ? o.status : 'booked';
    document.getElementById('evQty').value = o ? o.qty : 10;
    document.getElementById('evRate').value = o ? o.rate : (ITEM_RATES.Paneer || 360);
    document.getElementById('evAdv').value = o ? o.advance : 0;
    document.getElementById('evDate').value = o ? o.pickupDate : addDaysL(toLocalYMD(), 2);
    document.getElementById('evTime').value = o ? (o.pickupTime || '09:00') : '09:00';
    document.getElementById('evNotes').value = o ? (o.notes || '') : '';
    document.getElementById('evDelBtn').style.display = o ? 'inline-flex' : 'none';
    calcEvTotal(); openModal('modal-event-form');
  };
  window.onEvItemChange = function () { document.getElementById('evRate').value = ITEM_RATES[document.getElementById('evItem').value] || 100; calcEvTotal(); };
  window.calcEvTotal = function () { document.getElementById('evTotal').value = (Number(document.getElementById('evQty').value || 0) * Number(document.getElementById('evRate').value || 0)).toFixed(2); };
  window.saveEventOrderForm = function () {
    const nm = document.getElementById('evName').value.trim(); if (!nm) return showToast('ग्राहक नाम लिखें');
    const id = document.getElementById('evId').value || uid('ev');
    const qty = Number(document.getElementById('evQty').value || 0), rate = Number(document.getElementById('evRate').value || 0);
    const rec = {
      id, customerName: nm, phone: document.getElementById('evPhone').value.replace(/\D/g, '').slice(-10),
      item: document.getElementById('evItem').value, qty, rate, total: Number((qty * rate).toFixed(2)),
      advance: Number(document.getElementById('evAdv').value || 0),
      pickupDate: document.getElementById('evDate').value, pickupTime: document.getElementById('evTime').value,
      status: document.getElementById('evStatus').value, notes: document.getElementById('evNotes').value.trim(),
      createdAt: new Date().toISOString()
    };
    const i = state.eventOrders.findIndex(x => String(x.id) === String(id));
    if (i >= 0) state.eventOrders[i] = rec; else state.eventOrders.push(rec);
    pushToCloud({ action: 'saveEventOrder', data: rec });
    closeModal('modal-event-form'); renderAll(); showToast('✅ ऑर्डर सेव हो गया!');
  };
  window.completeEventOrder = function (id) {
    const o = state.eventOrders.find(x => String(x.id) === String(id)); if (!o) return;
    o.status = 'delivered';
    const ops = [{ action: 'saveEventOrder', data: o }];
    if (confirm('क्या इस पूरे ऑर्डर की बिक्री को आज की Walk-in Cash बिक्री में जोड़ें?')) {
      const en = { id: uid('en'), customerId: WALKIN_ID, date: toLocalYMD(), time: nowTimeStr(), shift: 'Evening', mode: 'Cash', category: o.item === 'Other' ? 'Milk' : o.item, milkType: 'Other', qty: o.qty, rate: o.rate, total: o.total, remarks: `इवेंट ऑर्डर: ${o.customerName}`, isAuto: false, fat: '', clr: '', snf: '', createdAt: new Date().toISOString() };
      state.entries.push(en); ops.push({ action: 'saveEntry', data: en });
    }
    pushToCloud({ action: 'batchSync', ops }); renderAll(); showToast('✅ ऑर्डर डिलीवर मार्क हो गया!');
  };
  window.deleteEventOrder = function () {
    const id = document.getElementById('evId').value; if (!id || !confirm('ऑर्डर हटाएं?')) return;
    state.eventOrders = state.eventOrders.filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'deleteEventOrder', id }); closeModal('modal-event-form'); renderAll();
  };
  window.sendEventWA = function (id) {
    const o = state.eventOrders.find(x => String(x.id) === String(id)); if (!o) return;
    const rem = Math.max(0, Number(o.total) - Number(o.advance));
    openWhatsApp(o.phone, `*${state.settings.businessName}*\n🎉 *ऑर्डर कन्फर्मेशन*\nनाम: ${o.customerName}\nसामान: *${ITEM_HI[o.item] || o.item} (${o.qty})*\nपिकअप: ${fmtDayDate(o.pickupDate, true)} ${o.pickupTime || ''}\nकुल बिल: ${fmtRs(o.total)}\nजमा बयाना: ${fmtRs(o.advance)}\nशेष देय: *${fmtRs(rem)}*\nधन्यवाद! 🙏`);
  };

  // =========================================================================
  // 9. #14 SUPPLIERS & BAG STOCK
  // =========================================================================
  window.setSupTab = function (t, btn) {
    supTab = t; btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    document.getElementById('supTab-suppliers').style.display = t === 'suppliers' ? 'block' : 'none';
    document.getElementById('supTab-tx').style.display = t === 'tx' ? 'block' : 'none';
    renderSuppliersView();
  };
  window.renderSuppliersView = function () {
    ensureV5Arrays();
    const bags = {}; BAG_ITEMS.forEach(k => bags[k] = 0);
    state.supplierTx.forEach(t => {
      if (t.txType === 'purchase') bags[t.item] = (bags[t.item] || 0) + Number(t.bags || 0);
      else if (t.txType === 'use') bags[t.item] = (bags[t.item] || 0) - Number(t.bags || 0);
    });
    document.getElementById('supBagGrid').innerHTML = BAG_ITEMS.filter(k => k !== 'Other' || bags[k] !== 0).map(k => `
      <div class="mk-bag-box ${bags[k] <= 2 && bags[k] > 0 ? 'low' : ''}"><span>${BAG_HI[k]} बोरी</span><strong>${bags[k].toFixed(1)}</strong></div>`).join('');

    const supHtml = state.suppliers.length ? state.suppliers.map(s => {
      let due = 0, paid = 0;
      state.supplierTx.forEach(t => {
        if (String(t.supplierId) !== String(s.id)) return;
        if (t.txType === 'purchase') { due += Number(t.amount || 0); if (t.mode !== 'Credit') paid += Number(t.amount || 0); }
        else if (t.txType === 'payment') paid += Number(t.amount || 0);
      });
      const bal = due - paid;
      return `<div class="mk-entry-row">
        <div><strong>${escapeHtml(s.name)}</strong><div class="muted-xs">📞 ${s.phone || '-'} • कुल खरीद: ${fmtRs(due)}</div></div>
        <div style="text-align:right">
          <div class="${bal > 0 ? 'c-red' : 'c-green'}" style="font-weight:800">${bal > 0 ? 'बाकी ' : 'साफ '}${fmtRs(Math.abs(bal))}</div>
          <button class="btn btn-green btn-sm" style="margin-top:4px;padding:3px 9px;font-size:11px" onclick="openSupTxModal('payment', '${s.id}')">₹ पेमेंट</button>
        </div>
      </div>`;
    }).join('') : `<div class="center-box muted-sm" style="padding:20px">ऊपर <strong>+ व्यापारी</strong> दबाकर खल-चोकर सप्लायर जोड़ें</div>`;
    document.getElementById('supTab-suppliers').innerHTML = supHtml;

    const txHtml = [...state.supplierTx].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 50).map(t => {
      const s = state.suppliers.find(x => String(x.id) === String(t.supplierId));
      const lbl = t.txType === 'purchase' ? `खरीद: ${t.bags} बोरी ${BAG_HI[t.item] || t.item}` : (t.txType === 'use' ? `उपयोग: -${t.bags} बोरी ${BAG_HI[t.item] || t.item}` : `पेमेंट (${t.mode})`);
      return `<div class="mk-entry-row">
        <div><strong>${lbl}</strong><div class="muted-xs">${fmtDayDate(t.date, false)} ${s ? '• ' + escapeHtml(s.name) : ''}</div></div>
        <div class="row-gap"><strong>${t.amount ? fmtRs(t.amount) : ''}</strong><button class="btn btn-soft-red btn-sm" onclick="deleteSupTx('${t.id}')">🗑</button></div>
      </div>`;
    }).join('') || `<div class="center-box muted-sm" style="padding:20px">कोई लेन-देन नहीं</div>`;
    document.getElementById('supTab-tx').innerHTML = txHtml;
  };
  window.openSupplierModal = function () { document.getElementById('supId').value = ''; document.getElementById('supName').value = ''; document.getElementById('supPhone').value = ''; document.getElementById('supNotes').value = ''; openModal('modal-supplier'); };
  window.saveSupplierForm = function () {
    const nm = document.getElementById('supName').value.trim(); if (!nm) return showToast('नाम लिखें');
    const rec = { id: uid('sup'), name: nm, phone: document.getElementById('supPhone').value.replace(/\D/g, '').slice(-10), notes: document.getElementById('supNotes').value.trim(), createdAt: new Date().toISOString() };
    state.suppliers.push(rec); pushToCloud({ action: 'saveSupplier', data: rec });
    closeModal('modal-supplier'); renderSuppliersView(); showToast('✅ व्यापारी जुड़ गया');
  };
  window.openSupTxModal = function (type, presetSupId = '') {
    document.getElementById('stxType').value = type;
    document.getElementById('stxTitle').textContent = type === 'purchase' ? 'माल खरीद (बोरी स्टॉक +)' : (type === 'use' ? 'बोरी उपयोग (स्टॉक -)' : 'व्यापारी को पेमेंट');
    document.getElementById('stxSupWrap').style.display = type === 'use' ? 'none' : 'block';
    document.getElementById('stxItemWrap').style.display = type === 'payment' ? 'none' : 'block';
    document.getElementById('stxQtyRow').style.display = type === 'payment' ? 'block' : 'grid';
    document.getElementById('stxBags').parentElement.style.display = type === 'payment' ? 'none' : 'block';
    document.getElementById('stxRate').parentElement.style.display = type === 'purchase' ? 'block' : 'none';
    document.getElementById('stxAmt').parentElement.style.display = type === 'use' ? 'none' : 'block';
    document.getElementById('stxModeWrap').style.display = type === 'use' ? 'none' : 'block';
    document.getElementById('stxDate').value = toLocalYMD();
    document.getElementById('stxBags').value = 1; document.getElementById('stxRate').value = ''; document.getElementById('stxAmt').value = '';
    const sel = document.getElementById('stxSupId');
    sel.innerHTML = state.suppliers.map(s => `<option value="${s.id}" ${String(s.id) === String(presetSupId) ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('');
    openModal('modal-suptx');
  };
  window.calcStxAmt = function () {
    if (document.getElementById('stxType').value === 'purchase') {
      document.getElementById('stxAmt').value = (Number(document.getElementById('stxBags').value || 0) * Number(document.getElementById('stxRate').value || 0)).toFixed(0);
    }
  };
  window.saveSupTxForm = function () {
    const type = document.getElementById('stxType').value;
    if (type !== 'use' && !document.getElementById('stxSupId').value) return showToast('पहले व्यापारी जोड़ें');
    const rec = {
      id: uid('stx'), supplierId: type === 'use' ? '' : document.getElementById('stxSupId').value,
      date: document.getElementById('stxDate').value, txType: type,
      item: type === 'payment' ? '' : document.getElementById('stxItem').value,
      bags: type === 'payment' ? 0 : Number(document.getElementById('stxBags').value || 0),
      ratePerBag: type === 'purchase' ? Number(document.getElementById('stxRate').value || 0) : 0,
      amount: type === 'use' ? 0 : Number(document.getElementById('stxAmt').value || 0),
      mode: type === 'use' ? '' : document.getElementById('stxMode').value,
      note: document.getElementById('stxNote').value.trim(), createdAt: new Date().toISOString()
    };
    state.supplierTx.push(rec);
    pushToCloud({ action: 'saveSupplierTx', data: rec });
    closeModal('modal-suptx'); renderSuppliersView(); showToast('✅ व्यापारी एंट्री सेव हुई');
  };
  window.deleteSupTx = function (id) {
    if (!confirm('हटाएं?')) return;
    state.supplierTx = state.supplierTx.filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'deleteSupplierTx', id }); renderSuppliersView();
  };

  // =========================================================================
  // 10. #15 BILLING CYCLE & #17 GROUP BILLS IN DUE COLLECTION HUB
  // =========================================================================
  function injectDuesV5Chips() {
    const chips = document.querySelector('#view-dues .chips');
    if (!chips || document.getElementById('dueChipCycle')) return;
    chips.insertAdjacentHTML('beforeend', `
      <button class="chip" id="dueChipCycle" onclick="showCycleDueInDues(this)">⏰ आज देय (Cycle)</button>
      <button class="chip" id="dueChipGroup" onclick="showGroupBillsInDues(this)">👨‍👩‍👧 ग्रुप बिल</button>`);
  }
  function enhanceDuesViewV5() { injectDuesV5Chips(); }

  function isCycleDueNow(c) {
    const cyc = c.billingCycle || 'monthly';
    const day = new Date().getDate(), dow = new Date().getDay();
    const lastPay = state.payments.filter(p => String(p.customerId) === String(c.id)).sort((a, b) => b.date.localeCompare(a.date))[0];
    const daysSince = lastPay ? daysDiff(lastPay.date, toLocalYMD()) : 99;
    if (cyc === 'weekly') return dow === 0 || daysSince >= 7;
    if (cyc === '10days') return day === 10 || day === 20 || day >= 28 || daysSince >= 10;
    return day <= 5 || daysSince >= 30;
  }

  window.showCycleDueInDues = function (btn) {
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    const list = state.customers.filter(c => c.type === 'Sell').map(c => ({ c, b: getCustomerBalances(c.id, state.viewMonth), dueNow: isCycleDueNow(c) })).filter(x => x.b.netDue > 0 && x.dueNow).sort((a, b) => b.b.netDue - a.b.netDue);
    document.getElementById('dueTotalAmt').textContent = fmtRs(list.reduce((s, x) => s + x.b.netDue, 0));
    document.getElementById('dueCount').textContent = `${list.length} आज देय`;
    document.getElementById('dueList').innerHTML = list.length ? list.map(({ c, b }) => `
      <div class="mk-due-row">
        <div class="between-row"><div><strong>${escapeHtml(c.name)}</strong><span class="mk-cycle-pill">${CYCLE_HI[c.billingCycle || 'monthly']}</span><div class="muted-xs">${c.phone || '-'}</div></div><div class="c-red" style="font-size:16px;font-weight:800">${fmtRs(b.netDue)}</div></div>
        <div class="mk-due-actions"><button class="btn btn-outline btn-sm" onclick="openPaymentModal('${c.id}')">💳 जमा</button><button class="btn btn-green btn-sm" onclick="sendHubReminder('${c.id}')">💬 WA</button><button class="btn btn-primary btn-sm" onclick="openBillCardModal('${c.id}')">🧾 कार्ड</button></div>
      </div>`).join('') : `<div style="text-align:center;padding:22px;color:var(--muted)">आज साइकिल के हिसाब से कोई बकाया नहीं</div>`;
  };

  window.showGroupBillsInDues = function (btn) {
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    const groups = {};
    state.customers.forEach(c => {
      const gn = (c.groupName || '').trim(); if (!gn) return;
      if (!groups[gn]) groups[gn] = [];
      groups[gn].push({ c, b: getCustomerBalances(c.id, state.viewMonth) });
    });
    const keys = Object.keys(groups);
    const total = keys.reduce((s, k) => s + groups[k].reduce((a, x) => a + x.b.netDue, 0), 0);
    document.getElementById('dueTotalAmt').textContent = fmtRs(total);
    document.getElementById('dueCount').textContent = `${keys.length} ग्रुप`;
    document.getElementById('dueList').innerHTML = keys.length ? keys.map(k => {
      const mems = groups[k], gDue = mems.reduce((s, x) => s + x.b.netDue, 0);
      return `<div class="mk-group-card">
        <div class="between-row mb8"><strong>👨‍👩‍👧 ${escapeHtml(k)} (${mems.length} खाते)</strong><strong class="${gDue > 0 ? 'c-red' : 'c-green'}">${fmtRs(gDue)}</strong></div>
        ${mems.map(({ c, b }) => `<div class="mk-grp-mem"><span>${escapeHtml(c.name)} (${b.monthQty.toFixed(1)}L)</span><strong>${fmtRs(b.netDue)}</strong></div>`).join('')}
        <div class="grid-2 mt10">
          <button class="btn btn-primary btn-sm" onclick="openGroupBillCard('${escapeHtml(k).replace(/'/g, "\\'")}')">🧾 ग्रुप कार्ड</button>
          <button class="btn btn-green btn-sm" onclick="openGroupPayModal('${escapeHtml(k).replace(/'/g, "\\'")}')">💳 ग्रुप पेमेंट</button>
        </div>
      </div>`;
    }).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">ग्राहक Edit में एक जैसा <strong>ग्रुप नाम</strong> लिखकर संयुक्त बिल बनाएं</div>`;
  };

  window.openGroupBillCard = function (gName) {
    activeGroupBillName = gName;
    const mems = state.customers.filter(c => (c.groupName || '').trim() === gName).map(c => ({ c, b: getCustomerBalances(c.id, state.viewMonth) }));
    const tot = mems.reduce((s, x) => s + x.b.netDue, 0);
    document.getElementById('gbLogo').src = state.settings.logoUrl || 'logo.png';
    document.getElementById('gbBiz').textContent = state.settings.businessName;
    document.getElementById('gbTag').textContent = state.settings.tagline;
    document.getElementById('gbName').textContent = gName;
    document.getElementById('gbMonth').textContent = fmtMonthLabel(state.viewMonth);
    document.getElementById('gbMembers').innerHTML = mems.map(({ c, b }) => `<div class="mk-bc-lrow"><span>${escapeHtml(c.name)} (${b.monthQty.toFixed(1)}L)</span><strong>${fmtRs(b.netDue)}</strong></div>`).join('');
    document.getElementById('gbTotalDue').textContent = fmtRs(tot);
    document.getElementById('gbUpiId').textContent = state.settings.upiId;
    const qr = document.getElementById('gbQR'); qr.innerHTML = '';
    if (state.settings.upiId) new QRCode(qr, { text: buildUpiUrl(Math.max(0, tot), `Group Bill ${gName}`), width: 85, height: 85 });
    openModal('modal-group-bill');
  };
  window.downloadGroupBillPNG = async function () {
    const cv = await html2canvas(document.getElementById('grpBillArea'), { scale: 2, backgroundColor: '#fff' });
    const a = document.createElement('a'); a.download = `GroupBill_${state.viewMonth}.png`; a.href = cv.toDataURL('image/png'); a.click();
  };
  window.shareGroupBillPNG = async function () {
    const cv = await html2canvas(document.getElementById('grpBillArea'), { scale: 2, backgroundColor: '#fff' });
    cv.toBlob(async blob => {
      const f = new File([blob], `GroupBill_${state.viewMonth}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: activeGroupBillName }); return; } catch {} }
      const a = document.createElement('a'); a.download = f.name; a.href = URL.createObjectURL(blob); a.click();
    });
  };
  window.openGroupPayModal = function (gName) {
    activeGroupPayName = gName;
    const mems = state.customers.filter(c => (c.groupName || '').trim() === gName);
    const tot = mems.reduce((s, c) => s + Math.max(0, getCustomerBalances(c.id, state.viewMonth).netDue), 0);
    document.getElementById('gpTitle').textContent = `ग्रुप पेमेंट: ${gName}`;
    document.getElementById('gpInfo').textContent = `${mems.length} खातों का कुल बकाया ${fmtRs(tot)} (सबसे अधिक बकाया पहले समायोजित होगा)`;
    document.getElementById('gpAmt').value = Math.round(tot); document.getElementById('gpDate').value = toLocalYMD();
    openModal('modal-group-pay');
  };
  window.saveGroupPayment = function () {
    let rem = Number(document.getElementById('gpAmt').value || 0); if (rem <= 0) return showToast('सही राशि डालें');
    const ds = document.getElementById('gpDate').value, mode = document.getElementById('gpMode').value;
    const mems = state.customers.filter(c => (c.groupName || '').trim() === activeGroupPayName).map(c => ({ c, due: getCustomerBalances(c.id, state.viewMonth).netDue })).sort((a, b) => b.due - a.due);
    const created = [];
    mems.forEach(({ c, due }, idx) => {
      if (rem <= 0) return;
      const take = idx === mems.length - 1 ? rem : Math.min(rem, Math.max(0, due));
      if (take <= 0) return;
      const p = { id: uid('pay'), customerId: c.id, date: ds, month: ds.slice(0, 7), amount: Number(take.toFixed(2)), mode, note: `ग्रुप पेमेंट: ${activeGroupPayName}`, createdAt: new Date().toISOString() };
      state.payments.push(p); created.push(p); rem -= take;
    });
    pushToCloud({ action: 'bulkPayments', data: created });
    closeModal('modal-group-pay'); renderAll(); showToast(`✅ ${created.length} खातों में ग्रुप पेमेंट समायोजित!`);
  };

  // =========================================================================
  // 11. #8 CATTLE PROFIT & >=20% MILK DROP ALERT
  // =========================================================================
  function ensureCattleFeedInput() {
    const form = document.querySelector('#modal-cattle-form .modal-sheet');
    if (!form || document.getElementById('catFeedCost')) return;
    const notes = document.getElementById('catNotes')?.closest('.grid-2');
    if (notes) notes.insertAdjacentHTML('afterend', `<div class="form-group"><label class="form-label">दैनिक चारा / दाना खर्च (₹ प्रति दिन — मुनाफा निकालने के लिए)</label><input class="form-input" type="number" id="catFeedCost" placeholder="जैसे: 150" /></div>`);
  }

  function enhanceCattleProfitAndAlerts() {
    ensureV5Arrays();
    const avgRate = getAvgSellMilkRate();
    const ym = state.viewMonth;
    const daysSoFar = ym === toLocalYMD().slice(0, 7) ? new Date().getDate() : 30;
    document.querySelectorAll('#catTab-list .mk-cattle-card').forEach(card => {
      const ed = card.querySelector('button[onclick*="openCattleForm"]'); if (!ed) return;
      const m = (ed.getAttribute('onclick') || '').match(/openCattleForm\('([^']+)'\)/); if (!m) return;
      const ct = state.cattle.find(x => String(x.id) === String(m[1])); if (!ct) return;
      const oldExtra = card.querySelector('.v5-cat-extra'); if (oldExtra) oldExtra.remove();

      // Sum milk by date for this cattle
      const byDay = {};
      let monthL = 0;
      state.milking.forEach(mk => {
        if (String(mk.cattleId) !== String(ct.id)) return;
        byDay[mk.date] = (byDay[mk.date] || 0) + Number(mk.qty || 0);
        if (String(mk.date).startsWith(ym)) monthL += Number(mk.qty || 0);
      });
      const dates = Object.keys(byDay).sort();
      let dropHtml = '';
      if (dates.length >= 3) {
        const latest = byDay[dates[dates.length - 1]];
        const prevDates = dates.slice(-8, -1);
        const avg = prevDates.reduce((s, d) => s + byDay[d], 0) / prevDates.length;
        if (avg > 0 && ((avg - latest) / avg) >= 0.20) {
          const pct = Math.round(((avg - latest) / avg) * 100);
          dropHtml = `<div class="mk-cat-drop">⚠️ दूध ~${pct}% गिरा! (${latest.toFixed(1)}L बनाम औसत ${avg.toFixed(1)}L) — सेहत चेक करें</div>`;
        }
      }
      const rev = monthL * avgRate;
      const feedCost = Number(ct.dailyFeedCost || 0) * daysSoFar;
      const net = rev - feedCost;
      const pnlHtml = (monthL > 0 || feedCost > 0) ? `<div class="mk-cat-pnl"><span>माह: <b>${monthL.toFixed(1)}L</b> (${fmtRs(rev)})</span><span class="${net >= 0 ? 'c-green' : 'c-red'}">लाभ: <b>${fmtRs(net)}</b></span></div>` : '';
      card.insertAdjacentHTML('beforeend', `<div class="v5-cat-extra">${pnlHtml}${dropHtml}</div>`);
    });
  }

  // =========================================================================
  // 12. #16 INACTIVE ALERTS, MoM COMPARISON & TOP-10
  // =========================================================================
  window.setInsTab = function (t, btn) {
    insTab = t; btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    ['inactive', 'mom', 'top'].forEach(k => document.getElementById('insTab-' + k).style.display = (k === t) ? 'block' : 'none');
    renderInsightsView();
  };
  window.renderInsightsView = function () {
    const ym = state.viewMonth, td = toLocalYMD();
    document.getElementById('insMonthLbl').textContent = fmtMonthLabel(ym);

    const inactive = state.customers.filter(c => c.type === 'Sell' && c.status !== 'Paused').map(c => {
      const ens = state.entries.filter(e => String(e.customerId) === String(c.id) && e.category === 'Milk' && Number(e.qty) > 0).sort((a, b) => b.date.localeCompare(a.date));
      if (!ens.length) return null;
      const gap = daysDiff(ens[0].date, td);
      return gap >= 5 ? { c, lastDate: ens[0].date, gap } : null;
    }).filter(Boolean).sort((a, b) => b.gap - a.gap);
    document.getElementById('insInactCnt').textContent = inactive.length;
    document.getElementById('insTab-inactive').innerHTML = inactive.length ? inactive.map(({ c, lastDate, gap }) => `
      <div class="mk-entry-row">
        <div><strong>${escapeHtml(c.name)}</strong><div class="muted-xs">आखिरी दूध: ${fmtDayDate(lastDate, false)} (<span class="c-red">${gap} दिन पहले</span>)</div></div>
        <div class="row-gap">
          ${c.phone ? `<a class="btn btn-outline btn-sm no-dec" href="tel:+91${c.phone}">📞</a>` : ''}
          <button class="btn btn-green btn-sm" onclick="openWhatsApp('${c.phone}', 'नमस्ते ${c.name} जी, ${state.settings.businessName} से आप कुछ दिनों से दूध नहीं ले रहे हैं। सब ठीक है? ताज़ा दूध उपलब्ध है। 🙏')">💬</button>
        </div>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">सभी नियमित ग्राहक सक्रिय हैं 🎉</div>`;

    // MoM Comparison
    const [y, m] = ym.split('-').map(Number);
    const prevYm = toLocalYMD(new Date(y, m - 2, 1)).slice(0, 7);
    const sumM = (ms) => {
      let sellL = 0, sellRs = 0, exp = 0;
      state.entries.forEach(e => {
        if (!String(e.date).startsWith(ms)) return;
        const c = state.customers.find(x => String(x.id) === String(e.customerId));
        if (c?.type === 'Buy') return;
        if (e.category === 'Milk') sellL += Number(e.qty || 0);
        sellRs += Number(e.total || 0);
      });
      state.expenses.forEach(x => { if (String(x.date).startsWith(ms)) exp += Number(x.amount || 0); });
      return { sellL, sellRs, exp };
    };
    const cur = sumM(ym), prv = sumM(prevYm);
    const gBadge = (a, b) => {
      if (b <= 0) return '';
      const p = Math.round(((a - b) / b) * 100);
      return `<span class="mk-growth-pill ${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '▲ +' : '▼ '}${p}%</span>`;
    };
    document.getElementById('insTab-mom').innerHTML = `<div class="card">
      <div class="sec-h">${fmtMonthLabel(prevYm)} बनाम ${fmtMonthLabel(ym)}</div>
      <div class="mk-mom-grid">
        <div class="mk-mom-box"><span>दूध बिक्री (लीटर)</span><strong>${cur.sellL.toFixed(1)} L</strong><div class="muted-xs">पिछला: ${prv.sellL.toFixed(1)} L</div>${gBadge(cur.sellL, prv.sellL)}</div>
        <div class="mk-mom-box"><span>कुल आमदनी (Sell)</span><strong class="c-green">${fmtRs(cur.sellRs)}</strong><div class="muted-xs">पिछला: ${fmtRs(prv.sellRs)}</div>${gBadge(cur.sellRs, prv.sellRs)}</div>
        <div class="mk-mom-box"><span>डेयरी खर्च</span><strong class="c-red">${fmtRs(cur.exp)}</strong><div class="muted-xs">पिछला: ${fmtRs(prv.exp)}</div></div>
        <div class="mk-mom-box"><span>फुटकर बिक्री (Walk-in)</span><strong class="c-blue">${fmtRs(state.entries.filter(e => e.customerId === WALKIN_ID && String(e.date).startsWith(ym)).reduce((s, e) => s + Number(e.total || 0), 0))}</strong></div>
      </div></div>`;

    // Top 10 Customers
    const top = state.customers.filter(c => c.type === 'Sell').map(c => ({ c, b: getCustomerBalances(c.id, ym) })).filter(x => x.b.monthAmt > 0).sort((a, b) => b.b.monthAmt - a.b.monthAmt).slice(0, 10);
    document.getElementById('insTab-top').innerHTML = top.length ? top.map(({ c, b }, i) => `
      <div class="mk-entry-row" onclick="openCustomerDetail('${c.id}')" style="cursor:pointer">
        <div><strong>#${i + 1} ${escapeHtml(c.name)}</strong><div class="muted-xs">${b.monthQty.toFixed(2)} L</div></div>
        <strong class="c-green">${fmtRs(b.monthAmt)}</strong>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस माह पर्याप्त बिक्री डेटा नहीं</div>`;
  };

  // =========================================================================
  // 13. #10 A4 POSTER & EVENING WHATSAPP CLOSING REPORT
  // =========================================================================
  window.openPosterModal = function () {
    const s = state.settings;
    document.getElementById('pstLogo').src = s.logoUrl || 'logo.png';
    document.getElementById('pstBiz').textContent = s.businessName;
    document.getElementById('pstTag').textContent = s.tagline;
    document.getElementById('pstUpiId').textContent = s.upiId;
    document.getElementById('pstPhone').textContent = '+91 ' + (s.phone || '');
    document.getElementById('pstAddr').textContent = s.address ? ' • ' + s.address : '';
    const p1 = document.getElementById('pstPassQR'); p1.innerHTML = '';
    new QRCode(p1, { text: getUniversalPortalUrl(), width: 130, height: 130 });
    const p2 = document.getElementById('pstUpiQR'); p2.innerHTML = '';
    if (s.upiId) new QRCode(p2, { text: buildUpiUrl(0, s.businessName), width: 130, height: 130 });
    openModal('modal-poster');
  };
  window.printPosterA4 = function () {
    document.body.classList.add('printing-poster');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-poster'), 800);
  };
  window.downloadPosterPNG = async function () {
    const cv = await html2canvas(document.getElementById('posterRenderArea'), { scale: 2, backgroundColor: '#fff' });
    const a = document.createElement('a'); a.download = 'SanjayAmritDairy_Poster.png'; a.href = cv.toDataURL('image/png'); a.click();
  };

  window.sendEveningClosingWA = function () {
    const ds = state.viewDate || toLocalYMD();
    let buyL = 0, sellL = 0, walkinRs = 0, cashIn = 0, upiIn = 0, creditNew = 0, exp = 0, ownL = 0;
    state.entries.forEach(e => {
      if (e.date !== ds) return;
      const c = state.customers.find(x => String(x.id) === String(e.customerId));
      const isBuy = c?.type === 'Buy';
      if (e.category === 'Milk') { if (isBuy) buyL += Number(e.qty || 0); else sellL += Number(e.qty || 0); }
      if (e.customerId === WALKIN_ID) walkinRs += Number(e.total || 0);
      if (!isBuy) {
        if (e.mode === 'Cash') cashIn += Number(e.total || 0);
        else if (e.customerId !== WALKIN_ID) creditNew += Number(e.total || 0);
      }
    });
    state.payments.forEach(p => {
      if (p.date !== ds) return;
      const c = state.customers.find(x => String(x.id) === String(p.customerId));
      if (c?.type === 'Buy') return;
      if (p.mode === 'Cash') cashIn += Number(p.amount || 0);
      else upiIn += Number(p.amount || 0);
    });
    state.expenses.forEach(x => { if (x.date === ds) exp += Number(x.amount || 0); });
    state.milking.forEach(m => { if (m.date === ds) ownL += Number(m.qty || 0); });
    const marketDue = state.customers.filter(c => c.type === 'Sell').reduce((s, c) => s + Math.max(0, getCustomerBalances(c.id, ds.slice(0, 7)).netDue), 0);
    const pendReq = state.requests.filter(r => r.status === 'pending').length;

    const msg = `*${state.settings.businessName}*\n🌙 *शाम की क्लोजिंग रिपोर्ट (${fmtDayDate(ds, true)})*\n\n🥛 दूध खरीद: ${buyL.toFixed(1)} L | खुद उत्पादन: ${ownL.toFixed(1)} L\n🛒 दूध बिक्री: ${sellL.toFixed(1)} L (फुटकर: ${fmtRs(walkinRs)})\n💵 नकद आवक: *${fmtRs(cashIn)}*\n📱 UPI/Bank आवक: *${fmtRs(upiIn)}*\n📒 नया उधार: ${fmtRs(creditNew)}\n💸 खर्च: ${fmtRs(exp)}\n\n💰 कुल मार्केट बकाया: *${fmtRs(marketDue)}*\n🔔 लंबित ग्राहक अनुरोध: ${pendReq}`;
    openWhatsApp(state.settings.phone, msg);
  };

  // =========================================================================
  // 14. #18 FULL JSON BACKUP, RESTORE & YEAR ARCHIVE
  // =========================================================================
  window.downloadFullBackupJSON = function () {
    const payload = {
      app: 'SanjayAmritDairy', version: '5.0', exportedAt: new Date().toISOString(),
      customers: state.customers, entries: state.entries, payments: state.payments, expenses: state.expenses,
      cattle: state.cattle, milking: state.milking, requests: state.requests, stockLog: state.stockLog,
      cashClose: state.cashClose, suppliers: state.suppliers, supplierTx: state.supplierTx,
      eventOrders: state.eventOrders, trash: state.trash, auditLog: state.auditLog, settings: state.settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `SanjayAmritDairy_Backup_${toLocalYMD()}.json`; a.click();
    state.settings.lastBackupDate = toLocalYMD();
    pushToCloud({ action: 'saveSettings', data: { lastBackupDate: state.settings.lastBackupDate } });
    fillSettingsV5Fields(); renderHomeV5Decorations();
    showToast('✅ पूरा JSON बैकअप डाउनलोड हो गया!');
  };

  window.restoreFullBackupJSON = function (ev) {
    const file = ev.target.files[0]; if (!file) return;
    if (!confirm('⚠️ यह बैकअप फाइल से पूरा डेटा रिस्टोर कर देगा। जारी रखें?')) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const payload = JSON.parse(e.target.result);
        if (!Array.isArray(payload.customers) || !Array.isArray(payload.entries)) return showToast('❌ गलत बैकअप फाइल');
        showToast('रीस्टोर हो रहा है...');
        const r = await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'restoreFullBackup', payload }) });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error);
        showToast('✅ बैकअप सफलतापूर्वक रीस्टोर हो गया!');
        await syncFromCloud();
      } catch (err) {
        showToast('❌ रीस्टोर विफल: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  window.runYearArchive = async function () {
    const yr = (document.getElementById('archYearInp')?.value || '').trim();
    if (!/^\d{4}$/.test(yr)) return showToast('सही 4 अंकों का साल डालें');
    if (Number(yr) >= new Date().getFullYear()) return showToast('सिर्फ पुराने बीते हुए साल को आर्काइव करें');
    if (!confirm(`⚠️ साल ${yr} की पुरानी एंट्रीज अलग Archive_${yr}_* शीट में जाएंगी और हर ग्राहक का बकाया opening balance में जुड़ जाएगा। पहले JSON बैकअप ले लिया है?\nआर्काइव जारी रखें?`)) return;
    showToast('आर्काइव हो रहा है...');
    try {
      const r = await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'archiveYear', year: yr }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      showToast(`✅ ${yr} आर्काइव हो गया! (Entries: ${j.summary?.Entries || 0})`);
      await syncFromCloud();
    } catch (err) {
      showToast('❌ आर्काइव विफल: ' + err.message);
    }
  };
})();
