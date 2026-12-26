/* संजय अमृत डेयरी — UI Pro Module (Part 1: Clean Home + All Tools Menu + Touch PIN Pad & Idle Lock + Dark Mode + Shortcuts) */
(function () {
  const DARK_KEY = 'sanjay_amrit_dark_mode';
  const CLEAN_KEY = 'sanjay_amrit_clean_home';

  let booted = false;
  let pinBuf = '';
  let lastActivityAt = Date.now();
  let pendingShortcut = null;
  let idleInterval = null;

  /* Apply saved dark mode immediately to avoid flash */
  try {
    if (localStorage.getItem(DARK_KEY) === 'true') {
      document.documentElement.classList.add('mk-dark-root');
    }
  } catch (e) {}

  function isPortalUrl() {
    const p = new URLSearchParams(window.location.search);
    return p.get('portal') === 'customer' || !!p.get('passbook');
  }
  function isDarkActive() {
    try { return localStorage.getItem(DARK_KEY) === 'true'; } catch { return false; }
  }
  function isCleanHomeActive() {
    try {
      const v = localStorage.getItem(CLEAN_KEY);
      return v === null ? true : v === 'true';
    } catch { return true; }
  }
  function isPinLockOn() {
    const v = state.settings?.pinLockEnabled;
    if (v === undefined || v === null || v === '') return true;
    return String(v) !== 'false';
  }
  function getIdleLimitMin() {
    const raw = state.settings?.idleLockMin;
    if (raw === undefined || raw === null || raw === '') return 15;
    return Math.max(0, Number(raw) || 0);
  }
  function ensureV6Arrays() {
    ['cattle','milking','vetLog','requests','notices','stockLog','cashClose','suppliers','supplierTx','eventOrders','waQueue','discounts','trash','auditLog'].forEach(k => {
      if (!Array.isArray(state[k])) state[k] = [];
    });
  }

  function injectStyles() {
    if (document.getElementById('mkUiProStyles')) return;
    const st = document.createElement('style');
    st.id = 'mkUiProStyles';
    st.textContent = `
      /* ===== 1. CLEAN HOME BAR + ALL TOOLS SHEET ===== */
      body.mk-clean-home #mkQuickHub,
      body.mk-clean-home #mkQuickHub2,
      body.mk-clean-home #mkQuickHub3,
      body.mk-clean-home #mkQuickHub4,
      body.mk-clean-home #mkWaLaunchBtn {
        display: none !important;
      }
      .mk-clean-wrap { margin: 0 0 9px; }
      .mk-clean-grid {
        display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 6px;
      }
      .mk-cbtn {
        background: #fff; border: 1px solid #e2e8f0; border-radius: 13px;
        padding: 9px 4px; font-size: 11.5px; font-weight: 800; color: #1e293b;
        display: flex; flex-direction: column; align-items: center; gap: 3px;
        cursor: pointer; position: relative; box-shadow: 0 2px 6px rgba(0,0,0,0.03);
      }
      .mk-cbtn .ic { font-size: 18px; line-height: 1; }
      .mk-cbtn.walk { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
      .mk-cbtn.wa { background: #ecfdf5; border-color: #86efac; color: #065f46; }
      .mk-cbtn.scan { background: #eff6ff; border-color: #bfdbfe; color: #1e40af; }
      .mk-cbtn.chk { background: #fff7ed; border-color: #fed7aa; color: #9a3412; }
      .mk-cbtn:active { transform: scale(0.96); }
      .mk-alltools-bar {
        width: 100%; border: 1.5px solid #c7d2fe; background: linear-gradient(90deg, #eef2ff, #eff6ff);
        color: #1e3a8a; border-radius: 12px; padding: 9px 12px;
        display: flex; align-items: center; justify-content: space-between;
        font-size: 12.5px; font-weight: 800; cursor: pointer; position: relative;
      }
      .mk-alltools-sub { font-size: 10.5px; font-weight: 600; color: #475569; }
      .mk-cbadge {
        position: absolute; top: -5px; right: -4px; min-width: 18px; height: 18px;
        border-radius: 999px; background: #dc2626; color: #fff; font-size: 10px; font-weight: 800;
        display: inline-flex; align-items: center; justify-content: center; padding: 0 4px;
        box-shadow: 0 2px 5px rgba(220,38,38,0.4);
      }

      /* All Tools Sheet Grid */
      .mk-tools-sec { font-size: 11.5px; font-weight: 800; color: #64748b; margin: 10px 0 6px; letter-spacing: 0.2px; }
      .mk-tools-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
      .mk-tcard {
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 13px;
        padding: 11px 6px; text-align: center; cursor: pointer; position: relative;
        display: flex; flex-direction: column; align-items: center; gap: 4px;
        font-size: 11.2px; font-weight: 700; color: #1e293b;
      }
      .mk-tcard .ic { font-size: 20px; line-height: 1; }
      .mk-tcard:active { background: #dbeafe; transform: scale(0.96); }
      .mk-tcard.soon { opacity: 0.72; border-style: dashed; }

      /* ===== 2. TOUCH PIN NUMPAD & IDLE LOCK ===== */
      .mk-pin-dots {
        display: flex; justify-content: center; gap: 12px; margin: 12px 0 8px; min-height: 22px;
      }
      .mk-pdot {
        width: 14px; height: 14px; border-radius: 50%; border: 2px solid #94a3b8;
        background: transparent; transition: all 0.14s ease;
      }
      .mk-pdot.filled { background: #1266e3; border-color: #1266e3; transform: scale(1.12); }
      .mk-pin-dots.shake { animation: mkPinShake 0.32s ease; }
      @keyframes mkPinShake {
        0%, 100% { transform: translateX(0); }
        25% { transform: translateX(-8px); }
        50% { transform: translateX(8px); }
        75% { transform: translateX(-5px); }
      }
      .mk-numpad {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 12px;
      }
      .mk-nkey {
        height: 52px; border-radius: 14px; border: 1px solid #e2e8f0; background: #f8fafc;
        color: #0f172a; font-size: 21px; font-weight: 800; cursor: pointer;
        display: flex; align-items: center; justify-content: center; user-select: none;
        touch-action: manipulation;
      }
      .mk-nkey:active { background: #dbeafe; transform: scale(0.95); }
      .mk-nkey.act { background: #eff6ff; color: #1266e3; font-size: 18px; }
      .mk-nkey.ok { background: #16a34a; color: #fff; border-color: #16a34a; font-size: 19px; }

      /* ===== 3. DARK MODE (keeps printable bills/slips/posters crisp white!) ===== */
      body.mk-dark, html.mk-dark-root body {
        --bg: #0b1120; --white: #1e293b; --text: #f1f5f9; --muted: #94a3b8; --line: #334155;
        --blue-soft: #172554; --blue-border: #1e40af;
        --green-soft: #052e16; --red-soft: #450a0a; --amber-soft: #451a03; --purple-soft: #2e1065;
        background: #0b1120 !important; color: #f1f5f9 !important;
      }
      body.mk-dark .mk-header { background: #0f172a !important; border-bottom: 1px solid #1e293b; }
      body.mk-dark .mk-summary-card,
      body.mk-dark .card,
      body.mk-dark .mk-list-card,
      body.mk-dark .mk-search-bar,
      body.mk-dark .mk-smart-strip,
      body.mk-dark .mk-entry-row,
      body.mk-dark .mk-fe-row,
      body.mk-dark .mk-cust-row,
      body.mk-dark .mk-chk-row,
      body.mk-dark .mk-due-row,
      body.mk-dark .mk-req-card,
      body.mk-dark .mk-cattle-card,
      body.mk-dark .mk-milk-row,
      body.mk-dark .mk-trash-row,
      body.mk-dark .mk-audit-row,
      body.mk-dark .mk-um-row,
      body.mk-dark .mk-ev-card,
      body.mk-dark .mk-wa-card,
      body.mk-dark .mk-wa-cust-row,
      body.mk-dark .mk-bag-box,
      body.mk-dark .mk-prod-card,
      body.mk-dark .mk-group-card,
      body.mk-dark .modal-sheet,
      body.mk-dark .drawer,
      body.mk-dark .mk-bnav,
      body.mk-dark .mk-cbtn,
      body.mk-dark .mk-tcard,
      body.mk-dark .mk-st-chip,
      body.mk-dark .mk-act-item,
      body.mk-dark .mk-ctrl-btn,
      body.mk-dark .mk-can-bar,
      body.mk-dark .mk-cred-bar,
      body.mk-dark .mk-portal-req,
      body.mk-dark .portal-login-card,
      body.mk-dark .mk-cust-qr-card,
      body.mk-dark .mk-lock-card,
      body.mk-dark .mk-nkey {
        background: #1e293b !important; color: #f1f5f9 !important; border-color: #334155 !important;
      }
      body.mk-dark .mk-seg-tabs { background: #0f172a !important; }
      body.mk-dark .mk-seg-btn { color: #cbd5e1 !important; }
      body.mk-dark .mk-seg-btn.active { background: #1e293b !important; color: #60a5fa !important; }
      body.mk-dark .mk-bnav-btn { color: #cbd5e1 !important; }
      body.mk-dark .mk-bnav-btn.active { color: #60a5fa !important; }
      body.mk-dark .mk-cust-row.is-inactive,
      body.mk-dark .mk-um-row.inactive,
      body.mk-dark .mk-wa-card.sent { background: #172033 !important; }
      body.mk-dark .mk-fe-row.exact-dup,
      body.mk-dark .mk-wa-card.failed,
      body.mk-dark .mk-trash-top { background: #3b1219 !important; border-color: #7f1d1d !important; }
      body.mk-dark .mk-fe-row.shift-dup { background: #3b2a0f !important; }
      body.mk-dark .mk-alltools-bar {
        background: linear-gradient(90deg, #1e293b, #172554) !important; border-color: #1e40af !important; color: #93c5fd !important;
      }
      body.mk-dark .mk-alltools-sub { color: #94a3b8 !important; }
      body.mk-dark .mk-cbtn.walk, body.mk-dark .mk-cbtn.wa { background: #0b2919 !important; border-color: #166534 !important; color: #86efac !important; }
      body.mk-dark .mk-cbtn.scan { background: #172554 !important; border-color: #1e40af !important; color: #93c5fd !important; }
      body.mk-dark .mk-cbtn.chk { background: #3b1f08 !important; border-color: #9a3412 !important; color: #fdba74 !important; }
      body.mk-dark .form-input,
      body.mk-dark .form-select,
      body.mk-dark .mk-chk-qty,
      body.mk-dark .mk-inline-rate,
      body.mk-dark .portal-phone-box {
        background: #0f172a !important; color: #f8fafc !important; border-color: #475569 !important;
      }
      body.mk-dark .mk-search-input-wrap input,
      body.mk-dark .mk-sort-select,
      body.mk-dark .portal-phone-box input { color: #f8fafc !important; }
      body.mk-dark .mk-sort-select option,
      body.mk-dark .form-select option { background: #0f172a; color: #f8fafc; }
      body.mk-dark .mk-recon-box,
      body.mk-dark .mk-mom-box,
      body.mk-dark .mk-wa-sw,
      body.mk-dark .mk-act-head,
      body.mk-dark .mk-audit-diff,
      body.mk-dark .mk-bulk-preview,
      body.mk-dark .mk-cat-pnl { background: #0f172a !important; border-color: #334155 !important; color: #e2e8f0 !important; }
      body.mk-dark .mk-wa-msg { background: #0b2416 !important; border-color: #166534 !important; color: #dcfce7 !important; }
      body.mk-dark .mk-fe-date,
      body.mk-dark .mk-fe-qty,
      body.mk-dark .mk-cust-name,
      body.mk-dark .drawer-item { color: #f1f5f9 !important; }
      body.mk-dark .mk-fe-time,
      body.mk-dark .mk-cust-time,
      body.mk-dark .muted-xs,
      body.mk-dark .muted-sm,
      body.mk-dark .mk-metric-lbl,
      body.mk-dark .form-label { color: #94a3b8 !important; }
      body.mk-dark .drawer-item { border-bottom-color: #334155 !important; }
      body.mk-dark .close-btn { background: #334155 !important; color: #f1f5f9 !important; }
      body.mk-dark .chip { background: #0f172a !important; border-color: #334155 !important; color: #cbd5e1 !important; }
      body.mk-dark .chip.active, body.mk-dark .mk-st-chip.active { background: #2563eb !important; border-color: #2563eb !important; color: #fff !important; }
      body.mk-dark .mk-more-btn { background: #334155 !important; color: #f1f5f9 !important; border-color: #475569 !important; }
      body.mk-dark .mk-add-btn { background: #1e3a8a !important; color: #bfdbfe !important; }
      body.mk-dark .cal-day { background: #0f172a !important; border-color: #334155 !important; color: #e2e8f0 !important; }
      body.mk-dark .cal-day.green { background: #14532d !important; color: #bbf7d0 !important; }
      body.mk-dark .cal-day.yellow { background: #713f12 !important; color: #fef08a !important; }
      body.mk-dark .cal-day.red { background: #7f1d1d !important; color: #fecaca !important; }
      body.mk-dark .mk-lock-overlay { background: linear-gradient(160deg, #020617 0%, #0f172a 60%, #1e3a8a 100%) !important; }
      body.mk-dark .mk-nkey.ok { background: #16a34a !important; border-color: #16a34a !important; color: #fff !important; }
      body.mk-dark .mk-nkey.act { background: #1e3a8a !important; color: #93c5fd !important; }
      body.mk-dark .mk-pin-hint { background: #0f172a !important; color: #cbd5e1 !important; }
      /* Keep print & shareable cards crisp white */
      body.mk-dark .slip-paper,
      body.mk-dark .mk-bill-card,
      body.mk-dark .mk-poster-a4 { background: #fff !important; color: #0f172a !important; }
      body.mk-dark .mk-bill-card .mk-bc-stat,
      body.mk-dark .mk-bill-card .mk-bc-ledger,
      body.mk-dark .mk-bill-card .mk-bc-foot { background: #f8fafc !important; color: #0f172a !important; }
      body.mk-dark .mk-bill-card .mk-bc-dot { background: #f1f5f9 !important; color: #475569 !important; }
      body.mk-dark .mk-bill-card .mk-bc-dot.g { background: #dcfce7 !important; color: #166534 !important; }
      body.mk-dark .mk-bill-card .mk-bc-dot.y { background: #fef3c7 !important; color: #92400e !important; }
      body.mk-dark .mk-bill-card .mk-bc-dot.r { background: #fee2e2 !important; color: #991b1b !important; }
      body.mk-dark .mk-bill-card .mk-bc-pay { background: #eff6ff !important; color: #0f172a !important; }
    `;
    document.head.appendChild(st);
  }

  function applyTheme(dark) {
    document.body.classList.toggle('mk-dark', !!dark);
    document.documentElement.classList.toggle('mk-dark-root', !!dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b1120' : '#1266e3');
    const lbl = document.getElementById('drwDarkLbl');
    if (lbl) lbl.textContent = dark ? '☀️ लाइट मोड चालू करें' : '🌙 डार्क मोड चालू करें';
    const chk = document.getElementById('setDarkModeChk');
    if (chk) chk.checked = !!dark;
  }

  window.toggleDarkMode = function (forceVal) {
    const next = typeof forceVal === 'boolean' ? forceVal : !isDarkActive();
    try { localStorage.setItem(DARK_KEY, next ? 'true' : 'false'); } catch (e) {}
    state.settings.darkMode = next ? 'true' : 'false';
    applyTheme(next);
    if (!isPortalUrl() && typeof pushToCloud === 'function') {
      pushToCloud({ action: 'saveSettings', data: { darkMode: state.settings.darkMode } });
    }
    showToast(next ? '🌙 डार्क मोड चालू' : '☀️ लाइट मोड चालू');
  };

  function applyCleanHomeMode(on) {
    document.body.classList.toggle('mk-clean-home', !!on);
    const wrap = document.getElementById('mkCleanHomeWrap');
    if (wrap) wrap.style.display = on ? 'block' : 'none';
    const chk = document.getElementById('setCleanHomeChk');
    if (chk) chk.checked = !!on;
  }

  window.toggleCleanHomeMode = function (on) {
    try { localStorage.setItem(CLEAN_KEY, on ? 'true' : 'false'); } catch (e) {}
    state.settings.cleanHomeEnabled = on ? 'true' : 'false';
    applyCleanHomeMode(on);
    if (typeof pushToCloud === 'function') {
      pushToCloud({ action: 'saveSettings', data: { cleanHomeEnabled: state.settings.cleanHomeEnabled } });
    }
  };

  /* =========================================================================
     BOOTSTRAP
     ========================================================================= */
  window.addEventListener('DOMContentLoaded', () => {
    if (booted) return;
    booted = true;
    ensureV6Arrays();
    injectStyles();
    applyTheme(isDarkActive());

    /* Capture app icon long-press shortcut */
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('shortcut')) {
      pendingShortcut = sp.get('shortcut');
      try {
        sp.delete('shortcut');
        const q = sp.toString();
        window.history.replaceState({}, '', window.location.pathname + (q ? '?' + q : ''));
      } catch (e) {}
    }

    if (isPortalUrl()) return;

    injectCleanHomeBar();
    injectAllToolsModal();
    injectDrawerDarkBtn();
    injectSettingsProCard();
    hookCoreUiPro();
    upgradeLockOverlay();
    setupIdleTimer();
    applyCleanHomeMode(isCleanHomeActive());

    setTimeout(() => {
      upgradeLockOverlay();
      mirrorCleanBadges();
      maybeRunPendingShortcut();
      if (navigator.onLine && state.apiUrl) window.syncFromCloud();
    }, 350);
  });

  function hookCoreUiPro() {
    /* Central v6 sync preserving all sheets */
    window.syncFromCloud = async function () {
      if (!state.apiUrl || !navigator.onLine) return;
      if (typeof flushOfflineQueue === 'function') await flushOfflineQueue();
      setSyncText('Sync...');
      try {
        const j = await (await fetch(state.apiUrl + '?action=sync&t=' + Date.now())).json();
        if (j.ok) {
          ['customers','entries','payments','discounts','expenses','cattle','milking','vetLog','requests','notices','stockLog','cashClose','suppliers','supplierTx','eventOrders','waQueue','trash','auditLog'].forEach(k => {
            if (Array.isArray(j[k])) state[k] = j[k];
          });
          if (j.settings && Object.keys(j.settings).length) {
            state.settings = { ...state.settings, ...j.settings };
          }
          saveLocalState();
          applyBranding();
          const lb = document.getElementById('lockBizName'); if (lb) lb.textContent = state.settings.businessName;
          const lt = document.getElementById('lockTagline'); if (lt) lt.textContent = state.settings.tagline;
          const ll = document.getElementById('lockLogo'); if (ll) ll.src = state.settings.logoUrl || 'logo.png';
          fillProSettingsFields();
          renderAll();
          setSyncText('Synced');
        }
      } catch (e) { setSyncText('Backup'); }
    };

    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      ensureV6Arrays();
      origRenderAll();
      mirrorCleanBadges();
      fillProSettingsFields();
    };

    const origUnlock = window.unlockDairyApp;
    window.unlockDairyApp = function () {
      if (typeof origUnlock === 'function') origUnlock();
      const ov = document.getElementById('mkLockOverlay');
      if (ov && ov.style.display === 'none') {
        pinBuf = ''; renderPinDots(false);
        lastActivityAt = Date.now();
        maybeRunPendingShortcut();
      } else {
        renderPinDots(true);
        pinBuf = '';
        setTimeout(() => renderPinDots(false), 360);
      }
    };

    const origLock = window.lockDairyAppNow;
    window.lockDairyAppNow = function () {
      pinBuf = '';
      if (typeof origLock === 'function') origLock();
      upgradeLockOverlay();
      renderPinDots(false);
    };
  }

  /* =========================================================================
     LONG-PRESS APP SHORTCUTS HANDLER
     ========================================================================= */
  function maybeRunPendingShortcut() {
    if (!pendingShortcut) return;
    const ov = document.getElementById('mkLockOverlay');
    if (ov && ov.style.display !== 'none') return;
    const act = pendingShortcut;
    pendingShortcut = null;
    setTimeout(() => {
      if (act === 'walkin' && typeof openWalkinModal === 'function') openWalkinModal();
      else if (act === 'scan' && typeof openQRScannerModal === 'function') openQRScannerModal();
      else if (act === 'checklist') switchView('checklist');
      else if (act === 'wa') switchView('wa');
      else if (act === 'reminders') window.openProFeature('reminders');
    }, 250);
  }

  /* =========================================================================
     CLEAN HOME BAR & ALL TOOLS MENU
     ========================================================================= */
  function injectCleanHomeBar() {
    const strip = document.querySelector('#view-home .mk-smart-strip');
    if (!strip || document.getElementById('mkCleanHomeWrap')) return;
    strip.insertAdjacentHTML('afterend', `
      <div class="mk-clean-wrap" id="mkCleanHomeWrap">
        <div class="mk-clean-grid">
          <button type="button" class="mk-cbtn walk" onclick="openWalkinModal()"><span class="ic">⚡</span>फुटकर</button>
          <button type="button" class="mk-cbtn scan" onclick="openQRScannerModal()"><span class="ic">📷</span>स्कैन</button>
          <button type="button" class="mk-cbtn wa" onclick="switchView('wa')"><span class="ic">📲</span>ऑटो WA<span class="mk-cbadge" id="clnWaBadge" style="display:none">0</span></button>
          <button type="button" class="mk-cbtn chk" onclick="switchView('checklist')"><span class="ic">✅</span>वितरण</button>
        </div>
        <button type="button" class="mk-alltools-bar" onclick="openAllToolsSheet()">
          <span>🧰 सभी टूल्स मेन्यू</span>
          <span class="mk-alltools-sub">वसूली • स्टॉक • गल्ला • पशुधन • और ›</span>
          <span class="mk-cbadge" id="clnToolsBadge" style="display:none">0</span>
        </button>
      </div>`);
  }

  function mirrorCleanBadges() {
    ensureV6Arrays();
    const waPend = (state.waQueue || []).filter(x => x.status === 'pending').length;
    const reqPend = (state.requests || []).filter(x => x.status === 'pending').length;
    const td = toLocalYMD();
    const d = parseYMD(td); d.setDate(d.getDate() + 1);
    const tmr = toLocalYMD(d);
    const evSoon = (state.eventOrders || []).filter(o => o.status === 'booked' && (o.pickupDate === td || o.pickupDate === tmr)).length;
    const toolsTot = reqPend + evSoon;

    const wb = document.getElementById('clnWaBadge');
    if (wb) { wb.textContent = waPend; wb.style.display = waPend > 0 ? 'inline-flex' : 'none'; }
    const tb = document.getElementById('clnToolsBadge');
    if (tb) { tb.textContent = toolsTot; tb.style.display = toolsTot > 0 ? 'inline-flex' : 'none'; }
    const rb = document.getElementById('tlReqBadge');
    if (rb) { rb.textContent = reqPend; rb.style.display = reqPend > 0 ? 'inline-flex' : 'none'; }
    const eb = document.getElementById('tlEvBadge');
    if (eb) { eb.textContent = evSoon; eb.style.display = evSoon > 0 ? 'inline-flex' : 'none'; }
  }

  window.openAllToolsSheet = function () {
    mirrorCleanBadges();
    openModal('modal-all-tools');
  };

  window.openProFeature = function (name) {
    closeModal('modal-all-tools');
    if (name === 'reminders') {
      if (document.getElementById('view-reminders')) switchView('reminders');
      else showToast('⏰ Daily Reminders पार्ट 2 (schedules.js) में खुलेगा');
    } else if (name === 'notices') {
      if (document.getElementById('view-notices')) switchView('notices');
      else showToast('📢 नोटिस बोर्ड पार्ट 3 (accounting_pro.js) में खुलेगा');
    } else if (name === 'doctor') {
      if (document.getElementById('view-doctor')) switchView('doctor');
      else showToast('🩺 डेटा डॉक्टर पार्ट 4 (doctor_reports.js) में खुलेगा');
    } else if (name === 'yearlypdf') {
      if (typeof window.openYearlyPdfModal === 'function') window.openYearlyPdfModal();
      else showToast('📄 सालाना PDF पार्ट 4 (doctor_reports.js) में खुलेगा');
    }
  };

  function injectAllToolsModal() {
    if (document.getElementById('modal-all-tools')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-backdrop" id="modal-all-tools" onclick="if(event.target===this) closeModal('modal-all-tools')">
        <div class="modal-sheet">
          <div class="modal-header">
            <div class="modal-title">🧰 सभी टूल्स (संजय अमृत डेयरी)</div>
            <button class="close-btn" onclick="closeModal('modal-all-tools')">×</button>
          </div>

          <div class="mk-tools-sec">हिसाब, वसूली और ग्राहक</div>
          <div class="mk-tools-grid">
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('dues')"><span class="ic">💰</span>बकाया वसूली</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('cash')"><span class="ic">💵</span>गल्ला व बर्तन</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('stock')"><span class="ic">🧈</span>स्टॉक व पनीर</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('users')"><span class="ic">👥</span>ग्राहक मैनेज</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('suppliers')"><span class="ic">🚚</span>व्यापारी खाते</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('events')"><span class="ic">🎉</span>इवेंट ऑर्डर<span class="mk-cbadge" id="tlEvBadge" style="display:none">0</span></div>
          </div>

          <div class="mk-tools-sec">मैसेज, रिमाइंडर और एंट्री</div>
          <div class="mk-tools-grid">
            <div class="mk-tcard" onclick="closeModal('modal-all-tools');switchView('requests')"><span class="ic">🔔</span>ग्राहक अनुरोध<span class="mk-cbadge" id="tlReqBadge" style="display:none">0</span></div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('wa')"><span class="ic">📲</span>ऑटो WhatsApp</div>
            <div class="mk-tcard" onclick="closeModal('modal-all-tools');startVoiceEntry('home')"><span class="ic">🎙️</span>बोलकर एंट्री</div>
            <div class="mk-tcard owner-only" onclick="openProFeature('reminders')"><span class="ic">⏰</span>रिमाइंडर/Auto</div>
            <div class="mk-tcard owner-only" onclick="openProFeature('notices')"><span class="ic">📢</span>नोटिस बोर्ड</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');openBulkRateModal()"><span class="ic">📈</span>बल्क रेट</div>
          </div>

          <div class="mk-tools-sec">पशुधन, रिपोर्ट और सुरक्षा</div>
          <div class="mk-tools-grid">
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('cattle')"><span class="ic">🐄</span>पशुधन व Vet</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('insights')"><span class="ic">📈</span>ग्रोथ व छूटे</div>
            <div class="mk-tcard owner-only" onclick="openProFeature('doctor')"><span class="ic">🩺</span>डेटा डॉक्टर</div>
            <div class="mk-tcard owner-only" onclick="openProFeature('yearlypdf')"><span class="ic">📄</span>सालाना PDF</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');openPosterModal()"><span class="ic">🪪</span>A4 पोस्टर</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');sendEveningClosingWA()"><span class="ic">🌙</span>शाम रिपोर्ट</div>
            <div class="mk-tcard" onclick="closeModal('modal-all-tools');openSNFModal()"><span class="ic">🧮</span>SNF कैलकु.</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('trash')"><span class="ic">🗑️</span>Trash (30d)</div>
            <div class="mk-tcard" onclick="toggleDarkMode()"><span class="ic">🌓</span>डार्क / लाइट</div>
            <div class="mk-tcard" onclick="closeModal('modal-all-tools');lockDairyAppNow()"><span class="ic">🔒</span>ऐप लॉक</div>
            <div class="mk-tcard owner-only" onclick="closeModal('modal-all-tools');switchView('settings')"><span class="ic">⚙️</span>सेटिंग्स</div>
          </div>
        </div>
      </div>`);
  }

  function injectDrawerDarkBtn() {
    const drw = document.querySelector('.drawer');
    if (!drw || document.getElementById('drwDarkBtn')) return;
    drw.insertAdjacentHTML('beforeend', `<button id="drwDarkBtn" class="drawer-item" onclick="toggleDarkMode();closeDrawer()"><span id="drwDarkLbl">${isDarkActive() ? '☀️ लाइट मोड चालू करें' : '🌙 डार्क मोड चालू करें'}</span></button>`);
  }

  /* =========================================================================
     TOUCH PIN NUMPAD + IDLE AUTO-LOCK TIMER
     ========================================================================= */
  function upgradeLockOverlay() {
    const ov = document.getElementById('mkLockOverlay');
    if (!ov || document.getElementById('mkPinNumpad')) return;
    const inp = document.getElementById('mkLockPin');
    if (!inp) return;

    inp.readOnly = true;
    inp.style.display = 'none';
    inp.insertAdjacentHTML('afterend', `
      <div class="mk-pin-dots" id="mkPinDots"></div>
      <div class="mk-numpad" id="mkPinNumpad">
        ${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" class="mk-nkey" onclick="pinPadPress('${n}')">${n}</button>`).join('')}
        <button type="button" class="mk-nkey act" onclick="pinPadBack()">⌫</button>
        <button type="button" class="mk-nkey" onclick="pinPadPress('0')">0</button>
        <button type="button" class="mk-nkey ok" onclick="pinPadSubmit()">✓</button>
      </div>`);

    const unlockBtn = ov.querySelector('button[onclick="unlockDairyApp()"]');
    if (unlockBtn) unlockBtn.style.display = 'none';

    renderPinDots(false);
    document.addEventListener('keydown', onPinKeyboard);
  }

  function onPinKeyboard(e) {
    const ov = document.getElementById('mkLockOverlay');
    if (!ov || ov.style.display === 'none') return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); window.pinPadPress(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); window.pinPadBack(); }
    else if (e.key === 'Enter') { e.preventDefault(); window.pinPadSubmit(); }
  }

  function getMaxPinLen() {
    const o = String(state.settings?.ownerPin || '0000').length;
    const d = String(state.settings?.deliveryPin || '1234').length;
    return Math.max(4, o, d);
  }

  function renderPinDots(isError) {
    const box = document.getElementById('mkPinDots');
    if (!box) return;
    const total = Math.max(4, getMaxPinLen(), pinBuf.length);
    let html = '';
    for (let i = 0; i < total; i++) {
      html += `<span class="mk-pdot ${i < pinBuf.length ? 'filled' : ''}"></span>`;
    }
    box.innerHTML = html;
    box.classList.toggle('shake', !!isError);
  }

  window.pinPadPress = function (digit) {
    const maxLen = Math.max(6, getMaxPinLen());
    if (pinBuf.length >= maxLen) return;
    pinBuf += String(digit);
    const inp = document.getElementById('mkLockPin');
    if (inp) inp.value = pinBuf;
    const err = document.getElementById('mkLockErr');
    if (err) err.style.display = 'none';
    renderPinDots(false);

    const oPin = String(state.settings?.ownerPin || '0000');
    const dPin = String(state.settings?.deliveryPin || '1234');
    if (pinBuf === oPin || pinBuf === dPin) {
      setTimeout(() => window.unlockDairyApp(), 90);
    } else if (pinBuf.length >= getMaxPinLen()) {
      setTimeout(() => window.unlockDairyApp(), 120);
    }
  };

  window.pinPadBack = function () {
    pinBuf = pinBuf.slice(0, -1);
    const inp = document.getElementById('mkLockPin');
    if (inp) inp.value = pinBuf;
    renderPinDots(false);
  };

  window.pinPadSubmit = function () {
    const inp = document.getElementById('mkLockPin');
    if (inp) inp.value = pinBuf;
    window.unlockDairyApp();
  };

  function setupIdleTimer() {
    let lastStamp = 0;
    const bump = () => {
      const now = Date.now();
      if (now - lastStamp > 2000) { lastActivityAt = now; lastStamp = now; }
    };
    ['click', 'touchstart', 'keydown', 'scroll'].forEach(ev => window.addEventListener(ev, bump, { passive: true }));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkIdleLock();
    });
    if (idleInterval) clearInterval(idleInterval);
    idleInterval = setInterval(checkIdleLock, 15000);
  }

  function checkIdleLock() {
    if (isPortalUrl() || !isPinLockOn()) return;
    const limitMin = getIdleLimitMin();
    if (limitMin <= 0) return;
    const ov = document.getElementById('mkLockOverlay');
    if (ov && ov.style.display !== 'none') return;
    if ((Date.now() - lastActivityAt) >= limitMin * 60000) {
      window.lockDairyAppNow();
      showToast(`🔒 ${limitMin} मिनट निष्क्रिय रहने पर ऐप ऑटो-लॉक हुआ`);
    }
  }

  /* =========================================================================
     SETTINGS CARD (DARK MODE + CLEAN HOME + IDLE LOCK TIMER)
     ========================================================================= */
  function injectSettingsProCard() {
    const sec = document.getElementById('view-settings');
    if (!sec || document.getElementById('uiProSettingsCard')) return;
    const html = `
      <div class="card" id="uiProSettingsCard">
        <div class="sec-h c-blue">🎨 डिस्प्ले, होम क्लीनअप व ऑटो-लॉक</div>
        <label class="mk-wa-sw" style="display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-radius:11px;border:1px solid var(--line);margin-bottom:8px;font-weight:700;font-size:13px">
          <span>🌙 डार्क मोड (रात में आसान)</span>
          <input type="checkbox" id="setDarkModeChk" style="width:18px;height:18px" onchange="toggleDarkMode(this.checked)" />
        </label>
        <label class="mk-wa-sw" style="display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-radius:11px;border:1px solid var(--line);margin-bottom:9px;font-weight:700;font-size:13px">
          <span>🧰 क्लीन होम स्क्रीन (सभी टूल्स एक बटन में)</span>
          <input type="checkbox" id="setCleanHomeChk" style="width:18px;height:18px" onchange="toggleCleanHomeMode(this.checked)" />
        </label>
        <div class="form-group">
          <label class="form-label">निष्क्रिय रहने पर ऑटो-लॉक टाइमर (Idle Lock)</label>
          <select class="form-select" id="setIdleLockMin" onchange="saveIdleLockMin(this.value)">
            <option value="0">बंद (ऑटो-लॉक नहीं)</option>
            <option value="2">2 मिनट बाद</option>
            <option value="5">5 मिनट बाद</option>
            <option value="15">15 मिनट बाद</option>
            <option value="30">30 मिनट बाद</option>
          </select>
        </div>
      </div>`;
    const first = sec.firstChild;
    if (first) first.insertAdjacentHTML('afterend', html);
    else sec.insertAdjacentHTML('beforeend', html);
    fillProSettingsFields();
  }

  function fillProSettingsFields() {
    const dk = document.getElementById('setDarkModeChk'); if (dk) dk.checked = isDarkActive();
    const cl = document.getElementById('setCleanHomeChk'); if (cl) cl.checked = isCleanHomeActive();
    const idl = document.getElementById('setIdleLockMin'); if (idl) idl.value = String(getIdleLimitMin());
  }

  window.saveIdleLockMin = function (val) {
    state.settings.idleLockMin = String(val);
    lastActivityAt = Date.now();
    pushToCloud({ action: 'saveSettings', data: { idleLockMin: state.settings.idleLockMin } });
    showToast(Number(val) > 0 ? `🔒 ऑटो-लॉक: ${val} मिनट सेट हुआ` : 'ऑटो-लॉक बंद कर दिया गया');
  };
})();
