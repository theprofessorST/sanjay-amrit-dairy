/**
 * संजय अमृत डेयरी — Addons Module (v1.1)
 * 1) Startup PIN Lock   2) Counter / Delivery Checklist & Route Order
 * 3) Due Collection Hub 4) Bulk Rate Update   5) Branded PNG Bill Card
 * 6) Cattle & Milking   7) Add User from Contacts (API + VCF + Paste)
 */
(function () {
  const SESSION_UNLOCK_KEY = 'sanjay_amrit_unlocked_role';
  const SENT_REM_KEY = 'sanjay_amrit_rem_sent';

  let addonBooted = false;
  let chkShift = new Date().getHours() < 14 ? 'Morning' : 'Evening';
  let dueFilter = 'all';
  let billCardCustId = null;

  function isCustomerPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }

  function getFulfillmentMode() {
    return (state.settings && state.settings.fulfillmentMode) === 'delivery' ? 'delivery' : 'counter';
  }

  function isPinLockEnabled() {
    const v = state.settings && state.settings.pinLockEnabled;
    if (v === undefined || v === null || v === '') return true;
    return String(v) !== 'false';
  }

  function ensureAddonArrays() {
    if (!Array.isArray(state.cattle)) state.cattle = [];
    if (!Array.isArray(state.milking)) state.milking = [];
  }

  function daysBetween(a, b) {
    return Math.round((parseYMD(b) - parseYMD(a)) / 86400000);
  }

  function addDays(ds, n) {
    const d = parseYMD(ds);
    d.setDate(d.getDate() + n);
    return toLocalYMD(d);
  }

  window.addEventListener('DOMContentLoaded', () => {
    if (addonBooted) return;
    addonBooted = true;
    ensureAddonArrays();

    if (isCustomerPortalUrl()) {
      injectBillCardModalOnly();
      return;
    }

    injectAddonViews();
    injectAddonModals();
    injectDrawerLinks();
    injectHomeHub();
    injectDetailBillCardBtn();
    injectSettingsAddonCard();
    enhanceCustomerModalDOM();
    hookCoreFunctions();
    initStartupPinLock();
  });

  function hookCoreFunctions() {
    const origSync = window.syncFromCloud;
    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          state.customers = j.customers || [];
          state.entries = j.entries || [];
          state.payments = j.payments || [];
          state.expenses = j.expenses || [];
          if (Array.isArray(j.cattle)) state.cattle = j.cattle;
          if (Array.isArray(j.milking)) state.milking = j.milking;
          if (j.settings && Object.keys(j.settings).length) {
            state.settings = { ...state.settings, ...j.settings };
          }
          saveLocalState();
          applyBranding();
          updatePinHint();
          renderAll();
          setSyncText('Synced');
        }
      } catch (e) {
        if (origSync) origSync();
      }
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureAddonArrays();
      origRenderAll();
      renderAddonSettingsFields();
      if (isViewActive('checklist')) renderChecklist();
      if (isViewActive('dues')) window.renderDuesHub();
      if (isViewActive('cattle')) window.renderCattleView();
    };

    const origSwitchView = window.switchView;
    window.switchView = function (name) {
      origSwitchView(name);
      if (name === 'checklist') renderChecklist();
      if (name === 'dues') window.renderDuesHub();
      if (name === 'cattle') window.renderCattleView();
    };

    const origOpenCustomerModal = window.openCustomerModal;
    window.openCustomerModal = function (cid = null) {
      origOpenCustomerModal(cid);
      enhanceCustomerModalDOM();
      const c = cid ? state.customers.find(x => String(x.id) === String(cid)) : null;
      const dt = document.getElementById('cDeliveryType');
      const ro = document.getElementById('cRouteOrder');
      if (dt) dt.value = c?.deliveryType || (getFulfillmentMode() === 'delivery' ? 'Delivery' : 'Counter');
      if (ro) ro.value = c?.routeOrder !== undefined && c?.routeOrder !== '' ? c.routeOrder : (state.customers.length + 1);
      const wrap = document.getElementById('cRouteWrap');
      if (wrap) wrap.style.display = (dt && dt.value === 'Delivery') ? 'block' : 'none';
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
        createdAt: old?.createdAt || new Date().toISOString()
      };
      const i = state.customers.findIndex(x => String(x.id) === String(id));
      if (i >= 0) state.customers[i] = rec; else state.customers.push(rec);
      pushToCloud({ action: 'saveCustomer', data: rec });
      closeModal('modal-customer');
      renderAll();
      showToast('✅ ग्राहक सेव हुआ');
    };
  }

  function isViewActive(name) {
    return document.getElementById('view-' + name)?.classList.contains('active');
  }

  function initStartupPinLock() {
    if (!document.getElementById('mkLockOverlay')) {
      const div = document.createElement('div');
      div.id = 'mkLockOverlay';
      div.className = 'mk-lock-overlay';
      div.style.display = 'none';
      div.innerHTML = `
        <div class="mk-lock-card">
          <img id="lockLogo" src="logo.png" class="mk-lock-logo" onerror="this.src=FALLBACK_LOGO" />
          <div class="mk-lock-title" id="lockBizName">संजय अमृत डेयरी</div>
          <div class="mk-lock-sub" id="lockTagline">शुद्धता हमारी पहचान</div>
          <div style="font-size:13.5px;font-weight:700;color:#334155">ऐप खोलने के लिए PIN डालें</div>
          <input type="password" inputmode="numeric" maxlength="6" id="mkLockPin" class="mk-pin-input" placeholder="••••" onkeydown="if(event.key==='Enter') unlockDairyApp()" />
          <div class="mk-pin-hint" id="mkLockHint">डिफ़ॉल्ट Owner PIN: <b>0000</b> (Settings में बदलें)</div>
          <div id="mkLockErr" class="err-txt"></div>
          <button class="btn btn-primary full" onclick="unlockDairyApp()">🔓 अनलॉक करें</button>
          <button class="btn btn-outline btn-sm full" style="margin-top:8px" onclick="window.location.search='?portal=customer'">📖 ग्राहक पासबुक देखें</button>
        </div>`;
      document.body.appendChild(div);
    }
    updatePinHint();
    if (isPinLockEnabled() && !sessionStorage.getItem(SESSION_UNLOCK_KEY)) {
      document.getElementById('mkLockOverlay').style.display = 'flex';
    }
  }

  function updatePinHint() {
    const biz = document.getElementById('lockBizName');
    const tag = document.getElementById('lockTagline');
    const lg = document.getElementById('lockLogo');
    const hint = document.getElementById('mkLockHint');
    if (biz) biz.textContent = state.settings.businessName || 'संजय अमृत डेयरी';
    if (tag) tag.textContent = state.settings.tagline || 'शुद्धता हमारी पहचान';
    if (lg) lg.src = state.settings.logoUrl || 'logo.png';
    if (hint) {
      const isDefault = String(state.settings.ownerPin || '0000') === '0000';
      hint.style.display = isDefault ? 'block' : 'none';
    }
  }

  window.unlockDairyApp = function () {
    const pin = (document.getElementById('mkLockPin')?.value || '').trim();
    const err = document.getElementById('mkLockErr');
    const ownerPin = String(state.settings.ownerPin || '0000');
    const delPin = String(state.settings.deliveryPin || '1234');
    err.style.display = 'none';

    if (pin === ownerPin) {
      state.role = 'owner';
      sessionStorage.setItem(SESSION_UNLOCK_KEY, 'owner');
    } else if (pin === delPin) {
      state.role = 'delivery';
      sessionStorage.setItem(SESSION_UNLOCK_KEY, 'delivery');
    } else {
      err.textContent = '❌ गलत PIN! दोबारा डालें';
      err.style.display = 'block';
      return;
    }
    saveLocalState();
    applyRoleUI();
    document.getElementById('mkLockOverlay').style.display = 'none';
    document.getElementById('mkLockPin').value = '';
    showToast(state.role === 'owner' ? '👑 Owner मोड अनलॉक' : '🛵 Delivery मोड चालू');
  };

  window.lockDairyAppNow = function () {
    sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    updatePinHint();
    document.getElementById('mkLockOverlay').style.display = 'flex';
    closeDrawer();
  };

  function injectHomeHub() {
    const strip = document.querySelector('#view-home .mk-smart-strip');
    if (!strip || document.getElementById('mkQuickHub')) return;
    const hub = document.createElement('div');
    hub.id = 'mkQuickHub';
    hub.className = 'mk-quick-hub';
    hub.innerHTML = `
      <button class="mk-hub-btn" onclick="switchView('checklist')">✅ <span id="hubChkLbl">वितरण</span></button>
      <button class="mk-hub-btn owner-only" onclick="switchView('dues')">💰 वसूली</button>
      <button class="mk-hub-btn owner-only" onclick="switchView('cattle')">🐄 पशुधन</button>`;
    strip.insertAdjacentElement('afterend', hub);
  }

  function injectDetailBillCardBtn() {
    const strip = document.querySelector('#view-customer .mk-action-strip');
    if (!strip || document.getElementById('detBillCardBtn')) return;
    const btn = document.createElement('button');
    btn.id = 'detBillCardBtn';
    btn.className = 'mk-pill-act pr';
    btn.innerHTML = '🧾 Bill Card';
    btn.onclick = () => openBillCardModal(selectedCustomerId);
    strip.insertBefore(btn, strip.firstChild);
  }

  function injectDrawerLinks() {
    const drw = document.querySelector('.drawer');
    if (!drw || document.getElementById('drwAddonAdded')) return;
    const marker = document.createElement('div');
    marker.id = 'drwAddonAdded';
    marker.innerHTML = `
      <button class="drawer-item" onclick="switchView('checklist');closeDrawer()">✅ आज का वितरण चेकलिस्ट</button>
      <button class="drawer-item owner-only" onclick="switchView('dues');closeDrawer()">💰 बकाया वसूली हब</button>
      <button class="drawer-item owner-only" onclick="openBulkRateModal();closeDrawer()">📈 बल्क रेट अपडेट</button>
      <button class="drawer-item owner-only" onclick="switchView('cattle');closeDrawer()">🐄 पशुधन व उत्पादन लॉग</button>
      <button class="drawer-item" onclick="lockDairyAppNow()">🔒 ऐप अभी लॉक करें</button>`;
    const firstItems = drw.querySelectorAll('.drawer-item');
    if (firstItems.length >= 2) firstItems[1].insertAdjacentElement('afterend', marker);
    else drw.appendChild(marker);
  }

  function injectSettingsAddonCard() {
    const sec = document.getElementById('view-settings');
    if (!sec || document.getElementById('addonSettingsCard')) return;
    const card = document.createElement('div');
    card.id = 'addonSettingsCard';
    card.className = 'card';
    card.innerHTML = `
      <div class="sec-h c-blue">🛡️ सुरक्षा व वितरण मोड सेटिंग्स</div>
      <label style="display:flex;align-items:center;justify-content:space-between;background:#f8fafc;padding:10px 12px;border-radius:11px;margin-bottom:9px;font-weight:700;font-size:13px">
        <span>🔒 ऐप खुलते ही PIN लॉक मांगें</span>
        <input type="checkbox" id="setPinLockEnabled" style="width:18px;height:18px" />
      </label>
      <div class="form-group">
        <label class="form-label">वितरण व्यवस्था (अभी काउंटर, भविष्य में डिलीवरी बदलें)</label>
        <select class="form-select" id="setFulfillmentMode">
          <option value="counter">🏪 काउंटर पिकअप (ग्राहक खुद आते हैं)</option>
          <option value="delivery">🛵 होम डिलीवरी (घर पहुँचाना + Route क्रम)</option>
        </select>
      </div>
      <div class="grid-2">
        <button class="btn btn-primary btn-sm" onclick="saveAddonSettings()">💾 सेव करें</button>
        <button class="btn btn-outline btn-sm" onclick="openBulkRateModal()">📈 बल्क रेट अपडेट</button>
      </div>`;
    sec.insertBefore(card, sec.firstChild);
    renderAddonSettingsFields();
  }

  function renderAddonSettingsFields() {
    const chk = document.getElementById('setPinLockEnabled');
    const sel = document.getElementById('setFulfillmentMode');
    if (chk) chk.checked = isPinLockEnabled();
    if (sel) sel.value = getFulfillmentMode();
    const hubLbl = document.getElementById('hubChkLbl');
    if (hubLbl) hubLbl.textContent = getFulfillmentMode() === 'delivery' ? 'डिलीवरी' : 'वितरण';
  }

  window.saveAddonSettings = function () {
    state.settings.pinLockEnabled = document.getElementById('setPinLockEnabled').checked ? 'true' : 'false';
    state.settings.fulfillmentMode = document.getElementById('setFulfillmentMode').value;
    pushToCloud({ action: 'saveSettings', data: { pinLockEnabled: state.settings.pinLockEnabled, fulfillmentMode: state.settings.fulfillmentMode } });
    renderAddonSettingsFields();
    showToast('✅ सुरक्षा व मोड सेव हो गए');
  };

  function injectAddonViews() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-checklist')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-checklist" class="view">
        <div class="mk-summary-card">
          <div class="between-row mb8">
            <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
            <strong id="chkTitle" style="font-size:15px">आज का वितरण चेकलिस्ट</strong>
            <span class="pill-mini" id="chkModeBadge" style="background:#eef5ff;color:#1266e3;padding:4px 8px;border-radius:999px;font-size:10.5px;font-weight:700">Counter</span>
          </div>
          <div class="mk-month-row" style="margin-bottom:8px">
            <div class="mk-month-nav">
              <button class="mk-arrow" onclick="stepPeriod(-1)">‹</button>
              <span class="mk-month-text" id="chkDateLabel"></span>
              <button class="mk-arrow" onclick="stepPeriod(1)">›</button>
            </div>
            <div class="row-gap">
              <button class="mk-mini-pill-btn warm" id="chkShiftM" onclick="setChkShift('Morning')">☀️ सुबह</button>
              <button class="mk-mini-pill-btn cool" id="chkShiftE" onclick="setChkShift('Evening')">🌙 शाम</button>
            </div>
          </div>
          <div class="mk-prog-track"><div class="mk-prog-fill" id="chkProgFill" style="width:0%"></div></div>
          <div class="between-row muted-xs" style="font-weight:700" id="chkStats"></div>
        </div>
        <div class="mk-list-card" id="chkList"></div>
      </section>

      <section id="view-dues" class="view owner-only">
        <div class="mk-summary-card">
          <div class="between-row mb8">
            <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
            <strong style="font-size:15.5px">💰 बकाया वसूली हब</strong>
            <span class="muted-xs" id="dueCount">0</span>
          </div>
          <div style="text-align:center;margin:6px 0 10px">
            <div class="muted-xs">कुल वसूलने योग्य बकाया (Sell)</div>
            <div class="mk-metric-val c-red" id="dueTotalAmt" style="font-size:26px">₹0</div>
          </div>
          <div class="chips" style="justify-content:center">
            <button class="chip active" onclick="setDueFilter('all', this)">सभी</button>
            <button class="chip" onclick="setDueFilter('500', this)">₹500+</button>
            <button class="chip" onclick="setDueFilter('1000', this)">₹1000+</button>
            <button class="chip" onclick="setDueFilter('buy', this)">देना है (Buy)</button>
          </div>
        </div>
        <div class="mk-list-card" id="dueList"></div>
      </section>

      <section id="view-cattle" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15.5px">🐄 पशुधन व उत्पादन</strong>
          <button class="btn btn-primary btn-sm" onclick="openCattleForm()">+ पशु जोड़ें</button>
        </div>
        <div class="mk-seg-tabs two-col">
          <button class="mk-seg-btn active" onclick="setCattleTab('list', this)">पशु सूची</button>
          <button class="mk-seg-btn" onclick="setCattleTab('milk', this)">दैनिक उत्पादन लॉग</button>
        </div>
        <div id="catTab-list"></div>
        <div id="catTab-milk" style="display:none">
          <div class="card">
            <div class="grid-2 mb8">
              <input type="date" class="form-input" id="milkDate" onchange="renderMilkingLog()" />
              <select class="form-select" id="milkShift" onchange="renderMilkingLog()">
                <option value="Morning">☀️ सुबह</option>
                <option value="Evening">🌙 शाम</option>
              </select>
            </div>
            <div class="mk-summary-foot" style="padding-top:6px">
              <span>खुद का उत्पादन: <strong class="c-blue" id="milkTotalOwn">0 L</strong></span>
              <span>दिन की कुल बिक्री: <strong class="c-green" id="milkTotalSell">0 L</strong></span>
            </div>
          </div>
          <div class="mk-list-card" id="milkEntryList"></div>
        </div>
      </section>`);
  }

  function injectAddonModals() {
    if (document.getElementById('modal-bulk-rate')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-bulk-rate"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">📈 बल्क रेट अपडेट (सुरक्षित)</div><button class="close-btn" onclick="closeModal('modal-bulk-rate')">×</button></div>
        <p class="muted-sm mb8">सिर्फ आगे आने वाली नई एंट्री का रेट बदलेगा — पुराने दिनों का हिसाब पहले वाले रेट पर ही सुरक्षित रहेगा।</p>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">ग्राहक वर्ग</label><select class="form-select" id="brCustType" onchange="previewBulkRate()"><option value="Sell">Sell (ग्राहक)</option><option value="Buy">Buy (पशुपालक)</option><option value="All">सभी</option></select></div>
          <div class="form-group"><label class="form-label">दूध प्रकार</label><select class="form-select" id="brMilkType" onchange="previewBulkRate()"><option value="Cow">Cow (गाय)</option><option value="Buffalo">Buffalo (भैंस)</option><option value="Other">Other (अन्य)</option></select></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">बदलाव तरीका</label><select class="form-select" id="brMode" onchange="previewBulkRate()"><option value="set">नया फिक्स रेट (₹)</option><option value="add">बढ़ाएं / घटाएं (+ / - ₹)</option></select></div>
          <div class="form-group"><label class="form-label">रकम (₹)</label><input class="form-input" type="number" step="0.5" id="brVal" value="2" oninput="previewBulkRate()" /></div>
        </div>
        <div class="mk-bulk-preview" id="brPreview"></div>
        <button class="btn btn-primary full" onclick="applyBulkRateChange()">✅ सभी पर नया रेट लागू करें</button>
      </div></div>

      <div class="modal-backdrop" id="modal-cattle-form"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title" id="catFormTitle">नया पशु जोड़ें</div><button class="close-btn" onclick="closeModal('modal-cattle-form')">×</button></div>
        <input type="hidden" id="catId" />
        <div class="grid-2">
          <div class="form-group"><label class="form-label">नाम (जैसे: गौरी) *</label><input class="form-input" id="catName" /></div>
          <div class="form-group"><label class="form-label">टैग नं. (Optional)</label><input class="form-input" id="catTag" /></div>
        </div>
        <div class="grid-3">
          <div class="form-group"><label class="form-label">प्रकार</label><select class="form-select" id="catType" onchange="calcCattleDueDate()"><option value="Cow">गाय</option><option value="Buffalo">भैंस</option></select></div>
          <div class="form-group"><label class="form-label">नस्ल</label><input class="form-input" id="catBreed" placeholder="साहीवाल/मुर्रा" /></div>
          <div class="form-group"><label class="form-label">स्थिति</label><select class="form-select" id="catStatus"><option value="Milking">दुधारू</option><option value="Pregnant">गाभिन</option><option value="Dry">सूखी</option></select></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">AI / गाभिन तारीख</label><input class="form-input" type="date" id="catAiDate" onchange="calcCattleDueDate()" /></div>
          <div class="form-group"><label class="form-label">अनुमानित ब्यांत</label><input class="form-input" type="date" id="catDueDate" /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">आखिरी टीका / दवाई</label><input class="form-input" type="date" id="catVacDate" /></div>
          <div class="form-group"><label class="form-label">नोट्स</label><input class="form-input" id="catNotes" /></div>
        </div>
        <div class="row-gap">
          <button class="btn btn-soft-red" id="catDelBtn" style="display:none" onclick="deleteCattleRec()">🗑</button>
          <button class="btn btn-primary" style="flex:1" onclick="saveCattleForm()">💾 सेव करें</button>
        </div>
      </div></div>

      <div class="modal-backdrop" id="modal-contact-import"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">📇 कॉन्टैक्ट से ग्राहक जोड़ें</div><button class="close-btn" onclick="closeModal('modal-contact-import')">×</button></div>
        <button class="btn btn-primary full mb10" id="btnMultiNativeContact" onclick="pickMultipleNativeContacts()">📱 फोन कॉन्टैक्ट से कई ग्राहक एक साथ चुनें</button>
        <div class="form-group">
          <label class="form-label">या फोन से एक्सपोर्ट की हुई .vcf फाइल अपलोड करें (iPhone/Android/Laptop)</label>
          <input type="file" accept=".vcf,text/vcard" class="form-input" onchange="handleVcfUpload(event)" />
        </div>
        <div class="form-group">
          <label class="form-label">या नाम व मोबाइल पेस्ट करें (हर लाइन में 1 ग्राहक, जैसे: भोला सिंह 9876543210)</label>
          <textarea class="form-input" id="pasteContactsInput" rows="4" placeholder="भोला सिंह 9876543210&#10;महेश यादव 9988776655"></textarea>
        </div>
        <button class="btn btn-green full" onclick="importPastedContacts()">✅ पेस्ट किए कॉन्टैक्ट जोड़ें</button>
      </div></div>`);
    injectBillCardModalOnly();
  }

  function injectBillCardModalOnly() {
    if (document.getElementById('modal-billcard')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-billcard"><div class="modal-sheet">
        <div class="modal-header"><div class="modal-title">🧾 डिजिटल बिल कार्ड (PNG इमेज)</div><button class="close-btn" onclick="closeModal('modal-billcard')">×</button></div>
        <div id="bcCaptureWrap" style="padding:6px 0">
          <div class="mk-bill-card" id="bcRenderArea">
            <div class="mk-bc-head">
              <img id="bcLogo" src="logo.png" class="mk-bc-logo" onerror="this.src=FALLBACK_LOGO" />
              <div>
                <div class="mk-bc-biz" id="bcBizName">संजय अमृत डेयरी</div>
                <div class="mk-bc-tag" id="bcTagline">शुद्धता हमारी पहचान</div>
                <div style="font-size:10.5px;opacity:0.9" id="bcBizPhone"></div>
              </div>
            </div>
            <div class="mk-bc-body">
              <div class="mk-bc-cust">
                <div><div style="font-size:10.5px;color:#64748b;font-weight:700">ग्राहक</div><div style="font-size:16px;font-weight:800" id="bcCustName"></div><div style="font-size:11.5px;color:#475569" id="bcCustPhone"></div></div>
                <div style="text-align:right"><div style="font-size:10.5px;color:#64748b;font-weight:700">माह</div><div style="font-size:14px;font-weight:800;color:#1266e3" id="bcMonth"></div><div style="font-size:10px;color:#64748b" id="bcGenDate"></div></div>
              </div>
              <div class="mk-bc-stats">
                <div class="mk-bc-stat"><span>कुल दूध</span><strong id="bcQty">0 L</strong></div>
                <div class="mk-bc-stat"><span>माह बिल</span><strong class="c-blue" id="bcMonthAmt">₹0</strong></div>
                <div class="mk-bc-stat"><span>कुल जमा</span><strong class="c-green" id="bcPaid">₹0</strong></div>
              </div>
              <div class="mk-bc-ledger">
                <div class="mk-bc-lrow"><span>पिछला बकाया</span><strong id="bcPrev">₹0</strong></div>
                <div class="mk-bc-lrow"><span>इस माह का बिल (+)</span><strong id="bcCurAmt">₹0</strong></div>
                <div class="mk-bc-lrow"><span>जमा राशि (-)</span><strong class="c-green" id="bcCurPaid">₹0</strong></div>
                <div class="mk-bc-total"><span>कुल देय (Net Due)</span><span id="bcNetDue">₹0</span></div>
              </div>
              <div style="font-size:10px;color:#64748b;font-weight:700;margin-bottom:4px">दैनिक रिकॉर्ड (हरा=लिया | पीला=बदला | लाल=नागा)</div>
              <div class="mk-bc-dots" id="bcDots"></div>
              <div class="mk-bc-pay">
                <div id="bcQR"></div>
                <div style="font-size:11.5px;min-width:0">
                  <div style="font-weight:800;color:#0c3891;margin-bottom:2px">स्कैन करके पेमेंट करें</div>
                  <div style="font-weight:700;word-break:break-all" id="bcUpiId"></div>
                  <div style="font-size:10.5px;color:#475569" id="bcReceiver"></div>
                </div>
              </div>
            </div>
            <div class="mk-bc-foot">धन्यवाद! शुद्ध और ताज़ा दूध के लिए सदैव तत्पर 🙏</div>
          </div>
        </div>
        <div class="grid-2 mt10">
          <button class="btn btn-green" onclick="shareBillCardPNG()">📤 WhatsApp शेयर</button>
          <button class="btn btn-primary" onclick="downloadBillCardPNG()">⬇️ PNG डाउनलोड</button>
        </div>
      </div></div>`);
  }

  function enhanceCustomerModalDOM() {
    const modal = document.querySelector('#modal-customer .modal-sheet');
    if (!modal || document.getElementById('cContactBar')) return;
    const tabs = modal.querySelector('.mk-seg-tabs');
    if (tabs) {
      tabs.insertAdjacentHTML('afterend', `
        <div class="mk-contact-bar" id="cContactBar">
          <button type="button" class="mk-contact-btn" onclick="pickSingleNativeContact()">📇 कॉन्टैक्ट से चुनें</button>
          <button type="button" class="mk-contact-btn alt" onclick="openContactImportModal()">📥 कई जोड़ें (VCF/List)</button>
        </div>`);
    }
    const saveBtn = modal.querySelector('button[onclick="saveCustomerForm()"]');
    if (saveBtn) {
      saveBtn.insertAdjacentHTML('beforebegin', `
        <div class="grid-2" id="cDeliveryFields">
          <div class="form-group">
            <label class="form-label">सेवा प्रकार</label>
            <select class="form-select" id="cDeliveryType" onchange="document.getElementById('cRouteWrap').style.display=this.value==='Delivery'?'block':'none'">
              <option value="Counter">🏪 काउंटर (खुद आते हैं)</option>
              <option value="Delivery">🛵 होम डिलीवरी (भविष्य)</option>
            </select>
          </div>
          <div class="form-group" id="cRouteWrap" style="display:none">
            <label class="form-label">रूट क्रम (Route #)</label>
            <input class="form-input" type="number" id="cRouteOrder" min="1" value="1" />
          </div>
        </div>`);
    }
  }

  window.pickSingleNativeContact = async function () {
    if (!('contacts' in navigator && 'ContactsManager' in window)) {
      showToast('इस ब्राउज़र में सीधा कॉन्टैक्ट पिकर उपलब्ध नहीं — .vcf या पेस्ट उपयोग करें');
      openContactImportModal();
      return;
    }
    try {
      const selected = await navigator.contacts.select(['name', 'tel'], { multiple: false });
      if (!selected || !selected.length) return;
      const item = selected[0];
      const name = (item.name && item.name[0]) ? item.name[0].trim() : '';
      const tel = (item.tel && item.tel[0]) ? String(item.tel[0]).replace(/\D/g, '').slice(-10) : '';
      if (name) document.getElementById('cName').value = name;
      if (tel) document.getElementById('cPhone').value = tel;
      showToast('✅ कॉन्टैक्ट से विवरण भर गया!');
    } catch (e) {
      if (e.name !== 'AbortError') showToast('कॉन्टैक्ट पढ़ने में दिक्कत आई');
    }
  };

  window.openContactImportModal = function () {
    const btn = document.getElementById('btnMultiNativeContact');
    if (btn) btn.style.display = ('contacts' in navigator && 'ContactsManager' in window) ? 'inline-flex' : 'none';
    openModal('modal-contact-import');
  };

  function addBulkContacts(pairs) {
    const existingPhones = new Set(state.customers.map(c => String(c.phone || '').replace(/\D/g, '').slice(-10)).filter(Boolean));
    const defType = document.getElementById('cTypeBuy')?.classList.contains('active') ? 'Buy' : 'Sell';
    const created = [];
    pairs.forEach(({ name, phone }) => {
      const nm = String(name || '').trim();
      const ph = String(phone || '').replace(/\D/g, '').slice(-10);
      if (!nm) return;
      if (ph && existingPhones.has(ph)) return;
      if (ph) existingPhones.add(ph);
      const rec = {
        id: uid('c'), name: nm, phone: ph, type: defType, milkType: 'Cow',
        rateCow: 50, rateBuffalo: 65, rateOther: 55, morningQty: 0, eveningQty: 0,
        openingBal: 0, status: 'Active', address: '',
        deliveryType: getFulfillmentMode() === 'delivery' ? 'Delivery' : 'Counter',
        routeOrder: state.customers.length + created.length + 1,
        createdAt: new Date().toISOString()
      };
      state.customers.push(rec);
      created.push(rec);
    });
    if (!created.length) return showToast('कोई नया कॉन्टैक्ट नहीं मिला (या पहले से जुड़े हैं)');
    pushToCloud({ action: 'bulkCustomers', data: created });
    closeModal('modal-contact-import');
    closeModal('modal-customer');
    renderAll();
    showToast(`✅ ${created.length} नए ग्राहक जुड़ गए!`);
  }

  window.pickMultipleNativeContacts = async function () {
    try {
      const list = await navigator.contacts.select(['name', 'tel'], { multiple: true });
      if (!list || !list.length) return;
      addBulkContacts(list.map(it => ({ name: it.name?.[0] || '', phone: it.tel?.[0] || '' })));
    } catch (e) {}
  };

  window.handleVcfUpload = function (ev) {
    const file = ev.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result || '';
      const blocks = text.split(/BEGIN:VCARD/i).slice(1);
      const pairs = blocks.map(b => {
        const fn = (b.match(/^FN[^:]*:(.+)$/im) || [])[1] || '';
        const tel = (b.match(/^TEL[^:]*:(.+)$/im) || [])[1] || '';
        return { name: fn.trim(), phone: tel.trim() };
      }).filter(p => p.name);
      addBulkContacts(pairs);
    };
    reader.readAsText(file);
  };

  window.importPastedContacts = function () {
    const raw = (document.getElementById('pasteContactsInput').value || '').trim();
    if (!raw) return showToast('नाम व नंबर पेस्ट करें');
    const pairs = raw.split(/\r?\n/).map(line => {
      const m = line.match(/([+]?[\d\s\-]{10,16})/);
      const phone = m ? m[1].replace(/\D/g, '').slice(-10) : '';
      const name = m ? line.replace(m[0], '').replace(/[,\t|]/g, ' ').trim() : line.trim();
      return { name, phone };
    }).filter(p => p.name);
    addBulkContacts(pairs);
    document.getElementById('pasteContactsInput').value = '';
  };

  window.setChkShift = function (sh) { chkShift = sh; renderChecklist(); };

  function renderChecklist() {
    const vd = state.viewDate, isDel = getFulfillmentMode() === 'delivery';
    document.getElementById('chkTitle').textContent = isDel ? '🛵 आज की डिलीवरी चेकलिस्ट' : '🏪 आज का वितरण चेकलिस्ट (काउंटर)';
    document.getElementById('chkModeBadge').textContent = isDel ? 'Home Delivery' : 'Counter Mode';
    document.getElementById('chkDateLabel').textContent = fmtDayDate(vd, true);
    document.getElementById('chkShiftM').style.opacity = chkShift === 'Morning' ? '1' : '0.5';
    document.getElementById('chkShiftE').style.opacity = chkShift === 'Evening' ? '1' : '0.5';

    let active = state.customers.filter(c => c.type === 'Sell' && c.status !== 'Paused');
    if (isDel) active.sort((a, b) => Number(a.routeOrder || 999) - Number(b.routeOrder || 999));
    else active.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    let done = 0, absent = 0, pending = 0;
    const rowsHtml = active.map((c, idx) => {
      const en = state.entries.find(e => String(e.customerId) === String(c.id) && e.date === vd && e.shift === chkShift && e.category === 'Milk');
      const defQty = Number(chkShift === 'Morning' ? c.morningQty : c.eveningQty) || 1;
      const isDone = en && Number(en.qty) > 0;
      const isAbs = en && Number(en.qty) === 0;
      if (isDone) done++; else if (isAbs) absent++; else pending++;

      const routeNum = c.routeOrder || (idx + 1);
      return `<div class="mk-chk-row ${isDone ? 'done' : (isAbs ? 'absent' : '')}">
        <div class="row-flex" style="flex:1;cursor:pointer" onclick="openCustomerDetail('${c.id}')">
          ${isDel ? `<div class="mk-route-badge">#${routeNum}</div>` : ''}
          <div class="min-w0">
            <div style="font-weight:700;font-size:14px">${escapeHtml(c.name)}</div>
            <div class="muted-xs">${c.milkType} ₹${getCustomerRate(c, c.milkType)}/L ${en ? (isDone ? `• ✅ ${en.qty}L` : '• ❌ नागा') : ''}</div>
          </div>
        </div>
        <div class="row-gap" style="align-items:center">
          ${en ? `<button class="btn btn-outline btn-sm" onclick="openEntryModal('${c.id}', '${en.id}')">बदलें</button>` : `
            <input type="number" step="0.25" class="mk-chk-qty" id="chkq_${c.id}" value="${defQty}" />
            <button class="mk-chk-ok" onclick="markChecklistEntry('${c.id}', false)">✅</button>
            <button class="mk-chk-no" onclick="markChecklistEntry('${c.id}', true)">❌</button>`}
        </div>
      </div>`;
    }).join('');

    const total = active.length;
    const pct = total ? Math.round(((done + absent) / total) * 100) : 0;
    document.getElementById('chkProgFill').style.width = pct + '%';
    document.getElementById('chkStats').innerHTML = `<span>कुल: ${total}</span><span class="c-green">हो गया: ${done}</span><span class="c-amber">बाकी: ${pending}</span><span class="c-red">नागा: ${absent}</span>`;
    document.getElementById('chkList').innerHTML = rowsHtml || `<div style="text-align:center;padding:24px;color:var(--muted)">कोई एक्टिव Sell ग्राहक नहीं</div>`;
  }

  window.markChecklistEntry = function (cid, isAbsent) {
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const qty = isAbsent ? 0 : Number(document.getElementById('chkq_' + cid)?.value || 1);
    const rate = getCustomerRate(c, c.milkType);
    const rec = {
      id: uid('en'), customerId: cid, date: state.viewDate, time: nowTimeStr(), shift: chkShift,
      mode: 'Credit', category: 'Milk', milkType: c.milkType || 'Cow', qty, rate,
      total: Number((qty * rate).toFixed(2)), remarks: isAbsent ? 'नागा (Absent)' : 'वितरण चेकलिस्ट',
      isAuto: false, createdAt: new Date().toISOString()
    };
    state.entries.push(rec);
    pushToCloud({ action: 'saveEntry', data: rec });
    renderAll();
    showToast(isAbsent ? `❌ ${c.name}: नागा दर्ज` : `✅ ${c.name}: ${qty}L दर्ज`);
  };

  function getSentTodaySet() {
    try {
      const obj = JSON.parse(localStorage.getItem(SENT_REM_KEY) || '{}');
      return new Set(obj[toLocalYMD()] || []);
    } catch { return new Set(); }
  }
  function markSentToday(cid) {
    const td = toLocalYMD();
    const s = getSentTodaySet(); s.add(String(cid));
    localStorage.setItem(SENT_REM_KEY, JSON.stringify({ [td]: Array.from(s) }));
  }

  window.setDueFilter = function (f, btn) {
    dueFilter = f;
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    window.renderDuesHub();
  };

  window.renderDuesHub = function () {
    const ym = state.viewMonth, sentSet = getSentTodaySet();
    let list = state.customers.map(c => ({ c, b: getCustomerBalances(c.id, ym) }))
      .filter(({ c, b }) => {
        if (dueFilter === 'buy') return c.type === 'Buy' && b.netDue > 0;
        if (c.type !== 'Sell' || b.netDue <= 0) return false;
        if (dueFilter === '500') return b.netDue >= 500;
        if (dueFilter === '1000') return b.netDue >= 1000;
        return true;
      }).sort((a, b) => b.b.netDue - a.b.netDue);

    const total = list.reduce((s, x) => s + x.b.netDue, 0);
    document.getElementById('dueTotalAmt').textContent = fmtRs(total);
    document.getElementById('dueCount').textContent = `${list.length} लोग`;
    document.getElementById('dueList').innerHTML = list.length ? list.map(({ c, b }) => `
      <div class="mk-due-row">
        <div class="between-row" onclick="openCustomerDetail('${c.id}')" style="cursor:pointer">
          <div>
            <strong>${escapeHtml(c.name)}</strong>${sentSet.has(String(c.id)) ? '<span class="mk-sent-tag">आज भेजा ✓</span>' : ''}
            <div class="muted-xs">📞 ${c.phone || 'नंबर नहीं'} • पिछला: ${fmtRs(b.prevBalance)} • इस माह: ${fmtRs(b.monthAmt)}</div>
          </div>
          <div class="c-red" style="font-size:17px;font-weight:800">${fmtRs(b.netDue)}</div>
        </div>
        <div class="mk-due-actions">
          <button class="btn btn-outline btn-sm" onclick="openPaymentModal('${c.id}')">💳 जमा</button>
          <button class="btn btn-green btn-sm" onclick="sendHubReminder('${c.id}')">💬 WhatsApp</button>
          <button class="btn btn-primary btn-sm" onclick="openBillCardModal('${c.id}')">🧾 कार्ड</button>
        </div>
      </div>`).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">इस फिल्टर में कोई बकाया नहीं 🎉</div>`;
  };

  window.sendHubReminder = function (cid) {
    markSentToday(cid);
    sendPaymentReminder(cid);
    window.renderDuesHub();
  };

  window.openBulkRateModal = function () { previewBulkRate(); openModal('modal-bulk-rate'); };

  function computeBulkUpdates() {
    const ct = document.getElementById('brCustType').value;
    const mt = document.getElementById('brMilkType').value;
    const mode = document.getElementById('brMode').value;
    const val = Number(document.getElementById('brVal').value || 0);
    const field = mt === 'Buffalo' ? 'rateBuffalo' : (mt === 'Other' ? 'rateOther' : 'rateCow');
    return state.customers.filter(c => ct === 'All' || c.type === ct).map(c => {
      const oldRate = Number(c[field] || (mt === 'Buffalo' ? 65 : mt === 'Other' ? 55 : 50));
      const newRate = Math.max(1, mode === 'set' ? val : oldRate + val);
      return { id: c.id, name: c.name, field, oldRate, newRate };
    });
  }

  window.previewBulkRate = function () {
    const items = computeBulkUpdates();
    const box = document.getElementById('brPreview');
    if (!items.length) { box.innerHTML = 'कोई ग्राहक प्रभावित नहीं'; return; }
    box.innerHTML = `<div style="font-weight:800;margin-bottom:5px;color:#1266e3">${items.length} ग्राहकों का रेट अपडेट होगा:</div>` +
      items.map(it => `<div class="between-row" style="padding:2px 0"><span>${escapeHtml(it.name)}</span><span>₹${it.oldRate} → <strong class="c-green">₹${it.newRate}</strong></span></div>`).join('');
  };

  window.applyBulkRateChange = function () {
    const items = computeBulkUpdates();
    if (!items.length) return showToast('कोई ग्राहक नहीं मिला');
    if (!confirm(`${items.length} ग्राहकों का रेट अपडेट करें? (पुरानी एंट्री नहीं बदलेंगी)`)) return;
    const updates = items.map(it => {
      const c = state.customers.find(x => String(x.id) === String(it.id));
      if (c) c[it.field] = it.newRate;
      return { id: it.id, [it.field]: it.newRate };
    });
    pushToCloud({ action: 'bulkRateUpdate', updates });
    closeModal('modal-bulk-rate');
    renderAll();
    showToast(`✅ ${items.length} ग्राहकों का नया रेट लागू हो गया!`);
  };

  window.openBillCardModal = function (cid) {
    billCardCustId = cid;
    const c = state.customers.find(x => String(x.id) === String(cid)); if (!c) return;
    const ym = state.viewMonth, b = getCustomerBalances(cid, ym), s = state.settings;
    document.getElementById('bcLogo').src = s.logoUrl || 'logo.png';
    document.getElementById('bcBizName').textContent = s.businessName || 'संजय अमृत डेयरी';
    document.getElementById('bcTagline').textContent = s.tagline || 'शुद्धता हमारी पहचान';
    document.getElementById('bcBizPhone').textContent = '📞 +91 ' + (s.phone || '');
    document.getElementById('bcCustName').textContent = c.name;
    document.getElementById('bcCustPhone').textContent = c.phone ? '📞 ' + c.phone : '';
    document.getElementById('bcMonth').textContent = fmtMonthLabel(ym);
    document.getElementById('bcGenDate').textContent = fmtDayDate(toLocalYMD(), false);
    document.getElementById('bcQty').textContent = b.monthQty.toFixed(2) + ' L';
    document.getElementById('bcMonthAmt').textContent = fmtRs(b.monthAmt);
    document.getElementById('bcPaid').textContent = fmtRs(b.totalPaidThisMonth);
    document.getElementById('bcPrev').textContent = fmtRs(b.prevBalance);
    document.getElementById('bcCurAmt').textContent = fmtRs(b.monthAmt);
    document.getElementById('bcCurPaid').textContent = fmtRs(b.totalPaidThisMonth);
    document.getElementById('bcNetDue').textContent = fmtRs(b.netDue);
    document.getElementById('bcUpiId').textContent = s.upiId || '';
    document.getElementById('bcReceiver').textContent = s.receiverName || s.businessName || '';

    const [y, m] = ym.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const fixed = Number(c.morningQty || 0) + Number(c.eveningQty || 0);
    const dmap = {};
    state.entries.forEach(e => {
      if (String(e.customerId) !== String(cid) || !String(e.date).startsWith(ym)) return;
      const d = Number(e.date.slice(8, 10)); dmap[d] = (dmap[d] || 0) + Number(e.qty || 0);
    });
    let dots = '';
    for (let d = 1; d <= days; d++) {
      const has = d in dmap, q = dmap[d] || 0;
      const cls = has ? (q === 0 ? 'r' : (fixed > 0 && Math.abs(q - fixed) > 0.01 ? 'y' : 'g')) : '';
      dots += `<div class="mk-bc-dot ${cls}">${d}</div>`;
    }
    document.getElementById('bcDots').innerHTML = dots;

    const qr = document.getElementById('bcQR'); qr.innerHTML = '';
    if (s.upiId) new QRCode(qr, { text: buildUpiUrl(b.netDue > 0 ? b.netDue : 0, `Milk Bill ${c.name}`), width: 90, height: 90 });
    openModal('modal-billcard');
  };

  async function renderBillCardCanvas() {
    return await html2canvas(document.getElementById('bcRenderArea'), { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
  }

  window.downloadBillCardPNG = async function () {
    showToast('बिल कार्ड तैयार हो रहा है...');
    const c = state.customers.find(x => String(x.id) === String(billCardCustId));
    const canvas = await renderBillCardCanvas();
    const a = document.createElement('a');
    a.download = `Bill_${(c?.name || 'Customer').replace(/\s+/g, '_')}_${state.viewMonth}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('⬇️ बिल कार्ड डाउनलोड हो गया!');
  };

  window.shareBillCardPNG = async function () {
    showToast('बिल कार्ड तैयार हो रहा है...');
    const c = state.customers.find(x => String(x.id) === String(billCardCustId));
    const b = getCustomerBalances(billCardCustId, state.viewMonth);
    const canvas = await renderBillCardCanvas();
    canvas.toBlob(async (blob) => {
      const file = new File([blob], `SanjayAmritBill_${state.viewMonth}.png`, { type: 'image/png' });
      const text = `${state.settings.businessName} — ${fmtMonthLabel(state.viewMonth)} बिल (${c?.name}) | कुल देय: ${fmtRs(b.netDue)}`;
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Milk Bill', text }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.download = file.name; a.href = URL.createObjectURL(blob); a.click();
      showToast('PNG डाउनलोड हो गया — अब WhatsApp पर इमेज भेज दें');
    }, 'image/png');
  };

  window.setCattleTab = function (tab, btn) {
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('catTab-list').style.display = tab === 'list' ? 'block' : 'none';
    document.getElementById('catTab-milk').style.display = tab === 'milk' ? 'block' : 'none';
    if (tab === 'milk') {
      const md = document.getElementById('milkDate');
      if (md && !md.value) md.value = state.viewDate;
      window.renderMilkingLog();
    }
  };

  window.renderCattleView = function () {
    ensureAddonArrays();
    const td = toLocalYMD();
    const html = state.cattle.length ? state.cattle.map(ct => {
      let alert = '';
      if (ct.dueDate) {
        const left = daysBetween(td, ct.dueDate);
        if (left >= 0 && left <= 30) alert = `<div class="mk-cattle-alert">⏰ ब्यांत लगभग ${left} दिन में (${fmtDayDate(ct.dueDate, true)})</div>`;
      }
      const statusLbl = { Milking: '🥛 दुधारू', Pregnant: '🤰 गाभिन', Dry: '💤 सूखी' }[ct.status] || ct.status;
      return `<div class="mk-cattle-card">
        <div class="between-row">
          <div><strong style="font-size:15px">${ct.type === 'Buffalo' ? '🐃' : '🐄'} ${escapeHtml(ct.name)}</strong> ${ct.tag ? `<span class="muted-xs">(#${escapeHtml(ct.tag)})</span>` : ''}<div class="muted-xs">${escapeHtml(ct.breed || ct.type)} • ${statusLbl}</div></div>
          <button class="btn btn-outline btn-sm" onclick="openCattleForm('${ct.id}')">✏️ Edit</button>
        </div>
        ${ct.aiDate ? `<div class="muted-xs" style="margin-top:5px">AI: ${ct.aiDate} • अनुमानित ब्यांत: <b>${ct.dueDate || '-'}</b></div>` : ''}
        ${ct.lastVaccine ? `<div class="muted-xs">आखिरी टीका/दवाई: ${ct.lastVaccine}</div>` : ''}
        ${alert}
      </div>`;
    }).join('') : `<div class="card center-box muted-sm">अभी कोई पशु नहीं जोड़ा गया। ऊपर <strong>+ पशु जोड़ें</strong> दबाएं।</div>`;
    const box = document.getElementById('catTab-list');
    if (box) box.innerHTML = html;
    window.renderMilkingLog();
  };

  window.openCattleForm = function (id = null) {
    ensureAddonArrays();
    const ct = id ? state.cattle.find(x => String(x.id) === String(id)) : null;
    document.getElementById('catFormTitle').textContent = ct ? 'पशु विवरण एडिट करें' : 'नया पशु जोड़ें';
    document.getElementById('catId').value = ct ? ct.id : '';
    document.getElementById('catName').value = ct ? ct.name : '';
    document.getElementById('catTag').value = ct ? ct.tag : '';
    document.getElementById('catType').value = ct ? ct.type : 'Cow';
    document.getElementById('catBreed').value = ct ? ct.breed : '';
    document.getElementById('catStatus').value = ct ? ct.status : 'Milking';
    document.getElementById('catAiDate').value = ct ? (ct.aiDate || '') : '';
    document.getElementById('catDueDate').value = ct ? (ct.dueDate || '') : '';
    document.getElementById('catVacDate').value = ct ? (ct.lastVaccine || '') : '';
    document.getElementById('catNotes').value = ct ? (ct.notes || '') : '';
    document.getElementById('catDelBtn').style.display = ct ? 'inline-flex' : 'none';
    openModal('modal-cattle-form');
  };

  window.calcCattleDueDate = function () {
    const ai = document.getElementById('catAiDate').value;
    if (!ai) return;
    const days = document.getElementById('catType').value === 'Buffalo' ? 310 : 283;
    document.getElementById('catDueDate').value = addDays(ai, days);
  };

  window.saveCattleForm = function () {
    const name = document.getElementById('catName').value.trim(); if (!name) return showToast('पशु का नाम लिखें');
    const id = document.getElementById('catId').value || uid('cat');
    const rec = {
      id, name, tag: document.getElementById('catTag').value.trim(),
      type: document.getElementById('catType').value, breed: document.getElementById('catBreed').value.trim(),
      status: document.getElementById('catStatus').value, aiDate: document.getElementById('catAiDate').value,
      dueDate: document.getElementById('catDueDate').value, lastVaccine: document.getElementById('catVacDate').value,
      notes: document.getElementById('catNotes').value.trim(), createdAt: new Date().toISOString()
    };
    const i = state.cattle.findIndex(x => String(x.id) === String(id));
    if (i >= 0) state.cattle[i] = rec; else state.cattle.push(rec);
    pushToCloud({ action: 'saveCattle', data: rec });
    closeModal('modal-cattle-form');
    window.renderCattleView();
    showToast('✅ पशु सेव हो गया');
  };

  window.deleteCattleRec = function () {
    const id = document.getElementById('catId').value; if (!id || !confirm('पशु हटाएं?')) return;
    state.cattle = state.cattle.filter(x => String(x.id) !== String(id));
    pushToCloud({ action: 'deleteCattle', id });
    closeModal('modal-cattle-form');
    window.renderCattleView();
  };

  window.renderMilkingLog = function () {
    ensureAddonArrays();
    const md = document.getElementById('milkDate'), ms = document.getElementById('milkShift'), box = document.getElementById('milkEntryList');
    if (!md || !ms || !box) return;
    const ds = md.value || state.viewDate, sh = ms.value;
    let totalOwnDay = 0, totalSellDay = 0;
    state.milking.forEach(m => { if (m.date === ds) totalOwnDay += Number(m.qty || 0); });
    state.entries.forEach(e => {
      if (e.date !== ds || e.category !== 'Milk') return;
      const c = state.customers.find(x => String(x.id) === String(e.customerId));
      if (c?.type !== 'Buy') totalSellDay += Number(e.qty || 0);
    });
    document.getElementById('milkTotalOwn').textContent = totalOwnDay.toFixed(2) + ' L';
    document.getElementById('milkTotalSell').textContent = totalSellDay.toFixed(2) + ' L';

    box.innerHTML = state.cattle.length ? state.cattle.map(ct => {
      const m = state.milking.find(x => String(x.cattleId) === String(ct.id) && x.date === ds && x.shift === sh);
      return `<div class="mk-milk-row">
        <div><strong>${ct.type === 'Buffalo' ? '🐃' : '🐄'} ${escapeHtml(ct.name)}</strong><div class="muted-xs">${m ? `दर्ज: ${m.qty}L ${m.fat ? '• Fat ' + m.fat + '%' : ''}` : 'अभी दर्ज नहीं'}</div></div>
        <div class="row-gap" style="align-items:center">
          <input type="number" step="0.25" class="mk-chk-qty" id="mlkq_${ct.id}" placeholder="L" value="${m ? m.qty : ''}" />
          <input type="number" step="0.1" class="mk-chk-qty" id="mlkf_${ct.id}" placeholder="Fat" style="width:50px" value="${m ? (m.fat || '') : ''}" />
          <button class="mk-chk-ok" onclick="saveMilkingRow('${ct.id}')">सेव</button>
        </div>
      </div>`;
    }).join('') : `<div style="text-align:center;padding:20px;color:var(--muted)">पहले 'पशु सूची' में गाय/भैंस जोड़ें</div>`;
  };

  window.saveMilkingRow = function (cattleId) {
    const ds = document.getElementById('milkDate').value || state.viewDate;
    const sh = document.getElementById('milkShift').value;
    const qty = Number(document.getElementById('mlkq_' + cattleId).value || 0);
    const fat = document.getElementById('mlkf_' + cattleId).value;
    const existing = state.milking.find(x => String(x.cattleId) === String(cattleId) && x.date === ds && x.shift === sh);
    const rec = {
      id: existing ? existing.id : uid('mlk'), cattleId, date: ds, shift: sh,
      qty, fat: fat !== '' ? Number(fat) : '', notes: '', createdAt: new Date().toISOString()
    };
    const i = state.milking.findIndex(x => String(x.id) === String(rec.id));
    if (i >= 0) state.milking[i] = rec; else state.milking.push(rec);
    pushToCloud({ action: 'saveMilking', data: rec });
    window.renderMilkingLog();
    showToast(`✅ ${qty}L उत्पादन सेव हुआ`);
  };
})();
