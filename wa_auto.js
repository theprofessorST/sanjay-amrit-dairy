/* संजय अमृत डेयरी — Auto WhatsApp Module (Morning 9AM / Evening 9PM / Month-End Bill + QR + Full Editor) */
(function () {
  const DEF_MORN_TPL = '*{BIZ}*\nनमस्ते *{NAME}* जी,\n\n☀️ *सुबह का दूध हिसाब ({DATE})*\n{ITEMS}\nकुल मात्रा: *{QTY}*\nआज सुबह का बिल: *₹{AMOUNT}*\nकुल बकाया: *{DUE}*\n\n📖 लाइव पासबुक: {PASSBOOK}\nधन्यवाद! 🙏';
  const DEF_EVE_TPL = '*{BIZ}*\nनमस्ते *{NAME}* जी,\n\n🌙 *शाम का दूध हिसाब ({DATE})*\n{ITEMS}\nकुल मात्रा: *{QTY}*\nआज शाम का बिल: *₹{AMOUNT}*\nकुल बकाया: *{DUE}*\n\n📖 लाइव पासबुक: {PASSBOOK}\nधन्यवाद! 🙏';
  const DEF_MON_TPL = '*{BIZ}*\nनमस्ते *{NAME}* जी,\n\n📄 *मासिक दूध बिल ({MONTH})*\nकुल दूध: *{QTY} L*\nइस माह का बिल: ₹{MONTH_AMT}\nपिछला बकाया: ₹{PREV_BAL}\nजमा राशि: ₹{PAID}\n----------------------\n*कुल देय (Full Payment): {DUE}*\n\n💳 UPI ID: *{UPI}*\n📲 QR और लाइव बिल देखें:\n{PASSBOOK}\nकृपया शीघ्र पूरा भुगतान करें। धन्यवाद! 🙏';

  const ITEM_HI = { Milk: 'दूध', Curd: 'दही', Paneer: 'पनीर', Ghee: 'घी', Khoya: 'खोया', Other: 'अन्य' };
  const MON_HI = ['जनवरी','फ़रवरी','मार्च','अप्रैल','मई','जून','जुलाई','अगस्त','सितंबर','अक्टूबर','नवंबर','दिसंबर'];

  let booted = false;
  let waTab = 'queue';
  let waTypeFilter = 'all';
  let waStatusFilter = 'pending';
  let lastFocusedTpl = 'waSetMornTpl';
  let prevMonthBeforeBill = null;

  function isPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function ensureWaQueue() {
    if (!Array.isArray(state.waQueue)) state.waQueue = [];
  }
  function getDisabledSet() {
    return new Set(String(state.settings?.waDisabledIds || '').split(',').map(x => x.trim()).filter(Boolean));
  }
  function isCustInactive(c) {
    return !!c && (c.status === 'Paused' || c.status === 'Inactive');
  }
  function cleanPh10(p) {
    return String(p || '').replace(/\D/g, '').slice(-10);
  }
  function fmtRsPlain(n) {
    const num = Number(n || 0);
    return num % 1 === 0 ? String(num) : num.toFixed(2);
  }
  function fmtDmy(ds) {
    const p = String(ds || '').slice(0, 10).split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : ds;
  }
  function fmtYmLong(ym) {
    const p = String(ym || '').slice(0, 7).split('-').map(Number);
    return p.length === 2 ? `${MON_HI[p[1] - 1] || ''} ${p[0]}` : ym;
  }
  function prevYmStr(ym) {
    const p = String(ym || toLocalYMD().slice(0, 7)).slice(0, 7).split('-').map(Number);
    let y = p[0], m = p[1] - 1;
    if (m < 1) { m = 12; y -= 1; }
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  function fillTpl(tpl, map) {
    let out = String(tpl || '');
    Object.keys(map).forEach(k => { out = out.split('{' + k + '}').join(map[k] ?? ''); });
    return out;
  }
  function escJs(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  function baseUrl() {
    return String(state.settings?.waAppBaseUrl || (window.location.origin + window.location.pathname)).trim();
  }
  function isViewActive(name) {
    return document.getElementById('view-' + name)?.classList.contains('active');
  }

  function injectStyles() {
    if (document.getElementById('mkWaAutoStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkWaAutoStyles';
    st.textContent = `
      .mk-wa-launch {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: linear-gradient(90deg, #dcfce7 0%, #eff6ff 100%);
        border: 1.5px solid #86efac; border-radius: 13px; padding: 9px 12px;
        margin: -2px 0 10px; cursor: pointer; box-shadow: 0 2px 6px rgba(22,163,74,0.08);
      }
      .mk-wa-launch strong { font-size: 13px; color: #166534; }
      .mk-wa-launch span { font-size: 11px; color: #334155; display: block; }
      .mk-wa-badge {
        background: #dc2626; color: #fff; font-size: 11px; font-weight: 800;
        min-width: 22px; height: 22px; border-radius: 999px; padding: 0 6px;
        display: inline-flex; align-items: center; justify-content: center;
      }
      .mk-wa-genbar { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 8px; }
      .mk-wa-monbar { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
      .mk-wa-card {
        padding: 12px 13px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-wa-card.sent { background: #f8fafc; opacity: 0.85; }
      .mk-wa-card.failed { background: #fef2f2; border-left: 4px solid #dc2626; }
      .mk-wa-type {
        font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; display: inline-block;
      }
      .mk-wa-type.Morning { background: #fef3c7; color: #92400e; }
      .mk-wa-type.Evening { background: #e0f2fe; color: #075985; }
      .mk-wa-type.Monthly { background: #ede9fe; color: #5b21b6; }
      .mk-wa-st {
        font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px;
      }
      .mk-wa-st.pending { background: #fef3c7; color: #b45309; }
      .mk-wa-st.sent { background: #dcfce7; color: #166534; }
      .mk-wa-st.failed { background: #fee2e2; color: #b91c1c; }
      .mk-wa-st.skipped { background: #e2e8f0; color: #475569; }
      .mk-wa-msg {
        margin: 7px 0 8px; padding: 8px 10px; background: #f0fdf4; border: 1px solid #bbf7d0;
        border-radius: 10px; font-size: 11.8px; line-height: 1.45; white-space: pre-wrap;
        word-break: break-word; color: #1e293b; max-height: 145px; overflow-y: auto;
      }
      .mk-wa-acts { display: flex; flex-wrap: wrap; gap: 5px; }
      .mk-wa-btn {
        border: none; border-radius: 8px; padding: 6px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer;
      }
      .mk-wa-btn.send { background: #16a34a; color: #fff; flex: 1; }
      .mk-wa-btn.qr { background: #7c3aed; color: #fff; }
      .mk-wa-btn.edit { background: #eff6ff; color: #1d4ed8; }
      .mk-wa-btn.ok { background: #dcfce7; color: #166534; }
      .mk-wa-btn.del { background: #fee2e2; color: #b91c1c; }
      .mk-wa-var {
        border: 1px solid #93c5fd; background: #eff6ff; color: #1d4ed8; border-radius: 6px;
        padding: 3px 6px; font-size: 10.5px; font-weight: 700; cursor: pointer;
      }
      .mk-wa-sw {
        display: flex; align-items: center; justify-content: space-between;
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 11px;
        padding: 8px 11px; margin-bottom: 8px; font-size: 12.8px; font-weight: 700;
      }
      .mk-wa-sw input[type="checkbox"] { width: 18px; height: 18px; }
      .mk-wa-cust-row {
        display: flex; align-items: center; justify-content: space-between;
        padding: 11px 13px; border-bottom: 1px solid #e9eef5; background: #fff;
      }
      .mk-wa-cust-row input[type="checkbox"] { width: 20px; height: 20px; }
    `;
    document.head.appendChild(st);
  }

  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureWaQueue();
    if (isPortalUrl()) return;

    injectStyles();
    injectLauncherAndDrawer();
    injectWaView();
    injectWaEditModal();
    hookWaFunctions();

    setTimeout(() => {
      updateWaBadges();
      if (navigator.onLine && state.apiUrl) window.syncFromCloud();
    }, 280);
  });

  function hookWaFunctions() {
    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          ['customers','entries','payments','expenses','cattle','milking','requests','stockLog','cashClose','suppliers','supplierTx','eventOrders','waQueue','trash','auditLog'].forEach(k => {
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
      ensureWaQueue();
      origRenderAll();
      updateWaBadges();
      if (isViewActive('wa')) renderWaView();
    };

    const origSwitch = window.switchView;
    window.switchView = function (name) {
      origSwitch(name);
      if (name === 'wa') renderWaView();
    };

    const origCloseModal = window.closeModal;
    window.closeModal = function (id) {
      origCloseModal(id);
      if (id === 'modal-billcard' && prevMonthBeforeBill) {
        state.viewMonth = prevMonthBeforeBill;
        prevMonthBeforeBill = null;
      }
    };

    // Include waQueue in Full JSON Backup if addons3 function is present
    const origDl = window.downloadFullBackupJSON;
    if (typeof origDl === 'function') {
      window.downloadFullBackupJSON = function () {
        const payload = {
          app: 'SanjayAmritDairy', version: '5.2', exportedAt: new Date().toISOString(),
          customers: state.customers, entries: state.entries, payments: state.payments, expenses: state.expenses,
          cattle: state.cattle, milking: state.milking, requests: state.requests, stockLog: state.stockLog,
          cashClose: state.cashClose, suppliers: state.suppliers, supplierTx: state.supplierTx,
          eventOrders: state.eventOrders, waQueue: state.waQueue, trash: state.trash, auditLog: state.auditLog, settings: state.settings
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = `SanjayAmritDairy_Backup_${toLocalYMD()}.json`; a.click();
        state.settings.lastBackupDate = toLocalYMD();
        pushToCloud({ action: 'saveSettings', data: { lastBackupDate: state.settings.lastBackupDate } });
        showToast('✅ पूरा JSON बैकअप डाउनलोड हो गया!');
      };
    }
  }

  function injectLauncherAndDrawer() {
    const anchor = document.getElementById('mkQuickHub4') || document.getElementById('mkQuickHub3') || document.getElementById('mkQuickHub2') || document.getElementById('mkQuickHub');
    if (anchor && !document.getElementById('mkWaLaunchBtn')) {
      anchor.insertAdjacentHTML('afterend', `
        <div class="mk-wa-launch owner-only" id="mkWaLaunchBtn" onclick="switchView('wa')">
          <div>
            <strong>📲 ऑटो WhatsApp (सुबह / शाम / मासिक QR)</strong>
            <span id="mkWaLaunchSub">सुबह 09:00 • शाम 21:00 • मासिक बिल व QR (एडिट करें)</span>
          </div>
          <span class="mk-wa-badge" id="mkWaPendBadge" style="display:none">0</span>
        </div>`);
    }
    const drwAnchor = document.getElementById('drwAddon3') || document.getElementById('drwAddon2') || document.getElementById('drwAddonAdded');
    if (drwAnchor && !document.getElementById('drwWaAuto')) {
      drwAnchor.insertAdjacentHTML('afterend', `<button id="drwWaAuto" class="drawer-item owner-only" onclick="switchView('wa');closeDrawer()">📲 ऑटो WhatsApp (9AM / 9PM / मासिक QR)</button>`);
    }
  }

  function injectWaView() {
    const main = document.querySelector('main.mk-sheet');
    if (!main || document.getElementById('view-wa')) return;
    main.insertAdjacentHTML('beforeend', `
      <section id="view-wa" class="view owner-only">
        <div class="mk-summary-card between-row">
          <button class="btn btn-outline btn-sm" onclick="switchView('home')">← वापस</button>
          <strong style="font-size:15px">📲 ऑटो WhatsApp सिस्टम</strong>
          <button class="btn btn-outline btn-sm" onclick="syncFromCloud()">↻ रीफ्रेश</button>
        </div>

        <div class="mk-seg-tabs">
          <button class="mk-seg-btn active" id="waTabBtnQueue" onclick="setWaTab('queue', this)">कतार (<span id="waPendCntTab">0</span>)</button>
          <button class="mk-seg-btn" id="waTabBtnCfg" onclick="setWaTab('settings', this)">समय व टेम्पलेट</button>
          <button class="mk-seg-btn" id="waTabBtnCust" onclick="setWaTab('customers', this)">ग्राहक सूची</button>
        </div>

        <!-- TAB 1: MESSAGE QUEUE -->
        <div id="waTab-queue">
          <div class="card">
            <div class="mk-wa-genbar">
              <button class="btn btn-outline btn-sm" style="background:#fef3c7;border-color:#fcd34d;color:#92400e" onclick="generateWaShiftNow('Morning')">☀️ सुबह बनाएं</button>
              <button class="btn btn-outline btn-sm" style="background:#e0f2fe;border-color:#7dd3fc;color:#075985" onclick="generateWaShiftNow('Evening')">🌙 शाम बनाएं</button>
            </div>
            <div class="mk-wa-monbar">
              <input type="month" class="form-input" id="waGenMonth" style="flex:1;padding:7px 9px;font-size:12.5px" />
              <button class="btn btn-primary btn-sm" onclick="generateWaMonthlyNow()">📅 मासिक बिल + QR</button>
            </div>
            <button class="btn btn-green full" onclick="sendNextPendingWa()">▶️ अगला बाकी मैसेज भेजें (WhatsApp)</button>
          </div>

          <div class="chips mb8">
            <button class="chip active" onclick="setWaTypeFilter('all', this)">सभी</button>
            <button class="chip" onclick="setWaTypeFilter('Morning', this)">☀️ सुबह</button>
            <button class="chip" onclick="setWaTypeFilter('Evening', this)">🌙 शाम</button>
            <button class="chip" onclick="setWaTypeFilter('Monthly', this)">📄 मासिक QR</button>
          </div>
          <div class="chips mb8">
            <button class="chip active" onclick="setWaStatusFilter('pending', this)">बाकी (Pending)</button>
            <button class="chip" onclick="setWaStatusFilter('sent', this)">भेजे गए ✓</button>
            <button class="chip" onclick="setWaStatusFilter('failed', this)">विफल</button>
            <button class="chip" onclick="setWaStatusFilter('all', this)">सब देखें</button>
          </div>
          <div class="mk-list-card" id="waQueueList"></div>
        </div>

        <!-- TAB 2: SCHEDULE, TEMPLATES & API MODE -->
        <div id="waTab-settings" style="display:none">
          <div class="card">
            <div class="sec-h c-blue">⏰ समय सेटिंग्स (IST)</div>
            <label class="mk-wa-sw"><span>📲 ऑटो WhatsApp सिस्टम चालू रखें</span><input type="checkbox" id="waSetEnabled" /></label>
            <label class="mk-wa-sw"><span>☀️ सुबह वाला मैसेज (Auto Queue)</span><input type="checkbox" id="waSetMornOn" /></label>
            <div class="grid-2">
              <div class="form-group"><label class="form-label">सुबह का समय</label><input type="time" class="form-input" id="waSetMornTime" value="09:00" /></div>
              <div class="form-group"><label class="form-label">शाम का समय</label><input type="time" class="form-input" id="waSetEveTime" value="21:00" /></div>
            </div>
            <label class="mk-wa-sw"><span>🌙 शाम वाला मैसेज (Auto Queue)</span><input type="checkbox" id="waSetEveOn" /></label>
            <label class="mk-wa-sw"><span>📄 मासिक बिल + QR मैसेज</span><input type="checkbox" id="waSetMonOn" /></label>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">मासिक बिल किस दिन बने</label>
                <select class="form-select" id="waSetMonDay">
                  <option value="1">अगले माह की 1 तारीख़ (महीना पूरा होते ही)</option>
                  <option value="last">महीने की आख़िरी तारीख़ (28/30/31)</option>
                  <option value="2">अगले माह की 2 तारीख़</option>
                  <option value="5">अगले माह की 5 तारीख़</option>
                </select>
              </div>
              <div class="form-group"><label class="form-label">मासिक मैसेज समय</label><input type="time" class="form-input" id="waSetMonTime" value="09:30" /></div>
            </div>
            <div class="form-group"><label class="form-label">ऑनर ईमेल अलर्ट (कतार तैयार होने पर सूचना — Optional)</label><input type="email" class="form-input" id="waSetEmail" placeholder="name@gmail.com" /></div>
          </div>

          <div class="card">
            <div class="sec-h">✍️ मैसेज टेम्पलेट एडिट करें</div>
            <div class="muted-xs mb8">नीचे किसी भी बटन पर टैप करके वेरिएबल जोड़ें:</div>
            <div class="chips mb8" id="waVarChips">
              ${['NAME','DATE','SHIFT','ITEMS','QTY','RATE','AMOUNT','MONTH','MONTH_AMT','PREV_BAL','PAID','DUE','UPI','PASSBOOK','BIZ'].map(v => `<button type="button" class="mk-wa-var" onclick="insertWaVar('{${v}}')">{${v}}</button>`).join('')}
            </div>
            <div class="form-group"><label class="form-label">☀️ सुबह का टेम्पलेट</label><textarea class="form-input" rows="5" id="waSetMornTpl" onfocus="setWaTplFocus(this.id)"></textarea></div>
            <div class="form-group"><label class="form-label">🌙 शाम का टेम्पलेट</label><textarea class="form-input" rows="5" id="waSetEveTpl" onfocus="setWaTplFocus(this.id)"></textarea></div>
            <div class="form-group"><label class="form-label">📄 मासिक बिल + QR टेम्पलेट</label><textarea class="form-input" rows="6" id="waSetMonTpl" onfocus="setWaTplFocus(this.id)"></textarea></div>
            <button type="button" class="btn btn-outline btn-sm mb8" onclick="resetWaTemplates()">↺ डिफ़ॉल्ट टेम्पलेट वापस लाएं</button>
          </div>

          <div class="card">
            <div class="sec-h">🚀 भेजने का तरीका (Free बनाम API Auto-Send)</div>
            <div class="form-group">
              <select class="form-select" id="waSetMode" onchange="toggleWaApiFields()">
                <option value="queue">फ्री मोड — ऑटो कतार + 1-टैप WhatsApp (QR कार्ड सहित)</option>
                <option value="meta">Meta WhatsApp Cloud API (ऑफिशियल ऑटो-सेंड)</option>
                <option value="custom">Custom HTTP API / Webhook (ऑटो-सेंड)</option>
              </select>
            </div>
            <div id="waApiFieldsWrap" style="display:none">
              <div class="form-group"><label class="form-label">API / Gateway Endpoint URL</label><input type="url" class="form-input" id="waSetGwUrl" placeholder="https://..." /></div>
              <div class="form-group"><label class="form-label">Bearer Token / API Key</label><input type="password" class="form-input" id="waSetToken" placeholder="Optional / Token" /></div>
            </div>
            <div class="grid-2">
              <button class="btn btn-primary" onclick="saveWaSettings()">💾 सेटिंग्स सेव करें</button>
              <button class="btn btn-green" onclick="activateWaServerTrigger()">⏰ Auto Trigger चालू करें</button>
            </div>
            <div class="muted-xs" style="margin-top:8px">पहली बार Auto Trigger अनुमति के लिए Apps Script में <b>setupAutoWaTriggers</b> चुनकर 1 बार <b>Run</b> करें।</div>
          </div>
        </div>

        <!-- TAB 3: PER-CUSTOMER OPT IN/OUT -->
        <div id="waTab-customers" style="display:none">
          <div class="card muted-xs">जिन ग्राहकों को डेली व मासिक ऑटो-मैसेज भेजने हैं उन्हें टिक (✅) रखें, बाकी का बंद कर दें:</div>
          <div class="mk-list-card" id="waCustList"></div>
        </div>
      </section>`);
  }

  function injectWaEditModal() {
    if (document.getElementById('modal-wa-edit')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-wa-edit" onclick="if(event.target===this) closeModal('modal-wa-edit')">
        <div class="modal-sheet">
          <div class="modal-header">
            <div class="modal-title">✏️ WhatsApp मैसेज एडिट करें</div>
            <button class="close-btn" onclick="closeModal('modal-wa-edit')">×</button>
          </div>
          <input type="hidden" id="waEdId" />
          <div class="grid-2">
            <div class="form-group"><label class="form-label">मोबाइल (10 अंक)</label><input class="form-input" type="tel" maxlength="10" id="waEdPhone" /></div>
            <div class="form-group">
              <label class="form-label">स्टेटस</label>
              <select class="form-select" id="waEdStatus">
                <option value="pending">बाकी (Pending)</option>
                <option value="sent">भेजा गया (Sent)</option>
                <option value="skipped">छोड़ा (Skipped)</option>
              </select>
            </div>
          </div>
          <div class="form-group"><label class="form-label">मैसेज टेक्स्ट (बदलें)</label><textarea class="form-input" rows="8" id="waEdMsg"></textarea></div>
          <div class="grid-2">
            <button class="btn btn-primary" onclick="saveWaEditedItem(false)">💾 सिर्फ सेव करें</button>
            <button class="btn btn-green" onclick="saveWaEditedItem(true)">💬 सेव व भेजें</button>
          </div>
        </div>
      </div>`);
  }

  function updateWaBadges() {
    ensureWaQueue();
    const pend = state.waQueue.filter(x => x.status === 'pending').length;
    const b = document.getElementById('mkWaPendBadge');
    if (b) { b.textContent = pend; b.style.display = pend > 0 ? 'inline-flex' : 'none'; }
    const tabCnt = document.getElementById('waPendCntTab');
    if (tabCnt) tabCnt.textContent = pend;
    const sub = document.getElementById('mkWaLaunchSub');
    if (sub) {
      const mt = state.settings?.waMorningTime || '09:00';
      const et = state.settings?.waEveningTime || '21:00';
      sub.textContent = `सुबह ${mt} • शाम ${et} • मासिक बिल व QR${pend ? ` (${pend} बाकी)` : ''}`;
    }
  }

  window.setWaTab = function (tab, btn) {
    waTab = tab;
    btn.parentElement.querySelectorAll('.mk-seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    ['queue', 'settings', 'customers'].forEach(k => {
      const el = document.getElementById('waTab-' + k);
      if (el) el.style.display = k === tab ? 'block' : 'none';
    });
    renderWaView();
  };
  window.setWaTypeFilter = function (f, btn) {
    waTypeFilter = f;
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderWaQueue();
  };
  window.setWaStatusFilter = function (f, btn) {
    waStatusFilter = f;
    btn.parentElement.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderWaQueue();
  };
  window.setWaTplFocus = function (id) { lastFocusedTpl = id; };
  window.insertWaVar = function (token) {
    const ta = document.getElementById(lastFocusedTpl);
    if (!ta) return;
    const s = ta.selectionStart || ta.value.length, e = ta.selectionEnd || ta.value.length;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = s + token.length;
  };
  window.toggleWaApiFields = function () {
    const m = document.getElementById('waSetMode')?.value || 'queue';
    const w = document.getElementById('waApiFieldsWrap');
    if (w) w.style.display = m === 'queue' ? 'none' : 'block';
  };
  window.resetWaTemplates = function () {
    document.getElementById('waSetMornTpl').value = DEF_MORN_TPL;
    document.getElementById('waSetEveTpl').value = DEF_EVE_TPL;
    document.getElementById('waSetMonTpl').value = DEF_MON_TPL;
    showToast('डिफ़ॉल्ट टेम्पलेट लोड हुए — अब सेव दबाएं');
  };

  function renderWaView() {
    ensureWaQueue();
    updateWaBadges();
    const gm = document.getElementById('waGenMonth');
    if (gm && !gm.value) gm.value = prevYmStr(toLocalYMD().slice(0, 7));
    if (waTab === 'queue') renderWaQueue();
    else if (waTab === 'settings') fillWaSettings();
    else if (waTab === 'customers') renderWaCustomers();
  }

  function renderWaQueue() {
    const box = document.getElementById('waQueueList');
    if (!box) return;
    const list = [...state.waQueue]
      .filter(x => (waTypeFilter === 'all' || x.type === waTypeFilter) && (waStatusFilter === 'all' || x.status === waStatusFilter))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    if (!list.length) {
      box.innerHTML = `<div style="text-align:center;padding:26px 14px;color:var(--muted);font-size:13px">इस फिल्टर में कोई मैसेज नहीं। ऊपर बटन दबाकर आज/माह की कतार बनाएं।</div>`;
      return;
    }

    const typeHi = { Morning: '☀️ सुबह', Evening: '🌙 शाम', Monthly: '📄 मासिक QR' };
    const stHi = { pending: 'बाकी', sent: 'भेजा ✓', failed: 'विफल', skipped: 'छोड़ा' };
    box.innerHTML = list.map(q => {
      const qidJs = escJs(q.id);
      const ph = cleanPh10(q.phone);
      const isMon = q.type === 'Monthly';
      return `<div class="mk-wa-card ${q.status}">
        <div class="between-row">
          <div>
            <span class="mk-wa-type ${q.type}">${typeHi[q.type] || q.type}</span>
            <strong style="margin-left:5px;font-size:14.5px">${escapeHtml(q.customerName)}</strong>
          </div>
          <span class="mk-wa-st ${q.status}">${stHi[q.status] || q.status}</span>
        </div>
        <div class="muted-xs" style="margin-top:4px">
          ${ph.length === 10 ? '📞 ' + ph : '<span class="c-red">⚠️ मोबाइल नंबर जोड़ें</span>'}
          • ${isMon ? fmtYmLong(q.periodKey) : fmtDmy(q.date)}
          • ${isMon ? `देय: <strong class="c-red">${fmtRs(q.due)}</strong>` : `${q.qty}L = <strong>${fmtRs(q.amount)}</strong>`}
        </div>
        ${q.error ? `<div class="c-red" style="font-size:11px;margin-top:3px">त्रुटि: ${escapeHtml(q.error)}</div>` : ''}
        <div class="mk-wa-msg">${escapeHtml(q.message)}</div>
        <div class="mk-wa-acts">
          <button type="button" class="mk-wa-btn send" onclick="sendWaQueueRow('${qidJs}')">💬 भेजें</button>
          ${isMon ? `<button type="button" class="mk-wa-btn qr" onclick="openWaMonthlyBillCard('${qidJs}')">🖼️ बिल+QR कार्ड</button>` : ''}
          <button type="button" class="mk-wa-btn edit" onclick="openWaEditModal('${qidJs}')">✏️ एडिट</button>
          <button type="button" class="mk-wa-btn ok" title="Sent मार्क करें" onclick="toggleWaSent('${qidJs}')">✓</button>
          <button type="button" class="mk-wa-btn del" title="हटाएं" onclick="deleteWaQueueRow('${qidJs}')">🗑</button>
        </div>
      </div>`;
    }).join('');
  }

  function fillWaSettings() {
    const s = state.settings || {};
    document.getElementById('waSetEnabled').checked = String(s.waAutoEnabled) !== 'false';
    document.getElementById('waSetMornOn').checked = String(s.waMorningEnabled) !== 'false';
    document.getElementById('waSetEveOn').checked = String(s.waEveningEnabled) !== 'false';
    document.getElementById('waSetMonOn').checked = String(s.waMonthlyEnabled) !== 'false';
    document.getElementById('waSetMornTime').value = String(s.waMorningTime || '09:00').slice(0, 5);
    document.getElementById('waSetEveTime').value = String(s.waEveningTime || '21:00').slice(0, 5);
    document.getElementById('waSetMonDay').value = String(s.waMonthlyDay || '1');
    document.getElementById('waSetMonTime').value = String(s.waMonthlyTime || '09:30').slice(0, 5);
    document.getElementById('waSetEmail').value = s.waOwnerEmail || '';
    document.getElementById('waSetMornTpl').value = s.waMorningTpl || DEF_MORN_TPL;
    document.getElementById('waSetEveTpl').value = s.waEveningTpl || DEF_EVE_TPL;
    document.getElementById('waSetMonTpl').value = s.waMonthlyTpl || DEF_MON_TPL;
    document.getElementById('waSetMode').value = s.waSendMode || 'queue';
    document.getElementById('waSetGwUrl').value = s.waGatewayUrl || '';
    document.getElementById('waSetToken').value = s.waApiToken || '';
    toggleWaApiFields();
  }

  window.saveWaSettings = function () {
    const patch = {
      waAutoEnabled: document.getElementById('waSetEnabled').checked ? 'true' : 'false',
      waMorningEnabled: document.getElementById('waSetMornOn').checked ? 'true' : 'false',
      waMorningTime: document.getElementById('waSetMornTime').value || '09:00',
      waEveningEnabled: document.getElementById('waSetEveOn').checked ? 'true' : 'false',
      waEveningTime: document.getElementById('waSetEveTime').value || '21:00',
      waMonthlyEnabled: document.getElementById('waSetMonOn').checked ? 'true' : 'false',
      waMonthlyDay: document.getElementById('waSetMonDay').value || '1',
      waMonthlyTime: document.getElementById('waSetMonTime').value || '09:30',
      waOwnerEmail: document.getElementById('waSetEmail').value.trim(),
      waMorningTpl: document.getElementById('waSetMornTpl').value || DEF_MORN_TPL,
      waEveningTpl: document.getElementById('waSetEveTpl').value || DEF_EVE_TPL,
      waMonthlyTpl: document.getElementById('waSetMonTpl').value || DEF_MON_TPL,
      waSendMode: document.getElementById('waSetMode').value || 'queue',
      waGatewayUrl: document.getElementById('waSetGwUrl').value.trim(),
      waApiToken: document.getElementById('waSetToken').value.trim(),
      waAppBaseUrl: baseUrl()
    };
    state.settings = { ...state.settings, ...patch };
    pushToCloud({ action: 'saveSettings', data: patch });
    updateWaBadges();
    showToast('✅ ऑटो WhatsApp समय व टेम्पलेट सेव हो गए!');
  };

  window.activateWaServerTrigger = async function () {
    if (!state.apiUrl) return showToast('Apps Script URL कनेक्ट नहीं है');
    showToast('ऑटो ट्रिगर चालू किया जा रहा है...');
    try {
      const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'setupWaTriggers' }) })).json();
      if (!j.ok) throw new Error(j.error);
      showToast('✅ ' + (j.message || 'Auto Trigger चालू हो गया!'));
    } catch (e) {
      showToast('Apps Script में setupAutoWaTriggers को 1 बार Run करके अनुमति दें');
    }
  };

  function renderWaCustomers() {
    const box = document.getElementById('waCustList');
    if (!box) return;
    const dis = getDisabledSet();
    const list = state.customers.filter(c => c.type === 'Sell').sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    box.innerHTML = list.length ? list.map(c => {
      const checked = !dis.has(String(c.id));
      const cidJs = escJs(c.id);
      return `<label class="mk-wa-cust-row">
        <div>
          <strong style="font-size:14px">${escapeHtml(c.name)}</strong>
          <div class="muted-xs">📞 ${cleanPh10(c.phone) || 'नंबर नहीं'} ${isCustInactive(c) ? '• ⛔ बंद' : ''}</div>
        </div>
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleCustWaOpt('${cidJs}', this.checked)" />
      </label>`;
    }).join('') : `<div style="text-align:center;padding:24px;color:var(--muted)">कोई Sell ग्राहक नहीं है</div>`;
  }

  window.toggleCustWaOpt = function (cid, on) {
    const dis = getDisabledSet();
    if (on) dis.delete(String(cid)); else dis.add(String(cid));
    state.settings.waDisabledIds = Array.from(dis).join(',');
    pushToCloud({ action: 'saveSettings', data: { waDisabledIds: state.settings.waDisabledIds } });
    showToast(on ? '✅ इस ग्राहक के लिए ऑटो-मैसेज चालू' : '⛔ इस ग्राहक के लिए ऑटो-मैसेज बंद');
  };

  // Manual queue builders (Instant local + cloud sync, or server dispatch when API mode is active)
  window.generateWaShiftNow = async function (shift) {
    const ds = state.viewDate || toLocalYMD();
    const mode = state.settings?.waSendMode || 'queue';
    if (mode !== 'queue' && navigator.onLine) {
      showToast('API से भेजा जा रहा है...');
      try {
        const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'generateWaQueue', type: shift, date: ds }) })).json();
        if (j.ok) { await syncFromCloud(); showToast(`✅ बने: ${j.result.created} • भेजे: ${j.result.sent}`); return; }
      } catch (e) {}
    }

    const s = state.settings || {};
    const dis = getDisabledSet();
    const existIds = new Set(state.waQueue.map(x => String(x.id)));
    const tpl = shift === 'Evening' ? (s.waEveningTpl || DEF_EVE_TPL) : (s.waMorningTpl || DEF_MORN_TPL);
    const created = [];

    state.customers.forEach(c => {
      if (c.type !== 'Sell' || isCustInactive(c) || dis.has(String(c.id))) return;
      const qid = `wa_${ds}_${shift}_${c.id}`;
      if (existIds.has(qid)) return;
      const hits = state.entries.filter(e => String(e.customerId) === String(c.id) && String(e.date).slice(0, 10) === ds && e.shift === shift && Number(e.qty || 0) > 0);
      if (!hits.length) return;
      const totQty = hits.reduce((a, e) => a + Number(e.qty || 0), 0);
      const totAmt = hits.reduce((a, e) => a + Number(e.total || 0), 0);
      const itemLines = hits.map(e => {
        const unit = (e.category || 'Milk') === 'Milk' ? 'L' : 'Kg';
        const lbl = (e.category || 'Milk') === 'Milk' ? `${e.milkType === 'Buffalo' ? 'भैंस' : (e.milkType === 'Other' ? 'अन्य' : 'गाय')} दूध` : (ITEM_HI[e.category] || e.category);
        return `• ${lbl}: ${e.qty} ${unit} × ₹${e.rate} = ₹${fmtRsPlain(e.total)}`;
      }).join('\n');
      const bal = getCustomerBalances(c.id, ds.slice(0, 7));
      const dueTxt = bal.netDue < 0 ? `एडवांस ₹${fmtRsPlain(Math.abs(bal.netDue))}` : `₹${fmtRsPlain(bal.netDue)}`;
      const msg = fillTpl(tpl, {
        BIZ: s.businessName || 'संजय अमृत डेयरी', NAME: c.name, DATE: fmtDmy(ds),
        SHIFT: shift === 'Evening' ? 'शाम' : 'सुबह', ITEMS: itemLines,
        QTY: `${totQty.toFixed(2)} L`, RATE: String(hits[0].rate || ''),
        AMOUNT: fmtRsPlain(totAmt), DUE: dueTxt, UPI: s.upiId || '',
        PASSBOOK: `${baseUrl()}?passbook=${encodeURIComponent(c.id)}`
      });
      const rec = {
        id: qid, date: ds, periodKey: ds, type: shift, customerId: c.id,
        customerName: c.name, phone: cleanPh10(c.phone), qty: Number(totQty.toFixed(2)),
        amount: Number(totAmt.toFixed(2)), due: Number(bal.netDue.toFixed(2)),
        message: msg, upiLink: '', qrUrl: '', status: 'pending', mode: 'queue',
        error: '', sentAt: '', createdAt: new Date().toISOString()
      };
      state.waQueue.push(rec); created.push(rec);
    });

    if (!created.length) return showToast(`${fmtDmy(ds)} (${shift === 'Evening' ? 'शाम' : 'सुबह'}) के लिए कोई नई एंट्री/ग्राहक नहीं मिला`);
    pushToCloud({ action: 'bulkWaQueue', data: created });
    renderWaView();
    showToast(`✅ ${created.length} ${shift === 'Evening' ? 'शाम' : 'सुबह'} के मैसेज तैयार!`);
  };

  window.generateWaMonthlyNow = async function () {
    const ym = (document.getElementById('waGenMonth')?.value || prevYmStr(toLocalYMD().slice(0, 7))).slice(0, 7);
    const mode = state.settings?.waSendMode || 'queue';
    if (mode !== 'queue' && navigator.onLine) {
      showToast('API से मासिक बिल भेजे जा रहे हैं...');
      try {
        const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'generateWaQueue', type: 'Monthly', month: ym }) })).json();
        if (j.ok) { await syncFromCloud(); showToast(`✅ बने: ${j.result.created} • भेजे: ${j.result.sent}`); return; }
      } catch (e) {}
    }

    const s = state.settings || {};
    const dis = getDisabledSet();
    const existIds = new Set(state.waQueue.map(x => String(x.id)));
    const tpl = s.waMonthlyTpl || DEF_MON_TPL;
    const today = toLocalYMD();
    const created = [];

    state.customers.forEach(c => {
      if (c.type !== 'Sell' || dis.has(String(c.id))) return;
      const qid = `wa_${ym}_Monthly_${c.id}`;
      if (existIds.has(qid)) return;
      const bal = getCustomerBalances(c.id, ym);
      if (bal.netDue <= 0.01) return;
      const upiLink = buildUpiUrl(bal.netDue, `Milk Bill ${ym} ${c.name}`);
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=12&data=${encodeURIComponent(upiLink)}`;
      const msg = fillTpl(tpl, {
        BIZ: s.businessName || 'संजय अमृत डेयरी', NAME: c.name, MONTH: fmtYmLong(ym),
        QTY: bal.monthQty.toFixed(2), MONTH_AMT: fmtRsPlain(bal.monthAmt),
        PREV_BAL: fmtRsPlain(bal.prevBalance), PAID: fmtRsPlain(bal.totalPaidThisMonth),
        DUE: `₹${fmtRsPlain(bal.netDue)}`, UPI: s.upiId || '',
        PASSBOOK: `${baseUrl()}?passbook=${encodeURIComponent(c.id)}`, QR_LINK: qrUrl
      });
      const rec = {
        id: qid, date: today, periodKey: ym, type: 'Monthly', customerId: c.id,
        customerName: c.name, phone: cleanPh10(c.phone), qty: Number(bal.monthQty.toFixed(2)),
        amount: Number(bal.monthAmt.toFixed(2)), due: Number(bal.netDue.toFixed(2)),
        message: msg, upiLink, qrUrl, status: 'pending', mode: 'queue',
        error: '', sentAt: '', createdAt: new Date().toISOString()
      };
      state.waQueue.push(rec); created.push(rec);
    });

    if (!created.length) return showToast(`${fmtYmLong(ym)} में कोई बकाया बिल (या नया बिल) नहीं मिला`);
    pushToCloud({ action: 'bulkWaQueue', data: created });
    renderWaView();
    showToast(`✅ ${created.length} मासिक बिल + QR तैयार!`);
  };

  window.sendWaQueueRow = async function (qid) {
    const q = state.waQueue.find(x => String(x.id) === String(qid));
    if (!q) return;
    const mode = state.settings?.waSendMode || 'queue';
    if (mode !== 'queue' && navigator.onLine) {
      showToast('API से भेजा जा रहा है...');
      try {
        const j = await (await fetch(state.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'sendWaQueueItem', id: qid }) })).json();
        if (j.item) {
          const i = state.waQueue.findIndex(x => String(x.id) === String(qid));
          if (i >= 0) state.waQueue[i] = j.item;
        }
        saveLocalState(); renderWaView();
        showToast(j.ok ? '✅ API से WhatsApp भेजा गया!' : ('❌ ' + (j.error || 'विफल')));
        return;
      } catch (e) {}
    }

    openWhatsApp(q.phone, q.message);
    q.status = 'sent'; q.sentAt = new Date().toISOString(); q.error = '';
    pushToCloud({ action: 'saveWaQueue', data: q });
    renderWaView();
  };

  window.sendNextPendingWa = function () {
    const next = state.waQueue.find(x => x.status === 'pending' && (waTypeFilter === 'all' || x.type === waTypeFilter));
    if (!next) return showToast('🎉 कोई बाकी (Pending) मैसेज नहीं बचा!');
    window.sendWaQueueRow(next.id);
  };

  window.openWaMonthlyBillCard = function (qid) {
    const q = state.waQueue.find(x => String(x.id) === String(qid));
    if (!q) return;
    const ym = String(q.periodKey || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      prevMonthBeforeBill = state.viewMonth;
      state.viewMonth = ym;
    }
    if (typeof openBillCardModal === 'function') {
      openBillCardModal(q.customerId);
    } else {
      showToast('बिल कार्ड लोड नहीं हुआ — addons.js चेक करें');
    }
  };

  window.openWaEditModal = function (qid) {
    const q = state.waQueue.find(x => String(x.id) === String(qid));
    if (!q) return;
    document.getElementById('waEdId').value = q.id;
    document.getElementById('waEdPhone').value = cleanPh10(q.phone);
    document.getElementById('waEdStatus').value = q.status || 'pending';
    document.getElementById('waEdMsg').value = q.message || '';
    openModal('modal-wa-edit');
  };

  window.saveWaEditedItem = function (sendNow) {
    const id = document.getElementById('waEdId').value;
    const q = state.waQueue.find(x => String(x.id) === String(id));
    if (!q) return;
    q.phone = cleanPh10(document.getElementById('waEdPhone').value);
    q.status = document.getElementById('waEdStatus').value;
    q.message = document.getElementById('waEdMsg').value;
    closeModal('modal-wa-edit');
    if (sendNow) {
      window.sendWaQueueRow(id);
    } else {
      pushToCloud({ action: 'saveWaQueue', data: q });
      renderWaView();
      showToast('✅ मैसेज एडिट होकर सेव हो गया!');
    }
  };

  window.toggleWaSent = function (qid) {
    const q = state.waQueue.find(x => String(x.id) === String(qid));
    if (!q) return;
    q.status = q.status === 'sent' ? 'pending' : 'sent';
    q.sentAt = q.status === 'sent' ? new Date().toISOString() : '';
    pushToCloud({ action: 'saveWaQueue', data: q });
    renderWaView();
  };

  window.deleteWaQueueRow = function (qid) {
    if (!confirm('इस मैसेज को कतार से हटाएं?')) return;
    state.waQueue = state.waQueue.filter(x => String(x.id) !== String(qid));
    pushToCloud({ action: 'deleteWaQueue', id: qid });
    renderWaView();
  };
})();
