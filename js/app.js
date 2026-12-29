    // ── Firebase V9 CDN Modular Imports ───────────────────
    import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
    import {
      getFirestore,
      collection,
      doc,
      addDoc,
      setDoc,
      getDoc,
      updateDoc,
      deleteDoc,
      getDocs,
      onSnapshot,
      query,
      where,
      serverTimestamp,
      arrayUnion
    } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
    import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
    import { signOut } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";

    // ── Firebase Project Configuration ───────────────────
    // Paste your credentials below from the Firebase Console (Project Settings -> Web Apps):
    const firebaseConfig = {
      apiKey: "AIzaSyBEIS2nOugqROvF0cepKm_Vv7V0Ji2P43I",
      authDomain: "gymsystem-23397.firebaseapp.com",
      projectId: "gymsystem-23397",
      storageBucket: "gymsystem-23397.firebasestorage.app",
      messagingSenderId: "487346195004",
      appId: "1:487346195004:web:1b15c1dcd3d363d8bdd139"
    };

    // ── State ────────────────────────────────────────────
    let db = null;
    let auth = null;
    let isFirebaseLive = false;
    let allMembers = [];
    let allTransactions = [];
    let allPlans = [];
    window.allPlans = allPlans;
    let activePlanFilter = 'all';
    window.activePlanFilter = activePlanFilter;
    let activeFilter = 'all';
    let searchQuery = '';
    let attendanceSearchQuery = '';
    let initPaymentsTab = null;
    const DEFAULT_WA_TEMPLATES = {
      en: 'Hi {name}, your membership at {gymName} expired on {dueDate}. Please pay ₹{amount} to renew and continue your workouts. Need help? Call {phone}.',
      hi: 'Namaste {name} ji, {gymName} par aapka plan {dueDate} ko expire ho gaya hai. Kripya ₹{amount} jama karke apna workout jaari rakhein. Sampark karein: {phone}.'
    };

    const DEFAULT_BATCH_TIMINGS = {
      morningStart: '05:00',
      morningEnd: '12:00',
      eveningStart: '14:00',
      eveningEnd: '22:00'
    };

    let gymProfile = {
      ownerWhatsAppNumber: '9845674582',
      gymName: 'GymPro',
      adminName: 'Admin',
      gymPhone: '',
      gymAddress: '',
      photoBase64: '',
      photoUrl: '',
      whatsappReminderTemplate: DEFAULT_WA_TEMPLATES.en,
      whatsappReminderLang: 'en',
      autoReceiptsEnabled: true,
      dailyReportsEnabled: true,
      batchTimings: { ...DEFAULT_BATCH_TIMINGS }
    };
    window.gymProfile = gymProfile;
    window.DEFAULT_WA_TEMPLATES = DEFAULT_WA_TEMPLATES;
    window.DEFAULT_BATCH_TIMINGS = DEFAULT_BATCH_TIMINGS;
    let selectedPhotoFile = null;
    let activeAttendanceBatchFilter = 'all'; // 'all' | 'morning' | 'evening'
    let selectedAttendanceDate = ''; // '' means today (live mode)
    let _ahDrawerMemberId = null;
    let _ahDrawerYear = null;
    let _ahDrawerMonth = null; // 0..11
    let _ahSelectedDayIso = '';

    // ── Shared Number & Date Safety Helpers ──────────────
    function safeFinite(val, fallback = 0) {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    }
    function formatRupee(val, fallback = 0) {
      return `₹${Math.round(safeFinite(val, fallback)).toLocaleString('en-IN')}`;
    }
    function parseAnyDate(raw) {
      if (!raw) return null;
      if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
      if (typeof raw.toDate === 'function') {
        const dt = raw.toDate();
        return (dt && !isNaN(dt.getTime())) ? dt : null;
      }
      if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
        const dt = new Date(raw.seconds * 1000);
        return isNaN(dt.getTime()) ? null : dt;
      }
      const dt = new Date(raw);
      return isNaN(dt.getTime()) ? null : dt;
    }
    window.safeFinite = safeFinite;
    window.formatRupee = formatRupee;

    // ── Transaction Date Tracking & Today's Cash Filter Utilities ──
    function iso(d = new Date()) {
      const dateObj = d instanceof Date ? d : new Date(d);
      if (isNaN(dateObj.getTime())) return new Date().toISOString().split('T')[0];
      const yyyy = dateObj.getFullYear();
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
      const dd = String(dateObj.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }

    function today() {
      return new Date();
    }

    function getEntryPaymentDate(entry) {
      if (!entry) return null;
      // Strictly read paymentDate (or transaction date fields); NEVER fall back to validFrom/validTo
      const raw = (entry.paymentDate !== undefined && entry.paymentDate !== null)
        ? entry.paymentDate
        : (entry.d || entry.date || entry.timestamp || entry.createdAt);
      if (!raw) return null;
      if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
      if (typeof raw.toDate === 'function') {
        const dt = raw.toDate();
        return isNaN(dt.getTime()) ? null : dt;
      }
      if (typeof raw.seconds === 'number') return new Date(raw.seconds * 1000);
      if (typeof raw === 'string') {
        const ymd = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (ymd) {
          return new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10), 12, 0, 0);
        }
        const dt = new Date(raw);
        return isNaN(dt.getTime()) ? null : dt;
      }
      return null;
    }

    function isToday(t) {
      const dt = getEntryPaymentDate(t);
      return dt ? iso(dt) === iso(today()) : false;
    }

    function getTodayPaymentHistoryEntries(membersList = (typeof allMembers !== 'undefined' ? allMembers : [])) {
      const todayStr = iso(today());
      const list = Array.isArray(membersList) ? membersList : [];
      const matched = [];
      list.forEach(m => {
        const history = Array.isArray(m?.paymentHistory) ? m.paymentHistory : [];
        history.forEach((entry, idx) => {
          if (!entry) return;
          // Strictly filter paymentHistory by paymentDate timestamp only — completely ignore validFrom/validTo
          const dt = (entry.paymentDate !== undefined && entry.paymentDate !== null)
            ? getEntryPaymentDate({ paymentDate: entry.paymentDate })
            : (entry.timestamp ? getEntryPaymentDate({ timestamp: entry.timestamp }) : null);
          if (dt && iso(dt) === todayStr) {
            matched.push({
              id: entry.id || `ph-${m.id || m.memberId || m.name || 'm'}-${idx}`,
              name: m.name || 'Member',
              memberId: m.memberId || m.id || '',
              amount: Number(entry.amount) || 0,
              mode: entry.mode || m.paymentMode || 'Cash',
              type: entry.type || (idx === 0 && history.length === 1 ? 'New Membership' : 'Renewal'),
              paymentDate: entry.paymentDate || entry.timestamp,
              date: todayStr,
              d: todayStr,
              validFrom: entry.validFrom,
              validTo: entry.validTo
            });
          }
        });
      });
      return matched;
    }

    function calculateTodayRevenueFromPaymentHistory(membersList = (typeof allMembers !== 'undefined' ? allMembers : [])) {
      return getTodayPaymentHistoryEntries(membersList)
        .reduce((sum, entry) => sum + Math.max(0, safeFinite(entry?.amount, 0)), 0);
    }

    function getMergedTodayTransactions(
      txList = (typeof allTransactions !== 'undefined' ? allTransactions : []),
      membersList = (typeof allMembers !== 'undefined' ? allMembers : [])
    ) {
      const baseTx = (Array.isArray(txList) ? txList : []).filter(t => isToday(t));
      const historyEntries = getTodayPaymentHistoryEntries(membersList);
      if (historyEntries.length === 0) return baseTx;

      const idCounts = new Map();
      const nameCounts = new Map();
      baseTx.forEach(t => {
        const amt = Number(t.amount) || 0;
        if (t.memberId) {
          const k = `${String(t.memberId).toLowerCase()}|${amt}`;
          idCounts.set(k, (idCounts.get(k) || 0) + 1);
        }
        if (t.name) {
          const k = `${String(t.name).trim().toLowerCase()}|${amt}`;
          nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
        }
      });

      const merged = [...baseTx];
      historyEntries.forEach(entry => {
        const amt = Number(entry.amount) || 0;
        const idKey = entry.memberId ? `${String(entry.memberId).toLowerCase()}|${amt}` : '';
        const nameKey = entry.name ? `${String(entry.name).trim().toLowerCase()}|${amt}` : '';

        if (idKey && (idCounts.get(idKey) || 0) > 0) {
          idCounts.set(idKey, idCounts.get(idKey) - 1);
          if (nameKey && (nameCounts.get(nameKey) || 0) > 0) {
            nameCounts.set(nameKey, nameCounts.get(nameKey) - 1);
          }
          return;
        }
        if (nameKey && (nameCounts.get(nameKey) || 0) > 0) {
          nameCounts.set(nameKey, nameCounts.get(nameKey) - 1);
          return;
        }
        merged.push(entry);
      });

      return merged;
    }

    function total(list) {
      const targetList = list !== undefined
        ? (Array.isArray(list) ? list : [])
        : getMergedTodayTransactions(allTransactions, allMembers);
      return targetList
        .filter(t => isToday(t))
        .reduce((sum, t) => sum + Math.max(0, safeFinite(t?.amount, 0)), 0);
    }

    function by(mode, list) {
      const targetList = list !== undefined
        ? (Array.isArray(list) ? list : [])
        : getMergedTodayTransactions(allTransactions, allMembers);
      const modeLower = (mode || '').toLowerCase().trim();
      return targetList
        .filter(t => isToday(t) && (t.mode || '').toLowerCase().trim() === modeLower)
        .reduce((sum, t) => sum + Math.max(0, safeFinite(t?.amount, 0)), 0);
    }

    window.iso = iso;
    window.today = today;
    window.getEntryPaymentDate = getEntryPaymentDate;
    window.isToday = isToday;
    window.getTodayPaymentHistoryEntries = getTodayPaymentHistoryEntries;
    window.calculateTodayRevenueFromPaymentHistory = calculateTodayRevenueFromPaymentHistory;
    window.getMergedTodayTransactions = getMergedTodayTransactions;
    window.total = total;
    window.by = by;

    // ── Dynamic Sample Data Generator (Resilient to Current Real-World Date) ─
    function getSampleMembers() {
      return [];
    }
    const initialMembersData = [];

    const todayIso = iso(today());
    function getSampleTransactions() {
      return [];
    }
    const initialTransactionsData = [];

    const activities = [];

    // ── Helper Formatting Functions ──────────────────────
    function daysLeft(dateStr) {
      const exp = parseAnyDate(dateStr);
      if (!exp) return 999;
      const todayMidnight = new Date(); todayMidnight.setHours(0, 0, 0, 0);
      const expMidnight = new Date(exp); expMidnight.setHours(0, 0, 0, 0);
      const diff = Math.round((expMidnight - todayMidnight) / 86400000);
      return Number.isFinite(diff) ? diff : 999;
    }

    function daysLeftBadge(days) {
      if (!Number.isFinite(Number(days))) return `<span class="badge bg-slate-100 text-slate-600 border border-slate-200 text-xs font-medium px-2.5 py-1 rounded-md">—</span>`;
      if (days < 0) return `<span class="badge bg-red-100 text-red-600 font-bold px-2.5 py-1 rounded-md text-xs">Expired</span>`;
      if (days === 0) return `<span class="badge bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold px-2.5 py-1 rounded-md">Today</span>`;
      if (days <= 3) return `<span class="badge bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold px-2.5 py-1 rounded-md">${days}d left</span>`;
      if (days <= 7) return `<span class="badge bg-amber-50/70 text-amber-700 border border-amber-200 text-xs font-semibold px-2.5 py-1 rounded-md">${days}d left</span>`;
      return `<span class="badge bg-slate-100 text-slate-800 border border-slate-200 text-xs font-medium px-2.5 py-1 rounded-md">${days}d left</span>`;
    }

    function planBadge(plan) {
      return `<span class="badge bg-slate-100 text-gray-800 border border-slate-200 text-xs sm:text-sm font-medium px-2.5 py-1 rounded-md inline-block">${plan || 'Standard'}</span>`;
    }

    function modeIcon(mode) {
      const safeMode = String(mode || '').trim() || 'Cash';
      const icons = {
        UPI: `<span class="badge bg-white/[0.05] text-neutral-200 border border-white/10 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-xs whitespace-nowrap">📲 UPI</span>`,
        Cash: `<span class="badge bg-white/[0.05] text-amber-300 border border-amber-500/30 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-xs whitespace-nowrap">💵 Cash</span>`,
        Card: `<span class="badge bg-white/[0.05] text-neutral-200 border border-white/10 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-xs whitespace-nowrap">💳 Card</span>`,
      };
      return icons[safeMode] || `<span class="badge bg-white/[0.05] text-neutral-300 border border-white/10 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-xs whitespace-nowrap">${safeMode}</span>`;
    }

    // Format Date & Time for Recent Transactions (e.g. "07 Nov 2026 · 01:05 PM")
    function formatTxDateTime(dateStr, timeStr) {
      let datePart = '';
      if (dateStr) {
        const parts = String(dateStr).split('-');
        if (parts.length === 3) {
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          const day = parts[2].padStart(2, '0');
          const mon = months[parseInt(parts[1], 10) - 1] || parts[1];
          const yr = parts[0];
          datePart = `${day} ${mon} ${yr}`;
        } else {
          datePart = String(dateStr);
        }
      }
      const timePart = timeStr ? String(timeStr).trim() : '';
      if (datePart && timePart) {
        return `${datePart} · ${timePart}`;
      }
      return datePart || timePart || 'Today';
    }

    // Universal timestamp extractor for sorting transactions newest first
    function getTxTimestamp(t) {
      if (!t) return 0;
      if (t.createdAt) {
        if (typeof t.createdAt.toMillis === 'function') return t.createdAt.toMillis();
        if (typeof t.createdAt.toDate === 'function') return t.createdAt.toDate().getTime();
        if (t.createdAt.seconds) return t.createdAt.seconds * 1000 + (t.createdAt.nanoseconds ? t.createdAt.nanoseconds / 1000000 : 0);
        if (t.createdAt instanceof Date) return t.createdAt.getTime();
      }
      if (t.id && typeof t.id === 'string') {
        const idDigits = t.id.replace(/\D/g, '');
        if (idDigits.length >= 12) {
          const idNum = parseInt(idDigits, 10);
          if (idNum > 1000000000000) return idNum;
        }
      }
      const dateStr = t.date || t.d || '';
      const timeStr = t.time || '';
      if (dateStr) {
        if (timeStr && timeStr !== 'Just now') {
          const parsed = Date.parse(`${dateStr} ${timeStr}`);
          if (!isNaN(parsed)) return parsed;
        }
        const parsedDate = Date.parse(dateStr);
        if (!isNaN(parsedDate)) return parsedDate;
      }
      return 0;
    }

    function sortTxNewestFirst(list) {
      if (!Array.isArray(list)) return [];
      return [...list].sort((a, b) => {
        const tsDiff = getTxTimestamp(b) - getTxTimestamp(a);
        if (tsDiff !== 0) return tsDiff;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
    }

    function showToast(msg, type = 'success') {
      const toast = document.getElementById('toast');
      const icon = document.getElementById('toast-icon');
      const text = document.getElementById('toast-msg');
      icon.textContent = type === 'success' ? '✅' : '⚠️';
      text.textContent = msg;
      toast.classList.remove('translate-y-20', 'opacity-0');
      setTimeout(() => {
        toast.classList.add('translate-y-20', 'opacity-0');
      }, 3500);
    }

    function updateFirebaseStatus(isLive) {
      const pill = document.getElementById('firebase-status-pill');
      const text = document.getElementById('firebase-status-text');
      const subtitle = document.getElementById('firebase-modal-subtitle');
      if (pill) {
        if (isLive) {
          pill.className = "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-neutral-900 text-neutral-200 border border-neutral-800 cursor-pointer hover:bg-neutral-800 transition-colors shrink-0";
          const span = pill.querySelector('span');
          if (span) span.className = "w-1.5 h-1.5 rounded-full bg-emerald-400";
        } else {
          pill.className = "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-neutral-900 text-neutral-400 border border-neutral-800 cursor-pointer hover:bg-neutral-800 transition-colors shrink-0";
          const span = pill.querySelector('span');
          if (span) span.className = "w-1.5 h-1.5 rounded-full bg-amber-400";
        }
      }
      if (text) {
        text.textContent = isLive ? "Firestore: Live" : "Firestore: Demo Mode";
      }
      if (subtitle) {
        subtitle.textContent = isLive ? "Status: Connected to Cloud Firestore Live" : "Status: Running in Local Demo Mode (Click for setup)";
      }
    }

    // ── Plan Pricing Map for Revenue Calculation ──────────
    const PLAN_PRICING = {
      '1 Month': 1500,
      '2 Months': 2800,
      '3 Months': 4000,
      '6 Months': 7500,
      'Half-Yearly': 5000,
      '1 Year': 12000,
      'Monthly': 1000,
      'Quarterly': 2700,
      'Yearly': 12000,
      'Annual': 9000,
      'Personal Training (PT)': 4500,
      'Walk-in': 300
    };

    const PLAN_DURATION_MONTHS = {
      '1 Month': 1,
      'Monthly': 1,
      '2 Months': 2,
      '3 Months': 3,
      'Quarterly': 3,
      '6 Months': 6,
      'Half-Yearly': 6,
      '1 Year': 12,
      'Yearly': 12,
      'Annual': 12,
      'Personal Training (PT)': 1,
      'Walk-in': 0
    };

    const PLAN_DEFAULT_PRICES = {
      '1 Month': 1500,
      'Monthly': 1000,
      '2 Months': 2500,
      '3 Months': 4000,
      'Quarterly': 2700,
      '6 Months': 7500,
      'Half-Yearly': 5000,
      '1 Year': 12000,
      'Yearly': 12000,
      'Annual': 9000,
      'Personal Training (PT)': 4500,
      'Walk-in': 300
    };

    const DEFAULT_PLANS = [
      { id: 'default-plan-1m', name: '1 Month', category: 'Membership', durationMonths: 1, price: 1500, status: 'active', isActive: true },
      { id: 'default-plan-2m', name: '2 Months', category: 'Membership', durationMonths: 2, price: 2500, status: 'active', isActive: true },
      { id: 'default-plan-3m', name: '3 Months', category: 'Membership', durationMonths: 3, price: 4000, status: 'active', isActive: true },
      { id: 'default-plan-6m', name: '6 Months', category: 'Membership', durationMonths: 6, price: 7500, status: 'active', isActive: true },
      { id: 'default-plan-1y', name: '1 Year', category: 'Membership', durationMonths: 12, price: 12000, status: 'active', isActive: true },
      { id: 'default-plan-pt', name: 'General PT', category: 'Personal Training', durationMonths: 1, price: 5000, status: 'active', isActive: true }
    ];

    function getPlanDurationMonths(planName) {
      if (!planName) return 1;
      const lower = String(planName).trim().toLowerCase();
      const dynamicMatch = (allPlans || []).find(p => String(p.name || '').trim().toLowerCase() === lower);
      if (dynamicMatch && typeof dynamicMatch.durationMonths === 'number' && !isNaN(dynamicMatch.durationMonths)) {
        return dynamicMatch.durationMonths;
      }
      if (Object.prototype.hasOwnProperty.call(PLAN_DURATION_MONTHS, planName)) {
        return PLAN_DURATION_MONTHS[planName];
      }
      for (const [key, val] of Object.entries(PLAN_DURATION_MONTHS)) {
        if (key.toLowerCase() === lower) return val;
      }
      const yearMatch = lower.match(/(\d+)\s*year/);
      if (yearMatch) return parseInt(yearMatch[1], 10) * 12;
      const monthMatch = lower.match(/(\d+)\s*month/);
      if (monthMatch) return parseInt(monthMatch[1], 10);
      return 1;
    }
    window.getPlanDurationMonths = getPlanDurationMonths;

    function resolvePlanPrice(planName, rawAmount) {
      const numeric = Number(rawAmount);
      if (Number.isFinite(numeric) && numeric > 0) return numeric;
      const lower = String(planName || '').trim().toLowerCase();
      const dynamicMatch = (allPlans || []).find(p => String(p.name || '').trim().toLowerCase() === lower);
      if (dynamicMatch && typeof dynamicMatch.price === 'number' && Number.isFinite(dynamicMatch.price) && dynamicMatch.price > 0) {
        return dynamicMatch.price;
      }
      if (planName && Object.prototype.hasOwnProperty.call(PLAN_DEFAULT_PRICES, planName)) {
        return PLAN_DEFAULT_PRICES[planName];
      }
      for (const [key, val] of Object.entries(PLAN_DEFAULT_PRICES)) {
        if (key.toLowerCase() === lower) return val;
      }
      return 1500;
    }
    window.resolvePlanPrice = resolvePlanPrice;

    function resolveMemberPlanAmount(member, explicitAmount) {
      const explicitNum = Number(explicitAmount);
      if (Number.isFinite(explicitNum) && explicitNum > 0) return explicitNum;
      const candidates = [member?.planAmount, member?.dueAmount, member?.amount];
      for (const candidate of candidates) {
        const num = Number(candidate);
        if (Number.isFinite(num) && num > 0) return num;
      }
      return resolvePlanPrice(member?.plan || member?.planName, 0);
    }
    window.resolveMemberPlanAmount = resolveMemberPlanAmount;

    function formatIsoYmd(dateObj) {
      if (!dateObj || isNaN(dateObj.getTime())) return '';
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const d = String(dateObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    /**
     * Add or subtract months safely without vanilla Date month spillover.
     * Clamps day-of-month to the target month's maximum (e.g., Jan 31 + 1 month -> Feb 28/29).
     */
    function addMonthsClampedDate(dateInput, monthsDelta) {
      if (!dateInput) return null;
      let base = null;
      if (dateInput instanceof Date) {
        if (!isNaN(dateInput.getTime())) {
          base = new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate(), 12, 0, 0);
        }
      } else if (typeof dateInput === 'string') {
        const ymd = dateInput.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (ymd) {
          base = new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10), 12, 0, 0);
        } else {
          const d = new Date(dateInput);
          if (!isNaN(d.getTime())) base = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
        }
      }
      if (!base || isNaN(base.getTime())) return null;

      const delta = parseInt(monthsDelta, 10) || 0;
      if (delta === 0) return base;

      const totalMonths = base.getFullYear() * 12 + base.getMonth() + delta;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = ((totalMonths % 12) + 12) % 12;
      const maxDaysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
      const clampedDay = Math.min(base.getDate(), maxDaysInTargetMonth);

      return new Date(targetYear, targetMonth, clampedDay, 12, 0, 0);
    }

    function shiftIsoMonths(dateInput, monthsDelta) {
      const shifted = addMonthsClampedDate(dateInput, monthsDelta);
      return shifted ? formatIsoYmd(shifted) : '';
    }

    window.addMonthsClampedDate = addMonthsClampedDate;
    window.shiftIsoMonths = shiftIsoMonths;

    function buildHistoricalPaymentEntry(priorExpiryRaw, priorPlanRaw, member) {
      const parsedPriorExp = parseHistoryTimestamp(priorExpiryRaw);
      if (!parsedPriorExp || parsedPriorExp.getTime() <= 0) return null;
      const priorValidTo = formatIsoYmd(parsedPriorExp);
      const priorPlan = priorPlanRaw || member?.plan || member?.planName || '1 Month';
      const priorMonths = getPlanDurationMonths(priorPlan);
      const priorValidFrom = shiftIsoMonths(priorValidTo, -priorMonths) || priorValidTo;
      const priorAmount = resolvePlanPrice(
        priorPlan,
        member?.amount ?? member?.planAmount ?? member?.dueAmount
      );
      const priorPaymentDate = parseHistoryTimestamp(priorValidFrom);
      return {
        validFrom: priorValidFrom,
        validTo: priorValidTo,
        paymentDate: priorPaymentDate,
        timestamp: priorPaymentDate,
        amount: priorAmount,
        plan: priorPlan
      };
    }

    function isMemberActive(m) {
      if (!m) return false;
      const s = String(m.status || 'active').toLowerCase().trim();
      if (s === 'inactive' || s === 'expired') return false;

      const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
      if (expDateStr) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const expDate = new Date(expDateStr);
        if (!isNaN(expDate.getTime())) {
          expDate.setHours(0, 0, 0, 0);
          if (expDate.getTime() < today.getTime()) return false;
        }
      }
      return true;
    }
    window.isMemberActive = isMemberActive;

    // ── Calculate and Update Dark-Themed Top Statistics Cards ────
    function calculateAndRenderStats(membersList) {
      if (!membersList || !Array.isArray(membersList)) return;

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayStr = new Date().toISOString().split('T')[0];

      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(0, 0, 0, 0);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      const in7Days = new Date(today);
      in7Days.setDate(today.getDate() + 7);
      in7Days.setHours(23, 59, 59, 999);

      // 1. Total Members: Total count of documents
      const totalMembers = membersList.length;

      // 2. Attendance metrics
      let presentToday = 0;
      let yesterdayCount = 0;
      let notYetCount = 0;
      let activeCount = 0;
      let inactiveCount = 0;
      let expiredOver30 = 0;

      // 3. Expiring Soon (Next 7 Days): Plan expiry date within next 7 days from today
      let expiringSoon = 0;

      membersList.forEach(m => {
        const history = Array.isArray(m.attendanceHistory) ? m.attendanceHistory : [];
        const isPresent = history.includes(todayStr) || m.lastCheckIn === todayStr;
        const isYesterday = history.includes(yesterdayStr);
        const active = isMemberActive(m);

        if (isPresent) {
          presentToday++;
        }
        if (isYesterday) {
          yesterdayCount++;
        }
        if (active) {
          activeCount++;
          if (!isPresent) {
            notYetCount++;
          }
        } else {
          inactiveCount++;
        }

        // Check Expiring Soon (within next 7 days from today)
        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        const expDate = parseAnyDate(expDateStr);
        if (expDate) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          if (expZero.getTime() >= today.getTime() && expZero.getTime() <= in7Days.getTime()) {
            expiringSoon++;
          }
        }

        const days = daysLeft(expDateStr);
        if (days < -30) {
          expiredOver30++;
        }
      });

      // Render directly into HTML cards
      const elTotal = document.getElementById('stat-total-members');
      const elPresent = document.getElementById('stat-present-today') || document.getElementById('present-count');
      const elExpiring = document.getElementById('stat-expiring-soon') || document.getElementById('expiring-count');
      const elActive = document.getElementById('kpi-active-members');
      const elInactive = document.getElementById('stat-inactive-members');
      const expiredCount = (membersList || []).filter(m => (m.status || '').toLowerCase() === 'expired' || daysLeft(m.expiryDate || m.expiry) < 0).length;
      if (document.getElementById('kpi-expired-count')) {
        document.getElementById('kpi-expired-count').textContent = expiredCount;
      }
      const elExpired30 = document.getElementById('stat-expired-30') || document.getElementById('expired-30-count');
      const elExpired30Bar = document.getElementById('kpi-expired-30-bar');

      if (elTotal) elTotal.textContent = totalMembers.toLocaleString('en-IN');
      if (elPresent) elPresent.textContent = presentToday.toLocaleString('en-IN');
      if (elExpiring) elExpiring.textContent = expiringSoon.toLocaleString('en-IN');
      if (elActive) elActive.textContent = activeCount.toLocaleString('en-IN');
      if (elInactive) elInactive.textContent = inactiveCount.toLocaleString('en-IN');
      if (elExpired30) elExpired30.textContent = expiredCount.toLocaleString('en-IN');
      if (elExpired30Bar) {
        const pct30 = totalMembers > 0 ? Math.min(100, Math.round((expiredCount / totalMembers) * 100)) : 0;
        elExpired30Bar.style.width = `${pct30}%`;
      }

      // ── Update Attendance 3-Card KPI Grid ──
      const elAttPresent = document.getElementById('att-kpi-present');
      const elAttTotalActive = document.getElementById('att-kpi-total-active');
      const elAttNotYet = document.getElementById('att-kpi-not-yet');
      const elAttNotYetBadge = document.getElementById('att-not-yet-count');
      const elAttYesterday = document.getElementById('att-kpi-yesterday');
      const elAttYesterdayDiff = document.getElementById('att-kpi-yesterday-diff');

      if (elAttPresent) elAttPresent.textContent = presentToday.toLocaleString('en-IN');
      if (document.getElementById('today-attendance-count')) {
        document.getElementById('today-attendance-count').textContent = presentToday.toLocaleString('en-IN');
      }
      if (elAttTotalActive) elAttTotalActive.textContent = activeCount.toLocaleString('en-IN');
      if (elAttNotYet) elAttNotYet.textContent = notYetCount.toLocaleString('en-IN');
      if (elAttNotYetBadge) elAttNotYetBadge.textContent = notYetCount.toLocaleString('en-IN');
      if (elAttYesterday) elAttYesterday.textContent = yesterdayCount.toLocaleString('en-IN');

      if (elAttYesterdayDiff) {
        const diff = presentToday - yesterdayCount;
        if (diff > 0) {
          elAttYesterdayDiff.className = "inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0";
          elAttYesterdayDiff.innerHTML = `<svg class="w-3 h-3 text-emerald-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 10l7-7m0 0l7 7m-7-7v18"/></svg>+${diff}<span class="hidden sm:inline"> more today</span>`;
        } else if (diff < 0) {
          elAttYesterdayDiff.className = "inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0";
          elAttYesterdayDiff.innerHTML = `<svg class="w-3 h-3 text-rose-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 14l-7 7m0 0l-7-7m7 7V3"/></svg>${diff}<span class="hidden sm:inline"> less today</span>`;
        } else {
          elAttYesterdayDiff.className = "inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0";
          elAttYesterdayDiff.innerHTML = `<span class="sm:hidden">Same</span><span class="hidden sm:inline">Same as today</span>`;
        }
      }
    }

    // ── Fetch Members Collection from Firestore & Calculate Live Stats ────
    window.fetchMembersAndCalculateStats = async function () {
      const btnText = document.getElementById('stats-refresh-btn-text');
      if (btnText) btnText.textContent = "Syncing...";

      try {
        if (isFirebaseLive && db) {
          // Direct fetch from Cloud Firestore members collection
          const querySnapshot = await getDocs(collection(db, "members"));
          const fetchedMembers = [];
          querySnapshot.forEach((doc) => {
            fetchedMembers.push({ id: doc.id, ...doc.data() });
          });

          const dataToProcess = fetchedMembers.length > 0 ? fetchedMembers : initialMembersData;
          calculateAndRenderStats(dataToProcess);
          showToast("Live statistics synced from Firestore!", "success");
        } else {
          calculateAndRenderStats(allMembers.length > 0 ? allMembers : initialMembersData);
          showToast("Statistics calculated from local data store", "success");
        }
      } catch (err) {
        console.error("Error fetching members collection from Firestore:", err);
        calculateAndRenderStats(allMembers.length > 0 ? allMembers : initialMembersData);
        showToast("Firestore sync failed: " + err.message, "error");
      } finally {
        if (btnText) btnText.textContent = "Live Sync";
      }
    };

    // ── Real-Time UI Renderers ───────────────────────────
    function updateDashboardMembers(membersList) {
      const safeMembers = Array.isArray(membersList) ? membersList : [];
      membersList = safeMembers;
      allMembers = safeMembers;
      window.allMembers = safeMembers;

      // Update Top Dashboard Statistics Cards (Dark Theme)
      calculateAndRenderStats(safeMembers);

      // 1. Calculate Active Members & Inactive retention data
      const totalCapacity = 400;
      let activeCount = 0;
      let inactiveCount = 0;
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      safeMembers.forEach(m => {
        if (!m) return;
        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        let isExpired = false;
        const expDate = parseAnyDate(expDateStr);
        if (expDate) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          if (expZero.getTime() < today.getTime()) isExpired = true;
        }
        if (m.status === 'inactive' || m.status === 'expired' || isExpired) {
          inactiveCount++;
        } else {
          activeCount++;
        }
      });

      const rawOcc = totalCapacity > 0 ? Math.max(0, (activeCount / totalCapacity) * 100) : 0;
      const occupancyPct = (Number.isFinite(rawOcc) ? rawOcc : 0).toFixed(1);
      const occBarWidth = Math.min(100, Math.max(0, safeFinite(occupancyPct, 0)));
      const activeEl = document.getElementById('kpi-active-members');
      const inactEl = document.getElementById('stat-inactive-members');
      const occTextEl = document.getElementById('kpi-occupancy-text');
      const occBarEl = document.getElementById('kpi-occupancy-bar');
      if (activeEl) activeEl.textContent = activeCount.toLocaleString('en-IN');
      if (inactEl) inactEl.textContent = inactiveCount.toLocaleString('en-IN');
      if (occTextEl) occTextEl.textContent = `${occupancyPct}%`;
      if (occBarEl) occBarEl.style.width = `${occBarWidth}%`;

      // 2. Calculate Expiring Categories
      let countToday = 0;
      let countWeek = 0;
      let countMonth = 0;
      let countExpired30 = 0;

      membersList.forEach(m => {
        const days = daysLeft(m.expiryDate || m.planExpiryDate || m.expiry);
        if (days === 0) countToday++;
        if (days >= 0 && days <= 7) countWeek++;
        if (days >= 0 && days <= 30) countMonth++;
        if (days < -30) countExpired30++;
      });

      const expWeekEl = document.getElementById('kpi-expiring-week');
      if (expWeekEl) expWeekEl.textContent = countWeek;

      // Filter tab counts
      const cAll = document.getElementById('count-all');
      const cToday = document.getElementById('count-today');
      const cWeek = document.getElementById('count-week');
      const cMonth = document.getElementById('count-month');
      const cExpired30 = document.getElementById('count-expired-30');
      if (cAll) cAll.textContent = membersList.length;
      if (cToday) cToday.textContent = countToday;
      if (cWeek) cWeek.textContent = countWeek;
      if (cMonth) cMonth.textContent = countMonth;
      if (cExpired30) cExpired30.textContent = countExpired30;

      // Total Expired Members count for Red KPI Card
      const expiredCount = (membersList || []).filter(m => (m.status || '').toLowerCase() === 'expired' || daysLeft(m.expiryDate || m.planExpiryDate || m.expiry) < 0).length;
      if (document.getElementById('kpi-expired-count')) {
        document.getElementById('kpi-expired-count').textContent = expiredCount;
      }

      const elExpired30 = document.getElementById('stat-expired-30') || document.getElementById('expired-30-count');
      if (elExpired30) elExpired30.textContent = expiredCount.toLocaleString('en-IN');
      const elExpired30Bar = document.getElementById('kpi-expired-30-bar');
      if (elExpired30Bar) {
        const pct30 = membersList.length > 0 ? Math.min(100, Math.round((expiredCount / membersList.length) * 100)) : 0;
        elExpired30Bar.style.width = `${pct30}%`;
      }

      // 3. Update Membership Plans Card & Donut (Only Active / Unexpired Members)
      const activeMembers = (membersList || []).filter(m => {
        const s = (m.status || '').toLowerCase().trim();
        if (s === 'inactive' || s === 'expired') return false;

        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        if (!expDateStr) return false;

        let expDate = null;
        if (typeof expDateStr.toDate === 'function') expDate = expDateStr.toDate();
        else if (expDateStr.seconds) expDate = new Date(expDateStr.seconds * 1000);
        else expDate = new Date(expDateStr);

        if (!expDate || isNaN(expDate.getTime())) return false;
        expDate.setHours(0, 0, 0, 0);

        return expDate.getTime() >= today.getTime();
      });

      const totalActivePlans = activeMembers.length;
      const planCounts = { Monthly: 0, Quarterly: 0, Annual: 0, 'Walk-in': 0 };

      activeMembers.forEach(m => {
        const rawPlan = (m.plan || '').toString().toLowerCase().trim();
        let planCat = 'Monthly';

        if (rawPlan.includes('quarter') || rawPlan.includes('3 month') || rawPlan === '3m' || rawPlan.includes('3-month')) {
          planCat = 'Quarterly';
        } else if (rawPlan.includes('year') || rawPlan.includes('annual') || rawPlan.includes('12 month') || rawPlan === '12m' || rawPlan === '1y' || rawPlan.includes('12-month')) {
          planCat = 'Annual';
        } else if (rawPlan.includes('walk') || rawPlan.includes('daily') || rawPlan.includes('pass')) {
          planCat = 'Walk-in';
        } else if (rawPlan.includes('month') || rawPlan === 'monthly' || rawPlan === '1m' || rawPlan.includes('1 month')) {
          planCat = 'Monthly';
        } else if (planCounts[m.plan] !== undefined) {
          planCat = m.plan;
        }

        if (planCounts[planCat] !== undefined) {
          planCounts[planCat]++;
        } else {
          planCounts.Monthly++;
        }
      });

      const pMonthly = planCounts.Monthly;
      const pQuarterly = planCounts.Quarterly;
      const pAnnual = planCounts.Annual;
      const pWalkin = planCounts['Walk-in'];

      const totalForPct = totalActivePlans > 0 ? totalActivePlans : 1;
      const pctMonthly = totalActivePlans > 0 ? ((pMonthly / totalForPct) * 100).toFixed(1) : '0';
      const pctQuarterly = totalActivePlans > 0 ? ((pQuarterly / totalForPct) * 100).toFixed(1) : '0';
      const pctAnnual = totalActivePlans > 0 ? ((pAnnual / totalForPct) * 100).toFixed(1) : '0';
      const pctWalkin = totalActivePlans > 0 ? Math.max(0, 100 - safeFinite(pctMonthly, 0) - safeFinite(pctQuarterly, 0) - safeFinite(pctAnnual, 0)).toFixed(1) : '0';

      const elM = document.getElementById('plan-count-monthly');
      const elQ = document.getElementById('plan-count-quarterly');
      const elA = document.getElementById('plan-count-annual');
      const elW = document.getElementById('plan-count-walkin');
      const elT = document.getElementById('plan-total-donut');

      if (elM) elM.textContent = pMonthly;
      if (elQ) elQ.textContent = pQuarterly;
      if (elA) elA.textContent = pAnnual;
      if (elW) elW.textContent = pWalkin;
      if (elT) elT.textContent = totalActivePlans;

      const elPctM = document.getElementById('plan-pct-monthly');
      const elPctQ = document.getElementById('plan-pct-quarterly');
      const elPctA = document.getElementById('plan-pct-annual');
      const elPctW = document.getElementById('plan-pct-walkin');

      if (elPctM) elPctM.textContent = `(${Math.round(safeFinite(pctMonthly, 0))}%)`;
      if (elPctQ) elPctQ.textContent = `(${Math.round(safeFinite(pctQuarterly, 0))}%)`;
      if (elPctA) elPctA.textContent = `(${Math.round(safeFinite(pctAnnual, 0))}%)`;
      if (elPctW) elPctW.textContent = `(${Math.round(safeFinite(pctWalkin, 0))}%)`;

      const donut = document.getElementById('donut-chart-circle');
      if (donut) {
        if (totalActivePlans === 0) {
          donut.style.background = '#e2e8f0';
        } else {
          const stop1 = safeFinite(pctMonthly, 0);
          const stop2 = Math.min(100, stop1 + safeFinite(pctQuarterly, 0));
          const stop3 = Math.min(100, stop2 + safeFinite(pctAnnual, 0));
          donut.style.background = `conic-gradient(#2F6BFF 0% ${stop1}%, #818cf8 ${stop1}% ${stop2}%, #a78bfa ${stop2}% ${stop3}%, #cbd5e1 ${stop3}% 100%)`;
        }
      }

      // 4. Render Table
      renderTable(activeFilter);

      // 5. Render Members Directory Table (Members Tab)
      renderMembersDirectoryTable(membersList);

      // Keep Attendance view synced in real-time
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(membersList);
      }

      // 6. Update Payments Tab Dynamic Expected Revenue & Pot in real-time
      const localUpdatePaymentsFn = (typeof updatePaymentsViewData === 'function') ? updatePaymentsViewData : null;
      if (localUpdatePaymentsFn) {
        localUpdatePaymentsFn(allTransactions);
      }
      if (typeof window.updatePaymentsViewData === 'function' && window.updatePaymentsViewData !== localUpdatePaymentsFn) {
        window.updatePaymentsViewData(allTransactions);
      }
      if (typeof window.renderPaymentsPage === 'function') {
        window.renderPaymentsPage(false);
      }

      // 7. Update Dashboard Top KPI Card & Daily Cash Cards (filtering paymentHistory strictly by paymentDate)
      updateCollectedKpi();
      renderTodayCashBreakdown(getMergedTodayTransactions(allTransactions, membersList));

      // 8. Update Dashboard Weekly Chart
      if (typeof renderWeeklyChart === 'function') {
        renderWeeklyChart();
      }

      // 9. Keep Payment History Drawer synced in real-time if currently open
      if (window.currentPaymentHistoryMemberId && typeof window.renderPaymentHistoryDrawerContent === 'function') {
        window.renderPaymentHistoryDrawerContent(window.currentPaymentHistoryMemberId);
      }

      // 10. Keep Business Reports view synced in real-time if visible
      if (document.getElementById('reports-view') && !document.getElementById('reports-view').classList.contains('hidden') && typeof window.renderReportsView === 'function') {
        window.renderReportsView();
      }

      // 11. Refresh Smart Notification Bell badge & list
      if (typeof refreshSmartNotifications === 'function') {
        refreshSmartNotifications();
      }
    }

    function renderTable(filter) {
      activeFilter = filter;
      const tbody = document.getElementById('expiry-table-body');
      if (!tbody) return;

      let filtered = allMembers.filter(m => {
        const days = daysLeft(m.expiryDate || m.expiry);
        if (filter === 'today') return days === 0;
        if (filter === 'week') return days >= 0 && days <= 7;
        if (filter === 'month') return days >= 0 && days <= 30;
        if (filter === 'expired30' || filter === 'expired') return days < -30;
        return true; // 'all'
      });


      if (filtered.length === 0) {
        tbody.innerHTML = `
        <tr>
          <td colspan="6" class="py-8 text-center text-sm font-medium text-gray-500">
            No matching members found for this filter.
          </td>
        </tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(m => {
        const dateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        const days = daysLeft(dateStr);
        const isDue = days <= 0;
        const parsedExp = parseAnyDate(dateStr);
        const expDate = parsedExp ? parsedExp.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
        const mId = m.memberId || m.id || 'GYM-NEW';
        const dueAmount = safeFinite(resolveMemberPlanAmount(m), 0);
        const mName = String(m.name || '').trim() || 'Member';
        const safeName = mName.replace(/'/g, "\\'");
        const safeDocId = String(m.id || mId).replace(/'/g, "\\'");

        return `
        <tr class="hover:bg-slate-50/80 transition-all duration-200 member-row font-medium" data-name="${mName.toLowerCase()}" data-phone="${(m.phone || '').toLowerCase()}">
          <td class="py-3.5 pr-4">
            <div class="flex items-center gap-2.5">
              <div onclick="window.openPaymentHistoryDrawer('${safeDocId}')" title="View payment history" class="w-8 h-8 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 text-xs font-bold shrink-0 shadow-sm cursor-pointer">${mName[0].toUpperCase()}</div>
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <p onclick="window.openPaymentHistoryDrawer('${safeDocId}')" title="Click to view payment history" class="text-base font-semibold text-gray-900 member-name tracking-tight cursor-pointer hover:underline">${mName}</p>
                  ${isDue ? `
                    <button type="button" onclick="window.sendWhatsAppReminder('${safeName}', '${m.phone || ''}', '${expDate}', ${dueAmount})" class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md transition-all duration-200 cursor-pointer shadow-sm" title="Fee is due: Send WhatsApp Fee Reminder">
                      <svg class="w-3 h-3 fill-current text-amber-600" viewBox="0 0 24 24"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg>
                      <span>Send Reminder</span>
                    </button>
                  ` : ''}
                </div>
                <p class="text-sm font-normal text-gray-500 member-id mt-0.5">${mId}</p>
              </div>
            </div>
          </td>
          <td class="py-3.5 pr-4 text-sm font-medium text-gray-800 member-plan">${planBadge(m.plan)}</td>
          <td class="py-3.5 pr-4 text-sm font-medium text-gray-800 member-expiry-date font-sans">${expDate}</td>
          <td class="py-3.5 pr-4 text-sm font-medium member-days-left">
            <span class="badge px-2.5 py-1 rounded-md text-xs ${days < 0 ? 'bg-red-100 text-red-600 font-bold' : (days <= 7 ? 'bg-amber-50 text-amber-800 border border-amber-200 font-semibold' : 'bg-slate-100 text-slate-800 border border-slate-200 font-medium')}">${days < 0 ? 'Expired' : (days === 0 ? 'Today' : days + 'd left')}</span>
          </td>
          <td class="py-3.5 pr-4 text-sm font-medium text-gray-800 member-phone font-sans">${m.phone || '—'}</td>
          <td class="py-3.5">
            <div class="flex items-center gap-1.5">
              <!-- Edit Button -->
              <button type="button" onclick="window.openEditMemberModal('${m.id || mId}', '${(m.phone || '').replace(/'/g, '')}')" class="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all duration-200 cursor-pointer" title="Edit member details" aria-label="Edit member">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              </button>

              <!-- Delete Button -->
              <button type="button" onclick="window.deleteMember('${m.id || mId}', '${safeName}')" class="p-1.5 hover:bg-red-50 rounded-md transition-all duration-200 cursor-pointer" title="Delete member from Firestore" aria-label="Delete member">
                <svg class="w-4 h-4 text-red-500 hover:text-red-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>

              <!-- WhatsApp Fee Reminder Button -->
              <button type="button" onclick="window.sendWhatsAppReminder('${safeName}', '${m.phone || ''}', '${expDate}', ${dueAmount})" class="p-1.5 hover:bg-green-50 rounded-md transition-all duration-200 cursor-pointer" title="Send WhatsApp Reminder" aria-label="WhatsApp reminder">
                <svg class="w-4 h-4 fill-current text-green-500" viewBox="0 0 24 24"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg>
              </button>

              <!-- Add Fees Button -->
              <button type="button" onclick="window.openMemberRenewDrawer('${safeDocId}')" class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-lg shadow-sm shadow-blue-500/30 ring-1 ring-blue-500/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0" title="Add Fees">
                <svg class="w-3.5 h-3.5 text-white shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                <span>Add Fees</span>
              </button>
            </div>
          </td>
        </tr>`;
      }).join('');

      // ── Render Mobile Slim Action List ──────────────────
      const mobileList = document.getElementById('expiry-mobile-list');
      if (mobileList) {
        if (filtered.length === 0) {
          mobileList.innerHTML = `
            <div class="py-8 text-center text-sm font-medium text-gray-500">
              No matching members found for this filter.
            </div>`;
        } else {
          const WA_PATH = 'M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z';

          mobileList.innerHTML = filtered.map((m, idx) => {
            const dateStr = m.expiryDate || m.planExpiryDate || m.expiry;
            const days = daysLeft(dateStr);
            const parsedExp = parseAnyDate(dateStr);
            const expDate = parsedExp ? parsedExp.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
            const mId = m.memberId || m.id || 'GYM-NEW';
            const dueAmount = safeFinite(resolveMemberPlanAmount(m), 0);
            const mName = String(m.name || '').trim() || 'Member';
            const safeName = mName.replace(/'/g, "\\'");
            const safeDocId = String(m.id || mId).replace(/'/g, "\\'");
            const rowKey = 'esr-' + idx + '-' + (m.id || idx);
            const initial = mName[0].toUpperCase();

            const urgencyPill = !Number.isFinite(Number(days))
              ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700">—</span>`
              : (days < 0
                ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-600">Expired</span>`
                : (days === 0
                  ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">Today</span>`
                  : (days <= 7
                    ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">${days}d left</span>`
                    : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700">${days}d left</span>`)));

            return `
            <div class="expiry-slim-row" data-name="${(m.name || '').toLowerCase()}" data-phone="${(m.phone || '').toLowerCase()}">
              <!-- Collapsed Row -->
              <div class="flex items-center justify-between gap-2 py-3 cursor-pointer select-none" onclick="window.toggleExpirySlimRow('${rowKey}')">
                <!-- Left: avatar + name + chevron -->
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                  <div class="w-8 h-8 rounded-full bg-blue-50 border border-blue-200 text-blue-600 font-bold text-xs flex items-center justify-center shrink-0">${initial}</div>
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="text-sm font-semibold text-slate-900 truncate">${m.name || 'Member'}</span>
                    <svg class="slim-chevron w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 9l-7 7-7-7"/>
                    </svg>
                  </div>
                </div>
                <!-- Right: urgency pill + WA + Renew -->
                <div class="flex items-center gap-1.5 shrink-0">
                  ${urgencyPill}
                  <button type="button"
                    onclick="event.stopPropagation(); window.sendWhatsAppReminder('${safeName}', '${m.phone || ''}', '${expDate}', ${dueAmount})"
                    class="w-8 h-8 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-600 flex items-center justify-center transition-all shrink-0 cursor-pointer"
                    title="Send WhatsApp reminder">
                    <svg class="w-4 h-4 fill-current text-emerald-600" viewBox="0 0 24 24"><path d="${WA_PATH}"/></svg>
                  </button>
                  <button type="button"
                    onclick="event.stopPropagation(); window.openMemberRenewDrawer('${safeDocId}')"
                    class="px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 rounded-lg shadow-xs active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                    title="Add Fees">
                    Add Fees
                  </button>
                </div>
              </div>

              <!-- Expandable Detail Panel -->
              <div id="${rowKey}" class="slim-detail-panel hidden mb-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                <!-- Panel top-right: Edit & Delete -->
                <div class="flex items-center justify-end gap-1.5 mb-2">
                  <button type="button"
                    onclick="window.openEditMemberModal('${m.id || mId}', '${(m.phone || '').replace(/'/g, '')}')"
                    class="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all cursor-pointer" title="Edit member">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                  </button>
                  <button type="button"
                    onclick="window.deleteMember('${m.id || mId}', '${safeName}')"
                    class="p-1.5 hover:bg-red-50 rounded-md transition-all cursor-pointer" title="Delete member">
                    <svg class="w-4 h-4 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                  </button>
                </div>
                <!-- Detail rows -->
                <div class="space-y-1.5 text-xs">
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 font-medium">Plan</span>
                    <span class="font-semibold text-slate-800">${m.plan || 'Standard'}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 font-medium">Expiry</span>
                    <span class="font-semibold text-slate-800">${expDate}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 font-medium">Phone</span>
                    <span class="font-mono font-semibold text-slate-800">${m.phone || '—'}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500 font-medium">ID</span>
                    <span class="font-mono text-slate-500">${mId}</span>
                  </div>
                </div>
                <button type="button"
                  onclick="window.openPaymentHistoryDrawer('${safeDocId}')"
                  class="mt-3 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer">
                  View Payment History →
                </button>
              </div>
            </div>`;
          }).join('');
        }
      }

      // Re-apply real-time search filter if search input has an active query
      const searchInput = document.getElementById('member-search-input');
      const currentQuery = searchInput ? searchInput.value : searchQuery;
      if (currentQuery && currentQuery.trim()) {
        filterTableRows(currentQuery);
      }
    }

    function updateCollectedKpi() {
      const planPrices = { '1 Month': 1500, 'Monthly': 1500, '2 Months': 2500, '3 Months': 4000, 'Quarterly': 4000, '6 Months': 7500, '1 Year': 12000, 'Yearly': 12000, 'Annual': 12000, 'Walk-in': 300 };
      const membersList = Array.isArray(allMembers) ? allMembers : (Array.isArray(window.allMembers) ? window.allMembers : []);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      let expected = 0;
      let collected = 0;

      membersList.forEach(m => {
        if (!m) return;
        const hasPaid = typeof m.paidAmount === 'number' && Number.isFinite(m.paidAmount);
        const hasPending = typeof m.pendingAmount === 'number' && Number.isFinite(m.pendingAmount);
        if (hasPaid || hasPending) {
          const pv = Math.max(0, safeFinite(m.planAmount, 0) || (safeFinite(m.paidAmount, 0) + safeFinite(m.pendingAmount, 0)) || safeFinite(m.amount, 0) || planPrices[m.plan] || 1500);
          const pd = hasPaid ? Math.max(0, safeFinite(m.paidAmount, 0)) : Math.max(0, pv - Math.max(0, safeFinite(m.pendingAmount, 0)));
          expected += pv;
          collected += pd;
          return;
        }

        const fee = Math.max(0, safeFinite(m.amount, 0) || safeFinite(m.dueAmount, 0) || planPrices[m.plan] || 1500);
        expected += fee;

        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        let isExpired = false;
        const expDate = parseAnyDate(expDateStr);
        if (expDate) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          if (expZero.getTime() < today.getTime()) isExpired = true;
        }
        const s = (m.status || '').toLowerCase();
        if (s === 'active' || (!isExpired && s !== 'inactive' && s !== 'expired')) {
          collected += fee;
        }
      });

      expected = Math.max(0, safeFinite(expected, 0));
      collected = Math.max(0, safeFinite(collected, 0));
      window.currentPotCollected = collected;

      const kpiCollectedEl = document.getElementById('kpi-today-cash');
      if (kpiCollectedEl) {
        kpiCollectedEl.textContent = formatRupee(collected);
      }

      const pct = expected > 0 ? Math.min(100, Math.max(0, Math.round((collected / expected) * 100))) : 0;
      const barEl = document.getElementById('kpi-cash-progress-bar');
      if (barEl) {
        barEl.style.width = `${pct}%`;
      }

      const deltaEl = document.getElementById('kpi-cash-delta');
      if (deltaEl) {
        deltaEl.textContent = `● Active members collection`;
      }
    }
    window.updateCollectedKpi = updateCollectedKpi;

    function renderTodayCashBreakdown(todayTxList) {
      const safeTodayList = Array.isArray(todayTxList) ? todayTxList : [];
      const totalCashToday = safeFinite((typeof total === 'function') ? total(safeTodayList) : safeTodayList.reduce((s, t) => s + Math.max(0, safeFinite(t?.amount, 0)), 0), 0);
      if (document.getElementById('detailed-total-cash')) {
        document.getElementById('detailed-total-cash').textContent = formatRupee(totalCashToday);
      }

      // Calculate Yesterday's Total Collection & Dynamic Delta
      const yDate = new Date();
      yDate.setDate(yDate.getDate() - 1);
      const yesterdayStr = (typeof iso === 'function') ? iso(yDate) : yDate.toISOString().split('T')[0];

      const allTx = (typeof allTransactions !== 'undefined' && Array.isArray(allTransactions))
        ? allTransactions
        : (Array.isArray(window.allTransactions) ? window.allTransactions : []);

      let yesterdayTotal = 0;
      allTx.forEach(t => {
        const dt = (typeof getEntryPaymentDate === 'function')
          ? getEntryPaymentDate(t)
          : (typeof window.getEntryPaymentDate === 'function' ? window.getEntryPaymentDate(t) : null);
        if (dt && ((typeof iso === 'function' ? iso(dt) : dt.toISOString().split('T')[0]) === yesterdayStr)) {
          yesterdayTotal += Math.max(0, safeFinite(t?.amount, 0));
        }
      });

      const deltaEl = document.getElementById('detailed-cash-delta');
      if (deltaEl) {
        const diff = totalCashToday - yesterdayTotal;
        if (totalCashToday === 0 && yesterdayTotal === 0) {
          deltaEl.textContent = 'No payments yet today';
        } else if (diff > 0) {
          deltaEl.textContent = '+' + formatRupee(diff) + ' vs yesterday';
        } else if (diff < 0) {
          deltaEl.textContent = '-' + formatRupee(Math.abs(diff)) + ' vs yesterday';
        } else {
          deltaEl.textContent = 'Same as yesterday';
        }
      }

      let breakdown = { newMemberships: 0, renewals: 0, walkIns: 0, pt: 0 };
      let modes = {
        Cash: safeFinite((typeof by === 'function') ? by('Cash', safeTodayList) : 0, 0),
        UPI: safeFinite((typeof by === 'function') ? by('UPI', safeTodayList) : 0, 0),
        Card: safeFinite((typeof by === 'function') ? by('Card', safeTodayList) : 0, 0)
      };

      safeTodayList.forEach(t => {
        const amt = Math.max(0, safeFinite(t?.amount, 0));
        const typeStr = (t.type || '').trim();
        const typeLower = typeStr.toLowerCase();

        // STRICT BREAKDOWN CATEGORIZATION: New Memberships ONLY sums 'New Membership', Renewals ONLY sums 'Renewal'
        if (typeStr === 'New Membership' || (typeLower.includes('new') && !typeLower.includes('renewal'))) {
          breakdown.newMemberships += amt;
        } else if (typeStr === 'Renewal' || typeLower.includes('renewal')) {
          breakdown.renewals += amt;
        } else if (typeLower.includes('walk')) {
          breakdown.walkIns += amt;
        } else {
          breakdown.pt += amt;
        }
      });

      const bNew = document.getElementById('breakdown-new-memberships');
      const bRen = document.getElementById('breakdown-renewals');
      const bWalk = document.getElementById('breakdown-walkins');
      const bPt = document.getElementById('breakdown-pt');
      if (bNew) bNew.textContent = `₹${breakdown.newMemberships.toLocaleString('en-IN')}`;
      if (bRen) bRen.textContent = `₹${breakdown.renewals.toLocaleString('en-IN')}`;
      if (bWalk) bWalk.textContent = `₹${breakdown.walkIns.toLocaleString('en-IN')}`;
      if (bPt) bPt.textContent = `₹${breakdown.pt.toLocaleString('en-IN')}`;

      // Zero-Safe Payment Mode Split Calculation
      const totalModesSum = modes.Cash + modes.UPI + modes.Card;
      let cashPct = 0, upiPct = 0, cardPct = 0;
      if (totalModesSum > 0) {
        cashPct = Math.round((modes.Cash / totalModesSum) * 100);
        upiPct = Math.round((modes.UPI / totalModesSum) * 100);
        cardPct = Math.round((modes.Card / totalModesSum) * 100);
      }

      const bCash = document.getElementById('split-bar-cash');
      const bUpi = document.getElementById('split-bar-upi');
      const bCard = document.getElementById('split-bar-card');
      if (bCash) {
        bCash.style.width = `${cashPct}%`;
        bCash.title = `Cash ${cashPct}%`;
      }
      if (bUpi) {
        bUpi.style.width = `${upiPct}%`;
        bUpi.title = `UPI ${upiPct}%`;
      }
      if (bCard) {
        bCard.style.width = `${cardPct}%`;
        bCard.title = `Card ${cardPct}%`;
      }

      const lCash = document.getElementById('split-label-cash');
      const lUpi = document.getElementById('split-label-upi');
      const lCard = document.getElementById('split-label-card');
      if (lCash) lCash.textContent = `Cash ${cashPct}%`;
      if (lUpi) lUpi.textContent = `UPI ${upiPct}%`;
      if (lCard) lCard.textContent = `Card ${cardPct}%`;

      const txBadge = document.getElementById('tx-count-badge');
      if (txBadge) txBadge.textContent = `${safeTodayList.length} ${safeTodayList.length === 1 ? 'transaction' : 'transactions'} today`;
    }

    function formatTxTypeLabel(rawType, fallback = 'Payment') {
      const s = String(rawType || '').trim();
      if (!s) return fallback;
      return s.toLowerCase() === 'renewal' ? 'Old Member Fees' : s;
    }
    window.formatTxTypeLabel = formatTxTypeLabel;

    function updateDashboardTransactions(txList) {
      const targetList = Array.isArray(txList) ? txList : (Array.isArray(allTransactions) ? allTransactions : []);
      allTransactions = targetList;
      window.allTransactions = targetList;

      // 1. COLLECTED AMOUNT (Active members collected from Money Pot)
      updateCollectedKpi();

      // 2. TODAY'S TOTAL (Filter strictly by paymentDate timestamp, ignoring validFrom)
      const todayTxList = getMergedTodayTransactions(targetList, allMembers);
      renderTodayCashBreakdown(todayTxList);

      // Real-Time Money Pot Target & Payments View Sync
      if (typeof updatePaymentsViewData === 'function') {
        updatePaymentsViewData(targetList);
      }
      if (typeof window.renderPaymentsPage === 'function') {
        window.renderPaymentsPage(false);
      }

      // 2. Render Recent Transactions List (Sorted newest first with Date & Time)
      const txListContainer = document.getElementById('transactions-list');
      if (txListContainer) {
        if (targetList.length === 0) {
          txListContainer.innerHTML = `<p class="text-xs text-neutral-500 py-4 text-center font-mono">No transactions recorded yet.</p>`;
        } else {
          const sortedTx = sortTxNewestFirst(targetList);
          txListContainer.innerHTML = sortedTx.slice(0, 12).map(t => {
            const txName = String(t?.name || '').trim() || 'Member';
            const formattedDateTime = formatTxDateTime(t?.date || t?.d, t?.time);
            const displayType = formatTxTypeLabel(t?.type, 'Payment');
            return `
          <div class="flex items-center justify-between gap-2.5 sm:gap-3 py-2.5 sm:py-3 px-2.5 sm:px-3 rounded-lg hover:bg-neutral-800/40 transition-colors">
            <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <div class="w-9 h-9 sm:w-10 sm:h-10 bg-neutral-800 border border-neutral-700 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0">${txName[0].toUpperCase()}</div>
              <div class="min-w-0 flex-1">
                <p class="font-semibold text-sm text-slate-900 truncate">${txName}</p>
                <div class="text-[11px] sm:text-xs text-slate-500 leading-snug mt-0.5">
                  <span class="block sm:inline">${displayType}</span>
                  <span class="hidden sm:inline mx-1">·</span>
                  <span class="block sm:inline text-slate-400 sm:text-slate-500">${formattedDateTime}</span>
                </div>
              </div>
            </div>
            <div class="flex flex-col-reverse sm:flex-row items-end sm:items-center gap-1 sm:gap-3 shrink-0">
              ${modeIcon(t?.mode)}
              <span class="text-sm font-bold text-emerald-600 font-mono whitespace-nowrap">${formatRupee(t?.amount)}</span>
            </div>
          </div>
        `;
          }).join('');
        }
      }

      if (typeof renderWeeklyChart === 'function') {
        renderWeeklyChart();
      }

      if (document.getElementById('reports-view') && !document.getElementById('reports-view').classList.contains('hidden') && typeof window.renderReportsView === 'function') {
        window.renderReportsView();
      }

      if (typeof refreshSmartNotifications === 'function') {
        refreshSmartNotifications();
      }
    }

    // ── Interactive Dashboard Weekly Chart Logic ────────────
    let currentWeeklyMode = 'revenue';
    window.currentWeeklyMode = currentWeeklyMode;

    function renderWeeklyChart() {
      const container = document.getElementById('weekly-bar-chart-container');
      if (!container) return;

      const subtitleEl = document.getElementById('weekly-chart-subtitle');
      const minEl = document.getElementById('weekly-chart-min');
      const maxEl = document.getElementById('weekly-chart-max');
      const indicatorEl = document.getElementById('weekly-chart-indicator');

      const config = {
        'revenue': {
          activeColor: '#12B76A',
          lightColor: '#D1FADF',
          shadowColor: 'rgba(18, 183, 106, 0.25)',
          prefix: '₹',
          label: 'Total revenue: '
        },
        'check-ins': {
          activeColor: '#FF6A1F',
          lightColor: '#FFEDD5',
          shadowColor: 'rgba(255, 106, 31, 0.25)',
          prefix: '',
          label: 'Total check-ins: '
        },
        'new joins': {
          activeColor: '#2F6BFF',
          lightColor: '#DBEAFE',
          shadowColor: 'rgba(47, 107, 255, 0.25)',
          prefix: '',
          label: 'New joins: '
        }
      };

      const currentCfg = config[currentWeeklyMode] || config['revenue'];
      const activeColor = currentCfg.activeColor;
      const lightColor = currentCfg.lightColor;
      const prefix = currentCfg.prefix;

      if (indicatorEl) {
        indicatorEl.style.backgroundColor = activeColor;
      }

      const days = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const dateStr = `${yyyy}-${mm}-${dd}`;
        const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        days.push({
          date: d,
          dateStr: dateStr,
          dayName: dayName,
          isToday: (i === 0)
        });
      }

      const txList = (typeof allTransactions !== 'undefined' && Array.isArray(allTransactions))
        ? allTransactions
        : (Array.isArray(window.allTransactions) ? window.allTransactions : []);
      const membersList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers))
        ? allMembers
        : (Array.isArray(window.allMembers) ? window.allMembers : []);

      const getDocDate = (item) => {
        if (!item) return '';
        const val = (item.paymentDate !== undefined && item.paymentDate !== null)
          ? item.paymentDate
          : (item.d || item.date || item.joinDate || item.createdAt);
        if (!val) return '';
        if (typeof val === 'string') return val.slice(0, 10);
        if (val instanceof Date) {
          return iso(val);
        }
        if (typeof val.toDate === 'function') {
          return iso(val.toDate());
        }
        if (val.seconds) {
          return iso(new Date(val.seconds * 1000));
        }
        return '';
      };

      let totalPeriodSum = 0;
      const dayData = days.map(day => {
        let val = 0;

        if (currentWeeklyMode === 'revenue') {
          txList.forEach(t => {
            if (getDocDate(t) === day.dateStr) {
              val += Math.max(0, safeFinite(t?.amount, 0));
            }
          });
        } else if (currentWeeklyMode === 'check-ins') {
          const attData = (typeof attendanceData !== 'undefined' && Array.isArray(attendanceData))
            ? attendanceData
            : (Array.isArray(window.attendanceData) ? window.attendanceData : null);

          if (attData && attData.length > 0) {
            val = attData.filter(a => {
              const aDate = getDocDate(a);
              return aDate === day.dateStr;
            }).length;
          } else {
            membersList.forEach(m => {
              const hist = Array.isArray(m?.attendanceHistory) ? m.attendanceHistory : [];
              if (hist.includes(day.dateStr) || m?.lastCheckIn === day.dateStr) {
                val++;
              }
            });
          }
        } else if (currentWeeklyMode === 'new joins') {
          const txJoins = txList.filter(t => {
            const tDate = getDocDate(t);
            const typeLower = (t?.type || '').toLowerCase();
            return tDate === day.dateStr && (typeLower.includes('new') || typeLower.includes('membership'));
          }).length;

          const memberJoins = membersList.filter(m => {
            return getDocDate(m) === day.dateStr;
          }).length;

          val = Math.max(txJoins, memberJoins);
        }

        val = Math.max(0, safeFinite(val, 0));
        totalPeriodSum += val;
        return { ...day, val };
      });

      totalPeriodSum = Math.max(0, safeFinite(totalPeriodSum, 0));
      if (subtitleEl) {
        const formattedSum = prefix + totalPeriodSum.toLocaleString('en-IN');
        subtitleEl.innerHTML = `${currentCfg.label}<span class="font-bold text-slate-800" id="weekly-chart-total">${formattedSum}</span>`;
      }

      const maxVal = Math.max(...dayData.map(d => safeFinite(d.val, 0)), 0);

      if (minEl) {
        minEl.textContent = prefix + '0';
      }
      if (maxEl) {
        maxEl.textContent = `Max: ${prefix}${maxVal.toLocaleString('en-IN')}`;
      }

      const barsHtml = dayData.map(d => {
        let heightPct = 6;
        if (maxVal > 0 && d.val > 0) {
          heightPct = Math.max(10, Math.min(82, Math.round((d.val / maxVal) * 82)));
        }

        const valDisplay = prefix + safeFinite(d.val, 0).toLocaleString('en-IN');
        const badgeText = `${d.dayName} · ${valDisplay}`;

        if (d.isToday) {
          return `
            <div class="flex-1 flex flex-col items-center h-full justify-end group relative cursor-pointer" title="${badgeText}">
              <span class="absolute -top-7 bg-slate-900 text-white text-[10px] font-bold py-1 px-2.5 rounded-lg shadow-md whitespace-nowrap z-10 font-sans pointer-events-none">${badgeText}</span>
              <div class="w-full max-w-[34px] rounded-xl transition-all duration-200"
                   style="height: ${heightPct}%; background-color: ${activeColor}; box-shadow: 0 4px 12px ${currentCfg.shadowColor};"></div>
              <span class="text-[11px] font-bold absolute -bottom-5 font-sans" style="color: ${activeColor};">${d.dayName}</span>
            </div>
          `;
        } else {
          return `
            <div class="flex-1 flex flex-col items-center h-full justify-end group relative cursor-pointer" title="${badgeText}">
              <span class="absolute -top-7 bg-slate-900 text-white text-[10px] font-bold py-1 px-2.5 rounded-lg shadow-md whitespace-nowrap z-10 font-sans pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150">${badgeText}</span>
              <div class="w-full max-w-[34px] rounded-xl transition-all duration-200 group-hover:brightness-95"
                   style="height: ${heightPct}%; background-color: ${lightColor};"></div>
              <span class="text-[11px] font-medium text-slate-500 absolute -bottom-5 font-sans">${d.dayName}</span>
            </div>
          `;
        }
      }).join('');

      container.innerHTML = `
        <div class="absolute inset-x-0 top-8 border-b border-slate-100 border-dashed pointer-events-none"></div>
        <div class="absolute inset-x-0 top-1/2 border-b border-slate-100 border-dashed pointer-events-none"></div>
        ${barsHtml}
      `;
    }

    function setupWeeklyChartListeners() {
      const toggleButtons = document.querySelectorAll('#weekly-chart-toggles button, #weekly-chart-toggles span, .weekly-mode-btn');
      toggleButtons.forEach(btn => {
        btn.addEventListener('click', function () {
          const modeAttr = this.getAttribute('data-weekly-mode') || this.getAttribute('data-mode') || this.textContent;
          const clean = (modeAttr || '').trim().toLowerCase();

          if (clean.includes('rev')) {
            currentWeeklyMode = 'revenue';
          } else if (clean.includes('check')) {
            currentWeeklyMode = 'check-ins';
          } else if (clean.includes('join')) {
            currentWeeklyMode = 'new joins';
          }

          toggleButtons.forEach(b => {
            const bText = (b.getAttribute('data-weekly-mode') || b.getAttribute('data-mode') || b.textContent || '').trim().toLowerCase();
            const isActive = (currentWeeklyMode === 'revenue' && bText.includes('rev')) ||
              (currentWeeklyMode === 'check-ins' && bText.includes('check')) ||
              (currentWeeklyMode === 'new joins' && bText.includes('join'));
            if (isActive) {
              b.className = 'weekly-mode-btn bg-white px-2.5 py-1 rounded-lg shadow-xs text-slate-900 transition-all cursor-pointer font-semibold';
            } else {
              b.className = 'weekly-mode-btn px-2.5 py-1 rounded-lg text-slate-500 hover:text-slate-900 cursor-pointer transition-all';
            }
          });

          renderWeeklyChart();
        });
      });
    }

    window.renderWeeklyChart = renderWeeklyChart;
    window.setupWeeklyChartListeners = setupWeeklyChartListeners;

    function renderActivities() {
      const feed = document.getElementById('activity-feed');
      if (!feed) return;
      if (!Array.isArray(activities) || activities.length === 0) {
        feed.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">No recent activity yet.</p>`;
        return;
      }
      feed.innerHTML = activities.slice(0, 6).map(a => `
      <div class="flex items-start gap-3 p-3 rounded-lg hover:bg-neutral-800/40 transition-colors">
        <div class="w-9 h-9 rounded-lg bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center text-base shrink-0">${a.icon || '📌'}</div>
        <div class="flex-1 min-w-0">
          <p class="text-sm text-neutral-300">${String(a.msg || '').replace(/text-gray-900/g, 'text-white')}</p>
          <p class="text-xs text-neutral-500 mt-0.5 font-mono">${a.time || ''}</p>
        </div>
      </div>`).join('');
    }

    // ── Attendance Format Helpers ────────────────────────
    function formatLastVisit(m) {
      const today = new Date();
      const todayYear = today.getFullYear();
      const todayMonth = String(today.getMonth() + 1).padStart(2, '0');
      const todayDay = String(today.getDate()).padStart(2, '0');
      const todayStr = `${todayYear}-${todayMonth}-${todayDay}`;
      const isoToday = today.toISOString().split('T')[0];

      const history = Array.isArray(m?.attendanceHistory) ? [...m.attendanceHistory] : [];
      if (m?.lastCheckIn && !history.includes(m.lastCheckIn)) {
        history.push(m.lastCheckIn);
      }

      // Filter out today and future dates (supports both "YYYY-MM-DD" and "YYYY-MM-DD|session|time")
      const pastDates = history
        .map(d => (typeof d === 'string' ? d.split('|')[0].trim() : ''))
        .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < todayStr && d !== isoToday)
        .sort()
        .reverse();
      if (pastDates.length === 0) {
        return '<span class="text-xs text-slate-400 font-medium">No visits yet</span>';
      }

      const lastDateStr = pastDates[0];
      const [py, pm, pd] = lastDateStr.split('-').map(Number);
      const pastMidnight = new Date(py, pm - 1, pd);
      if (isNaN(pastMidnight.getTime())) {
        return '<span class="text-xs text-slate-400 font-medium">No visits yet</span>';
      }
      const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      const diffDays = Math.round((todayMidnight - pastMidnight) / 86400000);
      if (!Number.isFinite(diffDays)) {
        return '<span class="text-xs text-slate-400 font-medium">No visits yet</span>';
      }

      if (diffDays === 1) {
        return '<span class="inline-flex items-center gap-1 text-xs font-bold text-slate-700 bg-slate-100/90 border border-slate-200/80 px-2.5 py-1 rounded-full shadow-2xs">Yesterday</span>';
      } else if (diffDays > 1) {
        return `<span class="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 bg-slate-100/80 border border-slate-200/80 px-2.5 py-1 rounded-full shadow-2xs">${diffDays} days ago</span>`;
      } else {
        return '<span class="text-xs text-slate-400 font-medium">No visits yet</span>';
      }
    }
    window.formatLastVisit = formatLastVisit;

    function formatDaysLeftPill(dateStr) {
      if (!dateStr) return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">No Expiry</span>';
      const days = daysLeft(dateStr);
      if (!Number.isFinite(Number(days))) {
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">No Expiry</span>';
      }
      if (days < 0) {
        return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Expired (${Math.abs(days)}d ago)</span>`;
      }
      if (days === 0) {
        return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>Expires Today</span>`;
      }
      if (days <= 7) {
        return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>${days}d left</span>`;
      }
      return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${days}d left</span>`;
    }
    window.formatDaysLeftPill = formatDaysLeftPill;

    function getSearchRank(member, query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return 0;

      const name = String(member?.name || '').trim().toLowerCase();
      const rawPhone = String(member?.phone || member?.phoneNumber || member?.mobile || member?.contact || '').trim().toLowerCase();
      const memberId = String(member?.memberId || member?.id || '').trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      const phoneDigits = rawPhone.replace(/\D/g, '');

      // Rank 0 (Highest): Full name starts with query
      if (name.startsWith(q)) return 0;

      // Rank 1: Any subsequent word / surname in the name starts with query
      if (name) {
        const words = name.split(/\s+/).filter(Boolean);
        for (let i = 1; i < words.length; i++) {
          if (words[i].startsWith(q)) return 1;
        }
      }

      // Rank 2: Phone number or Member ID starts with query
      if (
        (rawPhone && rawPhone.startsWith(q)) ||
        (qDigits.length > 0 && phoneDigits.startsWith(qDigits)) ||
        (memberId && memberId.startsWith(q))
      ) {
        return 2;
      }

      // Rank 3: Substring match anywhere in name, phone, or Member ID
      if (
        name.includes(q) ||
        rawPhone.includes(q) ||
        (qDigits.length > 0 && phoneDigits.includes(qDigits)) ||
        (qDigits.startsWith('91') && qDigits.length > 2 && phoneDigits.includes(qDigits.slice(2))) ||
        memberId.includes(q)
      ) {
        return 3;
      }

      return 4;
    }
    window.getSearchRank = getSearchRank;

    function sortMembersBySearchRank(list, query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return list;
      return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
        const rankDiff = getSearchRank(a, q) - getSearchRank(b, q);
        if (rankDiff !== 0) return rankDiff;
        const aName = String(a?.name || '').trim().toLowerCase();
        const bName = String(b?.name || '').trim().toLowerCase();
        return aName.localeCompare(bName);
      });
    }
    window.sortMembersBySearchRank = sortMembersBySearchRank;

    function matchesAttendanceSearch(m, query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return true;
      const name = String(m?.name || '').toLowerCase();
      if (name.includes(q)) return true;

      const rawPhone = String(m?.phone || m?.phoneNumber || m?.mobile || m?.contact || '').toLowerCase();
      if (rawPhone.includes(q)) return true;

      const memberId = String(m?.memberId || m?.id || '').toLowerCase();
      if (memberId.includes(q)) return true;

      const qDigits = q.replace(/\D/g, '');
      if (qDigits) {
        const phoneDigits = rawPhone.replace(/\D/g, '');
        if (phoneDigits.includes(qDigits)) return true;
        if (qDigits.startsWith('91') && qDigits.length > 2 && phoneDigits.includes(qDigits.slice(2))) return true;
      }
      return false;
    }

    // ── Batch Timings & Session Helpers ───────────────────
    function normalizeBatchTime(val, fallback) {
      const s = String(val || '').trim();
      return /^\d{2}:\d{2}$/.test(s) ? s : fallback;
    }

    function getBatchTimings() {
      const raw = (gymProfile && gymProfile.batchTimings && typeof gymProfile.batchTimings === 'object')
        ? gymProfile.batchTimings
        : {};
      return {
        morningStart: normalizeBatchTime(raw.morningStart, DEFAULT_BATCH_TIMINGS.morningStart),
        morningEnd: normalizeBatchTime(raw.morningEnd, DEFAULT_BATCH_TIMINGS.morningEnd),
        eveningStart: normalizeBatchTime(raw.eveningStart, DEFAULT_BATCH_TIMINGS.eveningStart),
        eveningEnd: normalizeBatchTime(raw.eveningEnd, DEFAULT_BATCH_TIMINGS.eveningEnd)
      };
    }
    window.getBatchTimings = getBatchTimings;

    function timeStrToMinutes(timeStr) {
      if (!timeStr) return null;
      const s = String(timeStr).trim();
      // 24-hour HH:MM
      const m24 = s.match(/^(\d{1,2}):(\d{2})$/);
      if (m24) {
        const h = parseInt(m24[1], 10);
        const m = parseInt(m24[2], 10);
        if (h >= 0 && h < 24 && m >= 0 && m < 60) return h * 60 + m;
      }
      // 12-hour HH:MM AM/PM
      const m12 = s.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
      if (m12) {
        let h = parseInt(m12[1], 10);
        const m = parseInt(m12[2], 10);
        const meridiem = m12[3].toLowerCase();
        if (meridiem === 'pm' && h < 12) h += 12;
        if (meridiem === 'am' && h === 12) h = 0;
        if (h >= 0 && h < 24 && m >= 0 && m < 60) return h * 60 + m;
      }
      return null;
    }

    function detectBatchSession(timeOrDate, timingsOverride) {
      const timings = timingsOverride || getBatchTimings();
      const cutoffMins = timeStrToMinutes(timings.eveningStart) ?? (14 * 60);
      let mins = null;
      if (timeOrDate instanceof Date && !Number.isNaN(timeOrDate.getTime())) {
        mins = timeOrDate.getHours() * 60 + timeOrDate.getMinutes();
      } else if (typeof timeOrDate === 'object' && timeOrDate !== null) {
        if (typeof timeOrDate.toDate === 'function') {
          const d = timeOrDate.toDate();
          if (d && !Number.isNaN(d.getTime())) mins = d.getHours() * 60 + d.getMinutes();
        } else if (timeOrDate.seconds) {
          const d = new Date(timeOrDate.seconds * 1000);
          if (!Number.isNaN(d.getTime())) mins = d.getHours() * 60 + d.getMinutes();
        }
      } else if (typeof timeOrDate === 'string') {
        mins = timeStrToMinutes(timeOrDate);
      }
      if (mins === null) {
        const now = new Date();
        mins = now.getHours() * 60 + now.getMinutes();
      }
      return mins < cutoffMins ? 'morning' : 'evening';
    }
    window.detectBatchSession = detectBatchSession;

    function formatMemberInTime(m) {
      if (m && m.lastCheckInTimestamp) {
        try {
          if (typeof m.lastCheckInTimestamp.toDate === 'function') {
            return m.lastCheckInTimestamp.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } else if (m.lastCheckInTimestamp.seconds) {
            return new Date(m.lastCheckInTimestamp.seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } else if (m.lastCheckInTimestamp instanceof Date) {
            return m.lastCheckInTimestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          }
        } catch (e) {
          return m.lastCheckInTime || '—';
        }
      }
      return (m && m.lastCheckInTime) ? m.lastCheckInTime : '—';
    }

    function getMemberSessionsForDate(m, dateStr, timingsOverride) {
      const timings = timingsOverride || getBatchTimings();
      const hist = Array.isArray(m?.attendanceHistory) ? m.attendanceHistory : [];
      const sessionsByKey = new Map();

      // 1. Parse session-tagged tokens: "YYYY-MM-DD|morning|09:23 AM"
      for (const entry of hist) {
        if (typeof entry !== 'string') continue;
        if (!entry.startsWith(dateStr + '|')) continue;
        const parts = entry.split('|');
        const rawSession = String(parts[1] || '').toLowerCase();
        const session = rawSession === 'evening' ? 'evening' : 'morning';
        const time = String(parts.slice(2).join('|') || '').trim() || '—';
        if (!sessionsByKey.has(session)) {
          sessionsByKey.set(session, {
            session,
            time,
            isLegacy: false,
            timeUnknown: time === '—' || time === 'Recorded'
          });
        }
      }

      // 2. Backward compatibility: legacy record with only date string / lastCheckIn
      if (sessionsByKey.size === 0 && (hist.includes(dateStr) || m?.lastCheckIn === dateStr)) {
        if (m?.lastCheckIn === dateStr) {
          const legacyTime = formatMemberInTime(m);
          const inferredSession = m?.session === 'evening' || m?.session === 'morning'
            ? m.session
            : detectBatchSession(m?.lastCheckInTimestamp || m?.lastCheckInTime || legacyTime, timings);
          sessionsByKey.set(inferredSession, { session: inferredSession, time: legacyTime, isLegacy: true, timeUnknown: legacyTime === '—' });
        } else {
          // Older plain-date entry where lastCheckIn has moved to a newer date: don't reuse another day's time
          sessionsByKey.set('morning', { session: 'morning', time: '—', isLegacy: true, timeUnknown: true });
        }
      }

      const ordered = [];
      if (sessionsByKey.has('morning')) ordered.push(sessionsByKey.get('morning'));
      if (sessionsByKey.has('evening')) ordered.push(sessionsByKey.get('evening'));
      return ordered;
    }
    window.getMemberSessionsForDate = getMemberSessionsForDate;

    function getAttendanceTodayIso() {
      return new Date().toISOString().split('T')[0];
    }

    function shiftIsoDays(isoStr, deltaDays) {
      if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return getAttendanceTodayIso();
      const [y, m, d] = isoStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
      return dt.toISOString().split('T')[0];
    }

    function formatAttendanceDateLabel(isoStr) {
      if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
      const [y, m, d] = isoStr.split('-').map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0);
      return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function formatAttendanceShortDateLabel(isoStr) {
      if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
      const [y, m, d] = isoStr.split('-').map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0);
      return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    }

    function getMemberAttendanceDatesSet(m) {
      const set = new Set();
      const hist = Array.isArray(m?.attendanceHistory) ? m.attendanceHistory : [];
      for (const entry of hist) {
        if (typeof entry !== 'string') continue;
        const datePart = entry.split('|')[0].trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) set.add(datePart);
      }
      const lastCi = String(m?.lastCheckIn || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(lastCi)) set.add(lastCi);
      return set;
    }

    function buildAttendanceHistoryIconBtnHtml(safeDocId, safeName) {
      const escapedName = String(safeName || 'member').replace(/"/g, '&quot;');
      return `<button type="button" onclick="window.openAttendanceHistoryDrawer('${safeDocId}')" class="att-history-icon-btn" title="Attendance calendar for ${escapedName}" aria-label="View attendance history for ${escapedName}"><svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg></button>`;
    }

    function buildSessionPillHtml(entry, compact) {
      const isEvening = entry.session === 'evening';
      const icon = isEvening ? '🌙' : '☀️';
      const displayTime = entry.timeUnknown ? 'Recorded' : entry.time;
      const sizeCls = compact
        ? 'px-2 py-0.5 text-[11px]'
        : 'px-2.5 py-1 text-xs';
      const colorCls = isEvening
        ? 'att-session-pill-evening bg-sky-100 text-sky-700 border-sky-300'
        : 'att-session-pill-morning bg-amber-50 text-amber-800 border-amber-200/90';
      return `<span class="inline-flex items-center gap-1 ${sizeCls} rounded-full border font-mono font-bold shadow-2xs whitespace-nowrap ${colorCls}"><span>${icon}</span><span>${displayTime}</span></span>`;
    }

    function buildSecondSessionButtonHtml(safeDocId, sessions, compact) {
      if (!Array.isArray(sessions) || sessions.length !== 1) return '';
      const currentSession = detectBatchSession(new Date());
      const hasCurrent = sessions.some(s => s.session === currentSession);
      if (hasCurrent) return '';
      const isEvening = currentSession === 'evening';
      const label = isEvening ? '+ Evening' : '+ Morning';
      const sizeCls = compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-[11px]';
      const colorCls = isEvening
        ? 'att-btn-second-evening bg-sky-100 hover:bg-sky-200 text-sky-700 border-sky-300'
        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200';
      return `<button type="button" onclick="window.markMemberPresent('${safeDocId}', '${currentSession}')" class="inline-flex items-center gap-1 ${sizeCls} rounded-full border font-bold whitespace-nowrap cursor-pointer transition-colors ${colorCls}" title="Mark ${currentSession} batch check-in">${label}</button>`;
    }

    function syncBatchFilterPillStyles(allCount, morningCount, eveningCount) {
      const btnAll = document.getElementById('att-batch-filter-all');
      const btnMorning = document.getElementById('att-batch-filter-morning');
      const btnEvening = document.getElementById('att-batch-filter-evening');
      const countAll = document.getElementById('att-batch-count-all');
      const countMorning = document.getElementById('att-batch-count-morning');
      const countEvening = document.getElementById('att-batch-count-evening');
      if (countAll) countAll.textContent = String(allCount);
      if (countMorning) countMorning.textContent = String(morningCount);
      if (countEvening) countEvening.textContent = String(eveningCount);

      const base = 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border transition-all cursor-pointer whitespace-nowrap shrink-0';
      const activeAll = `${base} is-active bg-blue-600 border-blue-600 shadow-sm`;
      const activeMorning = `${base} is-active bg-amber-500 border-amber-500 shadow-sm`;
      const activeEvening = `${base} is-active bg-sky-500 border-sky-500 shadow-sm`;
      const inactive = `${base} bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/90`;

      if (btnAll) btnAll.className = activeAttendanceBatchFilter === 'all' ? activeAll : inactive;
      if (btnMorning) btnMorning.className = activeAttendanceBatchFilter === 'morning' ? activeMorning : inactive;
      if (btnEvening) btnEvening.className = activeAttendanceBatchFilter === 'evening' ? activeEvening : inactive;
    }

    window.setAttendanceBatchFilter = function (batch) {
      const normalized = (batch === 'morning' || batch === 'evening') ? batch : 'all';
      activeAttendanceBatchFilter = normalized;
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(allMembers);
      }
    };

    function populateBatchTimingsInputs() {
      const t = getBatchTimings();
      const map = [
        ['settings-morning-start', t.morningStart],
        ['settings-morning-end', t.morningEnd],
        ['settings-evening-start', t.eveningStart],
        ['settings-evening-end', t.eveningEnd],
        ['modal-morning-start', t.morningStart],
        ['modal-morning-end', t.morningEnd],
        ['modal-evening-start', t.eveningStart],
        ['modal-evening-end', t.eveningEnd]
      ];
      map.forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
      });
    }
    window.populateBatchTimingsInputs = populateBatchTimingsInputs;

    function validateBatchTimings(timings) {
      const mStart = timeStrToMinutes(timings.morningStart);
      const mEnd = timeStrToMinutes(timings.morningEnd);
      const eStart = timeStrToMinutes(timings.eveningStart);
      const eEnd = timeStrToMinutes(timings.eveningEnd);
      if (mStart === null || mEnd === null || eStart === null || eEnd === null) {
        return 'Please enter valid morning and evening times.';
      }
      if (mStart >= mEnd) {
        return 'Morning Start must be earlier than Morning End.';
      }
      if (mEnd > eStart) {
        return 'Morning End must be on or before Evening Start.';
      }
      if (eStart >= eEnd) {
        return 'Evening Start must be earlier than Evening End.';
      }
      return '';
    }

    window.openBatchTimingsModal = function () {
      populateBatchTimingsInputs();
      const errEl = document.getElementById('modal-batch-timings-error');
      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
      const modal = document.getElementById('batchTimingsModal');
      if (modal) {
        modal.classList.remove('hidden');
        requestAnimationFrame(() => modal.classList.remove('opacity-0'));
      }
    };

    window.closeBatchTimingsModal = function () {
      const modal = document.getElementById('batchTimingsModal');
      if (!modal) return;
      modal.classList.add('opacity-0');
      setTimeout(() => modal.classList.add('hidden'), 200);
    };

    window.saveBatchTimings = async function (source) {
      const prefix = source === 'modal' ? 'modal' : 'settings';
      const errEl = document.getElementById(`${prefix}-batch-timings-error`);
      const nextTimings = {
        morningStart: normalizeBatchTime(document.getElementById(`${prefix}-morning-start`)?.value, DEFAULT_BATCH_TIMINGS.morningStart),
        morningEnd: normalizeBatchTime(document.getElementById(`${prefix}-morning-end`)?.value, DEFAULT_BATCH_TIMINGS.morningEnd),
        eveningStart: normalizeBatchTime(document.getElementById(`${prefix}-evening-start`)?.value, DEFAULT_BATCH_TIMINGS.eveningStart),
        eveningEnd: normalizeBatchTime(document.getElementById(`${prefix}-evening-end`)?.value, DEFAULT_BATCH_TIMINGS.eveningEnd)
      };

      const validationErr = validateBatchTimings(nextTimings);
      if (validationErr) {
        if (errEl) {
          errEl.textContent = validationErr;
          errEl.classList.remove('hidden');
        }
        showToast(validationErr, 'error');
        return;
      }

      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }

      const saveBtn = document.getElementById(`${prefix}-save-batch-timings-btn`);
      if (saveBtn) saveBtn.disabled = true;

      try {
        if (isFirebaseLive && db) {
          await setDoc(doc(db, "gymSettings", "profile"), {
            batchTimings: nextTimings,
            updatedAt: serverTimestamp()
          }, { merge: true });
        }
        gymProfile = { ...gymProfile, batchTimings: nextTimings };
        window.gymProfile = gymProfile;
        try {
          localStorage.setItem('gympro_settings', JSON.stringify(gymProfile));
        } catch (e) { }
        populateBatchTimingsInputs();
        if (typeof updateTodayAttendanceTable === 'function') {
          updateTodayAttendanceTable(allMembers);
        }
        if (_ahDrawerMemberId && typeof renderAttendanceHistoryDrawer === 'function') {
          renderAttendanceHistoryDrawer();
        }
        if (typeof refreshSmartNotifications === 'function') {
          refreshSmartNotifications();
        }
        if (source === 'modal') {
          window.closeBatchTimingsModal();
        }
        showToast('Batch timings saved!', 'success');
      } catch (err) {
        console.error('Error saving batch timings:', err);
        const msg = 'Failed to save batch timings: ' + err.message;
        if (errEl) {
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
        }
        showToast(msg, 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    };

    // ── Date-Wise Attendance History Controls ─────────────
    function syncAttendanceDatePickerUI(activeDateStr, todayStr) {
      const isViewingToday = activeDateStr === todayStr;
      const dateInput = document.getElementById('att-date-input');
      const nextBtn = document.getElementById('att-date-next-btn');
      const todayBtn = document.getElementById('att-date-today-btn');
      const qrBtn = document.getElementById('att-hero-qr-btn');
      const heroTitle = document.getElementById('att-hero-title');
      const heroPill = document.getElementById('att-hero-status-pill');
      const heroDot = document.getElementById('att-hero-status-dot');
      const heroStatusText = document.getElementById('att-hero-status-text');
      const heroSub = document.getElementById('today-attendance-subtitle');
      const kpiPresentLabel = document.getElementById('att-kpi-present-label');
      const kpiFooterLabel = document.getElementById('att-kpi-footer-label');
      const kpiLiveDot = document.getElementById('att-kpi-live-dot');
      const kpiLivePill = document.getElementById('att-kpi-live-pill');
      const kpiNotYetLabel = document.getElementById('att-kpi-not-yet-label');
      const kpiNotYetSub = document.getElementById('att-kpi-not-yet-sub');
      const kpiPrevDayLabel = document.getElementById('att-kpi-prevday-label');
      const kpiPrevDaySub = document.getElementById('att-kpi-prevday-sub');
      const presentTitle = document.getElementById('att-present-section-title');
      const presentSub = document.getElementById('att-present-section-sub');
      const outTitle = document.getElementById('att-out-title');
      const outSub = document.getElementById('att-out-sub');

      const labelFull = formatAttendanceDateLabel(activeDateStr);
      const labelShort = formatAttendanceShortDateLabel(activeDateStr);

      if (dateInput) {
        dateInput.max = todayStr;
        if (dateInput.value !== activeDateStr) dateInput.value = activeDateStr;
      }
      if (nextBtn) nextBtn.disabled = isViewingToday;
      if (todayBtn) todayBtn.classList.toggle('hidden', isViewingToday);
      if (qrBtn) qrBtn.classList.toggle('hidden', !isViewingToday);

      if (heroTitle) heroTitle.textContent = isViewingToday ? "Today's Attendance" : 'Attendance History';
      if (heroPill) heroPill.classList.toggle('is-history', !isViewingToday);
      if (heroDot) heroDot.classList.toggle('hidden', !isViewingToday);
      if (heroStatusText) heroStatusText.textContent = isViewingToday ? 'Live' : 'History';
      if (heroSub) {
        heroSub.textContent = isViewingToday
          ? 'Members check in using the gym QR code or desk'
          : `Viewing saved attendance for ${labelFull}`;
      }

      if (kpiPresentLabel) kpiPresentLabel.textContent = isViewingToday ? 'PRESENT TODAY' : `PRESENT · ${labelShort.toUpperCase()}`;
      if (kpiFooterLabel) kpiFooterLabel.textContent = isViewingToday ? 'Checked in today' : `Recorded on ${labelFull}`;
      if (kpiLiveDot) kpiLiveDot.classList.toggle('hidden', !isViewingToday);
      if (kpiLivePill) kpiLivePill.textContent = isViewingToday ? 'LIVE' : 'HISTORY';

      if (kpiNotYetLabel) kpiNotYetLabel.textContent = isViewingToday ? 'Not Yet Today' : 'Absent That Day';
      if (kpiNotYetSub) {
        kpiNotYetSub.innerHTML = isViewingToday
          ? '<span class="sm:hidden">Pending</span><span class="hidden sm:inline">Yet to come today</span>'
          : '<span class="sm:hidden">Absent</span><span class="hidden sm:inline">No check-in logged</span>';
      }

      if (kpiPrevDayLabel) kpiPrevDayLabel.textContent = isViewingToday ? 'Yesterday' : 'Previous Day';
      if (kpiPrevDaySub) {
        kpiPrevDaySub.innerHTML = isViewingToday
          ? '<span class="sm:hidden">Today</span><span class="hidden sm:inline">Compared to today</span>'
          : `<span class="sm:hidden">vs ${labelShort}</span><span class="hidden sm:inline">Compared to ${labelShort}</span>`;
      }

      if (presentTitle) presentTitle.textContent = isViewingToday ? 'Present Today' : `Present on ${labelFull}`;
      if (presentSub) {
        presentSub.textContent = isViewingToday
          ? 'Members who checked in today'
          : `Members who checked in on ${labelFull}`;
      }
      if (outTitle) outTitle.textContent = isViewingToday ? 'Not Yet Today' : `Not Present on ${labelFull}`;
      if (outSub) {
        outSub.textContent = isViewingToday
          ? "Active members who haven't come in today"
          : `Active members without a check-in on ${labelFull}`;
      }
    }

    window.onAttendanceDateChange = function (dateVal) {
      const todayStr = getAttendanceTodayIso();
      const cleaned = String(dateVal || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned) || cleaned >= todayStr) {
        selectedAttendanceDate = '';
      } else {
        selectedAttendanceDate = cleaned;
      }
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(allMembers);
      }
    };

    window.shiftAttendanceDate = function (delta) {
      const todayStr = getAttendanceTodayIso();
      const current = selectedAttendanceDate || todayStr;
      const target = shiftIsoDays(current, delta);
      selectedAttendanceDate = target >= todayStr ? '' : target;
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(allMembers);
      }
    };

    window.resetAttendanceDateToToday = function () {
      selectedAttendanceDate = '';
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(allMembers);
      }
    };

    // ── Live Today's Attendance & History Table Logic ─────
    function updateTodayAttendanceTable(attendanceList) {
      const tbodyPresent = document.getElementById('today-attendance-body');
      const tbodyNotYet = document.getElementById('not-yet-attendance-body');
      const mobilePresent = document.getElementById('today-attendance-mobile');
      const mobileNotYet = document.getElementById('not-yet-attendance-mobile');
      const countEl = document.getElementById('today-attendance-count');
      const badgeEl = document.getElementById('sidebar-attendance-badge');
      const dateEl = document.getElementById('today-attendance-date');

      const today = new Date();
      const todayFormatted = today.toLocaleDateString('en-IN', {
        weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
      });
      if (dateEl) dateEl.textContent = todayFormatted;

      const todayStr = getAttendanceTodayIso();
      if (selectedAttendanceDate && selectedAttendanceDate >= todayStr) {
        selectedAttendanceDate = '';
      }
      const activeDateStr = selectedAttendanceDate || todayStr;
      const isViewingToday = activeDateStr === todayStr;
      const activeDateLabel = formatAttendanceDateLabel(activeDateStr);
      const prevDateStr = shiftIsoDays(activeDateStr, -1);

      syncAttendanceDatePickerUI(activeDateStr, todayStr);

      // Resolve effective members list
      let sourceList = Array.isArray(attendanceList) ? attendanceList : [];
      if (sourceList.length === 0 && Array.isArray(allMembers) && allMembers.length > 0) {
        sourceList = allMembers;
      } else if (sourceList.length === 0 && Array.isArray(window.allMembers) && window.allMembers.length > 0) {
        sourceList = window.allMembers;
      }

      // If sourceList only contains checked-in members but allMembers contains full directory:
      if (Array.isArray(allMembers) && allMembers.length > sourceList.length) {
        const hasAbsent = sourceList.some(m => !getMemberAttendanceDatesSet(m).has(activeDateStr));
        if (!hasAbsent) {
          sourceList = allMembers;
        }
      }

      // Split the membersList array for activeDateStr (and keep live today count separate!)
      const presentList = [];
      const notYetList = [];
      let livePresentTodayCount = 0;
      let prevDayCount = 0;

      sourceList.forEach(m => {
        const datesSet = getMemberAttendanceDatesSet(m);
        if (datesSet.has(todayStr)) livePresentTodayCount++;
        if (datesSet.has(prevDateStr)) prevDayCount++;

        const isPresentOnSelectedDate = datesSet.has(activeDateStr);
        if (isPresentOnSelectedDate) {
          presentList.push(m);
        } else if (isMemberActive(m)) {
          notYetList.push(m);
        }
      });

      // Sort presentList so expired/unpaid members appear at the top
      presentList.sort((a, b) => {
        const aExpStr = a.expiryDate || a.planExpiryDate || a.expiry;
        const bExpStr = b.expiryDate || b.planExpiryDate || b.expiry;
        const aDays = daysLeft(aExpStr);
        const bDays = daysLeft(bExpStr);
        const aExp = Boolean(aExpStr && aDays < 0) || a.status === 'expired' || a.paymentStatus === 'unpaid' || a.paymentStatus === 'pending' || a.paymentStatus === 'due';
        const bExp = Boolean(bExpStr && bDays < 0) || b.status === 'expired' || b.paymentStatus === 'unpaid' || b.paymentStatus === 'pending' || b.paymentStatus === 'due';
        return (bExp ? 1 : 0) - (aExp ? 1 : 0);
      });

      const count = presentList.length;
      if (countEl) countEl.textContent = count;
      // Keep sidebar badge & Dashboard hero KPI strictly tied to TODAY's live count
      if (badgeEl) badgeEl.textContent = livePresentTodayCount;
      const statPresentEl = document.getElementById('stat-present-today');
      if (statPresentEl) statPresentEl.textContent = livePresentTodayCount.toLocaleString('en-IN');

      const kpiPresentEl = document.getElementById('att-kpi-present');
      if (kpiPresentEl) kpiPresentEl.textContent = count.toLocaleString('en-IN');

      // Sync footer count + progress bar on orange hero card
      const footerPresentEl = document.getElementById('att-kpi-present-footer');
      if (footerPresentEl) footerPresentEl.textContent = count.toLocaleString('en-IN');
      const totalActive = presentList.length + notYetList.length;
      const kpiTotalEl = document.getElementById('att-kpi-total-active');
      if (kpiTotalEl) kpiTotalEl.textContent = totalActive.toLocaleString('en-IN');
      const progressBar = document.getElementById('att-kpi-progress-bar');
      if (progressBar) progressBar.style.width = totalActive > 0 ? Math.round((count / totalActive) * 100) + '%' : '0%';

      const notYetCount = notYetList.length;
      const kpiNotYetEl = document.getElementById('att-kpi-not-yet');
      if (kpiNotYetEl) kpiNotYetEl.textContent = notYetCount.toLocaleString('en-IN');
      const badgeNotYetEl = document.getElementById('att-not-yet-count');
      if (badgeNotYetEl) badgeNotYetEl.textContent = notYetCount.toLocaleString('en-IN');

      // Update Yesterday / Previous Day KPI card dynamically for activeDateStr
      const elAttYesterday = document.getElementById('att-kpi-yesterday');
      const elAttYesterdayDiff = document.getElementById('att-kpi-yesterday-diff');
      if (elAttYesterday) elAttYesterday.textContent = prevDayCount.toLocaleString('en-IN');
      if (elAttYesterdayDiff) {
        const diff = count - prevDayCount;
        const refWord = isViewingToday ? 'today' : 'that day';
        if (diff > 0) {
          elAttYesterdayDiff.innerHTML = `<span class="sm:hidden">↑ +${diff}</span><span class="hidden sm:inline">↑ +${diff} more ${refWord}</span>`;
          elAttYesterdayDiff.className = 'inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0';
        } else if (diff < 0) {
          elAttYesterdayDiff.innerHTML = `<span class="sm:hidden">↓ ${Math.abs(diff)}</span><span class="hidden sm:inline">↓ ${Math.abs(diff)} fewer ${refWord}</span>`;
          elAttYesterdayDiff.className = 'inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0';
        } else {
          elAttYesterdayDiff.innerHTML = `<span class="sm:hidden">Same</span><span class="hidden sm:inline">Same as ${refWord}</span>`;
          elAttYesterdayDiff.className = 'inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap shrink-0';
        }
      }

      if (typeof renderWeeklyChart === 'function') renderWeeklyChart();

      const attQueryTrimmed = String(attendanceSearchQuery || '').trim();
      const isAttSearching = attQueryTrimmed.length > 0;
      const batchTimings = getBatchTimings();

      // Precompute activeDateStr sessions per member (grouped: 1 row per member)
      const memberSessionsMap = new Map();
      let morningBatchCount = 0;
      let eveningBatchCount = 0;
      presentList.forEach(m => {
        const key = m.id || m.memberId || m.name;
        const sessions = getMemberSessionsForDate(m, activeDateStr, batchTimings);
        memberSessionsMap.set(key, sessions);
        if (sessions.some(s => s.session === 'morning')) morningBatchCount++;
        if (sessions.some(s => s.session === 'evening')) eveningBatchCount++;
      });
      syncBatchFilterPillStyles(presentList.length, morningBatchCount, eveningBatchCount);

      const batchFilteredPresent = presentList.filter(m => {
        if (activeAttendanceBatchFilter === 'all') return true;
        const key = m.id || m.memberId || m.name;
        const sessions = memberSessionsMap.get(key) || [];
        return sessions.some(s => s.session === activeAttendanceBatchFilter);
      });

      const filteredPresentList = isAttSearching
        ? sortMembersBySearchRank(batchFilteredPresent.filter(m => matchesAttendanceSearch(m, attQueryTrimmed)), attQueryTrimmed)
        : batchFilteredPresent;
      const filteredNotYetList = isAttSearching
        ? sortMembersBySearchRank(notYetList.filter(m => matchesAttendanceSearch(m, attQueryTrimmed)), attQueryTrimmed)
        : notYetList;

      if (isAttSearching && filteredNotYetList.length > 0) {
        const notYetContent = document.getElementById('att-out-content');
        const notYetChevron = document.getElementById('att-out-chevron');
        if (notYetContent && notYetContent.classList.contains('hidden')) {
          notYetContent.classList.remove('hidden');
          if (notYetChevron) notYetChevron.style.transform = 'rotate(0deg)';
        }
      }

      // ── Render 'Present Today' Table ──
      if (tbodyPresent) {
        if (filteredPresentList.length === 0) {
          const emptyBatchLabel = activeAttendanceBatchFilter === 'morning'
            ? 'Morning'
            : (activeAttendanceBatchFilter === 'evening' ? 'Evening' : '');
          tbodyPresent.innerHTML = isAttSearching ? `
            <tr>
              <td colspan="4" class="py-10 text-center text-slate-400">
                <div class="flex flex-col items-center justify-center gap-1.5">
                  <p class="font-medium text-slate-700">No matching attendance records found</p>
                  <p class="text-xs text-slate-500">Try a different member name or phone number</p>
                </div>
              </td>
            </tr>
          ` : (emptyBatchLabel ? `
            <tr>
              <td colspan="4" class="py-10 text-center text-slate-400">
                <div class="flex flex-col items-center justify-center gap-1.5">
                  <p class="font-medium text-slate-700">No ${emptyBatchLabel} batch check-ins ${isViewingToday ? 'yet today' : `on ${activeDateLabel}`}</p>
                  <p class="text-xs text-slate-500">Try switching back to All to see everyone checked in</p>
                </div>
              </td>
            </tr>
          ` : `
            <tr>
              <td colspan="4" class="py-10 text-center text-slate-400">
                <div class="flex flex-col items-center justify-center gap-2">
                  <div class="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200/60 flex items-center justify-center text-orange-500">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>
                  </div>
                  <p class="font-medium text-slate-700">${isViewingToday ? 'No one has checked in yet today' : `No check-ins recorded on ${activeDateLabel}`}</p>
                  <p class="text-xs text-slate-500">${isViewingToday ? 'Members appear here automatically when they scan the gym QR code or check in at the desk' : 'Select another date above or jump back to Today'}</p>
                </div>
              </td>
            </tr>
          `);
        } else {
          tbodyPresent.innerHTML = filteredPresentList.map(m => {
            const name = m.name || 'Member';
            const initial = name ? name[0].toUpperCase() : 'M';
            const avatarColor = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#FF6A1F';
            const docId = m.id || m.memberId || '';
            const safeDocId = String(docId).replace(/'/g, "\\'");
            const safeName = String(name).replace(/'/g, "\\'");
            const memberKey = m.id || m.memberId || m.name;
            const sessions = memberSessionsMap.get(memberKey) || getMemberSessionsForDate(m, activeDateStr, batchTimings);
            const inTimePillsHtml = sessions.length > 0
              ? `<div class="flex items-center flex-wrap gap-1.5">${sessions.map(s => buildSessionPillHtml(s, false)).join('')}</div>`
              : `<span class="text-xs text-slate-400 font-mono">—</span>`;
            const secondSessionBtnHtml = isViewingToday ? buildSecondSessionButtonHtml(safeDocId, sessions, false) : '';
            const historyBtnHtml = buildAttendanceHistoryIconBtnHtml(safeDocId, safeName);

            const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
            const days = daysLeft(expDateStr);
            const isExpired = expDateStr && days < 0;
            const expiryPill = formatDaysLeftPill(expDateStr);

            const statusOrBothPillHtml = sessions.length === 2
              ? `<span class="att-both-pill" title="Checked in for both Morning & Evening batches"><span class="ah-cal-dots"><span class="ah-dot-morning"></span><span class="ah-dot-evening"></span></span>Both</span>`
              : `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/90 shadow-2xs">
                   <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${isViewingToday ? 'Present' : 'Recorded'}
                 </span>`;

            const actionHtml = isExpired
              ? `<div class="inline-flex items-center justify-end gap-1.5 flex-wrap">
                   ${historyBtnHtml}
                   ${sessions.length === 2 ? `<span class="att-both-pill" title="Checked in for both batches"><span class="ah-cal-dots"><span class="ah-dot-morning"></span><span class="ah-dot-evening"></span></span>Both</span>` : secondSessionBtnHtml}
                   <button type="button" onclick="window.openMemberRenewDrawer('${safeDocId}')"
                     class="btn-renew-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-md shadow-blue-500/25 active:scale-95 transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0"
                     title="Add Fees" style="color: #fff !important;">
                     Add Fees
                   </button>
                 </div>`
              : `<div class="inline-flex items-center justify-end gap-1.5 flex-wrap">
                   ${historyBtnHtml}
                   ${statusOrBothPillHtml}
                   ${secondSessionBtnHtml}
                 </div>`;

            return `
              <tr class="hover:bg-slate-50/80 transition-all duration-200 group">
                <!-- Member (Avatar + Name + ID + Plan) -->
                <td class="py-4 px-3">
                  <div class="flex items-center gap-3.5">
                    <div class="w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 shadow-sm ring-2 ring-slate-100 att-avatar-initial" style="background: ${avatarColor}; color: #fff !important;">
                      ${initial}
                    </div>
                    <div>
                      <p class="font-extrabold text-slate-900 text-sm leading-tight hover:text-blue-600 transition-colors">${name}</p>
                      <p class="text-[11px] text-slate-500 mt-1 font-mono font-medium">
                        ${m.memberId || docId} • <span class="font-sans font-semibold text-slate-600">${m.plan || 'Monthly'}</span>
                      </p>
                    </div>
                  </div>
                </td>

                <!-- In-Time -->
                <td class="py-4 px-3 text-xs">
                  ${inTimePillsHtml}
                </td>

                <!-- Plan Expiry (Days left pill) -->
                <td class="py-4 px-3">
                  ${expiryPill}
                </td>

                <!-- Action -->
                <td class="py-4 px-3 text-right">
                  ${actionHtml}
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      // ── Render 'Present Today' Mobile Slim Roster ──
      if (mobilePresent) {
        if (filteredPresentList.length === 0) {
          const emptyBatchLabelMob = activeAttendanceBatchFilter === 'morning'
            ? 'Morning'
            : (activeAttendanceBatchFilter === 'evening' ? 'Evening' : '');
          mobilePresent.innerHTML = isAttSearching ? `
            <div class="py-8 px-4 text-center">
              <p class="font-medium text-slate-700 text-sm">No matching attendance records found</p>
              <p class="text-xs text-slate-500 mt-0.5">Try a different member name or phone number</p>
            </div>
          ` : (emptyBatchLabelMob ? `
            <div class="py-8 px-4 text-center">
              <p class="font-medium text-slate-700 text-sm">No ${emptyBatchLabelMob} batch check-ins ${isViewingToday ? 'yet today' : `on ${activeDateLabel}`}</p>
              <p class="text-xs text-slate-500 mt-0.5">Try switching back to All to see everyone checked in</p>
            </div>
          ` : `
            <div class="py-8 px-4 text-center">
              <div class="w-10 h-10 mx-auto rounded-xl bg-orange-50 border border-orange-200/60 flex items-center justify-center text-orange-500 mb-2">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>
              </div>
              <p class="font-medium text-slate-700 text-sm">${isViewingToday ? 'No one has checked in yet today' : `No check-ins recorded on ${activeDateLabel}`}</p>
              <p class="text-xs text-slate-500 mt-0.5">${isViewingToday ? 'Members appear here automatically when they scan the gym QR code or check in at the desk' : 'Select another date above or jump back to Today'}</p>
            </div>
          `);
        } else {
          mobilePresent.innerHTML = filteredPresentList.map(m => {
            const name = m.name || 'Member';
            const initial = name ? name[0].toUpperCase() : 'M';
            const avatarColor = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#FF6A1F';
            const docId = m.id || m.memberId || '';
            const safeDocId = String(docId).replace(/'/g, "\\'");
            const safeName = String(name).replace(/'/g, "\\'");
            const safePhone = String(m.phone || '').replace(/'/g, "\\'");
            const memberKey = m.id || m.memberId || m.name;
            const sessions = memberSessionsMap.get(memberKey) || getMemberSessionsForDate(m, activeDateStr, batchTimings);
            const inTimePillsMobile = sessions.map(s => buildSessionPillHtml(s, true)).join('');
            const secondSessionBtnMobile = isViewingToday ? buildSecondSessionButtonHtml(safeDocId, sessions, true) : '';
            const historyBtnMobile = buildAttendanceHistoryIconBtnHtml(safeDocId, safeName);

            const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
            const days = daysLeft(expDateStr);
            const isExpired = Boolean(expDateStr && days < 0) || m.status === 'expired';
            const isUnpaid = m.paymentStatus === 'unpaid' || m.paymentStatus === 'pending' || m.paymentStatus === 'due';
            const isExpiredOrUnpaid = isExpired || isUnpaid;
            const hasPendingAmt = typeof m.pendingAmount === 'number' && Number.isFinite(m.pendingAmount) && m.pendingAmount > 0;
            const dueAmount = hasPendingAmt
              ? safeFinite(m.pendingAmount, 0)
              : safeFinite((typeof resolveMemberPlanAmount === 'function') ? resolveMemberPlanAmount(m) : (safeFinite(m.amount, 0) || safeFinite(m.dueAmount, 0) || 1500), 1500);
            const parsedExpMob = parseAnyDate(expDateStr);
            const expDateFormatted = parsedExpMob ? parsedExpMob.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

            const rowHighlightClass = isExpiredOrUnpaid
              ? 'py-3 flex items-center justify-between gap-2.5 bg-rose-50/60 border-l-4 border-l-rose-500 pl-2.5 pr-2 -mx-1 rounded-r-xl'
              : 'py-3 flex items-center justify-between gap-2.5';

            let expiryPillMobile = '';
            if (isExpiredOrUnpaid) {
              const statusPrefix = isExpired ? 'Expired' : 'Due';
              const unpaidLabel = dueAmount > 0 ? `${statusPrefix} · ₹${dueAmount.toLocaleString('en-IN')} unpaid` : 'Expired';
              expiryPillMobile = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>${unpaidLabel}</span>`;
            } else if (days === 0) {
              expiryPillMobile = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>Today</span>`;
            } else if (days <= 7) {
              expiryPillMobile = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>${days}d left</span>`;
            } else {
              expiryPillMobile = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${days}d left</span>`;
            }

            const mobileStatusOrBothPill = sessions.length === 2
              ? `<span class="att-both-pill" title="Checked in for both batches"><span class="ah-cal-dots"><span class="ah-dot-morning"></span><span class="ah-dot-evening"></span></span>Both</span>`
              : `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/90 shadow-2xs">
                   <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${isViewingToday ? 'Present' : 'Recorded'}
                 </span>`;

            const rightActionMobile = isExpiredOrUnpaid
              ? `<div class="flex flex-col items-end gap-1 shrink-0">
                   <div class="flex items-center gap-1.5">
                     ${historyBtnMobile}
                     <button type="button"
                       onclick="window.sendWhatsAppReminder('${safeName}', '${safePhone}', '${expDateFormatted}', ${dueAmount})"
                       class="btn-emerald-whatsapp inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25 active:scale-95 transition-all duration-200 cursor-pointer"
                       title="Send WhatsApp reminder to ${safeName}"
                       style="color: #fff !important;">
                       <svg class="w-4 h-4 fill-white" viewBox="0 0 24 24" style="fill: #fff !important;">
                         <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                       </svg>
                     </button>
                     <button type="button"
                       onclick="window.openMemberRenewDrawer('${safeDocId}')"
                       class="btn-renew-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-md shadow-blue-500/25 active:scale-95 transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0"
                       title="Add Fees"
                       style="color: #fff !important;">
                       Add Fees
                     </button>
                   </div>
                   ${sessions.length === 2 ? `<span class="att-both-pill" title="Checked in for both batches"><span class="ah-cal-dots"><span class="ah-dot-morning"></span><span class="ah-dot-evening"></span></span>Both</span>` : secondSessionBtnMobile}
                 </div>`
              : `<div class="flex flex-col items-end gap-1 shrink-0">
                   <div class="flex items-center gap-1.5">
                     ${historyBtnMobile}
                     ${mobileStatusOrBothPill}
                   </div>
                   ${secondSessionBtnMobile}
                 </div>`;

            return `
              <div class="${rowHighlightClass}">
                <!-- Left: Avatar + Name + In-Time & Expiry -->
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                  <div class="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 shadow-sm ring-2 ring-slate-100 att-avatar-initial" style="background: ${avatarColor}; color: #fff !important;">
                    ${initial}
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-bold text-slate-900 truncate leading-tight">${name}</p>
                    <div class="flex items-center flex-wrap gap-1.5 mt-1">
                      ${inTimePillsMobile}
                      ${expiryPillMobile}
                    </div>
                  </div>
                </div>
                <!-- Right: Status Pill or Action Buttons -->
                ${rightActionMobile}
              </div>
            `;
          }).join('');
        }
      }

      // ── Render 'Not Yet Today' Collapsible Table ──
      if (tbodyNotYet) {
        if (filteredNotYetList.length === 0) {
          const noMembers = sourceList.length === 0 || totalActive === 0;
          tbodyNotYet.innerHTML = isAttSearching ? `
            <tr>
              <td colspan="4" class="py-8 text-center text-slate-400">
                <div class="flex flex-col items-center justify-center gap-1">
                  <p class="font-medium text-slate-700">No matching attendance records found</p>
                  <p class="text-xs text-slate-500">Try a different member name or phone number</p>
                </div>
              </td>
            </tr>
          ` : `
            <tr>
              <td colspan="4" class="py-10 text-center text-slate-400">
                <div class="flex flex-col items-center justify-center gap-2">
                  <div class="w-10 h-10 rounded-xl ${noMembers ? 'bg-slate-100 border border-slate-200 text-slate-500' : 'bg-emerald-50 border border-emerald-200/60 text-emerald-600'} flex items-center justify-center">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${noMembers ? 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' : 'M5 13l4 4L19 7'}"/></svg>
                  </div>
                  <p class="font-medium text-slate-700">${noMembers ? 'No active members yet' : (isViewingToday ? 'All active members have checked in today! 🎉' : `All active members checked in on ${activeDateLabel}! 🎉`)}</p>
                  <p class="text-xs text-slate-500">${noMembers ? 'Add your first member to track daily check-ins' : (isViewingToday ? 'Every active member has come in today' : 'Every active member had a recorded visit')}</p>
                </div>
              </td>
            </tr>
          `;
        } else {
          tbodyNotYet.innerHTML = filteredNotYetList.map(m => {
            const name = m.name || 'Member';
            const initial = name ? name[0].toUpperCase() : 'M';
            const avatarColor = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#2F6BFF';
            const docId = m.id || m.memberId || '';
            const safeDocId = String(docId).replace(/'/g, "\\'");
            const safeName = String(name).replace(/'/g, "\\'");

            const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
            const expiryPill = formatDaysLeftPill(expDateStr);
            const lastVisitHtml = formatLastVisit(m);

            return `
              <tr class="hover:bg-slate-50/80 transition-all duration-200 group">
                <!-- Member (Avatar + Name + Plan) -->
                <td class="py-4 px-3">
                  <div class="flex items-center gap-3.5">
                    <div class="w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 shadow-sm ring-2 ring-slate-100 att-avatar-initial" style="background: ${avatarColor}; color: #fff !important;">
                      ${initial}
                    </div>
                    <div>
                      <p class="font-extrabold text-slate-900 text-sm leading-tight hover:text-blue-600 transition-colors">${name}</p>
                      <p class="text-[11px] text-slate-500 mt-1 font-mono font-medium">${m.plan || 'Monthly'}</p>
                    </div>
                  </div>
                </td>

                <!-- Last Visit -->
                <td class="py-4 px-3">
                  ${lastVisitHtml}
                </td>

                <!-- Plan Expiry (Days left pill) -->
                <td class="py-4 px-3">
                  ${expiryPill}
                </td>

                <!-- Actions: Calendar History + (Live only: WhatsApp reminder & 'Check In') -->
                <td class="py-4 px-3 text-right">
                  <div class="flex items-center justify-end gap-2">
                    ${buildAttendanceHistoryIconBtnHtml(safeDocId, safeName)}
                    ${isViewingToday ? `
                    <!-- WhatsApp Reminder -->
                    <button type="button"
                      onclick="window.sendMissedReminderWhatsApp('${safeDocId}')"
                      class="btn-emerald-whatsapp inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25 active:scale-95 transition-all duration-200 cursor-pointer"
                      title="Send WhatsApp missed reminder to ${safeName}"
                      style="color: #fff !important;">
                      <svg class="w-4 h-4 fill-white" viewBox="0 0 24 24" style="fill: #fff !important;">
                        <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                      </svg>
                    </button>

                    <!-- Mark Present Button -->
                    <button type="button"
                      onclick="window.markMemberPresent('${safeDocId}')"
                      class="btn-mark-present inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all duration-200 active:scale-95 cursor-pointer"
                      title="Mark ${safeName} present">
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                      </svg>
                      <span>Check In</span>
                    </button>` : `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">Absent</span>`}
                  </div>
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      // ── Render 'Not Yet Today' Mobile Slim Roster ──
      if (mobileNotYet) {
        if (filteredNotYetList.length === 0) {
          const noMembers = sourceList.length === 0 || totalActive === 0;
          mobileNotYet.innerHTML = isAttSearching ? `
            <div class="py-8 px-4 text-center">
              <p class="font-medium text-slate-700 text-sm">No matching attendance records found</p>
              <p class="text-xs text-slate-500 mt-0.5">Try a different member name or phone number</p>
            </div>
          ` : `
            <div class="py-8 px-4 text-center">
              <div class="w-10 h-10 mx-auto rounded-xl ${noMembers ? 'bg-slate-100 border border-slate-200 text-slate-500' : 'bg-emerald-50 border border-emerald-200/60 text-emerald-600'} flex items-center justify-center mb-2">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${noMembers ? 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' : 'M5 13l4 4L19 7'}"/></svg>
              </div>
              <p class="font-medium text-slate-700 text-sm">${noMembers ? 'No active members yet' : (isViewingToday ? 'All active members have checked in today! 🎉' : `All active members checked in on ${activeDateLabel}! 🎉`)}</p>
              <p class="text-xs text-slate-500 mt-0.5">${noMembers ? 'Add your first member to track daily check-ins' : (isViewingToday ? 'Every active member has come in today' : 'Every active member had a recorded visit')}</p>
            </div>
          `;
        } else {
          mobileNotYet.innerHTML = filteredNotYetList.map(m => {
            const name = m.name || 'Member';
            const initial = name ? name[0].toUpperCase() : 'M';
            const avatarColor = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#2F6BFF';
            const docId = m.id || m.memberId || '';
            const safeDocId = String(docId).replace(/'/g, "\\'");
            const safeName = String(name).replace(/'/g, "\\'");

            const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
            const days = daysLeft(expDateStr);

            let daysLeftPillMobile = '';
            if (!Number.isFinite(Number(days))) {
              daysLeftPillMobile = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">No Expiry</span>`;
            } else if (days < 0) {
              daysLeftPillMobile = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">Expired</span>`;
            } else if (days === 0) {
              daysLeftPillMobile = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">Today</span>`;
            } else if (days <= 7) {
              daysLeftPillMobile = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">${days}d left</span>`;
            } else {
              daysLeftPillMobile = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">${days}d left</span>`;
            }

            let shortLastVisit = 'No visits';
            const history = Array.isArray(m.attendanceHistory) ? [...m.attendanceHistory] : [];
            if (m.lastCheckIn && !history.includes(m.lastCheckIn)) {
              history.push(m.lastCheckIn);
            }
            const pastDates = history
              .map(d => (typeof d === 'string' ? d.split('|')[0].trim() : ''))
              .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < todayStr && d !== todayStr)
              .sort()
              .reverse();
            if (pastDates.length > 0) {
              const lastDateStr = pastDates[0];
              const [py, pm, pd] = lastDateStr.split('-').map(Number);
              const pastMidnight = new Date(py, pm - 1, pd);
              if (!isNaN(pastMidnight.getTime())) {
                const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
                const diffDays = Math.round((todayMidnight - pastMidnight) / 86400000);
                if (Number.isFinite(diffDays)) {
                  if (diffDays === 1) shortLastVisit = 'Yesterday';
                  else if (diffDays > 1) shortLastVisit = `${diffDays}d ago`;
                }
              }
            }

            return `
              <div class="py-3 flex items-center justify-between gap-2">
                <!-- Left: avatar + name + meta (days-left pill + dot + last visit) -->
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                  <div class="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 shadow-sm ring-2 ring-slate-100 att-avatar-initial" style="background: ${avatarColor}; color: #fff !important;">
                    ${initial}
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-bold text-slate-900 truncate leading-tight">${name}</p>
                    <div class="flex items-center flex-wrap gap-1.5 mt-1 text-[11px] text-slate-500">
                      ${daysLeftPillMobile}
                      <span class="text-slate-300">•</span>
                      <span>${shortLastVisit}</span>
                    </div>
                  </div>
                </div>

                <!-- Right: Calendar History + (Live only: WhatsApp + Check In) -->
                <div class="flex items-center gap-1.5 shrink-0">
                  ${buildAttendanceHistoryIconBtnHtml(safeDocId, safeName)}
                  ${isViewingToday ? `
                  <!-- WhatsApp Button -->
                  <button type="button"
                    onclick="window.sendMissedReminderWhatsApp('${safeDocId}')"
                    class="btn-emerald-whatsapp inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25 active:scale-95 transition-all duration-200 cursor-pointer"
                    title="Send WhatsApp missed reminder to ${safeName}"
                    style="color: #fff !important;">
                    <svg class="w-4 h-4 fill-white" viewBox="0 0 24 24" style="fill: #fff !important;">
                      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                    </svg>
                  </button>

                  <!-- Mark Present Button -->
                  <button type="button"
                    onclick="window.markMemberPresent('${safeDocId}')"
                    class="btn-mark-present inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-xl border transition-all duration-200 active:scale-95 cursor-pointer"
                    title="Mark ${safeName} present">
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                    </svg>
                    <span>Check In</span>
                  </button>` : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">Absent</span>`}
                </div>
              </div>
            `;
          }).join('');
        }
      }
      if (document.getElementById('reports-view') && !document.getElementById('reports-view').classList.contains('hidden') && typeof window.renderReportsView === 'function') {
        window.renderReportsView();
      }
    }
    window.updateTodayAttendanceTable = updateTodayAttendanceTable;

    // ── Member Attendance Action Handlers ─────────────────
    window.sendMissedReminderWhatsApp = function (docId) {
      if (!docId) return;
      const member = (allMembers || []).find(m => m.id === docId || m.memberId === docId);
      if (!member) {
        showToast("Member not found", "error");
        return;
      }

      const rawPhone = member.phone || member.phoneNumber || member.mobile || member.contact || '';
      const digits = String(rawPhone).replace(/\D/g, '');
      const clean10 = digits.length > 10 ? digits.slice(-10) : digits;

      if (!clean10 || clean10.length < 10) {
        showToast("No valid 10-digit phone number found for " + (member.name || 'member'), "error");
        return;
      }

      const id = getGymWhiteLabelIdentity();
      const finalPhone = `91${clean10}`;
      const contactPart = id.gymPhone ? ` (${id.gymPhone})` : '';
      const reminderMsg = `Hi ${member.name}, we missed you at ${id.gymName} today! See you soon.${contactPart}`;
      const whatsappUrl = `https://wa.me/${finalPhone}?text=${encodeURIComponent(reminderMsg)}`;

      try {
        window.open(whatsappUrl, '_blank');
        showToast(`WhatsApp reminder opened for ${member.name}!`, 'success');
      } catch (e) {
        console.error("Popup blocked:", e);
        showToast(`Opening WhatsApp reminder...`, 'info');
      }
      return whatsappUrl;
    };

    window.markMemberPresent = async function (docId, requestedSession) {
      if (!docId) return;
      const nowObj = new Date();
      const today = nowObj.toISOString().split('T')[0];
      const nowTime = nowObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const member = (allMembers || []).find(m => m.id === docId || m.memberId === docId);
      if (!member) {
        showToast("Member not found", "error");
        return;
      }

      const targetSession = (requestedSession === 'morning' || requestedSession === 'evening')
        ? requestedSession
        : detectBatchSession(nowObj);
      const sessionLabel = targetSession === 'evening' ? 'Evening' : 'Morning';

      const existingSessions = getMemberSessionsForDate(member, today);
      if (existingSessions.some(s => s.session === targetSession)) {
        showToast(`${member.name} is already checked in for ${sessionLabel} batch.`, 'info');
        return;
      }

      const sessionToken = `${today}|${targetSession}|${nowTime}`;
      // Preserve any existing legacy single-session record (plain YYYY-MM-DD + lastCheckInTime)
      // BEFORE overwriting lastCheckInTime/session so Morning is never lost when Evening is added!
      const tokensToAdd = [today];
      for (const prev of existingSessions) {
        if (prev.isLegacy && prev.session !== targetSession) {
          const prevTime = (!prev.timeUnknown && prev.time && prev.time !== '—') ? prev.time : 'Recorded';
          const preservedToken = `${today}|${prev.session}|${prevTime}`;
          if (!tokensToAdd.includes(preservedToken)) {
            tokensToAdd.push(preservedToken);
          }
        }
      }
      if (!tokensToAdd.includes(sessionToken)) {
        tokensToAdd.push(sessionToken);
      }

      try {
        if (isFirebaseLive && db) {
          const docRef = doc(db, 'members', member.id);
          await updateDoc(docRef, {
            attendanceHistory: arrayUnion(...tokensToAdd),
            lastCheckIn: today,
            lastCheckInTime: nowTime,
            lastCheckInTimestamp: serverTimestamp(),
            session: targetSession
          });
        }
      } catch (err) {
        console.warn("Firestore mark present error:", err);
      }

      if (!Array.isArray(member.attendanceHistory)) {
        member.attendanceHistory = [];
      }
      for (const tok of tokensToAdd) {
        if (!member.attendanceHistory.includes(tok)) {
          member.attendanceHistory.push(tok);
        }
      }
      member.lastCheckIn = today;
      member.lastCheckInTime = nowTime;
      member.lastCheckInTimestamp = nowObj;
      member.session = targetSession;

      updateDashboardMembers([...allMembers]);
      if (_ahDrawerMemberId && (_ahDrawerMemberId === member.id || _ahDrawerMemberId === member.memberId)) {
        renderAttendanceHistoryDrawer();
      }
      showToast(`${member.name} marked present for ${sessionLabel} batch!`, 'success');
    };

    // ── Member Monthly Attendance Calendar Drawer ─────────
    function renderSelectedAttendanceDayLog(member, dateIso, sessions) {
      const logBox = document.getElementById('ah-selected-day-log');
      if (!logBox) return;
      if (!dateIso || !Array.isArray(sessions) || sessions.length === 0) {
        logBox.classList.add('hidden');
        logBox.innerHTML = '';
        return;
      }
      const dateLabel = formatAttendanceDateLabel(dateIso);
      const rowsHtml = sessions.map(s => {
        const isEv = s.session === 'evening';
        const icon = isEv ? '🌙' : '☀️';
        const batchName = isEv ? 'Evening' : 'Morning';
        const timeText = s.timeUnknown ? 'Time not recorded' : s.time;
        const badgeCls = isEv ? 'ah-batch-pill ah-batch-evening' : 'ah-batch-pill ah-batch-morning';
        return `
          <div class="ah-day-log-row">
            <span class="${badgeCls}">${icon} ${batchName}</span>
            <span class="ah-day-log-time">${timeText}</span>
          </div>
        `;
      }).join('');
      logBox.innerHTML = `
        <div class="ah-day-log-header">
          <span class="ah-day-log-date">${dateLabel}</span>
          <span class="ah-day-log-count">${sessions.length} ${sessions.length === 1 ? 'visit' : 'visits'}</span>
        </div>
        ${rowsHtml}
      `;
      logBox.classList.remove('hidden');
    }

    function renderAttendanceHistoryDrawer() {
      if (!_ahDrawerMemberId) return;
      const member = (allMembers || []).find(m => m.id === _ahDrawerMemberId || m.memberId === _ahDrawerMemberId);
      if (!member) return;

      const now = new Date();
      const curYear = now.getFullYear();
      const curMonth = now.getMonth();
      if (_ahDrawerYear === null || _ahDrawerMonth === null) {
        _ahDrawerYear = curYear;
        _ahDrawerMonth = curMonth;
      }

      const todayStr = getAttendanceTodayIso();
      const timings = getBatchTimings();

      // Header
      const name = String(member.name || 'Member').trim();
      const avatarEl = document.getElementById('ah-drawer-avatar');
      if (avatarEl) {
        avatarEl.textContent = name ? name[0].toUpperCase() : 'M';
        avatarEl.style.background = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#2563EB';
      }
      const nameEl = document.getElementById('ah-drawer-name');
      if (nameEl) nameEl.textContent = name;
      const phoneEl = document.getElementById('ah-drawer-phone');
      if (phoneEl) {
        const cleanPhone = String(member.phone || member.phoneNumber || member.mobile || '').trim();
        phoneEl.textContent = cleanPhone ? (cleanPhone.startsWith('+') ? cleanPhone : `+91 ${cleanPhone}`) : '+91 —';
      }
      const idEl = document.getElementById('ah-drawer-member-id');
      if (idEl) idEl.textContent = member.memberId || member.id || 'GYM-0000';

      const statusBadge = document.getElementById('ah-drawer-status-badge');
      if (statusBadge) {
        const active = isMemberActive(member);
        statusBadge.textContent = active ? 'ACTIVE' : 'EXPIRED';
        statusBadge.className = active ? 'ah-badge-active' : 'ah-badge-expired';
      }

      // Month label & Next button guard (no future months)
      const monthStartDate = new Date(_ahDrawerYear, _ahDrawerMonth, 1);
      const monthLabelEl = document.getElementById('ah-month-label');
      if (monthLabelEl) {
        monthLabelEl.textContent = monthStartDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      }
      const nextBtn = document.getElementById('ah-month-next');
      if (nextBtn) {
        nextBtn.disabled = (_ahDrawerYear > curYear) || (_ahDrawerYear === curYear && _ahDrawerMonth >= curMonth);
      }

      // Build month attendance map: dateIso -> sessions[]
      const monthPrefix = `${_ahDrawerYear}-${String(_ahDrawerMonth + 1).padStart(2, '0')}-`;
      const datesSet = getMemberAttendanceDatesSet(member);
      const monthSessionsMap = new Map();
      let morningVisits = 0;
      let eveningVisits = 0;
      const flatVisits = [];

      datesSet.forEach(dateIso => {
        if (!dateIso.startsWith(monthPrefix)) return;
        const sessions = getMemberSessionsForDate(member, dateIso, timings);
        if (sessions.length === 0) return;
        monthSessionsMap.set(dateIso, sessions);
        sessions.forEach(s => {
          if (s.session === 'evening') eveningVisits++;
          else morningVisits++;
          flatVisits.push({ dateIso, ...s });
        });
      });

      const daysPresent = monthSessionsMap.size;
      const totalVisits = morningVisits + eveningVisits;

      const statDaysEl = document.getElementById('ah-stat-days');
      const statMorningEl = document.getElementById('ah-stat-morning');
      const statEveningEl = document.getElementById('ah-stat-evening');
      const statTotalEl = document.getElementById('ah-stat-total');
      if (statDaysEl) statDaysEl.textContent = String(daysPresent);
      if (statMorningEl) statMorningEl.textContent = String(morningVisits);
      if (statEveningEl) statEveningEl.textContent = String(eveningVisits);
      if (statTotalEl) statTotalEl.textContent = String(totalVisits);

      // Build interactive Mon–Sun Calendar Grid
      const gridEl = document.getElementById('ah-calendar-grid');
      if (gridEl) {
        const daysInMonth = new Date(_ahDrawerYear, _ahDrawerMonth + 1, 0).getDate();
        const firstDow = (new Date(_ahDrawerYear, _ahDrawerMonth, 1).getDay() + 6) % 7; // Mon=0 .. Sun=6
        const cells = [];

        for (let i = 0; i < firstDow; i++) {
          cells.push('<div class="ah-cal-spacer"></div>');
        }

        for (let day = 1; day <= daysInMonth; day++) {
          const dateIso = `${monthPrefix}${String(day).padStart(2, '0')}`;
          const sessions = monthSessionsMap.get(dateIso) || [];
          const hasM = sessions.some(s => s.session === 'morning');
          const hasE = sessions.some(s => s.session === 'evening');
          const isFuture = dateIso > todayStr;
          const isTodayCell = dateIso === todayStr;
          const isSelected = Boolean(_ahSelectedDayIso && _ahSelectedDayIso === dateIso && sessions.length > 0);

          let cls = 'ah-cal-cell';
          let dotsHtml = '<span class="ah-cal-dots"></span>';
          let clickable = false;

          if (hasM && hasE) {
            cls += ' ah-cal-both';
            dotsHtml = '<span class="ah-cal-dots"><span class="ah-dot-morning"></span><span class="ah-dot-evening"></span></span>';
            clickable = true;
          } else if (hasM) {
            cls += ' ah-cal-morning';
            dotsHtml = '<span class="ah-cal-dots"><span class="ah-dot-morning"></span></span>';
            clickable = true;
          } else if (hasE) {
            cls += ' ah-cal-evening';
            dotsHtml = '<span class="ah-cal-dots"><span class="ah-dot-evening"></span></span>';
            clickable = true;
          } else if (isFuture) {
            cls += ' ah-cal-future';
          } else {
            cls += ' ah-cal-empty';
          }

          if (isTodayCell) cls += ' ah-cal-today';
          if (isSelected) cls += ' ah-cal-selected';

          if (clickable) {
            cells.push(`<button type="button" onclick="window.selectAttendanceCalendarDay('${dateIso}')" class="${cls}" title="${formatAttendanceDateLabel(dateIso)}"><span>${day}</span>${dotsHtml}</button>`);
          } else {
            cells.push(`<div class="${cls}"><span>${day}</span>${dotsHtml}</div>`);
          }
        }
        gridEl.innerHTML = cells.join('');
      }

      // Update selected day log
      if (_ahSelectedDayIso && monthSessionsMap.has(_ahSelectedDayIso)) {
        renderSelectedAttendanceDayLog(member, _ahSelectedDayIso, monthSessionsMap.get(_ahSelectedDayIso));
      } else {
        _ahSelectedDayIso = '';
        renderSelectedAttendanceDayLog(member, '', []);
      }

      // Chronological list of month's visits (newest date first; Morning before Evening on same day)
      flatVisits.sort((a, b) => {
        if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
        return (a.session === 'evening' ? 1 : 0) - (b.session === 'evening' ? 1 : 0);
      });

      const visitsCountLabel = document.getElementById('ah-visits-count-label');
      if (visitsCountLabel) visitsCountLabel.textContent = `${flatVisits.length} ${flatVisits.length === 1 ? 'visit' : 'visits'}`;

      const visitsListEl = document.getElementById('ah-visits-list');
      if (visitsListEl) {
        if (flatVisits.length === 0) {
          visitsListEl.innerHTML = `<div class="ah-visits-empty">No attendance records in this month</div>`;
        } else {
          visitsListEl.innerHTML = flatVisits.map(v => {
            const isEv = v.session === 'evening';
            const badgeCls = isEv ? 'ah-batch-pill ah-batch-evening' : 'ah-batch-pill ah-batch-morning';
            const timeStr = v.timeUnknown ? 'Recorded' : v.time;
            return `
              <button type="button" onclick="window.selectAttendanceCalendarDay('${v.dateIso}')" class="ah-visit-row">
                <span class="ah-visit-date">${formatAttendanceDateLabel(v.dateIso)}</span>
                <span class="${badgeCls}">${isEv ? '🌙 Evening' : '☀️ Morning'}</span>
                <span class="ah-visit-time">${timeStr}</span>
              </button>
            `;
          }).join('');
        }
      }
    }
    window.renderAttendanceHistoryDrawer = renderAttendanceHistoryDrawer;

    window.openAttendanceHistoryDrawer = function (memberLookupId) {
      if (!memberLookupId) return;
      const member = (allMembers || []).find(m => m.id === memberLookupId || m.memberId === memberLookupId);
      if (!member) {
        showToast('Member not found', 'error');
        return;
      }

      // Close Payment History drawer if open so drawers never overlap
      if (window.currentPaymentHistoryMemberId && typeof window.closePaymentHistoryDrawer === 'function') {
        window.closePaymentHistoryDrawer();
      }

      const now = new Date();
      _ahDrawerMemberId = member.id || member.memberId;
      _ahDrawerYear = now.getFullYear();
      _ahDrawerMonth = now.getMonth();
      const todayStr = getAttendanceTodayIso();
      _ahSelectedDayIso = getMemberAttendanceDatesSet(member).has(todayStr) ? todayStr : '';

      renderAttendanceHistoryDrawer();

      const backdrop = document.getElementById('attendanceHistoryBackdrop');
      const drawer = document.getElementById('attendanceHistoryDrawer');
      if (!backdrop || !drawer) return;

      if (window._ahDrawerCloseTimer) {
        clearTimeout(window._ahDrawerCloseTimer);
        window._ahDrawerCloseTimer = null;
      }

      backdrop.classList.remove('hidden');
      drawer.classList.remove('hidden');
      requestAnimationFrame(() => {
        backdrop.classList.remove('opacity-0');
        backdrop.classList.add('opacity-100');
        drawer.classList.remove('translate-x-full');
        drawer.classList.add('translate-x-0');
      });
      document.body.classList.add('overflow-hidden');
    };

    window.closeAttendanceHistoryDrawer = function () {
      const backdrop = document.getElementById('attendanceHistoryBackdrop');
      const drawer = document.getElementById('attendanceHistoryDrawer');
      if (!backdrop || !drawer) return;

      backdrop.classList.remove('opacity-100');
      backdrop.classList.add('opacity-0');
      drawer.classList.remove('translate-x-0');
      drawer.classList.add('translate-x-full');

      if (window._ahDrawerCloseTimer) {
        clearTimeout(window._ahDrawerCloseTimer);
      }
      window._ahDrawerCloseTimer = setTimeout(() => {
        backdrop.classList.add('hidden');
        drawer.classList.add('hidden');
        const phDrawer = document.getElementById('paymentHistoryDrawer');
        if (!phDrawer || phDrawer.classList.contains('hidden')) {
          document.body.classList.remove('overflow-hidden');
        }
        _ahDrawerMemberId = null;
        _ahSelectedDayIso = '';
        window._ahDrawerCloseTimer = null;
      }, 300);
    };

    window.shiftAttendanceCalendarMonth = function (delta) {
      if (_ahDrawerYear === null || _ahDrawerMonth === null) return;
      const next = new Date(_ahDrawerYear, _ahDrawerMonth + Number(delta || 0), 1);
      const now = new Date();
      if (next.getFullYear() > now.getFullYear() || (next.getFullYear() === now.getFullYear() && next.getMonth() > now.getMonth())) {
        return;
      }
      _ahDrawerYear = next.getFullYear();
      _ahDrawerMonth = next.getMonth();
      _ahSelectedDayIso = '';
      renderAttendanceHistoryDrawer();
    };

    window.selectAttendanceCalendarDay = function (dateIso) {
      if (!dateIso || !_ahDrawerMemberId) return;
      _ahSelectedDayIso = dateIso;
      renderAttendanceHistoryDrawer();
    };

    // ── Smart Notification Bell Engine ────────────────────
    const NOTIF_STORAGE_KEY = 'gympro_read_notifications_v1';
    let _activeNotifFilter = 'all'; // 'all' | 'action'
    let _cachedNotifications = [];

    function escapeNotifHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getNotifTodayKey() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function loadReadNotificationIds(dateKey) {
      const targetKey = dateKey || getNotifTodayKey();
      try {
        const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === targetKey && Array.isArray(parsed.readIds)) {
          return new Set(parsed.readIds.filter(id => typeof id === 'string'));
        }
      } catch (e) { }
      return new Set();
    }

    function saveReadNotificationIds(readSet, dateKey) {
      const targetKey = dateKey || getNotifTodayKey();
      try {
        localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify({
          date: targetKey,
          readIds: Array.from(readSet)
        }));
      } catch (e) { }
    }

    function markNotificationRead(notifId) {
      if (!notifId) return;
      const key = getNotifTodayKey();
      const readSet = loadReadNotificationIds(key);
      if (!readSet.has(notifId)) {
        readSet.add(notifId);
        saveReadNotificationIds(readSet, key);
      }
      renderNotificationDropdown();
    }

    function getMemberJoinDateIso(member) {
      const raw = member?.startDate || member?.joinDate || member?.joinedDate || member?.createdAt || '';
      if (!raw) return '';
      if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.trim())) {
        return raw.trim().slice(0, 10);
      }
      const d = parseAnyDate(raw);
      if (!d || isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function computeSmartNotifications(nowOverride) {
      const now = nowOverride instanceof Date ? nowOverride : new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const todayIsoUtc = now.toISOString().split('T')[0];
      const members = Array.isArray(allMembers) ? allMembers : [];
      const timings = getBatchTimings();
      const readSet = loadReadNotificationIds(todayKey);

      const alerts = [];
      const blockedQrMemberIds = new Set();
      const olderExpired = [];
      let olderDueCount = 0;      // 8..30 days expired (matches Members "Expired" chip)
      let olderInactiveCount = 0; // >30 days expired (matches Members "Inactive (>30d)" chip)
      let todayCheckInsCount = 0;

      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      for (const m of members) {
        if (!m) continue;
        const docId = String(m.id || m.memberId || '').trim();
        if (!docId) continue;
        const name = String(m.name || 'Member').trim() || 'Member';
        const phone = String(m.phone || m.phoneNumber || m.mobile || m.contact || '').trim();
        const planName = String(m.plan || 'Monthly').trim() || 'Monthly';
        const planAmount = safeFinite(
          (typeof resolveMemberPlanAmount === 'function') ? resolveMemberPlanAmount(m) : (m.amount || m.dueAmount || 1500),
          1500
        );

        const expRaw = (m.expiryDate && m.planExpiryDate && m.expiryDate !== m.planExpiryDate)
          ? m.expiryDate
          : (m.expiryDate || m.planExpiryDate || m.expiry || '');
        const expDate = expRaw ? parseAnyDate(expRaw) : null;
        let days = null;
        let expIso = '';
        let expLabel = '—';
        if (expDate && !isNaN(expDate.getTime())) {
          const expZero = new Date(expDate.getFullYear(), expDate.getMonth(), expDate.getDate());
          days = Math.round((expZero.getTime() - todayMidnight.getTime()) / 86400000);
          expIso = `${expDate.getFullYear()}-${String(expDate.getMonth() + 1).padStart(2, '0')}-${String(expDate.getDate()).padStart(2, '0')}`;
          expLabel = expDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        }

        const statusLower = String(m.status || '').toLowerCase().trim();
        const isExpired = (days !== null && days < 0) || statusLower === 'expired' || statusLower === 'inactive';

        const datesSet = getMemberAttendanceDatesSet(m);
        const checkedInToday = datesSet.has(todayIsoUtc) || datesSet.has(todayKey);
        if (checkedInToday) todayCheckInsCount++;

        // 1. Blocked Expired QR Scan (Urgent, Red) — safe live detection from members/{id} check-in log
        if (isExpired && checkedInToday) {
          blockedQrMemberIds.add(docId);
          const scanDateKey = datesSet.has(todayIsoUtc) ? todayIsoUtc : todayKey;
          const sessions = getMemberSessionsForDate(m, scanDateKey, timings);
          const lastSession = sessions.length > 0 ? sessions[sessions.length - 1] : null;
          const attemptTime = (lastSession && !lastSession.timeUnknown && lastSession.time !== '—') ? lastSession.time : 'today';
          const sessionTag = sessions.map(s => s.session).join('+') || 'scan';
          const id = `blocked_qr:${docId}:${todayKey}:${sessionTag}`;
          alerts.push({
            id,
            priority: 0,
            sortOrder: days !== null ? Math.abs(days) : 0,
            actionNeeded: true,
            tone: 'red',
            icon: '🚫',
            title: `Blocked QR: ${name}`,
            subtitle: days !== null && days < 0
              ? `Expired ${Math.abs(days)}d ago · Attempted at ${attemptTime}`
              : `Plan expired · Attempted at ${attemptTime}`,
            unread: !readSet.has(id),
            memberId: docId,
            actions: [
              { key: 'add_fees', label: 'Add Fees', style: 'danger' }
            ]
          });
          continue;
        }

        // 2. Recently Expired (1–7 days ago) vs Older Expired (>7 days, grouped)
        if (isExpired && days !== null && days < 0) {
          const daysAgo = Math.abs(days);
          if (daysAgo <= 7) {
            const id = `expired_recent:${docId}:${expIso || daysAgo}`;
            alerts.push({
              id,
              priority: 2,
              sortOrder: daysAgo,
              actionNeeded: true,
              tone: 'red',
              icon: '⚠️',
              title: `${name} expired`,
              subtitle: `${daysAgo === 1 ? 'Expired yesterday' : `Expired ${daysAgo} days ago`} · ${formatRupee(planAmount)}`,
              unread: !readSet.has(id),
              memberId: docId,
              actions: [
                { key: 'add_fees', label: 'Add Fees', style: 'danger' }
              ]
            });
          } else {
            olderExpired.push(m);
            if (days < -30) olderInactiveCount++;
            else olderDueCount++;
          }
          continue;
        }

        if (isExpired) {
          olderExpired.push(m);
          olderDueCount++;
          continue;
        }

        // 3. Expiring Soon (0–7 days left; 0–3 days highlighted urgent)
        if (days !== null && days >= 0 && days <= 7) {
          const isUrgent = days <= 3;
          const id = `expiring:${docId}:${expIso}:${isUrgent ? 'u' : 's'}`;
          alerts.push({
            id,
            priority: isUrgent ? 1 : 3,
            sortOrder: days,
            actionNeeded: true,
            tone: 'amber',
            icon: isUrgent ? '🔥' : '⏳',
            title: days === 0 ? `${name} expires today` : `${name} expires in ${days}d`,
            subtitle: `${isUrgent ? 'Urgent renewal · ' : ''}${expLabel} · ${formatRupee(planAmount)}`,
            unread: !readSet.has(id),
            memberId: docId,
            memberName: name,
            memberPhone: phone,
            expLabel,
            planAmount,
            actions: [
              { key: 'whatsapp_renew', label: 'WhatsApp', style: 'whatsapp' },
              { key: 'renew', label: 'Renew', style: 'primary' }
            ]
          });
        }

        // 4. Absent Active Members (7+ days since latest check-in, or join date if no check-in exists yet)
        if (!checkedInToday) {
          const sortedDates = Array.from(datesSet)
            .filter(d => d <= todayIsoUtc || d <= todayKey)
            .sort()
            .reverse();
          const hasCheckIn = sortedDates.length > 0;
          const lastActivityIso = hasCheckIn ? sortedDates[0] : getMemberJoinDateIso(m);
          if (lastActivityIso && /^\d{4}-\d{2}-\d{2}$/.test(lastActivityIso)) {
            const [ay, am, ad] = lastActivityIso.split('-').map(Number);
            const lastDate = new Date(ay, am - 1, ad);
            if (!isNaN(lastDate.getTime())) {
              const daysAbsent = Math.round((todayMidnight.getTime() - lastDate.getTime()) / 86400000);
              if (daysAbsent >= 7) {
                const id = `absent:${docId}:${lastActivityIso}`;
                alerts.push({
                  id,
                  priority: 6,
                  sortOrder: -daysAbsent, // longer absence first
                  actionNeeded: false,
                  tone: 'sky',
                  icon: '👋',
                  title: `${name} absent ${daysAbsent}d`,
                  subtitle: hasCheckIn
                    ? `Last seen ${formatAttendanceShortDateLabel(lastActivityIso)} · ${planName}`
                    : `Joined ${formatAttendanceShortDateLabel(lastActivityIso)} · No visits yet`,
                  unread: !readSet.has(id),
                  memberId: docId,
                  actions: [
                    { key: 'whatsapp_miss', label: 'WhatsApp', style: 'whatsapp' },
                    { key: 'calendar', label: 'Calendar', style: 'neutral' }
                  ]
                });
              }
            }
          }
        }
      }

      // Grouped Older Expired Summary (>7 days expired -> ONE clean row)
      if (olderExpired.length > 0) {
        const subParts = [];
        if (olderDueCount > 0) subParts.push(`${olderDueCount} expired (8–30d)`);
        if (olderInactiveCount > 0) subParts.push(`${olderInactiveCount} inactive (>30d)`);
        const targetFilter = olderDueCount > 0 ? 'due' : 'inactive';
        const id = `expired_group:${todayKey}`;
        alerts.push({
          id,
          priority: 4,
          sortOrder: 0,
          actionNeeded: true,
          tone: 'red',
          icon: '📋',
          title: `${olderExpired.length} expired ${olderExpired.length === 1 ? 'member' : 'members'} pending follow-up`,
          subtitle: subParts.join(' · ') || 'Review overdue plans in Members',
          unread: !readSet.has(id),
          targetFilter,
          actions: [
            { key: 'view_expired', label: 'View', style: 'danger' }
          ]
        });
      }

      // 5. Daily Closing Reminder (within 60 mins of batchTimings.eveningEnd, default >= 21:00)
      const eveningEndMins = timeStrToMinutes(timings.eveningEnd) ?? (22 * 60);
      const reminderStartMins = eveningEndMins - 60;
      const nowMins = now.getHours() * 60 + now.getMinutes();
      if (nowMins >= reminderStartMins) {
        const todayCollected = typeof total === 'function'
          ? total(getMergedTodayTransactions(allTransactions, members))
          : 0;
        const id = `daily_closing:${todayKey}`;
        alerts.push({
          id,
          priority: 5,
          sortOrder: 0,
          actionNeeded: false,
          tone: 'green',
          icon: '📊',
          title: 'Daily summary ready',
          subtitle: `${todayCheckInsCount} ${todayCheckInsCount === 1 ? 'check-in' : 'check-ins'}, ${formatRupee(todayCollected)} collected today`,
          unread: !readSet.has(id),
          actions: [
            { key: 'send_report', label: 'Send Report', style: 'whatsapp' }
          ]
        });
      }

      alerts.sort((a, b) => (a.priority - b.priority) || (a.sortOrder - b.sortOrder) || a.title.localeCompare(b.title));
      return alerts;
    }
    window.computeSmartNotifications = computeSmartNotifications;

    function renderNotificationDropdown() {
      const badgeEl = document.getElementById('notification-count-badge');
      const unreadPillEl = document.getElementById('notif-unread-pill');
      const markAllBtn = document.getElementById('notif-mark-all-btn');
      const countAllEl = document.getElementById('notif-count-all');
      const countActionEl = document.getElementById('notif-count-action');
      const filterAllBtn = document.getElementById('notif-filter-all');
      const filterActionBtn = document.getElementById('notif-filter-action');
      const listEl = document.getElementById('notif-list');

      const allAlerts = _cachedNotifications;
      const actionAlerts = allAlerts.filter(a => a.actionNeeded);
      const unreadCount = allAlerts.filter(a => a.unread).length;

      if (badgeEl) {
        if (unreadCount > 0) {
          badgeEl.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
          badgeEl.classList.remove('hidden');
        } else {
          badgeEl.textContent = '0';
          badgeEl.classList.add('hidden');
        }
      }

      if (unreadPillEl) {
        if (unreadCount > 0) {
          unreadPillEl.textContent = `${unreadCount} unread`;
          unreadPillEl.classList.remove('hidden');
        } else {
          unreadPillEl.classList.add('hidden');
        }
      }

      if (markAllBtn) {
        markAllBtn.disabled = unreadCount === 0;
      }

      if (countAllEl) countAllEl.textContent = String(allAlerts.length);
      if (countActionEl) countActionEl.textContent = String(actionAlerts.length);
      if (filterAllBtn) filterAllBtn.classList.toggle('is-active', _activeNotifFilter === 'all');
      if (filterActionBtn) filterActionBtn.classList.toggle('is-active', _activeNotifFilter === 'action');

      if (!listEl) return;
      const visibleAlerts = _activeNotifFilter === 'action' ? actionAlerts : allAlerts;

      if (visibleAlerts.length === 0) {
        listEl.innerHTML = `
          <div class="notif-empty">
            <div class="notif-empty-icon">✓</div>
            <p class="notif-empty-title">All caught up!</p>
            <p class="notif-empty-sub">${_activeNotifFilter === 'action' ? 'No urgent actions right now.' : 'No alerts need your attention.'}</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = visibleAlerts.map(item => {
        const toneCls = item.tone === 'red'
          ? 'notif-icon-red'
          : (item.tone === 'amber' ? 'notif-icon-amber' : (item.tone === 'sky' ? 'notif-icon-sky' : 'notif-icon-green'));
        const safeId = escapeNotifHtml(item.id);
        const actionsHtml = (item.actions || []).map(act => {
          const styleCls = act.style === 'danger'
            ? 'notif-act-danger'
            : (act.style === 'whatsapp' ? 'notif-act-whatsapp' : (act.style === 'neutral' ? 'notif-act-neutral' : 'notif-act-primary'));
          return `<button type="button" class="notif-act-btn ${styleCls}" onclick="window.handleNotificationAction('${safeId}', '${escapeNotifHtml(act.key)}')">${escapeNotifHtml(act.label)}</button>`;
        }).join('');

        return `
          <div class="notif-row ${item.unread ? 'is-unread' : ''}">
            <div class="notif-icon ${toneCls}">${item.icon}</div>
            <div class="notif-content">
              <div class="notif-row-top">
                <p class="notif-row-title" title="${escapeNotifHtml(item.title)}">${escapeNotifHtml(item.title)}</p>
                ${item.unread ? '<span class="notif-unread-dot" aria-label="Unread"></span>' : ''}
              </div>
              <p class="notif-row-sub" title="${escapeNotifHtml(item.subtitle)}">${escapeNotifHtml(item.subtitle)}</p>
              ${actionsHtml ? `<div class="notif-row-actions">${actionsHtml}</div>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    function refreshSmartNotifications(nowOverride) {
      _cachedNotifications = computeSmartNotifications(nowOverride);
      renderNotificationDropdown();
    }
    window.refreshSmartNotifications = refreshSmartNotifications;

    window.toggleNotificationDropdown = function (event) {
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      const dropdown = document.getElementById('notification-dropdown');
      const bellBtn = document.getElementById('notification-bell-btn');
      if (!dropdown) return;
      const isHidden = dropdown.classList.contains('hidden');
      if (isHidden) {
        refreshSmartNotifications();
        dropdown.classList.remove('hidden');
        if (bellBtn) bellBtn.setAttribute('aria-expanded', 'true');
      } else {
        window.closeNotificationDropdown();
      }
    };

    window.closeNotificationDropdown = function () {
      const dropdown = document.getElementById('notification-dropdown');
      const bellBtn = document.getElementById('notification-bell-btn');
      if (dropdown) dropdown.classList.add('hidden');
      if (bellBtn) bellBtn.setAttribute('aria-expanded', 'false');
    };

    window.setNotificationFilter = function (filter) {
      _activeNotifFilter = filter === 'action' ? 'action' : 'all';
      renderNotificationDropdown();
    };

    window.markAllNotificationsRead = function () {
      const key = getNotifTodayKey();
      const readSet = loadReadNotificationIds(key);
      _cachedNotifications.forEach(item => {
        readSet.add(item.id);
        item.unread = false;
      });
      saveReadNotificationIds(readSet, key);
      renderNotificationDropdown();
    };

    window.handleNotificationAction = function (notifId, actionKey) {
      const item = _cachedNotifications.find(n => n.id === notifId);
      if (item) {
        item.unread = false;
        markNotificationRead(item.id);
      }
      window.closeNotificationDropdown();
      if (!item) return;

      if (actionKey === 'add_fees' || actionKey === 'renew') {
        if (typeof window.openMemberRenewDrawer === 'function') {
          window.openMemberRenewDrawer(item.memberId);
        }
      } else if (actionKey === 'whatsapp_renew') {
        if (typeof window.sendWhatsAppReminder === 'function') {
          window.sendWhatsAppReminder(item.memberName, item.memberPhone, item.expLabel, item.planAmount);
        }
      } else if (actionKey === 'whatsapp_miss') {
        if (typeof window.sendMissedReminderWhatsApp === 'function') {
          window.sendMissedReminderWhatsApp(item.memberId);
        }
      } else if (actionKey === 'calendar') {
        if (typeof window.openAttendanceHistoryDrawer === 'function') {
          window.openAttendanceHistoryDrawer(item.memberId);
        }
      } else if (actionKey === 'view_expired') {
        if (typeof switchView === 'function') {
          switchView('members', true);
        }
        if (typeof window.filterMembersByStatus === 'function') {
          window.filterMembersByStatus(item.targetFilter || 'due');
        }
      } else if (actionKey === 'send_report') {
        if (typeof window.sendDailyReportToOwner === 'function') {
          window.sendDailyReportToOwner();
        }
      }
    };

    // Close notification dropdown on outside click
    document.addEventListener('click', function (e) {
      const wrap = document.getElementById('notif-bell-wrap');
      const dropdown = document.getElementById('notification-dropdown');
      if (!dropdown || dropdown.classList.contains('hidden')) return;
      if (wrap && !wrap.contains(e.target)) {
        window.closeNotificationDropdown();
      }
    });

    // Keep Daily Closing Reminder timely (re-check once per minute)
    setInterval(() => {
      if (typeof refreshSmartNotifications === 'function') {
        refreshSmartNotifications();
      }
    }, 60000);

    window.toggleNotYetSection = function () {
      const content = document.getElementById('att-out-content');
      const chevron = document.getElementById('att-out-chevron');
      if (!content) return;
      const isHidden = content.classList.contains('hidden');
      if (isHidden) {
        content.classList.remove('hidden');
        if (chevron) chevron.style.transform = 'rotate(0deg)';
      } else {
        content.classList.add('hidden');
        if (chevron) chevron.style.transform = 'rotate(-90deg)';
      }
    };

    // ── Gym QR Code & Standee Modal Logic ──────────────────
    let gymQrCodeInstance = null;

    function getDefaultQrUrl() {
      if (window.location.protocol === 'file:') {
        return 'https://progymsystem.vercel.app/checkin.html';
      }
      try {
        return new URL('checkin.html', window.location.href).href;
      } catch (e) {
        return 'https://progymsystem.vercel.app/checkin.html';
      }
    }

    function renderGymQrCode(url) {
      const container = document.getElementById('gym-qr-canvas');
      if (!container) return;
      container.innerHTML = '';

      if (typeof QRCode !== 'undefined') {
        try {
          gymQrCodeInstance = new QRCode(container, {
            text: url,
            width: 200,
            height: 200,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: (typeof QRCode.CorrectLevel !== 'undefined' && QRCode.CorrectLevel.H) ? QRCode.CorrectLevel.H : 2
          });
          return;
        } catch (qrErr) {
          console.warn('QRCode library render warning, using fallback image:', qrErr);
        }
      }

      // High-resolution fallback QR code image
      const fallbackImg = document.createElement('img');
      fallbackImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
      fallbackImg.alt = 'Gym Check-in QR Code';
      fallbackImg.className = 'w-[200px] h-[200px] object-contain rounded-lg';
      fallbackImg.crossOrigin = 'anonymous';
      container.appendChild(fallbackImg);
    }

    window.openQrCodeModal = function () {
      const modal = document.getElementById('qrCodeModal');
      if (!modal) return;

      // Sync gym profile in standee preview
      const profile = (typeof gymProfile !== 'undefined' && gymProfile) ? gymProfile : (window.gymProfile || {});
      const nameEl = document.getElementById('qr-modal-gym-name');
      if (nameEl) nameEl.textContent = profile.gymName || 'GymPro Fitness';

      const logoContainer = document.getElementById('qr-modal-gym-logo');
      if (logoContainer) {
        const photo = profile.photoBase64 || profile.photoUrl || '';
        if (photo) {
          logoContainer.innerHTML = `<img src="${photo}" class="w-full h-full object-cover rounded-xl" alt="Gym Logo">`;
        } else {
          logoContainer.innerHTML = `<div class="w-full h-full rounded-xl bg-gradient-to-tr from-[#FF8A3D] to-[#F04A00] flex items-center justify-center text-white font-black text-lg">⚡</div>`;
        }
      }

      // Set URL into input
      const urlInput = document.getElementById('qr-target-url');
      let targetUrl = (urlInput && urlInput.value.trim()) ? urlInput.value.trim() : getDefaultQrUrl();
      if (urlInput) urlInput.value = targetUrl;

      // Render the QR code
      renderGymQrCode(targetUrl);

      // Open modal with smooth fade/scale
      modal.classList.remove('hidden');
      requestAnimationFrame(() => {
        modal.classList.remove('opacity-0');
        const dialog = modal.querySelector('.modal-dialog-content');
        if (dialog) {
          dialog.classList.remove('scale-95');
          dialog.classList.add('scale-100');
        }
      });
    };

    window.closeQrCodeModal = function () {
      const modal = document.getElementById('qrCodeModal');
      if (!modal) return;
      modal.classList.add('opacity-0');
      const dialog = modal.querySelector('.modal-dialog-content');
      if (dialog) {
        dialog.classList.add('scale-95');
        dialog.classList.remove('scale-100');
      }
      setTimeout(() => modal.classList.add('hidden'), 200);
    };

    window.updateQrCodeFromInput = function () {
      const urlInput = document.getElementById('qr-target-url');
      const val = urlInput ? urlInput.value.trim() : '';
      if (!val) {
        if (typeof showToast === 'function') showToast('Please enter a valid URL', 'warning');
        return;
      }
      renderGymQrCode(val);
      if (typeof showToast === 'function') showToast('QR Code updated!', 'success');
    };

    window.downloadQrPng = function () {
      const container = document.getElementById('gym-qr-canvas');
      if (!container) return;
      let canvas = container.querySelector('canvas');
      let dataUrl = '';
      if (canvas) {
        try {
          dataUrl = canvas.toDataURL('image/png');
        } catch (e) {
          console.warn('Canvas toDataURL failed:', e);
        }
      }
      if (!dataUrl) {
        const img = container.querySelector('img');
        if (img && img.src) dataUrl = img.src;
      }
      if (!dataUrl) {
        if (typeof showToast === 'function') showToast('QR Code is generating, please wait...', 'warning');
        return;
      }

      const link = document.createElement('a');
      link.download = 'gym-checkin-qr.png';
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (typeof showToast === 'function') showToast('QR Code downloaded as gym-checkin-qr.png', 'success');
    };

    window.printQrPoster = function () {
      const container = document.getElementById('gym-qr-canvas');
      let qrImgSrc = '';
      const canvas = container ? container.querySelector('canvas') : null;
      if (canvas) {
        try {
          qrImgSrc = canvas.toDataURL('image/png');
        } catch (e) { }
      }
      if (!qrImgSrc && container) {
        const img = container.querySelector('img');
        if (img && img.src) qrImgSrc = img.src;
      }

      const id = getGymWhiteLabelIdentity();
      const gymName = id.gymName;
      const logoSrc = id.logoSrc;
      const contactLine = [id.gymPhone, id.gymAddress].filter(Boolean).join(' · ');

      const printWindow = window.open('', '_blank', 'width=750,height=950');
      if (!printWindow) {
        alert('Please allow popups to open and print the reception standee.');
        return;
      }

      printWindow.document.open();
      printWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Gym Check-In Standee — ${gymName}</title>
  <style>
    @page { size: A4 portrait; margin: 15mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: #fff; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .standee-card {
      width: 100%;
      max-width: 480px;
      border: 3px solid #0F172A;
      border-radius: 28px;
      padding: 40px 32px;
      text-align: center;
      background: #ffffff;
      box-shadow: 0 10px 30px rgba(0,0,0,0.06);
    }
    .logo-container {
      margin-bottom: 16px;
      display: flex;
      justify-content: center;
    }
    .gym-logo {
      width: 64px;
      height: 64px;
      border-radius: 16px;
      object-fit: cover;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }
    .logo-fallback {
      width: 60px;
      height: 60px;
      border-radius: 16px;
      background: linear-gradient(135deg, #FF8A3D, #F04A00);
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      font-size: 28px;
    }
    .gym-name {
      font-size: 26px;
      font-weight: 800;
      color: #0F172A;
      letter-spacing: -0.5px;
      text-transform: uppercase;
      margin-bottom: 8px;
    }
    .badge {
      display: inline-block;
      padding: 4px 14px;
      border-radius: 9999px;
      background: #ECFDF5;
      color: #059669;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1px;
      text-transform: uppercase;
      border: 1px solid #A7F3D0;
      margin-bottom: 24px;
    }
    .title {
      font-size: 32px;
      font-weight: 900;
      color: #0F172A;
      margin-bottom: 20px;
      letter-spacing: -0.5px;
    }
    .qr-box {
      background: #ffffff;
      padding: 16px;
      border-radius: 24px;
      display: inline-block;
      border: 2px dashed #CBD5E1;
      margin-bottom: 20px;
    }
    .qr-img {
      width: 240px;
      height: 240px;
      display: block;
    }
    .instructions {
      font-size: 15px;
      color: #475569;
      font-weight: 600;
      line-height: 1.5;
      max-width: 320px;
      margin: 0 auto 24px auto;
    }
    .footer-note {
      font-size: 11px;
      color: #94A3B8;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      font-weight: 700;
      border-top: 1px solid #F1F5F9;
      padding-top: 18px;
    }
  </style>
</head>
<body>
  <div class="standee-card">
    <div class="logo-container">
      ${logoSrc ? `<img src="${logoSrc}" class="gym-logo" alt="${gymName}">` : `<div class="logo-fallback">⚡</div>`}
    </div>
    <div class="gym-name">${gymName}</div>
    <div class="badge">● Live Entrance Check-In</div>
    <div class="title">Scan to Check In</div>
    <div class="qr-box">
      ${qrImgSrc ? `<img src="${qrImgSrc}" class="qr-img" alt="QR Code">` : `<div style="width:240px;height:240px;display:flex;align-items:center;justify-content:center;color:#64748B;">QR Code</div>`}
    </div>
    <div class="instructions">Open camera or tap NFC card on your phone to record your workout attendance</div>
    <div class="footer-note">${contactLine ? `${gymName} · ${contactLine}` : `⚡ ${gymName}`}</div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 350);
    };
  <\/script>
</body>
</html>`);
      printWindow.document.close();
    };

    // Close QR / Batch Timings modal / Attendance drawer / Notification dropdown on Escape key
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (typeof window.closeNotificationDropdown === 'function') {
          window.closeNotificationDropdown();
        }
        const ahDrawer = document.getElementById('attendanceHistoryDrawer');
        if (ahDrawer && !ahDrawer.classList.contains('hidden')) {
          window.closeAttendanceHistoryDrawer();
        }
        const btModal = document.getElementById('batchTimingsModal');
        if (btModal && !btModal.classList.contains('hidden')) {
          window.closeBatchTimingsModal();
        }
        const qrModal = document.getElementById('qrCodeModal');
        if (qrModal && !qrModal.classList.contains('hidden')) {
          window.closeQrCodeModal();
        }
      }
    });

    // ── Members Directory Table Logic (Members Tab) ───────
    let membersTabSearchQuery = '';

    let currentMembersStatusFilter = 'all';

    const avatarColorMap = {
      'priya': '#0EA5A4',
      'dev yadav': '#E11D74',
      'dhruv': '#2F6BFF',
      'naitik rajawat': '#E11D48'
    };
    const avatarColorPalette = ['#0EA5A4', '#E11D74', '#2F6BFF', '#E11D48', '#FF6A1F', '#7C3AED'];

    function getAvatarColor(name) {
      const lower = (name || '').toLowerCase().trim();
      if (avatarColorMap[lower]) return avatarColorMap[lower];
      let h = 0;
      for (let i = 0; i < lower.length; i++) h = lower.charCodeAt(i) + ((h << 5) - h);
      return avatarColorPalette[Math.abs(h) % avatarColorPalette.length];
    }

    window.filterMembersByStatus = function (status) {
      currentMembersStatusFilter = status;
      document.querySelectorAll('#chips .chip').forEach(btn => {
        if (btn.getAttribute('data-filter') === status) {
          btn.classList.add('on');
        } else {
          btn.classList.remove('on');
        }
      });
      filterMembersDirectory(membersTabSearchQuery);
    };

    function renderMembersDirectoryTable(membersList) {
      const list = Array.isArray(membersList) ? membersList : (Array.isArray(allMembers) ? allMembers : []);
      const totalCount = list.length;

      const countEl = document.getElementById('members-tab-count');
      if (countEl) countEl.textContent = totalCount;

      const sidebarCountEl = document.getElementById('sidebar-members-badge');
      if (sidebarCountEl) sidebarCountEl.textContent = totalCount;

      // Update chip counts
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      let activeCount = 0;
      let soonCount = 0;
      let dueCount = 0;
      let inactiveCount = 0;

      list.forEach(m => {
        const expiryStr = (m.expiryDate && m.planExpiryDate && m.expiryDate !== m.planExpiryDate)
          ? m.expiryDate : (m.expiryDate || m.planExpiryDate || m.expiry || '');
        if (!expiryStr) {
          dueCount++;
          return;
        }
        let expDate = null;
        if (typeof expiryStr.toDate === 'function') expDate = expiryStr.toDate();
        else if (expiryStr.seconds) expDate = new Date(expiryStr.seconds * 1000);
        else expDate = new Date(expiryStr);

        if (expDate && !isNaN(expDate.getTime())) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          const days = Math.round((expZero.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (days < -30) inactiveCount++;
          else if (days < 0) dueCount++;
          else if (days <= 7) soonCount++;
          else activeCount++;
        } else {
          activeCount++;
        }
      });

      const cAll = document.getElementById('chip-count-all');
      const cActive = document.getElementById('chip-count-active');
      const cSoon = document.getElementById('chip-count-soon');
      const cDue = document.getElementById('chip-count-due');
      const cInactive = document.getElementById('chip-count-inactive');
      if (cAll) cAll.textContent = totalCount;
      if (cActive) cActive.textContent = activeCount;
      if (cSoon) cSoon.textContent = soonCount;
      if (cDue) cDue.textContent = dueCount;
      if (cInactive) cInactive.textContent = inactiveCount;

      filterMembersDirectory(membersTabSearchQuery);
    }

    function filterMembersDirectory(query) {
      membersTabSearchQuery = (query || '').toLowerCase().trim();
      const queryDigits = membersTabSearchQuery.replace(/\D/g, '');

      const membersToFilter = Array.isArray(allMembers) ? allMembers : [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const filtered = membersToFilter.filter(m => {
        // Status filtering
        if (currentMembersStatusFilter !== 'all') {
          const expiryStr = (m.expiryDate && m.planExpiryDate && m.expiryDate !== m.planExpiryDate)
            ? m.expiryDate : (m.expiryDate || m.planExpiryDate || m.expiry || '');
          let mStatus = 'active';
          if (!expiryStr) {
            mStatus = 'due';
          } else {
            let expDate = null;
            if (typeof expiryStr.toDate === 'function') expDate = expiryStr.toDate();
            else if (expiryStr.seconds) expDate = new Date(expiryStr.seconds * 1000);
            else expDate = new Date(expiryStr);

            if (expDate && !isNaN(expDate.getTime())) {
              const expZero = new Date(expDate);
              expZero.setHours(0, 0, 0, 0);
              const days = Math.round((expZero.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
              if (days < -30) mStatus = 'inactive';
              else if (days < 0) mStatus = 'due';
              else if (days <= 7) mStatus = 'soon';
              else mStatus = 'active';
            }
          }
          if (currentMembersStatusFilter !== mStatus) return false;
        }

        // Search filtering
        if (!membersTabSearchQuery) return true;
        const name = (m.name || '').toLowerCase();
        const rawPhone = String(m.phone || m.phoneNumber || m.mobile || m.contact || '');
        const phone = rawPhone.toLowerCase();
        const phoneDigits = rawPhone.replace(/\D/g, '');
        const memberId = String(m.memberId || m.id || '').toLowerCase();

        return name.includes(membersTabSearchQuery) ||
          phone.includes(membersTabSearchQuery) ||
          (queryDigits.length > 0 && phoneDigits.includes(queryDigits)) ||
          memberId.includes(membersTabSearchQuery);
      });

      const rankedFiltered = membersTabSearchQuery
        ? sortMembersBySearchRank(filtered, membersTabSearchQuery)
        : filtered;

      renderMembersDirectoryRows(rankedFiltered);
    }

    function renderMembersDirectoryRows(list) {
      const container = document.getElementById('members-directory-body');
      if (!container) return;

      if (!list || list.length === 0) {
        container.innerHTML = `
          <div style="padding: 48px 16px; text-align: center; color: var(--muted);">
            <p style="font-weight: 600; font-size: 15px; color: var(--ink);">No members found</p>
            <p style="font-size: 13px; margin-top: 4px;">${membersTabSearchQuery ? `No members match "${membersTabSearchQuery}"` : 'No members found in this status category'}</p>
          </div>`;
        return;
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const items = list.map(m => {
        const memberId = m.memberId || m.id || 'GYM-NEW';
        const name = String(m.name || '').trim() || 'Member';
        const initial = name[0].toUpperCase();
        const rawPhone = String(m.phone || m.phoneNumber || m.mobile || m.contact || '').trim();
        const phoneDigits = rawPhone.replace(/\D/g, '');
        const displayPhone = phoneDigits.length === 10
          ? `+91 ${phoneDigits}`
          : (phoneDigits ? (rawPhone.startsWith('+') ? rawPhone : `+91 ${rawPhone}`) : '—');

        const expiryStr = (m.expiryDate && m.planExpiryDate && m.expiryDate !== m.planExpiryDate)
          ? m.expiryDate : (m.expiryDate || m.planExpiryDate || m.expiry || '');
        let daysRemaining = null;
        let expDateFormatted = '—';
        let status = 'active'; // 'due' | 'soon' | 'active'

        if (expiryStr) {
          let expDate = null;
          if (typeof expiryStr.toDate === 'function') expDate = expiryStr.toDate();
          else if (expiryStr.seconds) expDate = new Date(expiryStr.seconds * 1000);
          else expDate = new Date(expiryStr);

          if (expDate && !isNaN(expDate.getTime())) {
            expDateFormatted = expDate.toLocaleDateString('en-GB', {
              day: '2-digit', month: 'short', year: 'numeric'
            });
            const expZero = new Date(expDate);
            expZero.setHours(0, 0, 0, 0);
            daysRemaining = Math.round((expZero.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

            if (daysRemaining < 0) status = 'due';
            else if (daysRemaining <= 7) status = 'soon';
            else status = 'active';
          } else {
            expDateFormatted = String(expiryStr);
            status = 'active';
          }
        } else {
          status = 'due';
        }

        const safeName = (name || '').replace(/'/g, "\\'");
        const safePhone = (displayPhone || '').replace(/'/g, "\\'");
        const safePlan = (m.plan || 'Monthly').replace(/'/g, "\\'");

        let pillHtml = '';
        let daysText = '';

        if (status === 'active') {
          pillHtml = '<span class="inline-flex items-center justify-center px-2.5 py-1 text-xs font-bold bg-green-100 text-green-700 rounded-full">ACTIVE</span>';
          daysText = Number.isFinite(daysRemaining) ? `${daysRemaining} days left` : 'Active';
        } else if (status === 'soon') {
          pillHtml = '<span class="inline-flex items-center justify-center px-2.5 py-1 text-xs font-bold bg-amber-100 text-amber-700 rounded-full">EXPIRING SOON</span>';
          daysText = Number.isFinite(daysRemaining) ? `${daysRemaining} days left` : 'Expiring soon';
        } else {
          pillHtml = '<span class="inline-flex items-center justify-center px-2.5 py-1 text-xs font-bold bg-red-100 text-red-700 rounded-full">EXPIRED</span>';
          daysText = 'Expired';
        }

        const color = getAvatarColor(name);
        const planText = m.plan || 'Monthly';
        const safeDocId = String(m.id || memberId).replace(/'/g, "\\'");
        const planAmount = safeFinite(resolveMemberPlanAmount(m), 0);

        // Desktop Table Row (md:table view)
        const desktopRow = `
        <tr class="hover:bg-gray-50 transition-colors">
          <!-- ID -->
          <td class="px-4 py-2 whitespace-nowrap">
            <span class="text-xs font-medium text-blue-600 bg-blue-50 px-2 py-1 rounded-full">${memberId}</span>
          </td>

          <!-- Name & Plan -->
          <td class="px-4 py-2 whitespace-nowrap cursor-pointer hover:bg-gray-50 transition-colors group" onclick="window.openPaymentHistoryDrawer('${safeDocId}')" title="Click to view payment history">
            <div class="flex items-center gap-3">
              <div class="flex-shrink-0 w-8 h-8 rounded-full text-white flex items-center justify-center font-bold text-sm" style="background: ${color};">${initial}</div>
              <div>
                <div class="flex items-center gap-1.5">
                  <p class="text-sm font-semibold text-gray-900 group-hover:text-blue-600 transition-colors">${name}</p>
                  <svg class="w-3.5 h-3.5 text-gray-400 group-hover:text-blue-500 transition-colors shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                  </svg>
                </div>
                <p class="text-xs text-gray-500">${planText}</p>
              </div>
            </div>
          </td>

          <!-- Phone -->
          <td class="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900 font-sans">
            ${displayPhone}
          </td>

          <!-- Expiry -->
          <td class="px-4 py-2 whitespace-nowrap">
            <p class="text-sm font-semibold text-gray-900 font-sans">${expDateFormatted}</p>
            <p class="text-xs ${status === 'due' ? 'text-red-500 font-medium' : (status === 'soon' ? 'text-amber-500 font-medium' : 'text-gray-500')}">${daysText}</p>
          </td>

          <!-- Status -->
          <td class="px-4 py-2 whitespace-nowrap text-center">
            ${pillHtml}
          </td>

          <!-- Actions (Fixed width container for Calendar/WhatsApp/Renew/Edit/Delete) -->
          <td class="px-4 py-2 whitespace-nowrap">
            <div class="flex items-center justify-end gap-1.5 w-60 ml-auto">
              ${buildAttendanceHistoryIconBtnHtml(safeDocId, safeName)}
              ${status !== 'active' ? `
              <button type="button" onclick="sendWhatsAppReminder('${safeName}', '${safePhone}', '${expDateFormatted}', ${planAmount})" class="p-1.5 text-green-500 hover:text-green-700 hover:bg-green-50 rounded-md transition-colors cursor-pointer" title="Send WhatsApp Reminder">
                <svg class="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3.1.8.8-3-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1s-.7.8-.8 1c-.1.1-.3.2-.5.1a6.6 6.6 0 0 1-2-1.3 7.3 7.3 0 0 1-1.4-1.8c-.1-.2 0-.4.1-.5l.4-.5c.1-.1.2-.3.3-.4a.4.4 0 0 0 0-.4l-.8-2c-.2-.5-.4-.4-.5-.4h-.5a1 1 0 0 0-.7.3A3.1 3.1 0 0 0 7 8.2a5.4 5.4 0 0 0 1.1 2.9 12.3 12.3 0 0 0 4.8 4.2c.7.3 1.2.5 1.6.6a3.8 3.8 0 0 0 1.8.1 3 3 0 0 0 2-1.4 2.5 2.5 0 0 0 .2-1.4c-.1-.1-.3-.2-.5-.3z"/></svg>
              </button>` : ''}
              <button type="button" onclick="window.openMemberRenewDrawer('${safeDocId}')" class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-lg shadow-sm shadow-blue-500/30 ring-1 ring-blue-500/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0" title="Add Fees">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
                <span>Add Fees</span>
              </button>
              <button type="button" onclick="openEditMemberModal('${m.id || memberId}', '${safePhone}')" class="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer" title="Edit Member">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
              </button>
              <button type="button" onclick="window.deleteMember('${m.id || memberId}', '${safeName}')" class="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer" title="Delete Member">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
              </button>
            </div>
          </td>
        </tr>`;

        // Mobile Card (block md:hidden view)
        const mobileCard = `
        <div class="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-sm space-y-3">
          <!-- Top Row: Member Name & ID at top left, Status Badge at top right -->
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0 cursor-pointer group" onclick="window.openPaymentHistoryDrawer('${safeDocId}')" title="Click to view payment history">
              <div class="w-10 h-10 rounded-full flex items-center justify-center font-bold text-white text-sm shrink-0" style="background: ${color};">
                ${initial}
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <h4 class="text-base font-bold text-gray-900 group-hover:text-blue-600 transition-colors truncate tracking-tight leading-snug">${name}</h4>
                  <svg class="w-3.5 h-3.5 text-gray-400 group-hover:text-blue-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                  </svg>
                </div>
                <span class="inline-block text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md mt-0.5 tracking-wide">${memberId}</span>
              </div>
            </div>
            <div class="shrink-0 pt-0.5">
              ${pillHtml}
            </div>
          </div>

          <!-- Middle: Phone number, Plan type, Expiry Date stacked cleanly -->
          <div class="pt-2.5 border-t border-slate-100 space-y-2 text-sm">
            <div class="flex items-center justify-between text-slate-600">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-400">Phone</span>
              <span class="font-medium text-slate-800 font-sans">${displayPhone}</span>
            </div>
            <div class="flex items-center justify-between text-slate-600">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-400">Plan</span>
              <span class="font-semibold text-slate-800">${planText}</span>
            </div>
            <div class="flex items-center justify-between text-slate-600">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-400">Expiry Date</span>
              <div class="text-right">
                <span class="font-medium text-slate-800 font-sans">${expDateFormatted}</span>
                ${daysText ? `<span class="text-xs ml-1 font-semibold ${status === 'due' ? 'text-red-600' : (status === 'soon' ? 'text-amber-600' : 'text-slate-500')}">(${daysText})</span>` : ''}
              </div>
            </div>
          </div>

          <!-- Bottom: Action buttons (Calendar, Add Fees, WhatsApp, Edit, Delete) in a flex row -->
          <div class="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 flex-wrap">
            ${buildAttendanceHistoryIconBtnHtml(safeDocId, safeName)}
            <button type="button" onclick="window.openMemberRenewDrawer('${safeDocId}')" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-lg shadow-sm shadow-blue-500/30 ring-1 ring-blue-500/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0" title="Add Fees">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
              <span>Add Fees</span>
            </button>
            ${status !== 'active' ? `
            <button type="button" onclick="sendWhatsAppReminder('${safeName}', '${safePhone}', '${expDateFormatted}', ${planAmount})" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 active:scale-95 rounded-lg transition-all cursor-pointer shadow-xs" title="Send WhatsApp Reminder">
              <svg class="w-3.5 h-3.5 fill-current text-emerald-600" viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3.1.8.8-3-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1s-.7.8-.8 1c-.1.1-.3.2-.5.1a6.6 6.6 0 0 1-2-1.3 7.3 7.3 0 0 1-1.4-1.8c-.1-.2 0-.4.1-.5l.4-.5c.1-.1.2-.3.3-.4a.4.4 0 0 0 0-.4l-.8-2c-.2-.5-.4-.4-.5-.4h-.5a1 1 0 0 0-.7.3A3.1 3.1 0 0 0 7 8.2a5.4 5.4 0 0 0 1.1 2.9 12.3 12.3 0 0 0 4.8 4.2c.7.3 1.2.5 1.6.6a3.8 3.8 0 0 0 1.8.1 3 3 0 0 0 2-1.4 2.5 2.5 0 0 0 .2-1.4c-.1-.1-.3-.2-.5-.3z"/></svg>
              <span>WhatsApp</span>
            </button>` : ''}
            <button type="button" onclick="openEditMemberModal('${m.id || memberId}', '${safePhone}')" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 active:scale-95 rounded-lg transition-all cursor-pointer shadow-xs" title="Edit Member">
              <svg class="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              <span>Edit</span>
            </button>
            <button type="button" onclick="window.deleteMember('${m.id || memberId}', '${safeName}')" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 active:scale-95 rounded-lg transition-all cursor-pointer shadow-xs" title="Delete Member">
              <svg class="w-3.5 h-3.5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              <span>Delete</span>
            </button>
          </div>
        </div>`;

        return { desktopRow, mobileCard };
      });

      const desktopRowsHtml = items.map(i => i.desktopRow).join('');
      const mobileCardsHtml = items.map(i => i.mobileCard).join('');

      container.innerHTML = `
        <!-- Desktop View (md:table / md:block) -->
        <div class="hidden md:block overflow-x-auto w-full">
          <table class="w-full text-left border-collapse" style="min-width: 760px;">
            <thead class="text-xs uppercase text-gray-400 bg-gray-50 border-y border-gray-100">
              <tr>
                <th class="py-2 px-4">Member ID</th>
                <th class="py-2 px-4">Name</th>
                <th class="py-2 px-4">Phone</th>
                <th class="py-2 px-4">Plan expiry</th>
                <th class="py-2 px-4 text-center">Status</th>
                <th class="w-60 py-2 px-4 text-right"></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 bg-white">
              ${desktopRowsHtml}
            </tbody>
          </table>
        </div>

        <!-- Mobile View (block md:hidden) -->
        <div class="block md:hidden space-y-3 w-full">
          ${mobileCardsHtml}
        </div>
      `;
    }

    window.renderMembersDirectoryTable = renderMembersDirectoryTable;
    window.updateDashboardMembers = updateDashboardMembers;
    window.updateDashboardTransactions = updateDashboardTransactions;

    // ── Plans & Packages Management Logic ─────────────────
    function isPersonalTrainingPlanName(nameStr) {
      const name = String(nameStr || '').trim().toLowerCase();
      return name.includes('personal training') || /\bpt\b/.test(name);
    }

    function getPlanCategoryRank(plan) {
      const cat = String(plan?.category || '').trim().toLowerCase();
      if (!cat) {
        return isPersonalTrainingPlanName(plan?.name) ? 1 : 0;
      }
      if (cat.includes('personal training') || cat.includes('training') || /\bpt\b/.test(cat)) {
        return 1;
      }
      if (cat.includes('membership')) {
        return 0;
      }
      return isPersonalTrainingPlanName(plan?.name) ? 1 : 2;
    }

    function getPlanSortDurationValue(plan) {
      const days = safeFinite(plan?.durationDays, 0);
      if (days > 0) return days;
      const months = safeFinite(plan?.durationMonths, 0);
      if (months > 0) return months * 30;
      return 0;
    }

    function comparePlans(a, b) {
      const rankDiff = getPlanCategoryRank(a) - getPlanCategoryRank(b);
      if (rankDiff !== 0) return rankDiff;
      const durDiff = getPlanSortDurationValue(a) - getPlanSortDurationValue(b);
      if (durDiff !== 0) return durDiff;
      const priceDiff = safeFinite(a?.price, 0) - safeFinite(b?.price, 0);
      if (priceDiff !== 0) return priceDiff;
      return String(a?.name || '').localeCompare(String(b?.name || ''));
    }

    function sortPlansList(plansList) {
      return [...(Array.isArray(plansList) ? plansList : [])].sort(comparePlans);
    }
    window.sortPlansList = sortPlansList;

    function updatePlansState(plansList) {
      allPlans = sortPlansList(plansList);
      window.allPlans = allPlans;
      try {
        localStorage.setItem('gympro_plans', JSON.stringify(allPlans));
      } catch (e) { }

      const activePlans = allPlans.filter(p => (p.status === 'active' || p.isActive === true) && p.status !== 'inactive');
      const inactivePlans = allPlans.filter(p => p.status === 'inactive' || p.isActive === false);

      const activeCountEl = document.getElementById('plans-active-count');
      if (activeCountEl) activeCountEl.textContent = activePlans.length;

      const chipAllEl = document.getElementById('chip-plans-all');
      if (chipAllEl) chipAllEl.textContent = allPlans.length;

      const chipActiveEl = document.getElementById('chip-plans-active');
      if (chipActiveEl) chipActiveEl.textContent = activePlans.length;

      const chipInactiveEl = document.getElementById('chip-plans-inactive');
      if (chipInactiveEl) chipInactiveEl.textContent = inactivePlans.length;

      renderPlansTable(allPlans);
      syncPlanDropdowns(activePlans);
      if (document.getElementById('reports-view') && !document.getElementById('reports-view').classList.contains('hidden') && typeof window.renderReportsView === 'function') {
        window.renderReportsView();
      }
    }
    window.updatePlansState = updatePlansState;

    function renderPlansTable(plansList) {
      const container = document.getElementById('plans-table-container');
      if (!container) return;

      const filter = window.activePlanFilter || 'all';
      const list = sortPlansList(plansList).filter(p => {
        const isActive = (p.status === 'active' || p.isActive === true) && p.status !== 'inactive';
        if (filter === 'active') return isActive;
        if (filter === 'inactive') return !isActive;
        return true;
      });

      if (!list || list.length === 0) {
        container.innerHTML = `
          <div class="py-12 text-center text-slate-500">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center mb-3">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"></path>
              </svg>
            </div>
            <p class="font-semibold text-base text-slate-800">No packages found</p>
            <p class="text-xs text-slate-400 mt-1">
              ${filter === 'all' ? 'Get started by creating your first gym package.' : 'No plans match this status filter.'}
            </p>
            ${filter === 'all' ? `
            <button type="button" onclick="window.openPlanModal()" class="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-sm cursor-pointer">
              + New Plan
            </button>` : ''}
          </div>
        `;
        return;
      }

      const desktopRows = list.map(p => {
        const isActive = (p.status === 'active' || p.isActive === true) && p.status !== 'inactive';
        const isPT = String(p.category || '').toLowerCase().includes('training') || String(p.category || '').toLowerCase().includes('pt');
        const categoryBadge = isPT
          ? `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">Personal Training</span>`
          : `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">Membership</span>`;

        const statusBadge = isActive
          ? `<button type="button" onclick="window.togglePlanStatus('${p.id}')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer" title="Click to toggle status"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Active</button>`
          : `<button type="button" onclick="window.togglePlanStatus('${p.id}')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200 transition-colors cursor-pointer" title="Click to toggle status"><span class="w-1.5 h-1.5 rounded-full bg-gray-400"></span>Inactive</button>`;

        const safeDuration = safeFinite(p?.durationMonths, 0);
        const durationText = safeDuration > 0 ? `${safeDuration} ${safeDuration === 1 ? 'Month' : 'Months'}` : '—';
        const planTitle = String(p?.name || '').trim() || 'Membership Plan';
        const planPriceVal = Math.max(0, safeFinite(p?.price, 0));
        const safeName = planTitle.replace(/'/g, "\\'");

        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3.5 pr-4">
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-lg ${isPT ? 'bg-purple-50 text-purple-600 border border-purple-200' : 'bg-blue-50 text-blue-600 border border-blue-200'} flex items-center justify-center text-xs font-bold shrink-0">
                  ${isPT ? 'PT' : 'M'}
                </div>
                <div>
                  <p class="text-sm font-bold text-gray-900">${planTitle}</p>
                </div>
              </div>
            </td>
            <td class="py-3.5 pr-4">${categoryBadge}</td>
            <td class="py-3.5 pr-4 text-sm font-medium text-gray-800 font-sans">${durationText}</td>
            <td class="py-3.5 pr-4 text-sm font-bold text-gray-900 font-mono">${formatRupee(planPriceVal)}</td>
            <td class="py-3.5 pr-4">${statusBadge}</td>
            <td class="py-3.5 text-right">
              <div class="flex items-center justify-end gap-1.5">
                <button type="button" onclick="window.openPlanModal('${p.id}')" class="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer" title="Edit Plan">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                </button>
                <button type="button" onclick="window.deletePlan('${p.id}', '${safeName}')" class="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer" title="Delete Plan">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      const mobileCards = list.map(p => {
        const isActive = (p.status === 'active' || p.isActive === true) && p.status !== 'inactive';
        const isPT = String(p.category || '').toLowerCase().includes('training') || String(p.category || '').toLowerCase().includes('pt');
        const safeDuration = safeFinite(p?.durationMonths, 0);
        const durationText = safeDuration > 0 ? `${safeDuration} ${safeDuration === 1 ? 'Month' : 'Months'}` : '—';
        const planTitle = String(p?.name || '').trim() || 'Membership Plan';
        const planPriceVal = Math.max(0, safeFinite(p?.price, 0));
        const safeName = planTitle.replace(/'/g, "\\'");

        return `
          <div class="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-sm space-y-3">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h4 class="text-base font-bold text-gray-900">${planTitle}</h4>
                <div class="mt-1 flex items-center gap-2">
                  <span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${isPT ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}">
                    ${p.category || 'Membership'}
                  </span>
                  <span class="text-xs text-gray-500 font-medium">${durationText}</span>
                </div>
              </div>
              <button type="button" onclick="window.togglePlanStatus('${p.id}')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 text-gray-500 border border-gray-200'} cursor-pointer">
                <span class="w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}"></span>
                ${isActive ? 'Active' : 'Inactive'}
              </button>
            </div>
            <div class="pt-2 border-t border-slate-100 flex items-center justify-between">
              <div>
                <p class="text-[11px] uppercase tracking-wider text-gray-400 font-semibold">Price</p>
                <p class="text-base font-bold text-gray-900 font-mono">${formatRupee(planPriceVal)}</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="window.openPlanModal('${p.id}')" class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                  <span>Edit</span>
                </button>
                <button type="button" onclick="window.deletePlan('${p.id}', '${safeName}')" class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      container.innerHTML = `
        <!-- Desktop Table View -->
        <div class="hidden md:block overflow-x-auto w-full">
          <table class="w-full text-left border-collapse" style="min-width: 680px;">
            <thead>
              <tr class="border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-gray-500 font-sans">
                <th class="pb-3 pr-4">PACKAGE NAME</th>
                <th class="pb-3 pr-4">CATEGORY</th>
                <th class="pb-3 pr-4">DURATION</th>
                <th class="pb-3 pr-4">PRICE</th>
                <th class="pb-3 pr-4">STATUS</th>
                <th class="pb-3 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 font-sans">
              ${desktopRows}
            </tbody>
          </table>
        </div>

        <!-- Mobile Card View -->
        <div class="block md:hidden space-y-3">
          ${mobileCards}
        </div>
      `;
    }
    window.renderPlansTable = renderPlansTable;

    window.filterPlansTable = function (filter) {
      window.activePlanFilter = filter;
      document.querySelectorAll('#plan-filter-chips .chip').forEach(c => {
        if (c.getAttribute('data-plan-filter') === filter) {
          c.classList.add('on');
        } else {
          c.classList.remove('on');
        }
      });
      renderPlansTable(allPlans);
    };

    function syncPlanDropdowns(plansList) {
      const activePlans = sortPlansList(plansList).filter(p => (p.status === 'active' || p.isActive === true) && p.status !== 'inactive');

      // 1. Sync Renew Plan Select in Payment History Drawer (#ph-renew-plan-select)
      const renewSelect = document.getElementById('ph-renew-plan-select');
      if (renewSelect) {
        const currentVal = renewSelect.value;
        renewSelect.innerHTML = activePlans.map(p => {
          const pName = String(p?.name || '').trim() || 'Plan';
          const pPrice = Math.max(0, safeFinite(p?.price, 0));
          const pMonths = Math.max(1, safeFinite(p?.durationMonths, 1));
          return `<option value="${pName}" data-months="${pMonths}" data-price="${pPrice}">${pName} — ${formatRupee(pPrice)}</option>`;
        }).join('');
        if (activePlans.some(p => p.name === currentVal)) {
          renewSelect.value = currentVal;
        } else if (activePlans.length > 0) {
          renewSelect.value = activePlans[0].name;
        }
        if (typeof window.updateDrawerRenewPreview === 'function') {
          window.updateDrawerRenewPreview(false);
        }
      }

      // 2. Sync Add Member Modal Plan Select (#member-plan)
      const memberPlanSelect = document.getElementById('member-plan');
      if (memberPlanSelect) {
        const currentVal = memberPlanSelect.value;
        memberPlanSelect.innerHTML = activePlans.map(p => {
          const pName = String(p?.name || '').trim() || 'Plan';
          const pPrice = Math.max(0, safeFinite(p?.price, 0));
          const pMonths = Math.max(1, safeFinite(p?.durationMonths, 1));
          return `<option value="${pName}" data-months="${pMonths}" data-price="${pPrice}" class="bg-neutral-900 text-white">${pName} - ${formatRupee(pPrice)}</option>`;
        }).join('');
        if (activePlans.some(p => p.name === currentVal)) {
          memberPlanSelect.value = currentVal;
        } else if (activePlans.length > 0) {
          memberPlanSelect.value = activePlans[0].name;
        }
        if (typeof window.onPlanChange === 'function') {
          window.onPlanChange();
        }
      }

      // 3. Sync Edit Member Modal Plan Select (#edit-member-plan)
      const editPlanSelect = document.getElementById('edit-member-plan');
      if (editPlanSelect) {
        const currentVal = editPlanSelect.value;
        editPlanSelect.innerHTML = activePlans.map(p => {
          const pName = String(p?.name || '').trim() || 'Plan';
          const pPrice = Math.max(0, safeFinite(p?.price, 0));
          const pMonths = Math.max(1, safeFinite(p?.durationMonths, 1));
          return `<option value="${pName}" data-months="${pMonths}" data-price="${pPrice}" class="bg-neutral-900 text-white">${pName} - ${formatRupee(pPrice)}</option>`;
        }).join('');
        if (currentVal) {
          if (!activePlans.some(p => p.name === currentVal)) {
            const legacyOpt = document.createElement('option');
            legacyOpt.value = currentVal;
            legacyOpt.textContent = `${currentVal} (Current)`;
            legacyOpt.className = 'bg-neutral-900 text-white';
            editPlanSelect.appendChild(legacyOpt);
          }
          editPlanSelect.value = currentVal;
        }
      }
    }
    window.syncPlanDropdowns = syncPlanDropdowns;

    window.openPlanModal = function (planId = null) {
      const modal = document.getElementById('planModal');
      const card = document.getElementById('planModalCard');
      const titleEl = document.getElementById('plan-modal-title');
      const subtitleEl = document.getElementById('plan-modal-subtitle');
      const editIdEl = document.getElementById('plan-edit-id');
      const nameEl = document.getElementById('plan-name');
      const catEl = document.getElementById('plan-category');
      const durEl = document.getElementById('plan-duration');
      const priceEl = document.getElementById('plan-price');
      const toggleEl = document.getElementById('plan-status-toggle');
      const statusTextEl = document.getElementById('plan-status-text');
      const submitTextEl = document.getElementById('btn-submit-plan-text');

      if (!modal || !card) return;

      if (planId) {
        const p = (allPlans || []).find(x => x.id === planId);
        if (p) {
          if (titleEl) titleEl.textContent = 'Edit Plan';
          if (subtitleEl) subtitleEl.textContent = `Update configuration for "${p.name}"`;
          if (editIdEl) editIdEl.value = p.id;
          if (nameEl) nameEl.value = p.name || '';
          if (catEl) catEl.value = p.category || 'Membership';
          if (durEl) durEl.value = p.durationMonths ?? 1;
          if (priceEl) priceEl.value = p.price ?? 0;
          const isActive = (p.status === 'active' || p.isActive === true) && p.status !== 'inactive';
          if (toggleEl) toggleEl.checked = isActive;
          if (statusTextEl) {
            statusTextEl.textContent = isActive ? 'Active' : 'Inactive';
            statusTextEl.className = isActive ? 'ml-2.5 text-xs font-bold text-emerald-400' : 'ml-2.5 text-xs font-bold text-neutral-400';
          }
          if (submitTextEl) submitTextEl.textContent = 'Update Plan';
        }
      } else {
        if (titleEl) titleEl.textContent = 'Create New Plan';
        if (subtitleEl) subtitleEl.textContent = 'Configure package pricing, duration, and status';
        if (editIdEl) editIdEl.value = '';
        if (nameEl) nameEl.value = '';
        if (catEl) catEl.value = 'Membership';
        if (durEl) durEl.value = '1';
        if (priceEl) priceEl.value = '1500';
        if (toggleEl) toggleEl.checked = true;
        if (statusTextEl) {
          statusTextEl.textContent = 'Active';
          statusTextEl.className = 'ml-2.5 text-xs font-bold text-emerald-400';
        }
        if (submitTextEl) submitTextEl.textContent = 'Save Plan';
      }

      modal.classList.remove('hidden');
      requestAnimationFrame(() => {
        modal.classList.remove('opacity-0');
        modal.classList.add('opacity-100');
        card.classList.remove('scale-95');
        card.classList.add('scale-100');
      });
      document.body.classList.add('overflow-hidden');
    };

    window.closePlanModal = function () {
      const modal = document.getElementById('planModal');
      const card = document.getElementById('planModalCard');
      if (modal && card) {
        modal.classList.remove('opacity-100');
        modal.classList.add('opacity-0');
        card.classList.remove('scale-100');
        card.classList.add('scale-95');
        setTimeout(() => {
          modal.classList.add('hidden');
          document.body.classList.remove('overflow-hidden');
        }, 200);
      }
    };

    window.onPlanStatusToggleChange = function (el) {
      const statusText = document.getElementById('plan-status-text');
      const statusDesc = document.getElementById('plan-status-desc');
      if (el.checked) {
        if (statusText) {
          statusText.textContent = 'Active';
          statusText.className = 'ml-2.5 text-xs font-bold text-emerald-400';
        }
        if (statusDesc) statusDesc.textContent = 'Active (Visible in dropdowns across the app)';
      } else {
        if (statusText) {
          statusText.textContent = 'Inactive';
          statusText.className = 'ml-2.5 text-xs font-bold text-neutral-400';
        }
        if (statusDesc) statusDesc.textContent = 'Inactive (Hidden from member registration and renewal forms)';
      }
    };

    window.handlePlanSubmit = async function (event) {
      if (event && event.preventDefault) event.preventDefault();

      const editId = (document.getElementById('plan-edit-id')?.value || '').trim();
      const name = (document.getElementById('plan-name')?.value || '').trim();
      const category = (document.getElementById('plan-category')?.value || 'Membership').trim();
      const durationMonths = parseInt(document.getElementById('plan-duration')?.value, 10) || 1;
      const price = parseInt(document.getElementById('plan-price')?.value, 10) || 0;
      const isActive = document.getElementById('plan-status-toggle')?.checked ?? true;
      const status = isActive ? 'active' : 'inactive';

      if (!name) {
        showToast('Please enter a plan name', 'error');
        return;
      }

      const btnSubmit = document.getElementById('btn-submit-plan');
      const btnText = document.getElementById('btn-submit-plan-text');
      if (btnSubmit) btnSubmit.disabled = true;
      if (btnText) btnText.textContent = 'Saving...';

      try {
        if (editId) {
          // Update existing plan
          if (isFirebaseLive && db && !editId.startsWith('default-')) {
            await updateDoc(doc(db, "plans", editId), {
              name,
              category,
              durationMonths,
              price,
              status,
              isActive,
              updatedAt: serverTimestamp()
            });
          }
          const idx = allPlans.findIndex(p => p.id === editId);
          if (idx !== -1) {
            allPlans[idx] = { ...allPlans[idx], name, category, durationMonths, price, status, isActive };
          }
          updatePlansState(allPlans);
          showToast(`Plan "${name}" updated successfully!`, 'success');
        } else {
          // Create new plan
          let newId = 'plan-' + Date.now();
          if (isFirebaseLive && db) {
            const docRef = await addDoc(collection(db, "plans"), {
              name,
              category,
              durationMonths,
              price,
              status,
              isActive,
              createdAt: serverTimestamp()
            });
            newId = docRef.id;
          }
          allPlans.push({
            id: newId,
            name,
            category,
            durationMonths,
            price,
            status,
            isActive
          });
          allPlans.sort(comparePlans);
          updatePlansState(allPlans);
          showToast(`Plan "${name}" created successfully!`, 'success');
        }
        window.closePlanModal();
      } catch (err) {
        console.error("Plan save error:", err);
        showToast("Error saving plan: " + err.message, "error");
      } finally {
        if (btnSubmit) btnSubmit.disabled = false;
        if (btnText) btnText.textContent = editId ? 'Update Plan' : 'Save Plan';
      }
    };

    window.deletePlan = async function (planId, planName) {
      if (!confirm(`Are you sure you want to delete the plan "${planName}"?`)) return;

      try {
        if (isFirebaseLive && db && !planId.startsWith('default-')) {
          await deleteDoc(doc(db, "plans", planId));
        }
        allPlans = allPlans.filter(p => p.id !== planId);
        updatePlansState(allPlans);
        showToast(`Plan "${planName}" deleted successfully!`, 'success');
      } catch (err) {
        console.error("Plan delete error:", err);
        showToast("Error deleting plan: " + err.message, "error");
      }
    };

    window.togglePlanStatus = async function (planId) {
      const plan = allPlans.find(p => p.id === planId);
      if (!plan) return;

      const wasActive = (plan.status === 'active' || plan.isActive === true) && plan.status !== 'inactive';
      const newStatus = wasActive ? 'inactive' : 'active';
      const newIsActive = !wasActive;

      plan.status = newStatus;
      plan.isActive = newIsActive;

      try {
        if (isFirebaseLive && db && !planId.startsWith('default-')) {
          await updateDoc(doc(db, "plans", planId), {
            status: newStatus,
            isActive: newIsActive,
            updatedAt: serverTimestamp()
          });
        }
        updatePlansState(allPlans);
        showToast(`Plan "${plan.name}" is now ${newStatus}!`, 'success');
      } catch (err) {
        console.error("Plan toggle error:", err);
        showToast("Error updating plan status: " + err.message, "error");
      }
    };

    // ── Firestore Setup & Real-Time Listeners ────────────
    function initFirestoreListeners() {
      // 1. Real-time Members listener (Syncs Dashboard and Members Directory)
      onSnapshot(collection(db, "members"), (snapshot) => {
        const loaded = [];
        snapshot.forEach(doc => {
          const d = doc.data();
          // Harmonize expiry fields so planExpiryDate, expiryDate, and expiry stay in sync
          const effectiveExpiry = (d.expiryDate && d.planExpiryDate && d.expiryDate !== d.planExpiryDate)
            ? d.expiryDate
            : (d.expiryDate || d.planExpiryDate || d.expiry || '');

          loaded.push({
            id: doc.id,
            ...d,
            expiryDate: effectiveExpiry,
            planExpiryDate: effectiveExpiry,
            expiry: effectiveExpiry
          });
        });

        // Sort newest first
        loaded.sort((a, b) => {
          const tA = a.createdAt?.seconds || 0;
          const tB = b.createdAt?.seconds || 0;
          return tB - tA;
        });

        updateDashboardMembers(loaded);
      }, (err) => {
        console.error("Firestore members error:", err);
        showToast("Firestore members error: " + err.message, "error");
        updateDashboardMembers([]);
      });

      // 2. Real-time Transactions listener
      onSnapshot(collection(db, "transactions"), (snapshot) => {
        const loadedTx = [];
        snapshot.forEach(doc => {
          const d = doc.data();
          let formattedTime = d.time;
          if (!formattedTime && d.createdAt && d.createdAt.toDate) {
            formattedTime = d.createdAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          }
          loadedTx.push({
            id: doc.id,
            name: d.name,
            memberId: d.memberId || '',
            amount: Number(d.amount) || 0,
            mode: d.mode || 'Cash',
            type: d.type || 'New Membership',
            time: formattedTime || 'Just now',
            paymentDate: d.paymentDate || null,
            timestamp: d.timestamp || null,
            createdAt: d.createdAt || null,
            date: d.date || d.d || iso(new Date()),
            d: d.d || d.date || null
          });
        });

        // Sort newest first chronologically
        const sorted = sortTxNewestFirst(loadedTx);
        updateDashboardTransactions(sorted);
      }, (err) => {
        console.error("Firestore transactions error:", err);
        showToast("Firestore transactions error: " + err.message, "error");
        updateDashboardTransactions([]);
      });

      // 3. Real-time Today's Attendance listener
      const todayDate = new Date().toISOString().split('T')[0];
      const attendanceQuery = query(
        collection(db, "members"),
        where("attendanceHistory", "array-contains", todayDate)
      );

      onSnapshot(attendanceQuery, (snapshot) => {
        const attendanceList = [];
        snapshot.forEach(doc => {
          attendanceList.push({ id: doc.id, ...doc.data() });
        });
        updateTodayAttendanceTable(attendanceList);
      }, (err) => {
        console.error("Firestore attendance error:", err);
        updateTodayAttendanceTable([]);
      });

      // 4. Real-time Plans & Packages listener
      onSnapshot(collection(db, "plans"), async (snapshot) => {
        if (snapshot.empty) {
          console.log("Plans collection empty. Initializing defaults in Firestore...");
          for (const p of DEFAULT_PLANS) {
            try {
              await addDoc(collection(db, "plans"), {
                name: p.name,
                category: p.category,
                durationMonths: p.durationMonths,
                price: p.price,
                status: p.status,
                isActive: p.isActive,
                createdAt: serverTimestamp()
              });
            } catch (err) {
              console.warn("Seeding plan error:", err);
            }
          }
          return;
        }

        const loadedPlans = [];
        snapshot.forEach(docSnap => {
          const d = docSnap.data();
          const planName = d.name || 'Untitled Plan';
          const rawCategory = String(d.category || '').trim();
          const resolvedCategory = rawCategory || (isPersonalTrainingPlanName(planName) ? 'Personal Training' : 'Membership');
          loadedPlans.push({
            id: docSnap.id,
            name: planName,
            category: resolvedCategory,
            durationMonths: Number(d.durationMonths) || 1,
            durationDays: Number(d.durationDays) || 0,
            price: Number(d.price) || 0,
            status: d.status === 'inactive' || d.isActive === false ? 'inactive' : 'active',
            isActive: d.status !== 'inactive' && d.isActive !== false,
            createdAt: d.createdAt || null
          });
        });

        loadedPlans.sort(comparePlans);
        updatePlansState(loadedPlans);
      }, (err) => {
        console.error("Firestore plans error:", err);
        updatePlansState(DEFAULT_PLANS);
      });

      // 5. Real-time Gym Settings (profile doc) listener
      onSnapshot(doc(db, "gymSettings", "profile"), (docSnap) => {
        if (docSnap.exists()) {
          const d = docSnap.data();
          if (typeof updateGymProfileState === 'function') {
            updateGymProfileState(d);
          }
        }
      }, (err) => {
        console.warn("Firestore gymSettings listener error:", err);
      });
    }

    function initDemoState() {
      allMembers = [];
      allTransactions = [];
      window.allMembers = [];
      window.allTransactions = [];
      updateDashboardMembers([]);
      updateDashboardTransactions([]);
      renderActivities();
      updateTodayAttendanceTable([]);

      // Initialize plans in demo mode
      let savedPlans = null;
      try {
        const raw = localStorage.getItem('gympro_plans');
        if (raw) savedPlans = JSON.parse(raw);
      } catch (e) { }
      const plansToUse = Array.isArray(savedPlans) && savedPlans.length > 0 ? savedPlans : DEFAULT_PLANS;
      updatePlansState(plansToUse);

      // Initialize gym profile in demo mode
      let savedSettings = null;
      try {
        const raw = localStorage.getItem('gympro_settings');
        if (raw) savedSettings = JSON.parse(raw);
      } catch (e) { }
      const cachedPhone = localStorage.getItem('gympro_owner_phone') || savedSettings?.ownerWhatsAppNumber || '9845674582';
      if (typeof updateGymProfileState === 'function') {
        updateGymProfileState({
          ownerWhatsAppNumber: cachedPhone,
          gymName: savedSettings?.gymName || 'GymPro',
          adminName: savedSettings?.adminName || 'Admin',
          gymPhone: savedSettings?.gymPhone || '',
          gymAddress: savedSettings?.gymAddress || '',
          photoBase64: savedSettings?.photoBase64 || '',
          photoUrl: savedSettings?.photoUrl || '',
          whatsappReminderTemplate: savedSettings?.whatsappReminderTemplate || DEFAULT_WA_TEMPLATES.en,
          whatsappReminderLang: savedSettings?.whatsappReminderLang || 'en'
        });
      }
    }

    // Clear All Gym Data (Wipes local & Firestore members and transactions)
    window.clearAllGymData = async function () {
      try {
        if (isFirebaseLive && db) {
          const membersSnap = await getDocs(collection(db, "members"));
          for (const d of membersSnap.docs) {
            await deleteDoc(doc(db, "members", d.id));
          }
          const txSnap = await getDocs(collection(db, "transactions"));
          for (const d of txSnap.docs) {
            await deleteDoc(doc(db, "transactions", d.id));
          }
        }
      } catch (err) {
        console.warn("Error clearing Firestore data:", err);
      }
      allMembers = [];
      allTransactions = [];
      window.allMembers = [];
      window.allTransactions = [];
      updateDashboardMembers([]);
      updateDashboardTransactions([]);
      renderActivities();
      updateTodayAttendanceTable([]);
      if (typeof showToast === 'function') {
        showToast("All members and transaction history cleared!", "success");
      }
    };

    // Baseline: Populate sample data immediately so metrics are never empty/0
    initDemoState();

    // ── Initialize App & Authentication Gatekeeper ───────
    try {
      if (firebaseConfig.apiKey && firebaseConfig.apiKey !== "YOUR_API_KEY") {
        const app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        const auth = getAuth();
        window.auth = auth;
        isFirebaseLive = true;
        updateFirebaseStatus(true);

        // Dashboard backdoor lock
        onAuthStateChanged(auth, (user) => {
          if (!user) {
            window.location.replace("login.html");
          }
        });

        // Check Authentication State Immediately
        onAuthStateChanged(auth, (user) => {
          if (user) {
            // User is authenticated! Display user details & remove overlay
            const userEmail = user.email || "admin@gympro.in";
            const userName = user.displayName || userEmail.split('@')[0] || "Admin User";
            const userInitial = userName.charAt(0).toUpperCase();

            const nameEl = document.getElementById('sidebar-user-name');
            const emailEl = document.getElementById('sidebar-user-email');
            const avatarEl = document.getElementById('sidebar-user-avatar');
            const topAvatarEl = document.getElementById('topbar-user-avatar');

            if (nameEl) nameEl.textContent = userName;
            if (emailEl) emailEl.textContent = userEmail;
            if (avatarEl) avatarEl.textContent = userInitial;
            if (topAvatarEl) topAvatarEl.textContent = userInitial;

            // Remove loading overlay smoothly
            const overlay = document.getElementById('auth-guard-overlay');
            if (overlay) overlay.remove();

            // Connect live Firestore listeners for logged in session
            initFirestoreListeners();
          }
        });

        // Safety fallback timeout: remove overlay if auth check hangs or is delayed
        setTimeout(() => {
          const overlay = document.getElementById('auth-guard-overlay');
          if (overlay) {
            console.warn("Auth check timed out or delayed, unlocking interface.");
            overlay.remove();
          }
        }, 3000);
      } else {
        updateFirebaseStatus(false);
        initDemoState();
        const overlay = document.getElementById('auth-guard-overlay');
        if (overlay) overlay.remove();
      }
    } catch (err) {
      console.warn("Firebase initialization skipped, running in Demo Mode:", err);
      updateFirebaseStatus(false);
      initDemoState();
      const overlay = document.getElementById('auth-guard-overlay');
      if (overlay) overlay.remove();
    }

    // ── Form & Modal Functions (Attached to window) ──────
    window.openAddMemberModal = function () {
      const modalTitle = document.querySelector('#addMemberModal h3');
      if (modalTitle) modalTitle.textContent = "Add New Member";
      const btnText = document.getElementById('btn-submit-text');
      if (btnText) btnText.textContent = "Save Member";

      const modal = document.getElementById('addMemberModal');
      const card = document.getElementById('modalCard');
      if (!modal) return;
      const amountInput = document.getElementById('member-amount');
      if (amountInput) amountInput.setAttribute('data-auto', 'true');

      // Auto-fill Start Date input with today's date by default if empty
      const startDateInput = document.getElementById('member-start-date');
      if (startDateInput && !startDateInput.value) {
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm = String(today.getMonth() + 1).padStart(2, '0');
        const dd = String(today.getDate()).padStart(2, '0');
        startDateInput.value = `${yyyy}-${mm}-${dd}`;
      }

      window.onPlanChange();

      modal.classList.remove('hidden');
      setTimeout(() => {
        modal.classList.remove('opacity-0');
        if (card) card.classList.remove('scale-95');
        const nameInput = document.getElementById('member-name');
        if (nameInput) nameInput.focus();
      }, 10);
    };

    window.closeAddMemberModal = function () {
      const modal = document.getElementById('addMemberModal');
      const card = document.getElementById('modalCard');
      if (!modal) return;
      modal.classList.add('opacity-0');
      if (card) card.classList.add('scale-95');
      setTimeout(() => {
        modal.classList.add('hidden');
        const form = document.getElementById('addMemberForm');
        if (form) form.reset();
        const modalTitle = document.querySelector('#addMemberModal h3');
        if (modalTitle) modalTitle.textContent = "Add New Member";
        const btnText = document.getElementById('btn-submit-text');
        if (btnText) btnText.textContent = "Save Member";
        const startDateInput = document.getElementById('member-start-date');
        if (startDateInput) startDateInput.value = '';
      }, 200);
    };

    window.openFirebaseConfigModal = function () {
      const modal = document.getElementById('firebaseConfigModal');
      modal.classList.remove('hidden');
      setTimeout(() => modal.classList.remove('opacity-0'), 10);
    };

    window.closeFirebaseConfigModal = function () {
      const modal = document.getElementById('firebaseConfigModal');
      modal.classList.add('opacity-0');
      setTimeout(() => modal.classList.add('hidden'), 200);
    };

    window.onPlanChange = function () {
      const planSelect = document.getElementById('member-plan');
      if (!planSelect) return;
      const selectedOption = planSelect.options[planSelect.selectedIndex];
      const months = parseInt(selectedOption?.getAttribute('data-months')) || 1;
      const price = parseInt(selectedOption?.getAttribute('data-price')) || 1500;

      // Read Start Date from input (fallback to today if missing)
      const startDateInput = document.getElementById('member-start-date');
      let startObj = new Date();
      if (startDateInput && startDateInput.value) {
        const parts = startDateInput.value.split('-');
        if (parts.length === 3) {
          startObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        } else {
          startObj = new Date(startDateInput.value);
        }
      } else if (startDateInput) {
        const yyyy = startObj.getFullYear();
        const mm = String(startObj.getMonth() + 1).padStart(2, '0');
        const dd = String(startObj.getDate()).padStart(2, '0');
        startDateInput.value = `${yyyy}-${mm}-${dd}`;
      }

      // Add selected months to the chosen Start Date with month-end clamping (no setMonth spillover)
      const expiry = addMonthsClampedDate(startObj, months) || startObj;

      const previewExp = document.getElementById('preview-expiry-date');
      const previewAmt = document.getElementById('preview-plan-amount');
      const amountInput = document.getElementById('member-amount');

      if (previewExp) {
        previewExp.textContent = `${expiry.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} (+${months} ${months === 1 ? 'Month' : 'Months'})`;
      }
      if (previewAmt) {
        previewAmt.textContent = `₹${price.toLocaleString('en-IN')}`;
      }
      if (amountInput && (!amountInput.value || amountInput.getAttribute('data-auto') === 'true')) {
        amountInput.value = price;
        amountInput.setAttribute('data-auto', 'true');
      }
    };

    window.handleMemberSubmit = async function (event) {
      if (event && event.preventDefault) event.preventDefault();

      const btnSubmit = document.getElementById('btn-submit-member');
      const btnText = document.getElementById('btn-submit-text');
      const btnSpinner = document.getElementById('btn-submit-spinner');

      try {
        const name = document.getElementById('member-name').value.trim();
        const phone = document.getElementById('member-phone').value.trim();
        const planSelect = document.getElementById('member-plan');
        const selectedOption = planSelect?.options?.[planSelect.selectedIndex];
        const plan = planSelect ? planSelect.value : '1 Month';
        const amountInput = document.getElementById('member-amount');
        const rawAmountStr = amountInput ? String(amountInput.value).trim() : '';
        const defaultPlanPrice = parseInt(selectedOption?.getAttribute('data-price'), 10) || resolvePlanPrice(plan);
        const amount = rawAmountStr !== '' ? (parseInt(rawAmountStr, 10) || 0) : defaultPlanPrice;
        const paymentModeEl = document.querySelector('input[name="payment-mode"]:checked');
        const paymentMode = paymentModeEl ? paymentModeEl.value : 'Cash';

        if (!name || !phone) {
          showToast('Please enter both name and contact number.', 'error');
          return;
        }

        // 1. Read exact chosen Start Date
        const startDateInput = document.getElementById('member-start-date');
        let startDateStr = '';
        let startObj = new Date();

        if (startDateInput && startDateInput.value) {
          startDateStr = startDateInput.value;
          const parts = startDateStr.split('-');
          if (parts.length === 3) {
            startObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
          } else {
            startObj = new Date(startDateStr);
          }
        } else {
          const yyyy = startObj.getFullYear();
          const mm = String(startObj.getMonth() + 1).padStart(2, '0');
          const dd = String(startObj.getDate()).padStart(2, '0');
          startDateStr = `${yyyy}-${mm}-${dd}`;
        }

        // 2. Calculate planExpiryDate by adding selected months safely with month-end clamping
        const monthsToAdd = parseInt(selectedOption?.getAttribute('data-months'), 10) || getPlanDurationMonths(plan) || 1;

        const expDateObj = addMonthsClampedDate(startDateStr || startObj, monthsToAdd) || startObj;
        const planExpiryDate = formatIsoYmd(expDateObj);

        // Reference Dates
        const now = new Date();
        const currentIsoToday = (typeof window.iso === 'function') ? window.iso(now) : now.toISOString().split('T')[0];
        const todayDateObj = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        // Determine status (expired vs active)
        const expZero = new Date(expDateObj);
        expZero.setHours(0, 0, 0, 0);
        const memberStatus = expZero.getTime() < todayDateObj.getTime() ? 'expired' : 'active';

        // 3. Reject duplicate phone numbers so renewals happen via the side drawer
        const phoneClean = phone.replace(/\D/g, '');
        const last10 = phoneClean.length >= 10 ? phoneClean.slice(-10) : phoneClean;
        const duplicateMember = (allMembers || []).find(m => {
          if (last10.length !== 10) return false;
          const mPhone = String(m.phone || m.phoneNumber || m.mobile || m.contact || '').replace(/\D/g, '').slice(-10);
          return mPhone === last10;
        });
        if (duplicateMember) {
          showToast(`Member "${duplicateMember.name || phone}" already exists — click Add Fees in the drawer to extend.`, 'error');
          return;
        }

        const targetMemberId = `GYM-${Math.floor(1000 + Math.random() * 9000)}`;
        const transactionType = 'New Membership';

        if (btnText) btnText.textContent = "Saving...";
        if (btnSpinner) btnSpinner.classList.remove('hidden');
        if (btnSubmit) btnSubmit.disabled = true;

        const currentTimeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // SMART DATE LOGIC: Compare Start Date to today's current date
        const startMidnight = new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate());
        const isPastMembership = startMidnight.getTime() < todayDateObj.getTime();
        const txDateStr = isPastMembership ? startDateStr : currentIsoToday;

        const newTxDoc = {
          name: name,
          memberId: targetMemberId,
          amount: amount,
          mode: paymentMode,
          type: transactionType,
          time: isPastMembership ? '12:00 PM' : currentTimeStr,
          date: txDateStr,
          d: txDateStr
        };

        const txPaymentDate = isPastMembership
          ? new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate(), 12, 0, 0)
          : new Date();

        const addPaymentHistoryEntry = {
          validFrom: startDateStr,
          validTo: planExpiryDate,
          paymentDate: txPaymentDate,
          timestamp: txPaymentDate,
          amount: amount,
          plan: plan
        };

        // 4. Create Member State (Optimistic update)
        const newMemberDoc = {
          memberId: targetMemberId,
          name: name,
          phone: phone,
          plan: plan,
          startDate: startDateStr,
          planExpiryDate: planExpiryDate,
          expiryDate: planExpiryDate,
          amount: amount,
          paymentMode: paymentMode,
          attendanceHistory: [],
          paymentHistory: [addPaymentHistoryEntry],
          status: memberStatus
        };
        const localMember = { id: phone, ...newMemberDoc };
        allMembers.unshift(localMember);
        updateDashboardMembers([...allMembers]);

        // CONDITIONAL TRANSACTION LOGGING:
        if (isPastMembership) {
          allTransactions.push({ id: `tx-past-${Date.now()}`, ...newTxDoc });
        } else {
          allTransactions.unshift({ id: `tx-${Date.now()}`, ...newTxDoc });
        }
        updateDashboardTransactions([...allTransactions]);

        // Cloud Firestore sync (if connected)
        if (isFirebaseLive && db) {
          try {
            await setDoc(doc(db, "members", phone), {
              ...newMemberDoc,
              createdAt: serverTimestamp()
            });

            await addDoc(collection(db, "transactions"), {
              ...newTxDoc,
              createdAt: serverTimestamp()
            });

            showToast(isPastMembership
              ? `Imported ${name} (${targetMemberId}) with past date ${startDateStr} (excluded from today's cash)!`
              : `Saved ${name} (${targetMemberId}) directly to Cloud Firestore!`, 'success');
          } catch (dbErr) {
            console.error("Firestore write error (saved locally):", dbErr);
            showToast(`Saved ${name} locally (Firestore error: ${dbErr.message})`, 'info');
          }
        } else {
          showToast(isPastMembership
            ? `Imported ${name}! (${targetMemberId}, past date, excluded from today's cash)`
            : `Added ${name}! (${targetMemberId}, saved locally)`, 'success');
        }

        // Add to activity feed
        activities.unshift({
          icon: isPastMembership ? '📥' : '🆕',
          msg: isPastMembership
            ? `<strong>${name}</strong> imported (Past payment on ${startDateStr})`
            : `<strong>${name}</strong> joined — ${plan} plan (₹${amount.toLocaleString('en-IN')})`,
          time: 'Just now',
          color: isPastMembership ? 'gray' : 'indigo'
        });
        renderActivities();

        const form = document.getElementById('addMemberForm');
        if (form) form.reset();
        window.closeAddMemberModal();

        // VIP WhatsApp E-Receipt auto-trigger
        if (typeof window.sendPaymentReceiptWhatsApp === 'function') {
          window.sendPaymentReceiptWhatsApp(name, phone, amount, planExpiryDate);
        }
      } catch (error) {
        console.error("Save member error:", error);
        showToast("Error saving: " + error.message, "error");
      } finally {
        if (btnText) btnText.textContent = "Save Member";
        if (btnSpinner) btnSpinner.classList.add('hidden');
        if (btnSubmit) btnSubmit.disabled = false;
      }
    };

    window.seedFirestoreDemoData = async function () {
      if (!isFirebaseLive || !db) {
        showToast("Please add your Firebase config keys in index.html first to seed Cloud Firestore!", "error");
        return;
      }

      const btn = document.getElementById('btn-seed-data');
      btn.textContent = "Seeding data...";
      btn.disabled = true;

      try {
        for (const m of initialMembersData) {
          const docId = m.phone ? String(m.phone).trim() : (m.memberId || `demo-${Date.now()}`);
          await setDoc(doc(db, "members", docId), {
            ...m,
            createdAt: serverTimestamp()
          });
        }

        for (const t of initialTransactionsData) {
          await addDoc(collection(db, "transactions"), {
            ...t,
            createdAt: serverTimestamp()
          });
        }

        showToast("Successfully seeded 18 members & 11 transactions to Firestore!", "success");
        window.closeFirebaseConfigModal();
      } catch (err) {
        console.error("Seeding error:", err);
        showToast("Seeding failed: " + err.message, "error");
      } finally {
        btn.textContent = "🌱 Seed Sample Data to Firestore";
        btn.disabled = false;
      }
    };

    // ── WhatsApp Membership Reminder Function ────────────
    window.sendWhatsAppReminder = function (nameOrMember, phone, expiryDate, planAmount) {
      const isMemberObj = typeof nameOrMember === 'object' && nameOrMember !== null;
      const rawPhone = isMemberObj
        ? (nameOrMember.phone || nameOrMember.phoneNumber || nameOrMember.mobile || nameOrMember.contact || phone || '')
        : (phone || '');
      const rawName = isMemberObj ? (nameOrMember.name || 'Member') : (nameOrMember || 'Member');
      let rawExpiry = isMemberObj
        ? (nameOrMember.formattedExpiryDate || nameOrMember.expiryDate || nameOrMember.planExpiryDate || nameOrMember.expiry || expiryDate || '—')
        : (expiryDate || '—');

      if (isMemberObj && !nameOrMember.formattedExpiryDate && rawExpiry && rawExpiry !== '—') {
        const parsedExp = typeof rawExpiry.toDate === 'function'
          ? rawExpiry.toDate()
          : (rawExpiry.seconds ? new Date(rawExpiry.seconds * 1000) : (/^\d{4}-\d{2}-\d{2}/.test(String(rawExpiry)) ? new Date(String(rawExpiry).slice(0, 10) + 'T00:00:00') : null));
        if (parsedExp && !isNaN(parsedExp.getTime())) {
          rawExpiry = parsedExp.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
      }

      // Clean and validate 10-digit Indian phone number
      const digits = String(rawPhone).replace(/\D/g, '');
      const cleanPhone = digits.length > 10 ? digits.slice(-10) : digits;

      if (!cleanPhone || cleanPhone.length < 10) {
        showToast(`Invalid or missing phone number for ${rawName} (${rawPhone || 'N/A'})`, 'error');
        return;
      }

      const matchedMember = isMemberObj
        ? nameOrMember
        : (Array.isArray(allMembers)
          ? allMembers.find(m => {
            const mDigits = String(m?.phone || m?.phoneNumber || m?.mobile || m?.contact || '').replace(/\D/g, '');
            const mClean = mDigits.length > 10 ? mDigits.slice(-10) : mDigits;
            if (mClean && mClean === cleanPhone) return true;
            return m?.name && String(m.name).trim().toLowerCase() === String(rawName).trim().toLowerCase();
          })
          : null);

      const formattedExpiryDate = rawExpiry || '—';
      const fallbackPendingAmt = (isMemberObj && Number(nameOrMember.pendingAmount) > 0)
        ? Number(nameOrMember.pendingAmount)
        : ((matchedMember && Number(matchedMember.pendingAmount) > 0 && (planAmount === undefined || planAmount === null)) ? Number(matchedMember.pendingAmount) : null);
      const rawResolvedAmount = fallbackPendingAmt !== null
        ? fallbackPendingAmt
        : resolveMemberPlanAmount(matchedMember, isMemberObj ? (nameOrMember.planAmount ?? planAmount) : planAmount);
      const safePlanAmount = (typeof rawResolvedAmount === 'number' && !isNaN(rawResolvedAmount) && rawResolvedAmount > 0)
        ? rawResolvedAmount
        : (resolvePlanPrice(matchedMember?.plan || matchedMember?.planName, 0) || 1500);

      const member = {
        ...(matchedMember || {}),
        name: rawName,
        planAmount: safePlanAmount
      };

      const autoMessage = buildWhatsAppReminderMessage({
        name: member.name,
        amount: member.planAmount,
        dueDate: formattedExpiryDate
      });
      const whatsappUrl = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(autoMessage)}`;

      window.open(whatsappUrl, '_blank');
      showToast(`Opening WhatsApp reminder for ${member.name}...`, 'success');
    };

    window.handleWhatsAppReminder = window.sendWhatsAppReminder;
    window.sendReminder = window.sendWhatsAppReminder;

    // ── Smart Galla & VIP Auto-Receipts ──────────────────────────────
    function formatReceiptExpiryDate(val) {
      if (!val) return '—';
      if (typeof val === 'string' && /^\d{2}\s+[A-Za-z]{3}\s+\d{4}$/.test(val.trim())) {
        return val.trim();
      }
      const d = (typeof parseHistoryTimestamp === 'function') ? parseHistoryTimestamp(val) : new Date(val);
      if (d && !isNaN(d.getTime()) && d.getTime() > 0) {
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      }
      return String(val);
    }
    window.formatReceiptExpiryDate = formatReceiptExpiryDate;

    function resolveOwnerWhatsAppPhone(customPhone) {
      const candidate = customPhone
        || (typeof gymProfile !== 'undefined' ? gymProfile.ownerWhatsAppNumber : '')
        || (typeof window !== 'undefined' ? window.GYM_OWNER_PHONE : '')
        || (typeof localStorage !== 'undefined' ? localStorage.getItem('gympro_owner_phone') : '')
        || '9845674582';
      const digits = String(candidate).replace(/\D/g, '');
      if (digits.length === 10) return `91${digits}`;
      if (digits.length === 12 && digits.startsWith('91')) return digits;
      if (digits.length > 10) return `91${digits.slice(-10)}`;
      return digits || '919845674582';
    }
    window.resolveOwnerWhatsAppPhone = resolveOwnerWhatsAppPhone;

    function getTodayNewMembersCount(membersList = allMembers, txList = allTransactions) {
      const todayIsoStr = (typeof iso === 'function' && typeof today === 'function')
        ? iso(today())
        : new Date().toISOString().split('T')[0];

      let memberCount = 0;
      if (Array.isArray(membersList)) {
        memberCount = membersList.filter(m => {
          if (!m) return false;
          const startStr = typeof m.startDate === 'string' ? m.startDate.slice(0, 10) : '';
          if (startStr === todayIsoStr) return true;
          if (m.createdAt) {
            const cDate = typeof m.createdAt.toDate === 'function'
              ? m.createdAt.toDate()
              : (m.createdAt.seconds ? new Date(m.createdAt.seconds * 1000) : new Date(m.createdAt));
            if (cDate && !isNaN(cDate.getTime())) {
              const cIso = (typeof iso === 'function') ? iso(cDate) : cDate.toISOString().split('T')[0];
              if (cIso === todayIsoStr) return true;
            }
          }
          return false;
        }).length;
      }

      let txCount = 0;
      const mergedTx = (typeof getMergedTodayTransactions === 'function')
        ? getMergedTodayTransactions(txList, membersList)
        : (Array.isArray(txList) ? txList.filter(t => isToday(t)) : []);

      txCount = mergedTx.filter(t => {
        const typeStr = String(t.type || '').toLowerCase();
        return typeStr.includes('new') || typeStr.includes('admission');
      }).length;

      return Math.max(memberCount, txCount);
    }
    window.getTodayNewMembersCount = getTodayNewMembersCount;

    window.getDailyReportMetrics = function () {
      const merged = (typeof getMergedTodayTransactions === 'function')
        ? getMergedTodayTransactions(allTransactions, allMembers)
        : [];

      const totalToday = (typeof total === 'function') ? total(merged) : 0;
      const cashToday = (typeof by === 'function') ? by('Cash', merged) : 0;
      const upiToday = (typeof by === 'function') ? by('UPI', merged) : 0;
      const newMembersToday = getTodayNewMembersCount(allMembers, allTransactions);

      return {
        totalToday,
        cashToday,
        upiToday,
        newMembersToday
      };
    };

    window.sendPaymentReceiptWhatsApp = async function (nameOrMember, phone, amountPaid, newExpiryDate) {
      const isMemberObj = typeof nameOrMember === 'object' && nameOrMember !== null;
      const rawPhone = isMemberObj
        ? (nameOrMember.phone || nameOrMember.phoneNumber || nameOrMember.mobile || nameOrMember.contact || phone || '')
        : (phone || '');
      const rawName = isMemberObj ? (nameOrMember.name || 'Member') : (nameOrMember || 'Member');
      const rawAmount = isMemberObj
        ? (nameOrMember.amount || nameOrMember.planAmount || amountPaid || 0)
        : (amountPaid || 0);
      const rawExpiry = isMemberObj
        ? (nameOrMember.expiryDate || nameOrMember.planExpiryDate || nameOrMember.validTo || newExpiryDate || '—')
        : (newExpiryDate || '—');

      // 1. Check autoReceiptsEnabled flag from gymSettings/profile (cached + fresh fetch)
      let isAutoReceiptsEnabled = (typeof gymProfile !== 'undefined' && gymProfile && typeof gymProfile.autoReceiptsEnabled === 'boolean')
        ? gymProfile.autoReceiptsEnabled
        : true;

      if (isFirebaseLive && db) {
        try {
          const profileSnap = await getDoc(doc(db, "gymSettings", "profile"));
          if (profileSnap.exists()) {
            const data = profileSnap.data();
            if (data && typeof data.autoReceiptsEnabled === 'boolean') {
              isAutoReceiptsEnabled = data.autoReceiptsEnabled;
              updateGymProfileState(data);
            }
          }
        } catch (fetchErr) {
          console.warn("Could not fetch gymSettings/profile for autoReceipts check, using cached flag:", fetchErr);
        }
      }

      // If auto-receipts are disabled, skip WhatsApp redirect and show standard success toast
      const safeAmtNum = Math.max(0, safeFinite(rawAmount, 0));
      const safeAmtStr = safeAmtNum.toLocaleString('en-IN');
      if (!isAutoReceiptsEnabled) {
        console.log(`Auto-receipts on WhatsApp are disabled in Settings. Skipping redirect for ${rawName}.`);
        showToast(`Payment of ₹${safeAmtStr} recorded for ${rawName}. (WhatsApp receipt skipped)`, 'success');
        return null;
      }

      const digits = String(rawPhone || '').replace(/\D/g, '');
      const cleanPhone = digits.length > 10 ? digits.slice(-10) : digits;

      const formattedExpiry = formatReceiptExpiryDate(rawExpiry);
      const id = getGymWhiteLabelIdentity();
      const sig = id.gymPhone ? `${id.gymName} (${id.gymPhone})` : id.gymName;
      const receiptMessage = `Hi ${rawName}, ${id.gymName} mein aapki ₹${safeAmtStr} ki payment receive ho gayi hai. Aapka plan ${formattedExpiry} tak valid hai. Happy Workout! 🏋️‍♂️ — ${sig}`;
      const whatsappUrl = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(receiptMessage)}`;

      if (!cleanPhone || cleanPhone.length < 10) {
        console.warn(`Receipt generated but phone number is invalid: "${rawPhone}" for ${rawName}`);
        showToast(`Receipt created for ${rawName}. (Invalid phone number)`, 'info');
        return whatsappUrl;
      }

      try {
        window.open(whatsappUrl, '_blank');
        showToast(`VIP E-Receipt opened for ${rawName} on WhatsApp!`, 'success');
      } catch (err) {
        console.error("Popup blocked when opening VIP receipt:", err);
        showToast(`Opening receipt for ${rawName}...`, 'info');
      }
      return whatsappUrl;
    };
    window.sendVIPReceipt = window.sendPaymentReceiptWhatsApp;

    // ── Gym Profile & Settings Administration ───────────────────────
    const MAX_LOGO_BASE64_BYTES = 200 * 1024;

    function getGymWhiteLabelIdentity(profile = gymProfile) {
      const p = profile || (window.gymProfile || {});
      return {
        gymName: String(p.gymName || '').trim() || 'GymPro',
        adminName: String(p.adminName || '').trim() || 'Admin',
        gymPhone: String(p.gymPhone || '').trim() || String(p.ownerWhatsAppNumber || '').trim(),
        gymAddress: String(p.gymAddress || '').trim(),
        logoSrc: String(p.photoBase64 || p.photoUrl || '').trim()
      };
    }
    window.getGymWhiteLabelIdentity = getGymWhiteLabelIdentity;

    function buildWhatsAppReminderMessage({ name, amount, dueDate } = {}) {
      const id = getGymWhiteLabelIdentity();
      const rawTemplate = String(gymProfile?.whatsappReminderTemplate || '').trim() || DEFAULT_WA_TEMPLATES.en;
      const safeName = String(name || 'Member').trim() || 'Member';
      const amtNum = Number(amount);
      const safeAmount = (Number.isFinite(amtNum) && amtNum > 0) ? amtNum.toLocaleString('en-IN') : String(Number.isFinite(amtNum) ? Math.max(0, amtNum) : 0);
      const safeDueDate = String(dueDate || 'soon').trim() || 'soon';
      const safePhone = id.gymPhone || 'Gym Desk';

      const hasGymToken = /\{gymName\}/i.test(rawTemplate);
      let rendered = rawTemplate
        .replace(/\{name\}/gi, safeName)
        .replace(/\{gymName\}/gi, id.gymName)
        .replace(/\{amount\}/gi, safeAmount)
        .replace(/\{dueDate\}/gi, safeDueDate)
        .replace(/\{phone\}/gi, safePhone);

      if (!hasGymToken) {
        const footer = id.gymPhone ? `— ${id.gymName} (${id.gymPhone})` : `— ${id.gymName}`;
        rendered = `${rendered.trim()}\n\n${footer}`;
      }
      return rendered;
    }
    window.buildWhatsAppReminderMessage = buildWhatsAppReminderMessage;

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        if (!file) return resolve('');
        const reader = new FileReader();
        reader.onload = () => {
          const rawResult = String(reader.result || '');
          if (typeof Image !== 'undefined' && typeof document !== 'undefined' && document.createElement) {
            const img = new Image();
            img.onload = () => {
              try {
                const steps = [
                  { maxDim: 360, quality: 0.82 },
                  { maxDim: 280, quality: 0.72 },
                  { maxDim: 200, quality: 0.62 },
                  { maxDim: 140, quality: 0.52 }
                ];
                for (let i = 0; i < steps.length; i++) {
                  const { maxDim, quality } = steps[i];
                  let width = img.width || maxDim;
                  let height = img.height || maxDim;
                  if (width > maxDim || height > maxDim) {
                    if (width > height) {
                      height = Math.max(1, Math.round((height * maxDim) / width));
                      width = maxDim;
                    } else {
                      width = Math.max(1, Math.round((width * maxDim) / height));
                      height = maxDim;
                    }
                  }
                  const canvas = document.createElement('canvas');
                  canvas.width = width;
                  canvas.height = height;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) break;
                  ctx.drawImage(img, 0, 0, width, height);
                  const mime = (i === 0 && file.type === 'image/png') ? 'image/png' : 'image/jpeg';
                  const compressedBase64 = canvas.toDataURL(mime, quality);
                  if (compressedBase64.length <= MAX_LOGO_BASE64_BYTES) {
                    resolve(compressedBase64);
                    return;
                  }
                }
              } catch (canvasErr) {
                console.warn("Canvas compression fallback:", canvasErr);
              }
              if (rawResult.length <= MAX_LOGO_BASE64_BYTES) {
                resolve(rawResult);
              } else {
                reject(new Error('Image is still larger than 200KB after compression. Please use a smaller file or an image URL.'));
              }
            };
            img.onerror = () => {
              if (rawResult.length <= MAX_LOGO_BASE64_BYTES) resolve(rawResult);
              else reject(new Error('Image exceeds 200KB limit. Please choose a smaller image or paste a URL.'));
            };
            img.src = rawResult;
          } else {
            resolve(rawResult);
          }
        };
        reader.onerror = (e) => reject(e);
        reader.readAsDataURL(file);
      });
    }
    window.readFileAsBase64 = readFileAsBase64;

    function syncReportPrintHeader(profile = gymProfile) {
      const id = getGymWhiteLabelIdentity(profile);
      const nameEl = document.getElementById('rep-print-gym-name');
      const contactEl = document.getElementById('rep-print-gym-contact');
      const logoEl = document.getElementById('rep-print-logo');
      const monthEl = document.getElementById('rep-print-month');
      const badgeMonthEl = document.getElementById('rep-month-label');

      if (nameEl) nameEl.textContent = id.gymName;
      if (contactEl) {
        const parts = [];
        if (id.gymPhone) parts.push(`📞 ${id.gymPhone}`);
        if (id.gymAddress) parts.push(`📍 ${id.gymAddress}`);
        contactEl.textContent = parts.join('  ·  ');
        contactEl.classList.toggle('hidden', parts.length === 0);
      }
      if (logoEl) {
        if (id.logoSrc) {
          logoEl.src = id.logoSrc;
          logoEl.classList.remove('hidden');
          logoEl.onerror = () => logoEl.classList.add('hidden');
        } else {
          logoEl.src = '';
          logoEl.classList.add('hidden');
        }
      }
      if (monthEl && badgeMonthEl) {
        monthEl.textContent = badgeMonthEl.textContent || monthEl.textContent;
      }
    }
    window.syncReportPrintHeader = syncReportPrintHeader;

    function syncSidebarProfile(profile = gymProfile) {
      if (!profile) return;
      const id = getGymWhiteLabelIdentity(profile);
      const gymName = id.gymName;
      const adminName = id.adminName;
      const imageSrc = id.logoSrc;

      // 1. Top-left brand name & logo
      const brandNameEl = document.getElementById('sidebar-brand-name');
      if (brandNameEl) brandNameEl.textContent = gymName;

      const brandLogoImg = document.getElementById('sidebar-brand-logo-img');
      const brandLogoIcon = document.getElementById('sidebar-brand-logo-icon');
      if (brandLogoImg && brandLogoIcon) {
        if (imageSrc) {
          brandLogoImg.onerror = () => {
            brandLogoImg.classList.add('hidden');
            brandLogoIcon.classList.remove('hidden');
          };
          brandLogoImg.src = imageSrc;
          brandLogoImg.classList.remove('hidden');
          brandLogoIcon.classList.add('hidden');
        } else {
          brandLogoImg.src = '';
          brandLogoImg.classList.add('hidden');
          brandLogoIcon.classList.remove('hidden');
        }
      }

      // 2. Bottom-left user profile (avatar & admin name)
      const userNameEl = document.getElementById('sidebar-user-name');
      if (userNameEl) userNameEl.textContent = adminName;

      const userPhotoEl = document.getElementById('sidebar-user-photo');
      const userInitialEl = document.getElementById('sidebar-user-initial');
      if (userPhotoEl && userInitialEl) {
        if (imageSrc) {
          userPhotoEl.onerror = () => {
            userPhotoEl.classList.add('hidden');
            userInitialEl.classList.remove('hidden');
          };
          userPhotoEl.src = imageSrc;
          userPhotoEl.classList.remove('hidden');
          userInitialEl.classList.add('hidden');
        } else {
          userPhotoEl.src = '';
          userPhotoEl.classList.add('hidden');
          userInitialEl.classList.remove('hidden');
          const initial = adminName.trim().charAt(0).toUpperCase() || 'A';
          userInitialEl.textContent = initial;
        }
      }

      // 3. Topbar user avatar (if present)
      const topAvatarEl = document.getElementById('topbar-user-avatar');
      if (topAvatarEl) {
        if (imageSrc) {
          topAvatarEl.innerHTML = `<img src="${imageSrc}" class="w-full h-full object-cover rounded-full" alt="User">`;
        } else {
          const initial = adminName.trim().charAt(0).toUpperCase() || 'A';
          topAvatarEl.textContent = initial;
        }
      }

      // 4. Sync Printable Report Header
      syncReportPrintHeader(profile);
    }
    window.syncSidebarProfile = syncSidebarProfile;

    function updateGymProfileState(profileData) {
      if (!profileData) return;
      gymProfile = {
        ...gymProfile,
        ...profileData
      };
      if (!String(gymProfile.gymName || '').trim()) gymProfile.gymName = 'GymPro';
      if (!String(gymProfile.adminName || '').trim()) gymProfile.adminName = 'Admin';
      if (!String(gymProfile.whatsappReminderTemplate || '').trim()) {
        gymProfile.whatsappReminderTemplate = DEFAULT_WA_TEMPLATES.en;
      }
      if (typeof profileData.autoReceiptsEnabled === 'boolean') {
        gymProfile.autoReceiptsEnabled = profileData.autoReceiptsEnabled;
      }
      if (typeof profileData.dailyReportsEnabled === 'boolean') {
        gymProfile.dailyReportsEnabled = profileData.dailyReportsEnabled;
      }
      if (profileData.batchTimings && typeof profileData.batchTimings === 'object') {
        gymProfile.batchTimings = {
          morningStart: normalizeBatchTime(profileData.batchTimings.morningStart, DEFAULT_BATCH_TIMINGS.morningStart),
          morningEnd: normalizeBatchTime(profileData.batchTimings.morningEnd, DEFAULT_BATCH_TIMINGS.morningEnd),
          eveningStart: normalizeBatchTime(profileData.batchTimings.eveningStart, DEFAULT_BATCH_TIMINGS.eveningStart),
          eveningEnd: normalizeBatchTime(profileData.batchTimings.eveningEnd, DEFAULT_BATCH_TIMINGS.eveningEnd)
        };
      } else if (!gymProfile.batchTimings) {
        gymProfile.batchTimings = { ...DEFAULT_BATCH_TIMINGS };
      }
      window.gymProfile = gymProfile;
      if (gymProfile.ownerWhatsAppNumber) {
        window.GYM_OWNER_PHONE = gymProfile.ownerWhatsAppNumber;
      }
      try {
        if (gymProfile.ownerWhatsAppNumber) {
          localStorage.setItem('gympro_owner_phone', gymProfile.ownerWhatsAppNumber);
        }
        localStorage.setItem('gympro_settings', JSON.stringify(gymProfile));
      } catch (e) { }
      populateSettingsFormInputs();
      populateBatchTimingsInputs();
      syncSidebarProfile(gymProfile);
      if (typeof updateTodayAttendanceTable === 'function' && Array.isArray(allMembers) && allMembers.length > 0) {
        updateTodayAttendanceTable(allMembers);
      }
      if (typeof refreshSmartNotifications === 'function') {
        refreshSmartNotifications();
      }
    }
    window.updateGymProfileState = updateGymProfileState;

    function syncWhatsAppPresetButtons(activeLang) {
      const btnEn = document.getElementById('btn-wa-preset-en');
      const btnHi = document.getElementById('btn-wa-preset-hi');
      const activeCls = 'px-2.5 py-1 text-[11px] font-bold rounded-md bg-blue-600 text-white transition-all cursor-pointer';
      const inactiveCls = 'px-2.5 py-1 text-[11px] font-semibold rounded-md text-slate-600 hover:text-slate-900 transition-all cursor-pointer';
      if (btnEn && btnHi) {
        btnEn.className = activeLang === 'hi' ? inactiveCls : activeCls;
        btnHi.className = activeLang === 'hi' ? activeCls : inactiveCls;
      }
    }

    window.applyWhatsAppTemplatePreset = function (lang) {
      const normalized = lang === 'hi' ? 'hi' : 'en';
      const textarea = document.getElementById('settings-wa-template');
      if (textarea) {
        textarea.value = DEFAULT_WA_TEMPLATES[normalized];
      }
      gymProfile.whatsappReminderLang = normalized;
      syncWhatsAppPresetButtons(normalized);
      updateWhatsAppTemplatePreview();
    };

    function updateWhatsAppTemplatePreview() {
      const previewEl = document.getElementById('settings-wa-live-preview');
      if (!previewEl) return;

      const waTemplateInput = document.getElementById('settings-wa-template');
      const gymNameInput = document.getElementById('settings-gym-name');
      const gymPhoneInput = document.getElementById('settings-gym-phone');

      const rawTemplate = waTemplateInput
        ? waTemplateInput.value
        : (gymProfile.whatsappReminderTemplate || DEFAULT_WA_TEMPLATES.en);

      if (!rawTemplate.trim()) {
        previewEl.textContent = 'Type a message or click a button above to preview...';
        return;
      }

      const previewGymName = (gymNameInput ? gymNameInput.value : gymProfile.gymName || '').trim() || 'GymPro Fitness';
      const previewGymPhone = (gymPhoneInput ? gymPhoneInput.value : gymProfile.gymPhone || '').trim() || '9826145210';

      previewEl.textContent = rawTemplate
        .replace(/\{name\}/gi, 'Rahul Sharma')
        .replace(/₹\s*\{amount\}/gi, '₹1,000')
        .replace(/\{amount\}/gi, '₹1,000')
        .replace(/\{dueDate\}/gi, '15 Dec 2026')
        .replace(/\{gymName\}/gi, previewGymName)
        .replace(/\{phone\}/gi, previewGymPhone);
    }
    window.updateWhatsAppTemplatePreview = updateWhatsAppTemplatePreview;

    window.insertWhatsAppTemplatePlaceholder = function (token) {
      const textarea = document.getElementById('settings-wa-template');
      if (!textarea || !token) return;

      const value = textarea.value || '';
      const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : value.length;
      const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;

      textarea.value = value.slice(0, start) + token + value.slice(end);
      const nextCursor = start + token.length;
      textarea.focus();
      if (typeof textarea.setSelectionRange === 'function') {
        textarea.setSelectionRange(nextCursor, nextCursor);
      }
      updateWhatsAppTemplatePreview();
    };

    function bindWhatsAppPreviewInputs() {
      const ids = ['settings-wa-template', 'settings-gym-name', 'settings-gym-phone'];
      ids.forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.dataset.waPreviewBound) {
          el.dataset.waPreviewBound = '1';
          el.addEventListener('input', updateWhatsAppTemplatePreview);
        }
      });
    }
    bindWhatsAppPreviewInputs();
    updateWhatsAppTemplatePreview();

    function setSettingsLogoPreview(src, labelText = '') {
      const previewImg = document.getElementById('settings-photo-preview');
      const placeholder = document.getElementById('settings-photo-placeholder');
      const removeBtn = document.getElementById('btn-remove-photo');
      const filenameSpan = document.getElementById('settings-photo-filename');

      if (!previewImg || !placeholder) return;
      if (src) {
        previewImg.onerror = () => {
          previewImg.classList.add('hidden');
          placeholder.classList.remove('hidden');
        };
        previewImg.src = src;
        previewImg.classList.remove('hidden');
        placeholder.classList.add('hidden');
        if (removeBtn) removeBtn.classList.remove('hidden');
        if (filenameSpan && labelText) filenameSpan.textContent = labelText;
      } else {
        previewImg.src = '';
        previewImg.classList.add('hidden');
        placeholder.classList.remove('hidden');
        if (removeBtn) removeBtn.classList.add('hidden');
        if (filenameSpan) filenameSpan.textContent = '';
      }
    }

    function populateSettingsFormInputs() {
      const phoneInput = document.getElementById('settings-owner-whatsapp');
      const gymNameInput = document.getElementById('settings-gym-name');
      const adminNameInput = document.getElementById('settings-admin-name');
      const gymPhoneInput = document.getElementById('settings-gym-phone');
      const gymAddressInput = document.getElementById('settings-gym-address');
      const logoUrlInput = document.getElementById('settings-logo-url');
      const waTemplateInput = document.getElementById('settings-wa-template');
      const autoReceiptsInput = document.getElementById('settings-auto-receipts');
      const dailyReportsInput = document.getElementById('settings-daily-reports');

      if (phoneInput && gymProfile.ownerWhatsAppNumber) {
        phoneInput.value = gymProfile.ownerWhatsAppNumber;
      }
      if (gymNameInput) {
        gymNameInput.value = gymProfile.gymName || 'GymPro';
      }
      if (adminNameInput) {
        adminNameInput.value = gymProfile.adminName || 'Admin';
      }
      if (gymPhoneInput) {
        gymPhoneInput.value = gymProfile.gymPhone || '';
      }
      if (gymAddressInput) {
        gymAddressInput.value = gymProfile.gymAddress || '';
      }
      if (logoUrlInput && !selectedPhotoFile) {
        logoUrlInput.value = gymProfile.photoUrl || '';
      }
      if (waTemplateInput) {
        waTemplateInput.value = gymProfile.whatsappReminderTemplate || DEFAULT_WA_TEMPLATES.en;
      }
      syncWhatsAppPresetButtons(gymProfile.whatsappReminderLang === 'hi' ? 'hi' : 'en');
      bindWhatsAppPreviewInputs();
      updateWhatsAppTemplatePreview();

      if (autoReceiptsInput) {
        autoReceiptsInput.checked = gymProfile.autoReceiptsEnabled !== false;
      }
      if (dailyReportsInput) {
        dailyReportsInput.checked = gymProfile.dailyReportsEnabled !== false;
      }

      const currentPhoto = gymProfile.photoBase64 || gymProfile.photoUrl || '';
      if (!selectedPhotoFile) {
        setSettingsLogoPreview(currentPhoto, '');
      }
    }
    window.populateSettingsFormInputs = populateSettingsFormInputs;

    window.handleSettingsLogoUrlInput = function (rawVal) {
      const url = String(rawVal || '').trim();
      selectedPhotoFile = null;
      const fileInput = document.getElementById('settings-photo-file-input');
      if (fileInput) fileInput.value = '';
      if (url) {
        setSettingsLogoPreview(url, 'Image URL');
      } else {
        const fallbackBase64 = gymProfile.photoBase64 || '';
        setSettingsLogoPreview(fallbackBase64, '');
      }
    };

    window.handleSettingsPhotoSelected = async function (e) {
      const file = e?.target?.files?.[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        showToast("Please select an image file (PNG, JPG, WebP, etc.)", "error");
        return;
      }

      const filenameSpan = document.getElementById('settings-photo-filename');

      try {
        const base64Str = await readFileAsBase64(file);
        selectedPhotoFile = file;
        selectedPhotoFile._base64 = base64Str;
        const logoUrlInput = document.getElementById('settings-logo-url');
        if (logoUrlInput) logoUrlInput.value = '';
        const kb = Math.max(1, Math.round(base64Str.length / 1024));
        setSettingsLogoPreview(base64Str, `${file.name} (${kb}KB)`);
        if (filenameSpan) filenameSpan.textContent = `${file.name} (${kb}KB)`;
      } catch (err) {
        console.error("FileReader error:", err);
        selectedPhotoFile = null;
        if (e?.target) e.target.value = '';
        showToast(err.message || "Could not read image file", "error");
      }
    };

    window.removeSettingsPhoto = function () {
      selectedPhotoFile = null;
      gymProfile.photoBase64 = '';
      gymProfile.photoUrl = '';
      const fileInput = document.getElementById('settings-photo-file-input');
      if (fileInput) fileInput.value = '';
      const logoUrlInput = document.getElementById('settings-logo-url');
      if (logoUrlInput) logoUrlInput.value = '';
      setSettingsLogoPreview('', '');
    };

    window.renderSettingsView = async function () {
      populateSettingsFormInputs();
      syncSidebarProfile(gymProfile);
      if (isFirebaseLive && db) {
        try {
          const snap = await getDoc(doc(db, "gymSettings", "profile"));
          if (snap.exists()) {
            updateGymProfileState(snap.data());
          }
        } catch (err) {
          console.warn("Could not fetch gym settings from Firestore:", err);
        }
      }
    };

    window.saveGymProfileSettings = async function () {
      const phoneInput = document.getElementById('settings-owner-whatsapp');
      const gymNameInput = document.getElementById('settings-gym-name');
      const adminNameInput = document.getElementById('settings-admin-name');
      const gymPhoneInput = document.getElementById('settings-gym-phone');
      const gymAddressInput = document.getElementById('settings-gym-address');
      const logoUrlInput = document.getElementById('settings-logo-url');
      const waTemplateInput = document.getElementById('settings-wa-template');
      const saveBtn = document.getElementById('btn-save-gym-profile');
      const saveBtnText = document.getElementById('btn-save-gym-profile-text');
      const statusText = document.getElementById('settings-save-status');

      const rawPhone = phoneInput ? phoneInput.value.trim() : '';
      const gymName = (gymNameInput ? gymNameInput.value.trim() : '') || 'GymPro';
      const adminName = (adminNameInput ? adminNameInput.value.trim() : '') || 'Admin';
      const gymPhone = gymPhoneInput ? gymPhoneInput.value.trim() : '';
      const gymAddress = gymAddressInput ? gymAddressInput.value.trim() : '';
      const typedLogoUrl = logoUrlInput ? logoUrlInput.value.trim() : '';
      const waTemplate = (waTemplateInput ? waTemplateInput.value.trim() : '') || DEFAULT_WA_TEMPLATES.en;

      const digits = rawPhone.replace(/\D/g, '');
      const cleanPhone = digits.length > 10 ? digits.slice(-10) : digits;

      if (!cleanPhone || cleanPhone.length < 10) {
        showToast("Please enter a valid 10-digit owner WhatsApp number", "error");
        if (phoneInput) phoneInput.focus();
        return;
      }

      if (saveBtn) saveBtn.disabled = true;
      if (saveBtnText) saveBtnText.textContent = "Saving...";
      if (statusText) statusText.textContent = "Preparing photo...";

      let photoBase64 = gymProfile.photoBase64 || '';
      let photoUrl = typedLogoUrl;

      if (selectedPhotoFile) {
        try {
          photoBase64 = selectedPhotoFile._base64 || await readFileAsBase64(selectedPhotoFile);
          photoUrl = '';
        } catch (readErr) {
          showToast(readErr.message || "Logo file is too large (must be under 200KB)", "error");
          if (saveBtn) saveBtn.disabled = false;
          if (saveBtnText) saveBtnText.textContent = "Save Settings";
          if (statusText) statusText.textContent = '';
          return;
        }
      } else if (typedLogoUrl) {
        photoBase64 = '';
      }

      if (photoBase64 && photoBase64.length > MAX_LOGO_BASE64_BYTES) {
        showToast("Logo base64 exceeds 200KB limit. Please choose a smaller image or use a URL.", "error");
        if (saveBtn) saveBtn.disabled = false;
        if (saveBtnText) saveBtnText.textContent = "Save Settings";
        if (statusText) statusText.textContent = '';
        return;
      }

      const autoReceiptsInput = document.getElementById('settings-auto-receipts');
      const dailyReportsInput = document.getElementById('settings-daily-reports');

      const autoReceiptsEnabled = autoReceiptsInput ? autoReceiptsInput.checked : (gymProfile.autoReceiptsEnabled !== false);
      const dailyReportsEnabled = dailyReportsInput ? dailyReportsInput.checked : (gymProfile.dailyReportsEnabled !== false);
      const waLang = gymProfile.whatsappReminderLang === 'hi' || /Namaste|Kripya/i.test(waTemplate) ? 'hi' : 'en';

      const updatedData = {
        gymName: gymName,
        adminName: adminName,
        gymPhone: gymPhone,
        gymAddress: gymAddress,
        ownerWhatsAppNumber: cleanPhone,
        photoBase64: photoBase64,
        photoUrl: photoUrl,
        whatsappReminderTemplate: waTemplate,
        whatsappReminderLang: waLang,
        autoReceiptsEnabled: Boolean(autoReceiptsEnabled),
        dailyReportsEnabled: Boolean(dailyReportsEnabled)
      };

      try {
        if (isFirebaseLive && db) {
          if (saveBtnText) saveBtnText.textContent = "Saving...";
          await setDoc(doc(db, "gymSettings", "profile"), {
            ...updatedData,
            updatedAt: serverTimestamp()
          }, { merge: true });
        }

        updateGymProfileState(updatedData);
        selectedPhotoFile = null;
        showToast(`Gym settings saved for "${gymName}".`, "success");
        if (statusText) {
          statusText.textContent = `Saved! "${gymName}" updated across dashboard & WhatsApp.`;
          setTimeout(() => { if (statusText) statusText.textContent = ''; }, 4000);
        }
      } catch (err) {
        console.error("Error saving gym profile settings:", err);
        showToast("Failed to save settings: " + err.message, "error");
        if (statusText) statusText.textContent = "Error saving: " + err.message;
      } finally {
        if (saveBtn) saveBtn.disabled = false;
        if (saveBtnText) saveBtnText.textContent = "Save Settings";
      }
    };

    window.sendDailyReportToOwner = async function (customOwnerPhone) {
      const btn = document.getElementById('btn-send-daily-report');
      if (btn) btn.disabled = true;

      try {
        let ownerPhone = customOwnerPhone;
        let isDailyReportsEnabled = (typeof gymProfile !== 'undefined' && gymProfile && typeof gymProfile.dailyReportsEnabled === 'boolean')
          ? gymProfile.dailyReportsEnabled
          : true;

        // 1. Fetch latest owner settings from Firestore (collection gymSettings, document profile)
        if (isFirebaseLive && db) {
          try {
            const profileSnap = await getDoc(doc(db, "gymSettings", "profile"));
            if (profileSnap.exists()) {
              const data = profileSnap.data();
              if (data) {
                if (typeof data.dailyReportsEnabled === 'boolean') {
                  isDailyReportsEnabled = data.dailyReportsEnabled;
                }
                if (!ownerPhone && data.ownerWhatsAppNumber) {
                  ownerPhone = data.ownerWhatsAppNumber;
                }
                updateGymProfileState(data);
              }
            }
          } catch (fetchErr) {
            console.warn("Could not fetch ownerWhatsAppNumber from Firestore gymSettings/profile, using cached fallback:", fetchErr);
          }
        }

        // Check if daily reports are enabled in Settings
        if (!isDailyReportsEnabled) {
          alert('Daily Reports are disabled in Settings');
          showToast('Daily Reports are disabled in Settings', 'info');
          return null;
        }

        if (!ownerPhone) {
          ownerPhone = resolveOwnerWhatsAppPhone();
        }

        const metrics = (typeof window.getDailyReportMetrics === 'function' ? window.getDailyReportMetrics() : null) || {};
        const totalAmt = Math.max(0, safeFinite(metrics.totalToday, 0));
        const cashAmt = Math.max(0, safeFinite(metrics.cashToday, 0));
        const upiAmt = Math.max(0, safeFinite(metrics.upiToday, 0));
        const newMembers = Math.max(0, safeFinite(metrics.newMembersToday, 0));
        let msg = `📊 *Aaj ka Gym Hissab* 📊\n\n*Total Collection:* ₹${totalAmt}\n💵 *Cash:* ₹${cashAmt}\n📱 *UPI:* ₹${upiAmt}\n👥 *New Admissions:* ${newMembers}\n\nGreat job today! 🚀`;
        const reportText = msg;

        const targetDigits = String(ownerPhone || '').replace(/\D/g, '');
        const clean10 = targetDigits.length > 10 ? targetDigits.slice(-10) : targetDigits;

        if (!clean10 || clean10.length < 10) {
          showToast("Please configure Owner WhatsApp Number in Settings first!", "error");
          window.switchView('settings');
          return null;
        }

        const finalPhone = `91${clean10}`;
        const whatsappUrl = `https://api.whatsapp.com/send/?phone=${finalPhone}&text=${encodeURIComponent(msg)}`;

        try {
          window.open(whatsappUrl, '_blank');
          showToast(`Sending Daily Hissab (${formatRupee(totalAmt)}) to owner on WhatsApp!`, 'success');
        } catch (e) {
          console.error("Popup blocked when opening Daily Hissab:", e);
          showToast(`Opening Daily Hissab on WhatsApp...`, 'info');
        }
        return whatsappUrl;
      } finally {
        if (btn) btn.disabled = false;
      }
    };

    window.filterTable = function (btn, filter) {
      document.querySelectorAll('.filter-tab').forEach(b => {
        b.classList.remove('active-tab', 'bg-white', 'text-gray-900', 'shadow-sm');
        b.classList.add('text-gray-500');
      });
      btn.classList.add('active-tab', 'bg-white', 'text-gray-900', 'shadow-sm');
      btn.classList.remove('text-gray-500');
      renderTable(filter);
    };

    // ── Expiring Soon — Mobile Slim Row Accordion Toggle ──
    window.toggleExpirySlimRow = function (rowId) {
      const mobileList = document.getElementById('expiry-mobile-list');
      if (!mobileList) return;

      const targetPanel = document.getElementById(rowId);
      if (!targetPanel) return;

      const isOpen = !targetPanel.classList.contains('hidden');

      // Close all other open panels (accordion: one at a time)
      mobileList.querySelectorAll('.slim-detail-panel').forEach(panel => {
        if (panel.id !== rowId) {
          panel.classList.add('hidden');
          // Reset chevron for sibling rows
          const siblingRow = panel.previousElementSibling;
          if (siblingRow) {
            const chevron = siblingRow.querySelector('.slim-chevron');
            if (chevron) chevron.style.transform = '';
          }
        }
      });

      // Toggle target panel and its chevron
      if (isOpen) {
        targetPanel.classList.add('hidden');
        const collapseRow = targetPanel.previousElementSibling;
        if (collapseRow) {
          const chevron = collapseRow.querySelector('.slim-chevron');
          if (chevron) chevron.style.transform = '';
        }
      } else {
        targetPanel.classList.remove('hidden');
        const expandRow = targetPanel.previousElementSibling;
        if (expandRow) {
          const chevron = expandRow.querySelector('.slim-chevron');
          if (chevron) chevron.style.transform = 'rotate(180deg)';
        }
      }
    };

    // ── Vanilla JS Real-Time Search Logic ─────────────────
    function filterTableRows(query) {
      const term = (query || '').toLowerCase().trim();
      const queryDigits = term.replace(/\D/g, '');
      searchQuery = term;

      const tbody = document.getElementById('expiry-table-body');
      if (!tbody) return;

      // Get all rendered rows in the table
      const rows = Array.from(tbody.querySelectorAll('tr')).filter(
        row => row.id !== 'search-no-results-row' && !row.querySelector('td[colspan]')
      );
      let visibleCount = 0;

      // Record original row order once so clearing search restores default sorting
      rows.forEach((row, idx) => {
        if (!row.hasAttribute('data-orig-idx')) {
          row.setAttribute('data-orig-idx', String(idx));
        }
      });

      const matchedEntries = [];

      rows.forEach(row => {
        // Read Name, Phone Number, and Member ID from row elements or data attributes
        const nameEl = row.querySelector('.member-name') || row.cells[0];
        const phoneEl = row.querySelector('.member-phone') || row.cells[4];

        const name = (row.getAttribute('data-name') || nameEl?.textContent || '').toLowerCase().trim();
        const phone = (row.getAttribute('data-phone') || phoneEl?.textContent || '').toLowerCase().trim();
        const memberId = (row.getAttribute('data-member-id') || row.getAttribute('data-id') || '').toLowerCase().trim();
        const phoneDigits = phone.replace(/\D/g, '');

        // Check if input value matches the member's Name, Phone Number, or Member ID (case-insensitive)
        const matchesName = name.includes(term);
        const matchesPhone = phone.includes(term) || (queryDigits.length > 0 && phoneDigits.includes(queryDigits));
        const matchesId = Boolean(memberId && memberId.includes(term));

        // Hiding rows that don't match and showing rows that do
        if (term === '' || matchesName || matchesPhone || matchesId) {
          row.style.display = '';
          visibleCount++;
          matchedEntries.push({
            row,
            name,
            rank: term ? getSearchRank({ name, phone, memberId }, term) : Number(row.getAttribute('data-orig-idx') || 0),
            origIdx: Number(row.getAttribute('data-orig-idx') || 0)
          });
        } else {
          row.style.display = 'none';
        }
      });

      // Reorder rows by relevance when searching, or restore original order when cleared
      if (term !== '') {
        matchedEntries.sort((a, b) => (a.rank - b.rank) || a.name.localeCompare(b.name));
        matchedEntries.forEach(e => tbody.appendChild(e.row));
      } else {
        matchedEntries.sort((a, b) => a.origIdx - b.origIdx);
        matchedEntries.forEach(e => tbody.appendChild(e.row));
      }

      // Handle "No matching members found" row if all are hidden
      let noResultsRow = document.getElementById('search-no-results-row');
      if (visibleCount === 0 && term !== '') {
        if (!noResultsRow) {
          noResultsRow = document.createElement('tr');
          noResultsRow.id = 'search-no-results-row';
          noResultsRow.innerHTML = `
        <td colspan="6" class="py-8 text-center text-sm text-gray-400">
          No matching members found for "${query.trim()}".
        </td>`;
          tbody.appendChild(noResultsRow);
        } else {
          noResultsRow.style.display = '';
          const td = noResultsRow.querySelector('td');
          if (td) td.textContent = `No matching members found for "${query.trim()}".`;
        }
      } else if (noResultsRow) {
        noResultsRow.style.display = 'none';
      }

      // Toggle clear buttons
      const topClear = document.getElementById('search-clear-btn');
      if (topClear) topClear.classList.toggle('hidden', !term);
      const tableClear = document.getElementById('table-search-clear-btn');
      if (tableClear) tableClear.classList.toggle('hidden', !term);

      // ── Also filter Mobile Slim List ─────────────────────
      const mobileList = document.getElementById('expiry-mobile-list');
      if (mobileList) {
        const slimRows = Array.from(mobileList.querySelectorAll('.expiry-slim-row'));
        let mobileVisible = 0;

        slimRows.forEach((row, idx) => {
          if (!row.hasAttribute('data-orig-idx')) {
            row.setAttribute('data-orig-idx', String(idx));
          }
        });

        const matchedMobile = [];

        slimRows.forEach(row => {
          const name = (row.getAttribute('data-name') || '').toLowerCase().trim();
          const phone = (row.getAttribute('data-phone') || '').toLowerCase().trim();
          const memberId = (row.getAttribute('data-member-id') || row.getAttribute('data-id') || '').toLowerCase().trim();
          const phoneDigits = phone.replace(/\D/g, '');

          const matchesName = name.includes(term);
          const matchesPhone = phone.includes(term) || (queryDigits.length > 0 && phoneDigits.includes(queryDigits));
          const matchesId = Boolean(memberId && memberId.includes(term));

          if (term === '' || matchesName || matchesPhone || matchesId) {
            row.style.display = '';
            mobileVisible++;
            matchedMobile.push({
              row,
              name,
              rank: term ? getSearchRank({ name, phone, memberId }, term) : Number(row.getAttribute('data-orig-idx') || 0),
              origIdx: Number(row.getAttribute('data-orig-idx') || 0)
            });
          } else {
            row.style.display = 'none';
          }
        });

        if (term !== '') {
          matchedMobile.sort((a, b) => (a.rank - b.rank) || a.name.localeCompare(b.name));
          matchedMobile.forEach(e => mobileList.appendChild(e.row));
        } else {
          matchedMobile.sort((a, b) => a.origIdx - b.origIdx);
          matchedMobile.forEach(e => mobileList.appendChild(e.row));
        }

        // Show/hide mobile no-results message
        let mobileNoResults = document.getElementById('mobile-search-no-results');
        if (mobileVisible === 0 && term !== '' && slimRows.length > 0) {
          if (!mobileNoResults) {
            mobileNoResults = document.createElement('div');
            mobileNoResults.id = 'mobile-search-no-results';
            mobileNoResults.className = 'py-6 text-center text-sm text-slate-400 font-medium';
            mobileList.appendChild(mobileNoResults);
          }
          mobileNoResults.textContent = `No matching members found for "${query.trim()}".`;
          mobileNoResults.style.display = '';
        } else if (mobileNoResults) {
          mobileNoResults.style.display = 'none';
        }
      }
    }

    window.filterTableRows = filterTableRows;
    window.handleSearch = function (val) {
      filterTableRows(val);
    };

    // Sections to hide when searching
    const dashboardSections = [
      document.getElementById('dashboard-statistics-section'),
      document.getElementById('cash-section'),
      document.getElementById('charts-section'),
      document.getElementById('attendance-section')
    ];

    function setSearchMode(isSearching) {
      const sections = [
        document.getElementById('dashboard-statistics-section'),
        document.getElementById('cash-section'),
        document.getElementById('charts-section'),
        document.getElementById('attendance-section')
      ];
      sections.forEach(function (el) {
        if (el) el.style.display = isSearching ? 'none' : '';
      });
    }

    function setAttendanceSearchMode(isSearching) {
      const attendanceView = document.getElementById('attendance-view');
      if (attendanceView) {
        attendanceView.classList.toggle('is-searching', Boolean(isSearching));
      }
    }

    // Add input event listener to the search field in the top header
    const topSearchInput = document.getElementById('member-search-input');
    if (topSearchInput) {
      topSearchInput.addEventListener('input', function (e) {
        const val = e.target.value;
        const membersView = document.getElementById('members-view');
        const attendanceView = document.getElementById('attendance-view');
        const isMembersActive = membersView && !membersView.classList.contains('hidden');
        const isAttendanceActive = attendanceView && !attendanceView.classList.contains('hidden');

        if (isMembersActive) {
          const membersSearchInput = document.getElementById('members-tab-search');
          if (membersSearchInput && membersSearchInput.value !== val) {
            membersSearchInput.value = val;
          }
          filterMembersDirectory(val);
        } else if (isAttendanceActive) {
          attendanceSearchQuery = val;
          setAttendanceSearchMode(val.trim().length > 0);
          if (typeof updateTodayAttendanceTable === 'function') {
            updateTodayAttendanceTable(allMembers);
          }
        } else {
          filterTableRows(val);
          setSearchMode(val.length > 0);
        }

        // Sync with quick table search bar when on Dashboard
        if (!isMembersActive && !isAttendanceActive) {
          const tableInput = document.getElementById('table-search-input');
          if (tableInput && tableInput.value !== val) {
            tableInput.value = val;
          }
        }
      });
    }

    // Also attach input listener to quick table search bar
    const tableSearchInput = document.getElementById('table-search-input');
    if (tableSearchInput) {
      tableSearchInput.addEventListener('input', function (e) {
        const val = e.target.value;
        filterTableRows(val);

        if (topSearchInput && topSearchInput.value !== val) {
          topSearchInput.value = val;
        }
      });
    }

    // Attach input listener to the Members tab search bar
    const membersTabSearch = document.getElementById('members-tab-search');
    if (membersTabSearch) {
      membersTabSearch.addEventListener('input', function (e) {
        const val = e.target.value;
        filterMembersDirectory(val);
        if (topSearchInput && topSearchInput.value !== val) {
          topSearchInput.value = val;
        }
      });
    }

    window.clearSearch = function () {
      searchQuery = '';
      membersTabSearchQuery = '';
      attendanceSearchQuery = '';
      setAttendanceSearchMode(false);

      const topSearch = document.getElementById('member-search-input');
      if (topSearch) topSearch.value = '';

      const tableInput = document.getElementById('table-search-input');
      if (tableInput) tableInput.value = '';

      const membersSearchInput = document.getElementById('members-tab-search');
      if (membersSearchInput) membersSearchInput.value = '';

      const paymentsSearchInput = document.getElementById('pl-q');
      if (paymentsSearchInput) paymentsSearchInput.value = '';

      const topClear = document.getElementById('search-clear-btn');
      if (topClear) topClear.classList.add('hidden');

      const tableClear = document.getElementById('table-search-clear-btn');
      if (tableClear) tableClear.classList.add('hidden');

      const membersClear = document.getElementById('members-tab-search-clear');
      if (membersClear) membersClear.classList.add('hidden');

      if (typeof filterTableRows === 'function') {
        filterTableRows('');
      }
      if (typeof setSearchMode === 'function') {
        setSearchMode(false);
      }
      if (typeof filterMembersDirectory === 'function') {
        filterMembersDirectory('');
      }
      if (typeof updateTodayAttendanceTable === 'function') {
        updateTodayAttendanceTable(allMembers);
      }
      if (typeof window.resetPaymentsSearch === 'function') {
        window.resetPaymentsSearch();
      }
    };

    // Recalculate expiry whenever Start Date or Plan Type changes in New Member modal
    const memberStartDateInput = document.getElementById('member-start-date');
    if (memberStartDateInput) {
      memberStartDateInput.addEventListener('change', () => window.onPlanChange && window.onPlanChange());
      memberStartDateInput.addEventListener('input', () => window.onPlanChange && window.onPlanChange());
    }
    const memberPlanSelect = document.getElementById('member-plan');
    if (memberPlanSelect) {
      memberPlanSelect.addEventListener('change', () => window.onPlanChange && window.onPlanChange());
    }

    // Edit Member Modal Plan Dropdown & Start Date change and input listeners
    const editMemberPlanSelect = document.getElementById('edit-member-plan');
    if (editMemberPlanSelect) {
      editMemberPlanSelect.addEventListener('change', () => window.onEditPlanChange && window.onEditPlanChange('plan'));
      editMemberPlanSelect.addEventListener('input', () => window.onEditPlanChange && window.onEditPlanChange('plan'));
    }
    const editMemberStartDateInput = document.getElementById('edit-member-start-date');
    if (editMemberStartDateInput) {
      editMemberStartDateInput.addEventListener('change', () => window.onEditPlanChange && window.onEditPlanChange('start-date'));
      editMemberStartDateInput.addEventListener('input', () => window.onEditPlanChange && window.onEditPlanChange('start-date'));
    }

    // ── Edit Member Modal Functions ──────────────────────
    window.openEditMemberModal = function (id, directPhone) {
      if (!id) return;
      const member = allMembers.find(m => (m.id === id || m.memberId === id));
      if (!member) {
        showToast("Member not found in current list", "error");
        return;
      }

      // Debug: log full member object to catch any field name mismatches
      console.log('[EditModal] Member data from allMembers:', JSON.parse(JSON.stringify(member)));
      console.log('[EditModal] directPhone passed from button:', directPhone);

      const editDocId = document.getElementById('edit-doc-id');
      const editMemberId = document.getElementById('edit-member-id');
      const editName = document.getElementById('edit-member-name');
      const editPhone = document.getElementById('edit-member-phone');
      const editPlan = document.getElementById('edit-member-plan');
      const editStartDate = document.getElementById('edit-member-start-date');
      const editExpiry = document.getElementById('edit-member-expiry');
      const editAmount = document.getElementById('edit-member-amount');

      if (editDocId) {
        editDocId.value = member.id || member.memberId || id;
        if (member.startDate) {
          editDocId.setAttribute('data-start-date', member.startDate);
        } else {
          editDocId.removeAttribute('data-start-date');
        }
      }
      if (editMemberId) editMemberId.value = member.memberId || member.id || id;
      if (editName) editName.value = member.name || '';
      if (editPhone) {
        // 1st priority: phone passed directly from rendered row (guaranteed correct)
        // 2nd priority: every possible field name Firestore might use
        const rawPhone = directPhone
          || member.phone
          || member.phoneNumber
          || member.mobile
          || member.contact
          || '';
        const phoneStr = String(rawPhone).replace(/\D/g, '');
        editPhone.value = phoneStr.length > 10 ? phoneStr.slice(-10) : phoneStr;
        console.log('[EditModal] Final phone value set to input:', editPhone.value);
      }

      // Standardized Plan Mapping (supports legacy and new plan names)
      const planMap = {
        'Monthly': '1 Month',
        'Quarterly': '3 Months',
        'Yearly': '1 Year',
        'Annual': '1 Year',
        'Walk-in': '1 Month'
      };
      const normalizedPlan = planMap[member.plan] || member.plan || '1 Month';
      if (editPlan) {
        editPlan.value = normalizedPlan;
        if (!editPlan.value) editPlan.value = '1 Month';
        editPlan.setAttribute('data-old-plan', editPlan.value);
      }
      window.currentEditOldPlan = editPlan ? editPlan.value : normalizedPlan;

      // Format Start Date as YYYY-MM-DD (default to today if missing/invalid)
      let oldStartFormatted = '';
      const rawStart = member.startDate || member.joiningDate || member.joinDate || member.createdDate || member.date || '';
      if (rawStart) {
        const sd = new Date(rawStart);
        if (!isNaN(sd.getTime())) {
          const yyyy = sd.getFullYear();
          const mm = String(sd.getMonth() + 1).padStart(2, '0');
          const dd = String(sd.getDate()).padStart(2, '0');
          oldStartFormatted = `${yyyy}-${mm}-${dd}`;
        } else if (typeof rawStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawStart)) {
          oldStartFormatted = rawStart;
        }
      }
      if (!oldStartFormatted) {
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm = String(today.getMonth() + 1).padStart(2, '0');
        const dd = String(today.getDate()).padStart(2, '0');
        oldStartFormatted = `${yyyy}-${mm}-${dd}`;
      }
      if (editStartDate) {
        editStartDate.value = oldStartFormatted;
        editStartDate.setAttribute('data-old-start-date', oldStartFormatted);
      }
      window.currentEditOldStartDate = oldStartFormatted;

      // Format expiry date as YYYY-MM-DD for date input and store oldExpiryDate
      let oldExpiryFormatted = '';
      if (editExpiry) {
        let rawDate = member.expiryDate || member.planExpiryDate || member.expiry || '';
        if (rawDate) {
          const d = new Date(rawDate);
          if (!isNaN(d.getTime())) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            oldExpiryFormatted = `${yyyy}-${mm}-${dd}`;
            editExpiry.value = oldExpiryFormatted;
          } else {
            oldExpiryFormatted = String(rawDate);
            editExpiry.value = oldExpiryFormatted;
          }
        } else {
          editExpiry.value = '';
          oldExpiryFormatted = '';
        }
        editExpiry.setAttribute('data-old-expiry', oldExpiryFormatted);
      }
      window.currentEditOldExpiryDate = oldExpiryFormatted;

      // Amount
      if (editAmount) {
        const planPrices = {
          '1 Month': 1500, 'Monthly': 1500,
          '2 Months': 2500,
          '3 Months': 4000, 'Quarterly': 4000,
          '6 Months': 7500,
          '1 Year': 12000, 'Yearly': 12000, 'Annual': 12000,
          'Walk-in': 300
        };
        editAmount.value = (member.amount !== undefined && member.amount !== null && member.amount !== '')
          ? member.amount
          : (member.dueAmount ?? planPrices[normalizedPlan] ?? 1500);
      }

      // Open Modal with smooth transition
      const modal = document.getElementById('editMemberModal');
      const card = document.getElementById('editModalCard');
      if (modal && card) {
        modal.classList.remove('hidden');
        requestAnimationFrame(() => {
          modal.classList.remove('opacity-0');
          modal.classList.add('opacity-100');
          card.classList.remove('scale-95');
          card.classList.add('scale-100');
        });
        document.body.classList.add('overflow-hidden');
      }
    };

    window.closeEditMemberModal = function () {
      const modal = document.getElementById('editMemberModal');
      const card = document.getElementById('editModalCard');
      if (modal && card) {
        modal.classList.remove('opacity-100');
        modal.classList.add('opacity-0');
        card.classList.remove('scale-100');
        card.classList.add('scale-95');
        setTimeout(() => {
          modal.classList.add('hidden');
          document.body.classList.remove('overflow-hidden');
        }, 200);
      }
    };

    window.onEditPlanChange = function (source) {
      const planSelect = document.getElementById('edit-member-plan');
      const startDateInput = document.getElementById('edit-member-start-date');
      const expiryEl = document.getElementById('edit-member-expiry');
      const amtEl = document.getElementById('edit-member-amount');

      if (!planSelect) return;
      const selectedOption = planSelect.options[planSelect.selectedIndex];
      if (!selectedOption) return;

      // 1. Months mapping
      const monthMap = {
        '1 Month': 1,
        'Monthly': 1,
        '2 Months': 2,
        '3 Months': 3,
        'Quarterly': 3,
        '6 Months': 6,
        '1 Year': 12,
        'Yearly': 12,
        'Annual': 12,
        'Walk-in': 1
      };
      const months = parseInt(selectedOption.getAttribute('data-months'), 10) || monthMap[planSelect.value] || 1;

      // 2. Read current Start Date (if empty, default to today's date)
      let startVal = (startDateInput && startDateInput.value) ? startDateInput.value.trim() : '';
      let baseDate;
      if (startVal) {
        const parts = startVal.split('-');
        if (parts.length === 3) {
          baseDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        } else {
          baseDate = new Date(startVal);
        }
      }
      if (!baseDate || isNaN(baseDate.getTime())) {
        baseDate = new Date();
        baseDate.setHours(0, 0, 0, 0);
        const yyyy = baseDate.getFullYear();
        const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
        const dd = String(baseDate.getDate()).padStart(2, '0');
        startVal = `${yyyy}-${mm}-${dd}`;
        if (startDateInput) startDateInput.value = startVal;
      }

      // 3. Calculate new Expiry Date from Start Date + months with month-end clamping (no setMonth spillover)
      const expiry = addMonthsClampedDate(baseDate, months) || baseDate;
      const formattedExpiry = formatIsoYmd(expiry);

      // Auto-fill 'Expiry Date' input field with newly calculated date
      if (expiryEl) {
        expiryEl.value = formattedExpiry;
        expiryEl.dispatchEvent(new Event('input', { bubbles: true }));
        expiryEl.dispatchEvent(new Event('change', { bubbles: true }));
      }

      // 4. Auto-fill 'Plan Amount' field when Plan changes (source !== 'start-date')
      if (source !== 'start-date') {
        const priceMap = {
          '1 Month': 1500,
          'Monthly': 1500,
          '2 Months': 2500,
          '3 Months': 4000,
          'Quarterly': 4000,
          '6 Months': 7500,
          '1 Year': 12000,
          'Yearly': 12000,
          'Annual': 12000,
          'Walk-in': 300
        };
        let price = selectedOption.getAttribute('data-price');
        if (!price) {
          const match = selectedOption.textContent.match(/₹\s*(\d+)/i) || selectedOption.textContent.match(/(\d+)/);
          if (match) price = match[1] || match[0];
        }
        const finalPrice = parseInt(price, 10) || priceMap[planSelect.value] || 1500;
        if (amtEl) {
          amtEl.value = finalPrice;
          amtEl.dispatchEvent(new Event('input', { bubbles: true }));
          amtEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    };

    window.handleEditMemberSubmit = async function (e) {
      if (e && e.preventDefault) e.preventDefault();
      const docId = document.getElementById('edit-doc-id').value;
      const name = document.getElementById('edit-member-name').value.trim();
      const phone = document.getElementById('edit-member-phone').value.trim();
      const plan = document.getElementById('edit-member-plan').value;
      const currentStartDate = (document.getElementById('edit-member-start-date').value || '').trim();
      const newExpiryDate = (document.getElementById('edit-member-expiry').value || '').trim();
      const rawAmount = document.getElementById('edit-member-amount')?.value;
      const parsedAmount = (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '')
        ? Number(rawAmount)
        : NaN;
      const hasValidAmount = !Number.isNaN(parsedAmount) && parsedAmount >= 0;

      const btnSubmit = document.getElementById('btn-edit-submit');
      const btnText = document.getElementById('btn-edit-text');
      const btnSpinner = document.getElementById('btn-edit-spinner');

      if (btnText) btnText.textContent = "Updating...";
      if (btnSpinner) btnSpinner.classList.remove('hidden');
      if (btnSubmit) btnSubmit.disabled = true;

      const oldPlan = (window.currentEditOldPlan !== undefined
        ? window.currentEditOldPlan
        : (document.getElementById('edit-member-plan')?.getAttribute('data-old-plan') || '')).trim();
      const oldStartDate = (window.currentEditOldStartDate !== undefined
        ? window.currentEditOldStartDate
        : (document.getElementById('edit-member-start-date')?.getAttribute('data-old-start-date') || '')).trim();
      const oldExpiryDate = (window.currentEditOldExpiryDate !== undefined
        ? window.currentEditOldExpiryDate
        : (document.getElementById('edit-member-expiry')?.getAttribute('data-old-expiry') || '')).trim();

      const isPlanModified = Boolean(oldPlan && plan !== oldPlan);
      const isStartDateModified = Boolean(currentStartDate && currentStartDate !== oldStartDate);
      const isExpiryModified = Boolean(newExpiryDate && newExpiryDate !== oldExpiryDate);

      const member = (typeof allMembers !== 'undefined' && Array.isArray(allMembers))
        ? allMembers.find(m => (m.id === docId || m.memberId === docId))
        : null;

      // Corrections Only: Never push a new record to paymentHistory or log a revenue transaction.
      // Only repair validFrom/validTo (and corrected plan/amount) on the latest existing history entry if needed.
      const existingHistory = Array.isArray(member?.paymentHistory)
        ? member.paymentHistory.filter(Boolean).map(item => ({ ...item }))
        : [];
      let historyUpdated = false;
      const latestIdx = findLatestHistoryIndex(existingHistory);

      if (latestIdx !== -1) {
        const latestEntry = existingHistory[latestIdx];
        const planMonths = getPlanDurationMonths(plan);
        const existingFrom = latestEntry.validFrom ? formatIsoYmd(parseHistoryTimestamp(latestEntry.validFrom)) : '';
        const existingTo = latestEntry.validTo ? formatIsoYmd(parseHistoryTimestamp(latestEntry.validTo)) : '';

        const targetTo = newExpiryDate || existingTo;
        let targetFrom = existingFrom;
        if (isStartDateModified && (!targetTo || currentStartDate <= targetTo)) {
          targetFrom = currentStartDate;
        } else if ((!targetFrom && targetTo) || (targetFrom && targetTo && targetFrom > targetTo)) {
          targetFrom = (currentStartDate && (!targetTo || currentStartDate <= targetTo))
            ? currentStartDate
            : (shiftIsoMonths(targetTo, -planMonths) || '');
        }

        const needsDateFix = Boolean((targetFrom && targetFrom !== existingFrom) || (targetTo && targetTo !== existingTo));
        const needsPlanFix = isPlanModified && plan !== latestEntry.plan;
        const needsAmountFix = hasValidAmount && Number(latestEntry.amount) !== parsedAmount;

        if (needsDateFix || needsPlanFix || needsAmountFix) {
          existingHistory[latestIdx] = {
            ...latestEntry,
            ...(targetFrom ? { validFrom: targetFrom } : {}),
            ...(targetTo ? { validTo: targetTo } : {}),
            ...(isPlanModified ? { plan } : {}),
            ...(hasValidAmount ? { amount: parsedAmount } : {})
          };
          historyUpdated = true;
        }
      }

      const todayIso = formatIsoYmd(new Date());
      const computedStatus = (newExpiryDate && newExpiryDate >= todayIso) ? 'active' : 'expired';

      const baseUpdateFields = {
        name,
        phone,
        plan,
        startDate: currentStartDate,
        expiryDate: newExpiryDate,
        planExpiryDate: newExpiryDate,
        expiry: newExpiryDate,
        status: computedStatus,
        ...(hasValidAmount ? { amount: parsedAmount, dueAmount: parsedAmount } : {})
      };

      try {
        if (isFirebaseLive && db && docId && !docId.startsWith('demo-')) {
          const memberRef = doc(db, "members", docId);
          const firestorePayload = {
            ...baseUpdateFields,
            updatedAt: serverTimestamp()
          };
          if (historyUpdated) {
            firestorePayload.paymentHistory = existingHistory;
          }
          await updateDoc(memberRef, firestorePayload);
        }

        const memberIdx = allMembers.findIndex(m => (m.id === docId || m.memberId === docId));
        if (memberIdx !== -1) {
          allMembers[memberIdx] = {
            ...allMembers[memberIdx],
            ...baseUpdateFields,
            ...(historyUpdated ? { paymentHistory: existingHistory } : {})
          };
        }

        updateDashboardMembers([...allMembers]);
        if (window.currentPaymentHistoryMemberId === docId || (member?.memberId && window.currentPaymentHistoryMemberId === member.memberId)) {
          window.renderPaymentHistoryDrawerContent(docId);
        }
        showToast(`Member details for "${name}" updated!`, 'success');
        window.closeEditMemberModal();
      } catch (err) {
        console.error("Error updating member:", err);
        showToast(`Update error: ${err.message}`, 'error');
        window.closeEditMemberModal();
      } finally {
        if (btnText) btnText.textContent = "Update Member";
        if (btnSpinner) btnSpinner.classList.add('hidden');
        if (btnSubmit) btnSubmit.disabled = false;
      }
    };

    // ── Payment History Slide-Over Drawer ────────────────
    window.currentPaymentHistoryMemberId = null;
    window._phDrawerCloseTimer = null;

    function escapeDrawerHtml(val) {
      return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function parseHistoryTimestamp(ts) {
      if (!ts) return new Date(0);
      if (ts instanceof Date) return isNaN(ts.getTime()) ? new Date(0) : ts;
      if (typeof ts.toDate === 'function') return ts.toDate();
      if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
      if (typeof ts === 'string') {
        const ymd = ts.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (ymd) {
          return new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10), 12, 0, 0);
        }
      }
      const parsed = new Date(ts);
      return isNaN(parsed.getTime()) ? new Date(0) : parsed;
    }

    function compareHistoryEntriesDesc(aItem, bItem, aOrigIdx = 0, bOrigIdx = 0) {
      const tsDiff = parseHistoryTimestamp(bItem?.paymentDate || bItem?.timestamp || bItem?.validFrom).getTime()
        - parseHistoryTimestamp(aItem?.paymentDate || aItem?.timestamp || aItem?.validFrom).getTime();
      if (tsDiff !== 0) return tsDiff;
      const validToDiff = parseHistoryTimestamp(bItem?.validTo).getTime()
        - parseHistoryTimestamp(aItem?.validTo).getTime();
      if (validToDiff !== 0) return validToDiff;
      return bOrigIdx - aOrigIdx;
    }

    function findLatestHistoryIndex(historyArr) {
      if (!Array.isArray(historyArr) || historyArr.length === 0) return -1;
      let latestIdx = -1;
      for (let i = 0; i < historyArr.length; i++) {
        if (!historyArr[i]) continue;
        if (latestIdx === -1 || compareHistoryEntriesDesc(historyArr[i], historyArr[latestIdx], i, latestIdx) < 0) {
          latestIdx = i;
        }
      }
      return latestIdx;
    }

    function buildFallbackPaymentEntry(member, expiryStr) {
      const fallbackPlan = member.plan || member.planName || '1 Month';
      const fromExpiry = buildHistoricalPaymentEntry(expiryStr, fallbackPlan, member);
      if (fromExpiry) {
        return { ...fromExpiry, isFallback: true };
      }

      const fallbackAmount = resolvePlanPrice(
        fallbackPlan,
        member.amount ?? member.planAmount ?? member.dueAmount
      );
      const planMonths = getPlanDurationMonths(fallbackPlan);

      let validFromIso = '';
      let validToIso = '';
      let roughDate = null;

      if (member.startDate) {
        const parsedStart = parseHistoryTimestamp(member.startDate);
        if (parsedStart.getTime() > 0) {
          validFromIso = formatIsoYmd(parsedStart);
          validToIso = shiftIsoMonths(parsedStart, planMonths) || validFromIso;
          roughDate = parsedStart;
        }
      } else if (member.createdAt) {
        const parsedCreated = parseHistoryTimestamp(member.createdAt);
        if (parsedCreated.getTime() > 0) {
          validFromIso = formatIsoYmd(parsedCreated);
          validToIso = shiftIsoMonths(parsedCreated, planMonths) || validFromIso;
          roughDate = parsedCreated;
        }
      }

      if (!roughDate || isNaN(roughDate.getTime()) || roughDate.getTime() <= 0) {
        roughDate = new Date();
        validFromIso = formatIsoYmd(roughDate);
        validToIso = shiftIsoMonths(roughDate, planMonths) || validFromIso;
      }

      return {
        validFrom: validFromIso,
        validTo: validToIso,
        paymentDate: roughDate,
        timestamp: roughDate,
        amount: fallbackAmount,
        plan: fallbackPlan,
        isFallback: true
      };
    }

    window.renderPaymentHistoryDrawerContent = function (memberLookupId) {
      const member = (allMembers || []).find(m =>
        m.id === memberLookupId || m.memberId === memberLookupId
      );
      if (!member) return false;

      const memberId = member.memberId || member.id || 'GYM-NEW';
      const docKey = member.id || memberId;
      window.currentPaymentHistoryMemberId = docKey;

      const name = member.name || 'Member';
      const initial = name ? name[0].toUpperCase() : 'M';
      const rawPhone = member.phone || member.phoneNumber || member.mobile || member.contact || '—';
      const phoneDigits = String(rawPhone).replace(/\D/g, '');
      const displayPhone = phoneDigits.length === 10
        ? `+91 ${phoneDigits}`
        : (String(rawPhone).startsWith('+') || rawPhone === '—' ? rawPhone : `+91 ${rawPhone}`);

      // Compute current status badge
      const todayZero = new Date();
      todayZero.setHours(0, 0, 0, 0);
      const expiryStr = (member.expiryDate && member.planExpiryDate && member.expiryDate !== member.planExpiryDate)
        ? member.expiryDate
        : (member.expiryDate || member.planExpiryDate || member.expiry || '');

      let statusLabel = 'EXPIRED';
      let statusClasses = 'bg-red-100 text-red-700';

      if (expiryStr) {
        const expDate = parseHistoryTimestamp(expiryStr);
        if (expDate && expDate.getTime() > 0) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          const daysRem = Math.round((expZero.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24));
          if (daysRem < 0) {
            statusLabel = 'EXPIRED';
            statusClasses = 'bg-red-100 text-red-700';
          } else if (daysRem <= 7) {
            statusLabel = 'EXPIRING SOON';
            statusClasses = 'bg-amber-100 text-amber-700';
          } else {
            statusLabel = 'ACTIVE';
            statusClasses = 'bg-green-100 text-green-700';
          }
        } else {
          statusLabel = 'ACTIVE';
          statusClasses = 'bg-green-100 text-green-700';
        }
      }

      const isMemberExpired = statusLabel === 'EXPIRED';

      // Populate Header
      const avatarEl = document.getElementById('ph-drawer-avatar');
      const nameEl = document.getElementById('ph-drawer-name');
      const phoneEl = document.getElementById('ph-drawer-phone');
      const memberIdEl = document.getElementById('ph-drawer-member-id');
      const statusBadgeEl = document.getElementById('ph-drawer-status-badge');
      const bodyEl = document.getElementById('ph-drawer-body');
      const totalEl = document.getElementById('ph-drawer-total');
      const renewBtnEl = document.getElementById('ph-drawer-renew-btn');

      if (avatarEl) {
        avatarEl.textContent = initial;
        avatarEl.style.background = getAvatarColor(name);
      }
      if (nameEl) nameEl.textContent = name;
      if (phoneEl) phoneEl.textContent = displayPhone;
      if (memberIdEl) memberIdEl.textContent = memberId;
      if (statusBadgeEl) {
        statusBadgeEl.textContent = statusLabel;
        statusBadgeEl.className = `inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-bold rounded-full ${statusClasses}`;
      }

      const renewSelectEl = document.getElementById('ph-renew-plan-select');
      if (renewSelectEl) {
        renewSelectEl.value = normalizeDrawerPlanValue(member.plan || member.planName || '1 Month');
      }
      resetDrawerRenewDateControls(member);
      window.updateDrawerRenewPreview(true);

      // Use stored paymentHistory if available; otherwise generate dynamic fallback from current/expired plan
      const rawHistory = Array.isArray(member.paymentHistory) ? member.paymentHistory.filter(Boolean) : [];
      const effectiveHistory = rawHistory.length > 0
        ? rawHistory
        : [buildFallbackPaymentEntry(member, expiryStr)];

      // Sort paymentHistory newest first using shared comparator
      const indexedHistory = effectiveHistory.map((item, origIdx) => ({ item, origIdx }));
      indexedHistory.sort((a, b) => compareHistoryEntriesDesc(a.item, b.item, a.origIdx, b.origIdx));
      const sortedHistory = indexedHistory.map(entry => entry.item);

      const totalPaid = sortedHistory.reduce((sum, item) => sum + (Number(item?.amount) || 0), 0);
      if (totalEl) {
        totalEl.textContent = `₹${totalPaid.toLocaleString('en-IN')}`;
        totalEl.className = isMemberExpired
          ? 'text-base font-bold text-red-600 font-sans'
          : 'text-base font-bold text-green-600 font-sans';
      }

      if (bodyEl) {
        const currentYear = new Date().getFullYear();
        const fmtRangeDate = (d) => (d && d.getTime() > 0)
          ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : '—';

        const seenRanges = new Set();
        let prevFromIso = '';

        const itemsHtml = sortedHistory.map((item, idx) => {
          const tsDate = parseHistoryTimestamp(item?.paymentDate || item?.timestamp);
          const itemPlanRaw = item?.plan || member.plan || 'Membership Plan';
          const itemMonths = getPlanDurationMonths(itemPlanRaw);
          const stepMonths = Math.max(1, itemMonths);

          // Resolve exact validity period (validFrom -> validTo) in YYYY-MM-DD, with legacy backfill
          let fromIso = '';
          let toIso = '';

          const rawFrom = item?.validFrom ? parseHistoryTimestamp(item.validFrom) : new Date(0);
          const rawTo = item?.validTo ? parseHistoryTimestamp(item.validTo) : new Date(0);

          if (rawFrom.getTime() > 0) fromIso = formatIsoYmd(rawFrom);
          if (rawTo.getTime() > 0) toIso = formatIsoYmd(rawTo);

          if (!fromIso && toIso) {
            fromIso = shiftIsoMonths(toIso, -itemMonths) || toIso;
          } else if (fromIso && !toIso) {
            toIso = shiftIsoMonths(fromIso, itemMonths) || fromIso;
          } else if (!fromIso && !toIso) {
            const parsedExp = expiryStr ? parseHistoryTimestamp(expiryStr) : new Date(0);
            if (idx === 0 && parsedExp.getTime() > 0) {
              toIso = formatIsoYmd(parsedExp);
              fromIso = shiftIsoMonths(toIso, -itemMonths) || toIso;
            } else if (tsDate.getTime() > 0) {
              fromIso = formatIsoYmd(tsDate);
              toIso = shiftIsoMonths(fromIso, itemMonths) || fromIso;
            }
          }

          // Corrupt/Duplicate Range Guard: If two records share the exact same date range,
          // treat the older record as 'Past Plan' and shift its display dates backward cleanly.
          let wasCorrectedPast = false;
          if (fromIso && toIso) {
            if (idx > 0 && seenRanges.has(`${fromIso}|${toIso}`)) {
              wasCorrectedPast = true;
              let guard = 0;
              if (prevFromIso && toIso > prevFromIso) {
                toIso = prevFromIso;
                fromIso = shiftIsoMonths(toIso, -stepMonths) || toIso;
              } else {
                fromIso = shiftIsoMonths(fromIso, -stepMonths) || fromIso;
                toIso = shiftIsoMonths(toIso, -stepMonths) || toIso;
              }
              while (seenRanges.has(`${fromIso}|${toIso}`) && guard < 24) {
                fromIso = shiftIsoMonths(fromIso, -stepMonths) || fromIso;
                toIso = shiftIsoMonths(toIso, -stepMonths) || toIso;
                guard++;
              }
            }
            seenRanges.add(`${fromIso}|${toIso}`);
            prevFromIso = fromIso;
          }

          const vFromDate = fromIso ? parseHistoryTimestamp(fromIso) : new Date(0);
          const vToDate = toIso ? parseHistoryTimestamp(toIso) : new Date(0);

          const validityHeading = (vFromDate.getTime() > 0 && vToDate.getTime() > 0)
            ? `${fmtRangeDate(vFromDate)} to ${fmtRangeDate(vToDate)}`
            : fmtRangeDate(tsDate);

          const amt = Number(item?.amount) || 0;
          const formattedAmt = amt.toLocaleString('en-IN');
          const planLabel = escapeDrawerHtml(itemPlanRaw);
          const loggedShortDate = tsDate.getTime() > 0
            ? tsDate.toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              ...(tsDate.getFullYear() !== currentYear ? { year: 'numeric' } : {})
            })
            : '';
          const txSubtext = wasCorrectedPast
            ? `Paid ₹${formattedAmt} • Past Plan`
            : (item?.isFallback
              ? `Paid ₹${formattedAmt}${loggedShortDate ? ` • Est. ${loggedShortDate}` : ''}`
              : `Paid ₹${formattedAmt}${loggedShortDate ? ` on ${loggedShortDate}` : ''}`);

          const delayMs = Math.min(idx * 65, 450);

          // Current ongoing plan amount is Green; expired members and past plan amounts are Red
          const isCurrentOngoing = !isMemberExpired && idx === 0;
          const dotColorClass = isCurrentOngoing ? 'bg-green-500' : 'bg-red-500';
          const amountColorClass = isCurrentOngoing
            ? 'text-green-600 font-bold'
            : 'text-red-600 font-bold';

          return `
          <div class="relative timeline-fade-up" style="animation-delay: ${delayMs}ms;">
            <span class="absolute -left-[31px] top-1.5 w-3 h-3 ${dotColorClass} rounded-full ring-4 ring-white shadow-xs"></span>
            <div class="bg-gray-50/70 hover:bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 transition-colors">
              <div class="flex items-start justify-between gap-2">
                <p class="text-[13px] font-bold text-gray-900 font-sans leading-snug">${validityHeading}</p>
                <span class="text-sm ${amountColorClass} font-sans shrink-0">+₹${formattedAmt}</span>
              </div>
              <p class="text-xs text-gray-600 font-medium mt-1 truncate">${planLabel}</p>
              <p class="text-[11px] text-gray-400 mt-0.5">${txSubtext}</p>
            </div>
          </div>`;
        }).join('');

        bodyEl.innerHTML = `
        <div class="flex items-center justify-between mb-5">
          <h4 class="text-xs font-bold uppercase tracking-wider text-gray-400">Payment Timeline</h4>
          <span class="text-xs font-semibold text-gray-500 bg-gray-100 px-2.5 py-0.5 rounded-full">${sortedHistory.length} ${sortedHistory.length === 1 ? 'record' : 'records'}</span>
        </div>
        <div class="border-l-2 border-gray-100 ml-3 pl-6 space-y-5 relative">
          ${itemsHtml}
        </div>`;
      }

      return true;
    };

    window.openPaymentHistoryDrawer = function (memberLookupId) {
      if (_ahDrawerMemberId && typeof window.closeAttendanceHistoryDrawer === 'function') {
        window.closeAttendanceHistoryDrawer();
      }
      window.toggleDrawerRenewForm(false);
      const rendered = window.renderPaymentHistoryDrawerContent(memberLookupId);
      if (!rendered) {
        showToast("Member not found", "error");
        return;
      }

      const backdrop = document.getElementById('paymentHistoryBackdrop');
      const drawer = document.getElementById('paymentHistoryDrawer');
      if (!backdrop || !drawer) return;

      if (window._phDrawerCloseTimer) {
        clearTimeout(window._phDrawerCloseTimer);
        window._phDrawerCloseTimer = null;
      }

      backdrop.classList.remove('hidden');
      drawer.classList.remove('hidden');

      requestAnimationFrame(() => {
        backdrop.classList.remove('opacity-0');
        backdrop.classList.add('opacity-100');
        drawer.classList.remove('translate-x-full');
        drawer.classList.add('translate-x-0');
      });

      document.body.classList.add('overflow-hidden');
    };

    window.openMemberRenewDrawer = function (memberLookupId) {
      window.openPaymentHistoryDrawer(memberLookupId);
      if (window.currentPaymentHistoryMemberId) {
        window.toggleDrawerRenewForm(true);
      }
    };

    window.closePaymentHistoryDrawer = function () {
      window.toggleDrawerRenewForm(false);
      const backdrop = document.getElementById('paymentHistoryBackdrop');
      const drawer = document.getElementById('paymentHistoryDrawer');
      if (!backdrop || !drawer) return;

      backdrop.classList.remove('opacity-100');
      backdrop.classList.add('opacity-0');
      drawer.classList.remove('translate-x-0');
      drawer.classList.add('translate-x-full');

      if (window._phDrawerCloseTimer) {
        clearTimeout(window._phDrawerCloseTimer);
      }
      window._phDrawerCloseTimer = setTimeout(() => {
        backdrop.classList.add('hidden');
        drawer.classList.add('hidden');
        const ahDrawer = document.getElementById('attendanceHistoryDrawer');
        if (!ahDrawer || ahDrawer.classList.contains('hidden')) {
          document.body.classList.remove('overflow-hidden');
        }
        window.currentPaymentHistoryMemberId = null;
        window._phDrawerCloseTimer = null;
      }, 300);
    };

    function normalizeDrawerPlanValue(planStr) {
      const selectEl = document.getElementById('ph-renew-plan-select');
      const raw = String(planStr || '').trim();
      const lower = raw.toLowerCase();
      if (selectEl && Array.isArray(Array.from(selectEl.options || []))) {
        const matched = Array.from(selectEl.options).find(opt => String(opt.value || '').toLowerCase() === lower);
        if (matched) return matched.value;
      }
      const months = getPlanDurationMonths(raw);
      if (months >= 12) return '1 Year';
      if (months >= 6) return '6 Months';
      if (months >= 3) return '3 Months';
      if (months >= 2) return '2 Months';
      return '1 Month';
    }

    function getDrawerDefaultPlanPrice(selectedPlan) {
      const plan = normalizeDrawerPlanValue(selectedPlan || '1 Month');
      const selectEl = document.getElementById('ph-renew-plan-select');
      const matchedOpt = selectEl && Array.from(selectEl.options || []).find(opt => opt.value === plan);
      const optPrice = matchedOpt ? Number(matchedOpt.getAttribute('data-price')) : NaN;
      return (!Number.isNaN(optPrice) && optPrice > 0) ? optPrice : resolvePlanPrice(plan);
    }

    function readDrawerRenewAmount(defaultAmount) {
      const amountEl = document.getElementById('ph-renew-amount-input');
      if (amountEl) {
        const rawStr = String(amountEl.value ?? '').trim();
        if (rawStr !== '') {
          const parsed = Number(rawStr);
          if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
        }
      }
      return defaultAmount;
    }

    function isoDiffDays(laterIso, earlierIso) {
      if (!isValidIsoYmd(laterIso) || !isValidIsoYmd(earlierIso)) return null;
      const [y1, m1, d1] = laterIso.split('-').map(Number);
      const [y2, m2, d2] = earlierIso.split('-').map(Number);
      return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
    }

    function toValidIsoDate(val) {
      if (!val) return '';
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      }
      const raw = (typeof val === 'object' && val !== null && !(val instanceof Date) && typeof val.toDate !== 'function' && !val.seconds)
        ? (val.date || val.timestamp || val.checkInDate || val.createdAt || '')
        : val;
      if (!raw) return '';
      const d = parseHistoryTimestamp(raw);
      return d && d.getTime() > 0 ? formatIsoYmd(d) : '';
    }

    function getDrawerMemberLastActivityIso(member, oldExpiryIso) {
      const candidates = [];
      if (isValidIsoYmd(oldExpiryIso)) candidates.push(oldExpiryIso);

      const checkInIso = toValidIsoDate(member?.lastCheckIn);
      if (checkInIso) candidates.push(checkInIso);

      const checkInTsIso = toValidIsoDate(member?.lastCheckInTimestamp);
      if (checkInTsIso) candidates.push(checkInTsIso);

      if (Array.isArray(member?.attendanceHistory)) {
        for (const entry of member.attendanceHistory) {
          const histIso = toValidIsoDate(entry);
          if (histIso) candidates.push(histIso);
        }
      }

      if (candidates.length === 0) return '';
      return candidates.reduce((latest, cur) => (cur > latest ? cur : latest), candidates[0]);
    }

    function getDrawerMemberExpiryContext(member) {
      const todayIso = formatIsoYmd(new Date());
      const rawExpiry = (member?.expiryDate && member?.planExpiryDate && member.expiryDate !== member.planExpiryDate)
        ? member.expiryDate
        : (member?.expiryDate || member?.planExpiryDate || member?.expiry || '');
      const parsedExpiry = rawExpiry ? parseHistoryTimestamp(rawExpiry) : new Date(0);
      const oldExpiryIso = parsedExpiry.getTime() > 0 ? formatIsoYmd(parsedExpiry) : '';
      const isExpired = Boolean(oldExpiryIso && oldExpiryIso < todayIso);
      const lastActivityIso = getDrawerMemberLastActivityIso(member, oldExpiryIso);
      const daysAway = lastActivityIso ? isoDiffDays(todayIso, lastActivityIso) : null;
      const isLongAbsent = Boolean(isExpired && daysAway !== null && daysAway >= 60);
      const defaultStartMode = (isExpired && isLongAbsent) ? 'today' : 'expiry';
      return { todayIso, oldExpiryIso, isExpired, lastActivityIso, daysAway, isLongAbsent, defaultStartMode };
    }

    function syncDrawerRejoinToggleButtons(activeMode) {
      const btnToday = document.getElementById('ph-renew-mode-today');
      const btnExpiry = document.getElementById('ph-renew-mode-expiry');
      const activeCls = 'px-2 py-1.5 text-[11px] font-bold rounded-md bg-white text-blue-600 shadow-sm transition-all cursor-pointer truncate';
      const inactiveCls = 'px-2 py-1.5 text-[11px] font-semibold rounded-md text-gray-500 hover:text-gray-800 transition-all cursor-pointer truncate';
      if (btnToday) btnToday.className = activeMode === 'today' ? activeCls : inactiveCls;
      if (btnExpiry) btnExpiry.className = activeMode === 'expiry' ? activeCls : inactiveCls;
    }

    function isValidIsoYmd(val) {
      return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
    }

    function resetDrawerRenewDateControls(member) {
      const toggleWrap = document.getElementById('ph-renew-rejoin-toggle');
      const startEl = document.getElementById('ph-renew-start-input');
      const endEl = document.getElementById('ph-renew-end-input');
      const selectEl = document.getElementById('ph-renew-plan-select');
      const { todayIso, oldExpiryIso, isExpired, defaultStartMode } = getDrawerMemberExpiryContext(member);

      if (toggleWrap) {
        toggleWrap.classList.toggle('hidden', !isExpired);
      }

      // Expired members away 60+ days default to Start Today (Rejoin); otherwise default to From Last Expiry
      const useToday = isExpired && defaultStartMode === 'today';
      const defaultStart = useToday ? todayIso : (oldExpiryIso || todayIso);
      const activePlan = normalizeDrawerPlanValue(selectEl?.value || member?.plan || '1 Month');
      const months = getPlanDurationMonths(activePlan);
      const defaultEnd = shiftIsoMonths(defaultStart, months) || defaultStart;

      window._drawerRenewStartMode = useToday ? 'today' : 'expiry';
      syncDrawerRejoinToggleButtons(window._drawerRenewStartMode);

      if (startEl) {
        startEl.value = defaultStart;
      }
      if (endEl) {
        delete endEl.dataset.manualOverride;
        endEl.value = defaultEnd;
      }
    }

    window.setDrawerRenewStartMode = function (mode) {
      const member = (allMembers || []).find(m =>
        m.id === window.currentPaymentHistoryMemberId || m.memberId === window.currentPaymentHistoryMemberId
      );
      const startEl = document.getElementById('ph-renew-start-input');
      const endEl = document.getElementById('ph-renew-end-input');
      const selectEl = document.getElementById('ph-renew-plan-select');
      const { todayIso, oldExpiryIso } = getDrawerMemberExpiryContext(member);

      const normalizedMode = (mode === 'expiry' && oldExpiryIso) ? 'expiry' : 'today';
      window._drawerRenewStartMode = normalizedMode;
      syncDrawerRejoinToggleButtons(normalizedMode);

      const nextStart = normalizedMode === 'expiry' ? oldExpiryIso : todayIso;
      const activePlan = normalizeDrawerPlanValue(selectEl?.value || member?.plan || '1 Month');
      const months = getPlanDurationMonths(activePlan);
      const nextEnd = shiftIsoMonths(nextStart, months) || nextStart;

      if (startEl) startEl.value = nextStart;
      if (endEl) {
        delete endEl.dataset.manualOverride;
        endEl.value = nextEnd;
      }
      window.updateDrawerRenewPreview(false, { keepEndDate: true });
    };

    window.onDrawerRenewStartDateChange = function () {
      const member = (allMembers || []).find(m =>
        m.id === window.currentPaymentHistoryMemberId || m.memberId === window.currentPaymentHistoryMemberId
      );
      const startEl = document.getElementById('ph-renew-start-input');
      const endEl = document.getElementById('ph-renew-end-input');
      const selectEl = document.getElementById('ph-renew-plan-select');
      const { todayIso, oldExpiryIso, isExpired } = getDrawerMemberExpiryContext(member);

      const rawStart = startEl ? startEl.value.trim() : '';
      if (isValidIsoYmd(rawStart)) {
        const activePlan = normalizeDrawerPlanValue(selectEl?.value || member?.plan || '1 Month');
        const months = getPlanDurationMonths(activePlan);
        const nextEnd = shiftIsoMonths(rawStart, months) || rawStart;
        if (endEl) {
          delete endEl.dataset.manualOverride;
          endEl.value = nextEnd;
        }
        if (isExpired) {
          if (rawStart === todayIso) {
            window._drawerRenewStartMode = 'today';
            syncDrawerRejoinToggleButtons('today');
          } else if (oldExpiryIso && rawStart === oldExpiryIso) {
            window._drawerRenewStartMode = 'expiry';
            syncDrawerRejoinToggleButtons('expiry');
          } else {
            window._drawerRenewStartMode = 'custom';
            syncDrawerRejoinToggleButtons('custom');
          }
        }
      }
      window.updateDrawerRenewPreview(false, { keepEndDate: true });
    };

    window.onDrawerRenewEndDateChange = function () {
      const endEl = document.getElementById('ph-renew-end-input');
      if (endEl) {
        endEl.dataset.manualOverride = 'true';
      }
      window.updateDrawerRenewPreview(false, { keepEndDate: true });
    };

    function computeDrawerRenewalDetails(member, selectedPlan, customAmount) {
      const plan = normalizeDrawerPlanValue(selectedPlan || member?.plan || '1 Month');
      const months = getPlanDurationMonths(plan);
      const defaultAmount = getDrawerDefaultPlanPrice(plan);
      const amount = (typeof customAmount === 'number' && !Number.isNaN(customAmount) && customAmount >= 0)
        ? customAmount
        : readDrawerRenewAmount(defaultAmount);

      const { todayIso, oldExpiryIso, isExpired, defaultStartMode } = getDrawerMemberExpiryContext(member);
      const startEl = document.getElementById('ph-renew-start-input');
      const endEl = document.getElementById('ph-renew-end-input');

      const inputStart = startEl ? String(startEl.value || '').trim() : '';
      const inputEnd = endEl ? String(endEl.value || '').trim() : '';

      const fallbackStart = (isExpired && defaultStartMode === 'today') ? todayIso : (oldExpiryIso || todayIso);
      const validFrom = isValidIsoYmd(inputStart) ? inputStart : fallbackStart;
      const validTo = isValidIsoYmd(inputEnd) ? inputEnd : (shiftIsoMonths(validFrom, months) || validFrom);

      return { plan, months, amount, defaultAmount, todayIso, oldExpiryIso, isExpired, validFrom, validTo };
    }

    window.onDrawerRenewPlanChange = function () {
      const endEl = document.getElementById('ph-renew-end-input');
      if (endEl) delete endEl.dataset.manualOverride;
      window.updateDrawerRenewPreview(true, { recalcEndDate: true });
    };

    window.updateDrawerRenewPreview = function (syncAmount, opts) {
      const hintEl = document.getElementById('ph-renew-preview-hint');
      const selectEl = document.getElementById('ph-renew-plan-select');
      const amountEl = document.getElementById('ph-renew-amount-input');
      const startEl = document.getElementById('ph-renew-start-input');
      const endEl = document.getElementById('ph-renew-end-input');

      const member = (allMembers || []).find(m =>
        m.id === window.currentPaymentHistoryMemberId || m.memberId === window.currentPaymentHistoryMemberId
      );

      const activePlan = normalizeDrawerPlanValue(selectEl?.value || member?.plan || '1 Month');
      if (amountEl && selectEl) {
        const planChangedSinceSync = amountEl.dataset.lastAutoPlan !== activePlan;
        if (syncAmount === true || (syncAmount !== false && planChangedSinceSync)) {
          delete amountEl.dataset.manualOverride;
          amountEl.value = String(getDrawerDefaultPlanPrice(activePlan));
          amountEl.dataset.lastAutoPlan = activePlan;
        } else if (syncAmount === false) {
          amountEl.dataset.manualOverride = 'true';
        }
      }

      if (member && opts && opts.recalcEndDate) {
        const { todayIso, oldExpiryIso, isExpired, defaultStartMode } = getDrawerMemberExpiryContext(member);
        const rawStart = startEl ? String(startEl.value || '').trim() : '';
        const baseStart = isValidIsoYmd(rawStart) ? rawStart : ((isExpired && defaultStartMode === 'today') ? todayIso : (oldExpiryIso || todayIso));
        const months = getPlanDurationMonths(activePlan);
        const nextEnd = shiftIsoMonths(baseStart, months) || baseStart;
        if (startEl && !isValidIsoYmd(rawStart)) startEl.value = baseStart;
        if (endEl) endEl.value = nextEnd;
      }

      if (!hintEl) return;
      if (!member) {
        hintEl.textContent = '';
        return;
      }

      const details = computeDrawerRenewalDetails(member, activePlan);
      const fmtPreview = (isoStr) => {
        const d = parseHistoryTimestamp(isoStr);
        return d.getTime() > 0
          ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : isoStr;
      };
      const paidShort = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      hintEl.textContent = `Cycle: ${fmtPreview(details.validFrom)} to ${fmtPreview(details.validTo)} • Paid ₹${details.amount.toLocaleString('en-IN')} on ${paidShort}`;
    };

    function focusDrawerRenewAmountInput() {
      const amountEl = document.getElementById('ph-renew-amount-input');
      if (!amountEl) return;
      if (typeof amountEl.focus === 'function') {
        try {
          amountEl.focus({ preventScroll: true });
        } catch {
          amountEl.focus();
        }
      }
      if (typeof amountEl.select === 'function') {
        amountEl.select();
      }
    }

    window.toggleDrawerRenewForm = function (forceShow) {
      const miniForm = document.getElementById('ph-renew-mini-form');
      if (!miniForm) return;
      const shouldShow = (typeof forceShow === 'boolean')
        ? forceShow
        : miniForm.classList.contains('hidden');

      if (shouldShow) {
        const member = (allMembers || []).find(m =>
          m.id === window.currentPaymentHistoryMemberId || m.memberId === window.currentPaymentHistoryMemberId
        );
        const selectEl = document.getElementById('ph-renew-plan-select');
        if (selectEl && member) {
          selectEl.value = normalizeDrawerPlanValue(member.plan || member.planName || '1 Month');
        }
        if (member) {
          resetDrawerRenewDateControls(member);
        }
        window.updateDrawerRenewPreview(true);
        miniForm.classList.remove('hidden');
        focusDrawerRenewAmountInput();
        setTimeout(() => {
          if (!miniForm.classList.contains('hidden')) {
            focusDrawerRenewAmountInput();
          }
        }, 80);
      } else {
        miniForm.classList.add('hidden');
      }
    };

    window.confirmDrawerRenewal = async function () {
      const lookupId = window.currentPaymentHistoryMemberId;
      const memberIdx = (allMembers || []).findIndex(m => m.id === lookupId || m.memberId === lookupId);
      if (memberIdx === -1) {
        showToast("Member not found", "error");
        return;
      }

      const member = allMembers[memberIdx];
      const docId = member.id || lookupId;
      const targetMemberId = member.memberId || docId;
      const selectEl = document.getElementById('ph-renew-plan-select');
      const confirmBtn = document.getElementById('ph-renew-confirm-btn');
      const selectedPlan = selectEl?.value || member.plan || '1 Month';
      const details = computeDrawerRenewalDetails(member, selectedPlan);

      if (details.validFrom && details.validTo && details.validTo < details.validFrom) {
        showToast("Cycle End date cannot be before Cycle Start date", "error");
        return;
      }

      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Saving...';
      }

      const txPaymentDate = new Date();
      const txDateIso = formatIsoYmd(txPaymentDate);
      const currentTimeStr = txPaymentDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      // Strictly separate plan cycle (validFrom..validTo) from exact click payment timestamp (paymentDate)
      const newRenewalEntry = {
        validFrom: details.validFrom,
        validTo: details.validTo,
        paymentDate: txPaymentDate,
        amount: details.amount,
        plan: details.plan
      };

      // Preserve legacy period as historical entry when renewing an older member with empty paymentHistory
      const existingHistory = Array.isArray(member.paymentHistory)
        ? member.paymentHistory.filter(Boolean)
        : [];
      const entriesToAppend = [];
      if (existingHistory.length === 0 && details.oldExpiryIso) {
        const historicalEntry = buildHistoricalPaymentEntry(
          details.oldExpiryIso,
          member.plan || details.plan,
          member
        );
        if (historicalEntry) entriesToAppend.push(historicalEntry);
      }
      entriesToAppend.push(newRenewalEntry);

      const startDateToKeep = member.startDate || details.validFrom;
      const computedStatus = (details.validTo && details.validTo >= details.todayIso) ? 'active' : 'expired';

      try {
        if (isFirebaseLive && db && docId && !String(docId).startsWith('demo-')) {
          const memberRef = doc(db, "members", docId);
          await updateDoc(memberRef, {
            plan: details.plan,
            startDate: startDateToKeep,
            expiryDate: details.validTo,
            planExpiryDate: details.validTo,
            expiry: details.validTo,
            status: computedStatus,
            amount: details.amount,
            planAmount: details.amount,
            paidAmount: details.amount,
            pendingAmount: 0,
            dueAmount: details.amount,
            paymentStatus: 'paid',
            paymentHistory: arrayUnion(...entriesToAppend),
            updatedAt: serverTimestamp()
          });

          await addDoc(collection(db, "transactions"), {
            name: member.name || 'Member',
            memberId: targetMemberId,
            amount: details.amount,
            mode: member.paymentMode || 'Cash',
            type: 'Renewal',
            time: currentTimeStr,
            paymentDate: txPaymentDate,
            date: txDateIso,
            d: txDateIso,
            createdAt: serverTimestamp()
          });
        }

        const updatedHistory = [...existingHistory, ...entriesToAppend];
        allMembers[memberIdx] = {
          ...member,
          plan: details.plan,
          startDate: startDateToKeep,
          expiryDate: details.validTo,
          planExpiryDate: details.validTo,
          expiry: details.validTo,
          status: computedStatus,
          amount: details.amount,
          planAmount: details.amount,
          paidAmount: details.amount,
          pendingAmount: 0,
          dueAmount: details.amount,
          paymentStatus: 'paid',
          paymentHistory: updatedHistory
        };

        allTransactions.unshift({
          id: `tx-renew-${Date.now()}`,
          name: member.name || 'Member',
          memberId: targetMemberId,
          amount: details.amount,
          mode: member.paymentMode || 'Cash',
          type: 'Renewal',
          time: currentTimeStr,
          paymentDate: txPaymentDate,
          date: txDateIso,
          d: txDateIso
        });

        updateDashboardMembers([...allMembers]);
        updateDashboardTransactions([...allTransactions]);
        window.toggleDrawerRenewForm(false);
        window.renderPaymentHistoryDrawerContent(docId);
        showToast(`Fees collected for "${member.name || 'Member'}" (${details.plan}) • ₹${details.amount.toLocaleString('en-IN')}`, 'success');

        // VIP WhatsApp E-Receipt auto-trigger
        if (typeof window.sendPaymentReceiptWhatsApp === 'function') {
          window.sendPaymentReceiptWhatsApp(member.name, member.phone, details.amount, details.validTo);
        }
      } catch (err) {
        console.error("Error saving fees from drawer:", err);
        showToast(`Could not save fees: ${err.message}`, 'error');
      } finally {
        if (confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = 'Save Fees';
        }
      }
    };

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && window.currentPaymentHistoryMemberId) {
        window.closePaymentHistoryDrawer();
      }
    });

    // ── Delete Member from Cloud Firestore ───────────────
    window.deleteMember = async function (docId, memberName) {
      if (!docId) return;
      const confirmDelete = window.confirm(`Are you sure you want to delete member "${memberName || 'this member'}"?\n\nThis will permanently delete the member from Cloud Firestore and refresh the dashboard.`);
      if (!confirmDelete) return;

      showToast(`Deleting "${memberName || 'member'}"...`, 'info');

      try {
        if (isFirebaseLive && db && docId && !docId.startsWith('demo-')) {
          const memberRef = doc(db, "members", docId);
          await deleteDoc(memberRef);

          try {
            const txQuery = query(collection(db, "transactions"), where("memberId", "==", docId));
            const querySnapshot = await getDocs(txQuery);
            if (!querySnapshot.empty) {
              for (const txDoc of querySnapshot.docs) {
                await deleteDoc(txDoc.ref);
              }
            } else if (memberName) {
              const nameQuery = query(collection(db, "transactions"), where("name", "==", memberName));
              const nameSnapshot = await getDocs(nameQuery);
              for (const txDoc of nameSnapshot.docs) {
                await deleteDoc(txDoc.ref);
              }
            }
          } catch (e) {
            console.warn("Firestore tx delete error", e);
          }
        }

        // Remove Member
        allMembers = allMembers.filter(m => (m.id !== docId && m.memberId !== docId));

        // Remove ALL ghost transactions of this member
        allTransactions = allTransactions.filter(t => (t.memberId !== docId && t.id !== docId && (t.name || '').toLowerCase() !== (memberName || '').toLowerCase()));

        updateDashboardMembers([...allMembers]);
        updateDashboardTransactions([...allTransactions]);

        showToast(`Member "${memberName || 'member'}" deleted successfully!`, 'success');
      } catch (err) {
        console.error("Error deleting member:", err);
        showToast(`Delete error: ${err.message}`, 'error');
      }
    };

    // ── Responsive Mobile Sidebar Toggles ─────────────────
    window.toggleSidebar = function () {
      const sidebar = document.getElementById('sidebar');
      const backdrop = document.getElementById('sidebar-backdrop');
      if (!sidebar) return;
      const isClosed = sidebar.classList.contains('-translate-x-full');
      if (isClosed) {
        sidebar.classList.remove('-translate-x-full');
        if (backdrop) backdrop.classList.remove('hidden');
        document.body.classList.add('overflow-hidden', 'md:overflow-auto');
      } else {
        sidebar.classList.add('-translate-x-full');
        if (backdrop) backdrop.classList.add('hidden');
        document.body.classList.remove('overflow-hidden', 'md:overflow-auto');
      }
    };

    window.closeSidebar = function () {
      const sidebar = document.getElementById('sidebar');
      const backdrop = document.getElementById('sidebar-backdrop');
      if (sidebar) sidebar.classList.add('-translate-x-full');
      if (backdrop) backdrop.classList.add('hidden');
      document.body.classList.remove('overflow-hidden', 'md:overflow-auto');
    };

    // ── SPA Tab Navigation Logic ─────────────────────────
    function switchView(targetView, preserveFilter = false, preserveSearch = false) {
      // 0. Automatically clear search inputs and reset search filters on view navigation
      if (!preserveSearch && typeof window.clearSearch === 'function') {
        window.clearSearch();
      }
      if (targetView !== 'attendance') {
        setAttendanceSearchMode(false);
      }

      const dashboardView = document.getElementById('dashboard-view');
      const attendanceView = document.getElementById('attendance-view');
      const membersView = document.getElementById('members-view');
      const paymentsView = document.getElementById('payments-view');
      const plansView = document.getElementById('plans-view');
      const reportsView = document.getElementById('reports-view');
      const settingsView = document.getElementById('settings-view');
      const topTitle = document.getElementById('topbar-title');
      const topbarHeader = document.getElementById('topbar-header') || document.querySelector('.top');
      const topbarSearch = document.getElementById('topbar-search');
      const hideTopSearch = targetView === 'payments' || targetView === 'plans';

      if (topbarHeader) {
        topbarHeader.classList.toggle('top-no-search', hideTopSearch);
        topbarHeader.classList.toggle('top-payments-view', targetView === 'payments');
      }
      if (topbarSearch) {
        topbarSearch.classList.toggle('hidden', hideTopSearch);
      }

      const pageTitles = {
        'dashboard': 'Dashboard',
        'attendance': 'Attendance',
        'members': 'Members',
        'payments': 'Payments & Collections',
        'plans': 'Plans & Packages',
        'reports': 'Monthly Report',
        'settings': 'Settings'
      };

      // 1. Toggle view containers (hidden class)
      if (targetView === 'members') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (membersView) membersView.classList.remove('hidden');
        if (!preserveFilter && typeof window.filterMembersByStatus === 'function') {
          window.filterMembersByStatus('all');
        } else if (typeof renderMembersDirectoryTable === 'function') {
          renderMembersDirectoryTable(allMembers);
        }
      } else if (targetView === 'payments') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.remove('hidden');
        if (typeof window.initPaymentsTab === 'function') {
          window.initPaymentsTab();
        } else if (typeof initPaymentsTab === 'function') {
          initPaymentsTab();
        }
        if (typeof window.renderPaymentsPage === 'function') {
          window.renderPaymentsPage(true);
        }
      } else if (targetView === 'attendance') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.remove('hidden');
        if (typeof updateTodayAttendanceTable === 'function') {
          updateTodayAttendanceTable(allMembers);
        }
      } else if (targetView === 'plans') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (plansView) plansView.classList.remove('hidden');
        if (typeof renderPlansTable === 'function') {
          renderPlansTable(allPlans);
        }
      } else if (targetView === 'reports') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (reportsView) reportsView.classList.remove('hidden');
        if (typeof window.renderReportsView === 'function') {
          window.renderReportsView();
        }
      } else if (targetView === 'settings') {
        if (dashboardView) dashboardView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (attendanceView) attendanceView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.remove('hidden');
        if (typeof window.renderSettingsView === 'function') {
          window.renderSettingsView();
        }
      } else {
        if (attendanceView) attendanceView.classList.add('hidden');
        if (membersView) membersView.classList.add('hidden');
        if (paymentsView) paymentsView.classList.add('hidden');
        if (plansView) plansView.classList.add('hidden');
        if (reportsView) reportsView.classList.add('hidden');
        if (settingsView) settingsView.classList.add('hidden');
        if (dashboardView) dashboardView.classList.remove('hidden');
      }

      // 2. Highlight active sidebar button
      document.querySelectorAll('.sidebar-link').forEach(link => {
        const linkView = link.getAttribute('data-view');
        if (linkView === targetView) {
          link.classList.add('active');
        } else {
          link.classList.remove('active');
        }
      });

      // 3. Update topbar title
      if (topTitle && pageTitles[targetView]) {
        topTitle.textContent = pageTitles[targetView];
      }

      // 4. Reset scroll
      const mainContainer = document.querySelector('main');
      if (mainContainer) mainContainer.scrollTop = 0;

      // 5. Close mobile sidebar drawer if open
      if (window.innerWidth < 768 && typeof window.closeSidebar === 'function') {
        window.closeSidebar();
      }
    }

    window.recordQuickPayment = async function (p) {
      const now = new Date();
      const d = iso(now);
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const amt = Number(p.amount) || 0;
      const txDoc = {
        name: p.name,
        amount: amt,
        mode: p.mode || 'Cash',
        type: p.type || 'Walk-in',
        time: timeStr,
        date: d,
        d: d
      };

      if (isFirebaseLive && db) {
        try {
          const docRef = await addDoc(collection(db, "transactions"), {
            ...txDoc,
            createdAt: serverTimestamp()
          });
          txDoc.id = docRef.id;
        } catch (err) {
          console.error("Firestore quick payment error:", err);
          txDoc.id = 'tx-' + Date.now();
        }
      } else {
        txDoc.id = 'tx-' + Date.now();
      }

      allTransactions.unshift(txDoc);
      window.allTransactions = allTransactions;
      updateDashboardTransactions([...allTransactions]);
      if (typeof window.renderPaymentsPage === 'function') {
        window.renderPaymentsPage(false);
      }
      showToast(`${p.type || 'Payment'} of ₹${amt.toLocaleString('en-IN')} recorded successfully!`, 'success');
    };

    window.switchView = switchView;
    window.setActive = function (el) {
      const view = el.getAttribute('data-view') || 'dashboard';
      if (typeof window.clearSearch === 'function') {
        window.clearSearch();
      }
      if (view === 'members') {
        if (typeof window.filterMembersByStatus === 'function') {
          window.filterMembersByStatus('all');
        }
      }
      switchView(view);
    };

    window.routeToExpiredMembers = function () {
      // 1. Switch to the members tab
      if (typeof window.switchView === 'function') {
        window.switchView('members', true);
      } else {
        document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
        const membersView = document.getElementById('members-view');
        if (membersView) membersView.classList.remove('hidden');
      }

      // 2. Trigger the 'Expired' filter on the members page
      const filterBtns = document.querySelectorAll('.filter-btn, .member-filter-btn, .chip');
      let expiredBtnFound = false;
      filterBtns.forEach(btn => {
        if (btn.textContent.toLowerCase().includes('expired') || btn.dataset.filter === 'expired' || btn.dataset.filter === 'due') {
          btn.click();
          expiredBtnFound = true;
        }
      });

      // Direct fallback function call
      if (!expiredBtnFound && typeof window.filterMembersByStatus === 'function') {
        window.filterMembersByStatus('due');
        expiredBtnFound = true;
      }

      // Fallback if it's a dropdown filter
      if (!expiredBtnFound) {
        const statusSelect = document.getElementById('filter-status');
        if (statusSelect) {
          statusSelect.value = 'expired';
          statusSelect.dispatchEvent(new Event('change'));
        }
      }
    };

    window.routeToAttendance = function () {
      if (typeof window.switchView === 'function') {
        window.switchView('attendance');
      } else {
        document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
        const attendanceView = document.getElementById('attendance-view');
        if (attendanceView) attendanceView.classList.remove('hidden');
      }
    };

    window.routeToPayments = function () {
      if (typeof window.switchView === 'function') {
        window.switchView('payments');
      } else {
        document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
        const topbarHeader = document.getElementById('topbar-header') || document.querySelector('.top');
        const topbarSearch = document.getElementById('topbar-search');
        if (topbarHeader) topbarHeader.classList.add('top-no-search', 'top-payments-view');
        if (topbarSearch) topbarSearch.classList.add('hidden');
        const paymentsView = document.getElementById('payments-view');
        if (paymentsView) paymentsView.classList.remove('hidden');
        if (typeof window.initPaymentsTab === 'function') {
          window.initPaymentsTab();
        }
      }
    };

    window.routeToActiveMembers = function () {
      // 1. Switch to the members tab
      if (typeof window.switchView === 'function') {
        window.switchView('members', true);
      } else {
        document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
        const membersView = document.getElementById('members-view');
        if (membersView) membersView.classList.remove('hidden');
      }

      // 2. Trigger the 'Active' filter on the members page
      const applyFilter = () => {
        const filterBtns = document.querySelectorAll('#chips .chip, .chip, .filter-btn, .member-filter-btn');
        let activeBtnFound = false;
        filterBtns.forEach(btn => {
          const filter = btn.dataset.filter || btn.getAttribute('data-filter') || '';
          if (filter === 'active') {
            btn.click();
            activeBtnFound = true;
          }
        });

        if (!activeBtnFound && typeof window.filterMembersByStatus === 'function') {
          window.filterMembersByStatus('active');
          activeBtnFound = true;
        }
      };

      applyFilter();
      setTimeout(applyFilter, 20);
    };

    window.routeToExpiringSoon = function () {
      // 1. Switch to the members tab
      if (typeof window.switchView === 'function') {
        window.switchView('members', true);
      } else {
        document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
        const membersView = document.getElementById('members-view');
        if (membersView) membersView.classList.remove('hidden');
      }

      // 2. Trigger the 'Expiring soon' filter on the members page
      const applyFilter = () => {
        const filterBtns = document.querySelectorAll('#chips .chip, .chip, .filter-btn, .member-filter-btn');
        let soonBtnFound = false;
        filterBtns.forEach(btn => {
          const text = btn.textContent.toLowerCase();
          const filter = btn.dataset.filter || btn.getAttribute('data-filter') || '';
          if (filter === 'soon' || (text.includes('expiring') && !text.includes('expired'))) {
            btn.click();
            soonBtnFound = true;
          }
        });

        if (!soonBtnFound && typeof window.filterMembersByStatus === 'function') {
          window.filterMembersByStatus('soon');
          soonBtnFound = true;
        }
      };

      applyFilter();
      setTimeout(applyFilter, 20);
    };

    // ── PAYMENTS TAB STATE & ANIMATIONS ───────────────────
    let currentPaymentsFilter = 'all';
    let currentPaymentsSearch = '';

    const planPrices = {
      '1 Month': 1500, 'Monthly': 1500,
      '2 Months': 2500,
      '3 Months': 4000, 'Quarterly': 4000,
      '6 Months': 7500,
      '1 Year': 12000, 'Yearly': 12000, 'Annual': 12000,
      'Walk-in': 300
    };

    // 1. Dynamic Expected Revenue Calculator (Sum of expected amounts of all current members vs collected)
    function calculateExpectedRevenue() {
      if (typeof window.calculateExpectedRevenue === 'function') {
        return window.calculateExpectedRevenue();
      }
      const planPrices = { '1 Month': 1500, 'Monthly': 1500, '2 Months': 2500, '3 Months': 4000, 'Quarterly': 4000, '6 Months': 7500, '1 Year': 12000, 'Yearly': 12000, 'Annual': 12000, 'Walk-in': 300 };
      const membersList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers : [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let expected = 0;
      let collected = 0;
      membersList.forEach(m => {
        if (!m) return;
        const fee = Math.max(0, safeFinite(m.amount, 0) || safeFinite(m.dueAmount, 0) || planPrices[m.plan] || 1500);
        expected += fee;
        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        let isExpired = false;
        const expDate = parseAnyDate(expDateStr);
        if (expDate) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          if (expZero.getTime() < today.getTime()) isExpired = true;
        }
        const s = (m.status || '').toLowerCase();
        if (s === 'active' || (!isExpired && s !== 'inactive' && s !== 'expired')) {
          collected += fee;
        }
      });
      expected = Math.max(0, safeFinite(expected, 0));
      collected = Math.max(0, safeFinite(collected, 0));
      window.currentPotCollected = collected;
      return expected;
    }

    // 2. Luxury Mode Badges
    function getNeonModeBadge(mode) {
      const m = (mode || '').trim();
      if (m === 'Cash') {
        return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-500/10 border border-amber-500/30 text-amber-300 backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]">
      <span class="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]"></span>
      💵 Cash
    </span>`;
      } else if (m === 'UPI') {
        return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]">
      <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"></span>
      📲 UPI
    </span>`;
      } else if (m === 'Card') {
        return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-sky-500/10 border border-sky-500/30 text-sky-300 backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]">
      <span class="w-1.5 h-1.5 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.8)]"></span>
      💳 Card
    </span>`;
      }
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-white/[0.05] text-neutral-300 border border-white/10 backdrop-blur-sm">
    ${m || 'Other'}
  </span>`;
    }

    // 3. Animated Number Counter (Rolls from 0 to target value smoothly)
    function animateNumberCounter(elementId, targetValue, prefix = '₹', duration = 1100) {
      const el = document.getElementById(elementId);
      if (!el) return;
      const startTime = performance.now();
      const startVal = 0;
      const target = Math.round(safeFinite(targetValue, 0));
      const safeDur = Math.max(1, safeFinite(duration, 1100));

      function step(currentTime) {
        const elapsed = Math.max(0, currentTime - startTime);
        const progress = Math.min(elapsed / safeDur, 1);
        const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
        const current = Math.round(startVal + (target - startVal) * ease);
        el.textContent = `${prefix}${current.toLocaleString('en-IN')}`;
        if (progress < 1) {
          requestAnimationFrame(step);
        } else {
          el.textContent = `${prefix}${target.toLocaleString('en-IN')}`;
        }
      }
      requestAnimationFrame(step);
    }

    // 4. Glass Gullak Money Pot: Liquid Fill Animation & Dynamic Target Tracker
    function animateSquidGamePot(pct, collected, expected, remaining, membersCount) {
      const safePct = Math.min(100, Math.max(0, Math.round(safeFinite(pct, 0))));
      const safeCollected = Math.max(0, safeFinite(collected, 0));
      const safeExpected = Math.max(0, safeFinite(expected, 0));
      const safeRemaining = Math.max(0, safeFinite(remaining, 0));
      const safeMembersCount = Math.max(0, Math.round(safeFinite(membersCount, 0)));

      // Dynamic Gullak Liquid Fill Level
      if (typeof window.setGullakFill === 'function') {
        window.setGullakFill(safePct);
      }

      // Percentage counter
      const pctEl = document.getElementById('squid-pot-percentage');
      if (pctEl) {
        const startTime = performance.now();
        const targetPct = safePct;
        function stepPct(currentTime) {
          const elapsed = Math.max(0, currentTime - startTime);
          const progress = Math.min(elapsed / 1100, 1);
          const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
          pctEl.textContent = `${Math.round(targetPct * ease)}%`;
          if (progress < 1) {
            requestAnimationFrame(stepPct);
          } else {
            pctEl.textContent = `${targetPct}%`;
          }
        }
        requestAnimationFrame(stepPct);
      }

      // Dynamic Numbers animation
      animateNumberCounter('squid-expected-revenue', safeExpected, '₹', 1100);
      animateNumberCounter('squid-pot-collected', safeCollected, '₹', 1100);
      const remEl = document.getElementById('squid-remaining-revenue');
      if (remEl) remEl.textContent = formatRupee(safeRemaining);

      const membersCountEl = document.getElementById('squid-members-count');
      if (membersCountEl) {
        membersCountEl.textContent = `${safeMembersCount} ${safeMembersCount === 1 ? 'Member' : 'Members'}`;
      }

      // Status pill
      const statusPill = document.getElementById('squid-pot-status');
      if (statusPill) {
        if (safeMembersCount === 0) {
          statusPill.textContent = "No members yet";
          statusPill.className = "text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/10 text-neutral-400 backdrop-blur-sm";
        } else if (safePct >= 100) {
          statusPill.textContent = "100% Target Met";
          statusPill.className = "text-[11px] font-medium px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)]";
        } else if (safePct >= 50) {
          statusPill.textContent = `${safePct}% Collected`;
          statusPill.className = "text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/10 text-neutral-200 backdrop-blur-sm";
        } else {
          statusPill.textContent = `${safePct}% Collected`;
          statusPill.className = "text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/10 text-neutral-400 backdrop-blur-sm";
        }
      }
    }

    // 5. Render Transaction Table with Luxury Badges
    function renderPaymentsLedger(txList) {
      const tbody = document.getElementById('payments-table-body');
      const badgeCount = document.getElementById('payments-count-badge');
      if (!tbody) return;

      let filtered = (txList || []).filter(t => {
        // Filter by mode
        if (currentPaymentsFilter !== 'all' && (t.mode || '').toLowerCase() !== currentPaymentsFilter.toLowerCase()) {
          return false;
        }
        // Filter by search query
        if (currentPaymentsSearch) {
          const q = currentPaymentsSearch.toLowerCase();
          const nameMatch = (t.name || '').toLowerCase().includes(q);
          const typeMatch = (t.type || '').toLowerCase().includes(q);
          const modeMatch = (t.mode || '').toLowerCase().includes(q);
          if (!nameMatch && !typeMatch && !modeMatch) return false;
        }
        return true;
      });

      filtered = sortTxNewestFirst(filtered);
      if (badgeCount) badgeCount.textContent = `${filtered.length} Records`;

      if (filtered.length === 0) {
        tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-10 text-center text-neutral-400">
          <div class="flex flex-col items-center justify-center gap-2">
            <svg class="w-8 h-8 text-neutral-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <p class="text-sm font-semibold text-neutral-300">No payment transactions found</p>
            <p class="text-xs text-neutral-500">Try adjusting your mode filter or search query</p>
          </div>
        </td>
      </tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(t => {
        const txName = String(t?.name || '').trim() || 'Member';
        const initial = txName.charAt(0).toUpperCase();
        const amountNum = Math.max(0, safeFinite(t?.amount, 0));
        const timeStr = t?.time || 'Today';
        const dateStr = t?.date || 'Today';
        const typeStr = formatTxTypeLabel(t?.type, 'Membership Fee');

        return `
      <tr class="border-b border-white/5 hover:bg-white/[0.04] transition-all duration-200">
        <td class="py-3.5 px-4">
          <div class="flex items-center gap-3">
            <div class="w-8 h-8 rounded-lg bg-white/10 border border-white/15 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-inner">
              ${initial}
            </div>
            <div>
              <p class="font-bold text-white text-xs tracking-wide">${txName}</p>
              <p class="text-[10px] text-neutral-500 font-mono">${t?.id || 'TX-' + Math.floor(1000 + Math.random() * 9000)}</p>
            </div>
          </div>
        </td>
        <td class="py-3.5 px-4">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-medium bg-white/[0.04] border border-white/10 text-neutral-300 font-mono backdrop-blur-sm">
            ${typeStr}
          </span>
        </td>
        <td class="py-3.5 px-4">
          ${getNeonModeBadge(t?.mode)}
        </td>
        <td class="py-3.5 px-4 font-mono text-[11px]">
          <div class="flex flex-col">
            <span class="text-neutral-200 font-semibold">${timeStr}</span>
            <span class="text-[10px] text-neutral-500">${dateStr}</span>
          </div>
        </td>
        <td class="py-3.5 px-4 text-right">
          <span class="font-bold text-white font-mono text-sm tracking-tight">
            ${formatRupee(amountNum)}
          </span>
        </td>
        <td class="py-3.5 px-4 text-center">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 backdrop-blur-sm">
            ✓ Paid
          </span>
        </td>
      </tr>
    `;
      }).join('');
    }

    // Filter Buttons Handler
    window.setPaymentsFilter = function (mode) {
      currentPaymentsFilter = mode;
      ['all', 'cash', 'upi', 'card'].forEach(m => {
        const btn = document.getElementById(`pay-filter-${m}`);
        if (btn) {
          if (m.toLowerCase() === mode.toLowerCase()) {
            btn.className = "px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer active-payment-filter";
          } else {
            btn.className = "px-3 py-1.5 rounded-md font-medium text-neutral-400 hover:text-white transition-all cursor-pointer";
          }
        }
      });
      renderPaymentsLedger(allTransactions);
    };

    // Search Input Handler
    window.handlePaymentsSearch = function (e) {
      currentPaymentsSearch = (e.target.value || '').trim();
      renderPaymentsLedger(allTransactions);
    };

    // 6. Master Init Function for Payments Tab (Squid Game Money Pot & Dynamic Target)
    window.initPaymentsTab = function () {
      const txList = (typeof allTransactions !== 'undefined' && Array.isArray(allTransactions)) ? allTransactions : [];
      const memsList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers : [];
      const todayTxList = (typeof getMergedTodayTransactions === 'function')
        ? getMergedTodayTransactions(txList, memsList)
        : txList.filter(t => (typeof isToday === 'function' ? isToday(t) : true));

      const totalToday = safeFinite(total(todayTxList), 0);
      const cashTotal = safeFinite(by('Cash', todayTxList), 0);
      const upiTotal = safeFinite(by('UPI', todayTxList), 0);
      const cardTotal = safeFinite(by('Card', todayTxList), 0);

      // Animate Total Counter
      animateNumberCounter('payments-total-counter', totalToday, '₹', 1200);

      // Update count text
      const countEl = document.getElementById('payments-today-count-text');
      if (countEl) countEl.textContent = `${todayTxList.length} ${todayTxList.length === 1 ? 'transaction' : 'transactions'} recorded`;

      // Update bottom mini pills
      const miniCash = document.getElementById('pot-mini-cash');
      const miniUpi = document.getElementById('pot-mini-upi');
      const miniCard = document.getElementById('pot-mini-card');
      if (miniCash) miniCash.textContent = formatRupee(cashTotal);
      if (miniUpi) miniUpi.textContent = formatRupee(upiTotal);
      if (miniCard) miniCard.textContent = formatRupee(cardTotal);

      // ── DYNAMIC EXPECTED REVENUE & SQUID GAME POT ANIMATION ──
      const expectedRevenue = Math.max(0, safeFinite(calculateExpectedRevenue(), 0));
      const actualCollected = (Number.isFinite(window.currentPotCollected) && window.currentPotCollected > 0)
        ? window.currentPotCollected
        : totalToday;
      const fillPercentage = expectedRevenue > 0 ? Math.min(100, Math.max(0, Math.round((actualCollected / expectedRevenue) * 100))) : 0;
      const remaining = Math.max(0, expectedRevenue - actualCollected);
      const membersCount = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers.length : 0;

      animateSquidGamePot(fillPercentage, actualCollected, expectedRevenue, remaining, membersCount);

      // Channel Breakdown Bars & Amounts
      const cashAmtEl = document.getElementById('channel-cash-amount');
      const upiAmtEl = document.getElementById('channel-upi-amount');
      const cardAmtEl = document.getElementById('channel-card-amount');
      if (cashAmtEl) cashAmtEl.textContent = formatRupee(cashTotal);
      if (upiAmtEl) upiAmtEl.textContent = formatRupee(upiTotal);
      if (cardAmtEl) cardAmtEl.textContent = formatRupee(cardTotal);

      const totalModes = cashTotal + upiTotal + cardTotal;
      let cashPct = 0, upiPct = 0, cardPct = 0;
      if (totalModes > 0) {
        cashPct = Math.round((cashTotal / totalModes) * 100);
        upiPct = Math.round((upiTotal / totalModes) * 100);
        cardPct = Math.round((cardTotal / totalModes) * 100);
      }

      const barCash = document.getElementById('channel-cash-bar');
      const barUpi = document.getElementById('channel-upi-bar');
      const barCard = document.getElementById('channel-card-bar');
      if (barCash) barCash.style.width = `${cashPct}%`;
      if (barUpi) barUpi.style.width = `${upiPct}%`;
      if (barCard) barCard.style.width = `${cardPct}%`;

      const ratioEl = document.getElementById('channel-ratio-text');
      if (ratioEl) ratioEl.textContent = `${cashPct}% Cash · ${upiPct}% UPI · ${cardPct}% Card`;

      // Render Ledger Table (Live Ticker completely removed)
      renderPaymentsLedger(txList);
    };

    // Called whenever Firestore or local data updates transactions or members
    window.updatePaymentsViewData = function (txList) {
      const paymentsView = document.getElementById('payments-view');
      const isPaymentsActive = paymentsView && !paymentsView.classList.contains('hidden');
      if (isPaymentsActive) {
        window.initPaymentsTab();
      } else {
        renderPaymentsLedger(txList);
      }
    };

    // Add click event listeners to all sidebar menu items
    document.querySelectorAll('.sidebar-link').forEach(link => {
      link.addEventListener('click', function () {
        const view = this.getAttribute('data-view') || 'dashboard';
        if (typeof window.clearSearch === 'function') {
          window.clearSearch();
        }
        if (view === 'members') {
          if (typeof window.filterMembersByStatus === 'function') {
            window.filterMembersByStatus('all');
          }
        }
        switchView(view);
      });
    });

    // ── Working Logout Handler ───────────────────────────
    window.handleLogout = async function () {
      try {
        const authInstance = window.auth || auth || (typeof getAuth === 'function' ? getAuth() : null);
        if (authInstance) {
          await signOut(authInstance);
        }
      } catch (err) {
        console.error("Sign out error:", err);
      } finally {
        window.location.replace("login.html");
      }
    };

    // ── Set Current Date in Headers ──────────────────────
    const now = new Date();
    const fmt = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dateStr = now.toLocaleDateString('en-IN', fmt);
    const topDate = document.getElementById('topbar-date');
    const cashDate = document.getElementById('cash-date');
    const dateEl = document.getElementById('date');
    if (topDate) topDate.textContent = dateStr;
    if (cashDate) cashDate.textContent = dateStr;
    if (dateEl) dateEl.textContent = dateStr;

    // ---------------------------------------------------------
    // 🔥 OVERRIDE TOTALS & MONEY POT TO MATCH ALL-TIME LEDGER
    // ---------------------------------------------------------

    // 1. Canonical Daily Cash filters (strictly filter by paymentDate, ignore validFrom)
    window.total = total;
    window.by = by;

    // 2. Calculate Expected Revenue using strict Plan Prices (Money Pot EXACT calculation)
    window.calculateExpectedRevenue = function () {
      const planPrices = { '1 Month': 1500, 'Monthly': 1500, '2 Months': 2500, '3 Months': 4000, 'Quarterly': 4000, '6 Months': 7500, '1 Year': 12000, 'Yearly': 12000, 'Annual': 12000, 'Walk-in': 300 };
      const membersList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers : [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      let expected = 0;
      let collected = 0;

      membersList.forEach(m => {
        if (!m) return;
        const hasPaid = typeof m.paidAmount === 'number' && Number.isFinite(m.paidAmount);
        const hasPending = typeof m.pendingAmount === 'number' && Number.isFinite(m.pendingAmount);
        if (hasPaid || hasPending) {
          const pv = Math.max(0, safeFinite(m.planAmount, 0) || (safeFinite(m.paidAmount, 0) + safeFinite(m.pendingAmount, 0)) || safeFinite(m.amount, 0) || planPrices[m.plan] || 1500);
          const pd = hasPaid ? Math.max(0, safeFinite(m.paidAmount, 0)) : Math.max(0, pv - Math.max(0, safeFinite(m.pendingAmount, 0)));
          expected += pv;
          collected += pd;
          return;
        }

        // Get the specific saved amount, or fallback to the plan's standard price
        const fee = Math.max(0, safeFinite(m.amount, 0) || safeFinite(m.dueAmount, 0) || planPrices[m.plan] || 1500);

        expected += fee;

        const expDateStr = m.expiryDate || m.planExpiryDate || m.expiry;
        let isExpired = false;
        const expDate = parseAnyDate(expDateStr);
        if (expDate) {
          const expZero = new Date(expDate);
          expZero.setHours(0, 0, 0, 0);
          if (expZero.getTime() < today.getTime()) isExpired = true;
        }
        const s = (m.status || '').toLowerCase();
        if (s === 'active' || (!isExpired && s !== 'inactive' && s !== 'expired')) {
          collected += fee;
        }
      });

      expected = Math.max(0, safeFinite(expected, 0));
      collected = Math.max(0, safeFinite(collected, 0));
      window.currentPotCollected = collected; // Save for Money Pot UI
      return expected;
    };

    // 3. Strictly filter todayTxList inside updateDashboardTransactions by paymentDate for Daily Cash
    window.updateDashboardTransactions = function (txList) {
      const targetList = Array.isArray(txList) ? txList : (Array.isArray(allTransactions) ? allTransactions : []);
      allTransactions = targetList;
      window.allTransactions = targetList;

      // 1. COLLECTED AMOUNT (Active members collected from Money Pot)
      if (typeof window.updateCollectedKpi === 'function') {
        window.updateCollectedKpi();
      }

      // 2. TODAY'S TOTAL (Filter transactions & paymentHistory strictly using paymentDate timestamp)
      const todayTxList = getMergedTodayTransactions(targetList, allMembers);
      renderTodayCashBreakdown(todayTxList);

      // Render recent transactions on dashboard
      const txListContainer = document.getElementById('transactions-list');
      if (txListContainer) {
        if (targetList.length === 0) {
          txListContainer.innerHTML = `<p class="text-xs text-neutral-500 py-4 text-center font-mono">No transactions recorded yet.</p>`;
        } else {
          const sortedTx = (typeof sortTxNewestFirst === 'function') ? sortTxNewestFirst(targetList) : [...targetList].reverse();
          txListContainer.innerHTML = sortedTx.slice(0, 12).map(t => {
            const txName = String(t?.name || '').trim() || 'Member';
            const formattedDateTime = (typeof formatTxDateTime === 'function') ? formatTxDateTime(t?.date || t?.d, t?.time) : (t?.date || 'Today');
            const displayType = formatTxTypeLabel(t?.type, 'Payment');
            return `
            <div class="flex items-center justify-between gap-2.5 sm:gap-3 py-2.5 sm:py-3 px-2.5 sm:px-3 rounded-lg hover:bg-neutral-800/40 transition-colors">
              <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div class="w-9 h-9 sm:w-10 sm:h-10 bg-neutral-800 border border-neutral-700 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0">${txName[0].toUpperCase()}</div>
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-sm text-slate-900 truncate">${txName}</p>
                  <div class="text-[11px] sm:text-xs text-slate-500 leading-snug mt-0.5">
                    <span class="block sm:inline">${displayType}</span>
                    <span class="hidden sm:inline mx-1">·</span>
                    <span class="block sm:inline text-slate-400 sm:text-slate-500">${formattedDateTime}</span>
                  </div>
                </div>
              </div>
              <div class="flex flex-col-reverse sm:flex-row items-end sm:items-center gap-1 sm:gap-3 shrink-0">
                ${(typeof modeIcon === 'function') ? modeIcon(t?.mode) : ''}
                <span class="text-sm font-bold text-emerald-600 font-mono whitespace-nowrap">${formatRupee(t?.amount)}</span>
              </div>
            </div>
          `;
          }).join('');
        }
      }

      const localUpdatePaymentsFn = (typeof updatePaymentsViewData === 'function') ? updatePaymentsViewData : null;
      if (localUpdatePaymentsFn) localUpdatePaymentsFn(txList);
      if (typeof window.updatePaymentsViewData === 'function' && window.updatePaymentsViewData !== localUpdatePaymentsFn) {
        window.updatePaymentsViewData(txList);
      }
      if (typeof window.renderPaymentsPage === 'function') {
        window.renderPaymentsPage(false);
      }
      if (typeof renderPaymentsLedger === 'function') renderPaymentsLedger(txList);
      if (typeof renderWeeklyChart === 'function') renderWeeklyChart();
      if (document.getElementById('reports-view') && !document.getElementById('reports-view').classList.contains('hidden') && typeof window.renderReportsView === 'function') {
        window.renderReportsView();
      }
    };

    window.initPaymentsTab = function () {
      const txList = (typeof allTransactions !== 'undefined' && Array.isArray(allTransactions)) ? allTransactions : [];
      const memsList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers : [];
      const todayTxList = (typeof getMergedTodayTransactions === 'function')
        ? getMergedTodayTransactions(txList, memsList)
        : txList.filter(t => (typeof isToday === 'function' ? isToday(t) : true));
      const totalAll = safeFinite((typeof total === 'function') ? total(todayTxList) : window.total(todayTxList), 0);

      if (typeof animateNumberCounter === 'function') {
        animateNumberCounter('payments-total-counter', totalAll, '₹', 1200);
      }

      const expectedRevenue = Math.max(0, safeFinite((typeof calculateExpectedRevenue === 'function') ? calculateExpectedRevenue() : (typeof window.calculateExpectedRevenue === 'function' ? window.calculateExpectedRevenue() : 0), 0));
      const actualCollected = (Number.isFinite(window.currentPotCollected) && window.currentPotCollected > 0)
        ? window.currentPotCollected
        : totalAll;

      const fillPercentage = expectedRevenue > 0 ? Math.min(100, Math.max(0, Math.round((actualCollected / expectedRevenue) * 100))) : 0;
      const remaining = Math.max(0, expectedRevenue - actualCollected);
      const membersCount = memsList.length;

      if (typeof animateSquidGamePot === 'function') {
        animateSquidGamePot(fillPercentage, actualCollected, expectedRevenue, remaining, membersCount);
      }

      const countEl = document.getElementById('payments-today-count-text');
      if (countEl) countEl.textContent = `${todayTxList.length} ${todayTxList.length === 1 ? 'transaction' : 'transactions'} recorded`;

      const cashTotal = safeFinite((typeof by === 'function') ? by('Cash', todayTxList) : window.by('Cash', todayTxList), 0);
      const upiTotal = safeFinite((typeof by === 'function') ? by('UPI', todayTxList) : window.by('UPI', todayTxList), 0);
      const cardTotal = safeFinite((typeof by === 'function') ? by('Card', todayTxList) : window.by('Card', todayTxList), 0);

      const miniCash = document.getElementById('pot-mini-cash');
      const miniUpi = document.getElementById('pot-mini-upi');
      const miniCard = document.getElementById('pot-mini-card');
      if (miniCash) miniCash.textContent = formatRupee(cashTotal);
      if (miniUpi) miniUpi.textContent = formatRupee(upiTotal);
      if (miniCard) miniCard.textContent = formatRupee(cardTotal);

      const cashAmtEl = document.getElementById('channel-cash-amount');
      const upiAmtEl = document.getElementById('channel-upi-amount');
      const cardAmtEl = document.getElementById('channel-card-amount');
      if (cashAmtEl) cashAmtEl.textContent = formatRupee(cashTotal);
      if (upiAmtEl) upiAmtEl.textContent = formatRupee(upiTotal);
      if (cardAmtEl) cardAmtEl.textContent = formatRupee(cardTotal);

      const totalModes = cashTotal + upiTotal + cardTotal;
      let cashPct = 0, upiPct = 0, cardPct = 0;
      if (totalModes > 0) {
        cashPct = Math.round((cashTotal / totalModes) * 100);
        upiPct = Math.round((upiTotal / totalModes) * 100);
        cardPct = Math.round((cardTotal / totalModes) * 100);
      }

      const barCash = document.getElementById('channel-cash-bar');
      const barUpi = document.getElementById('channel-upi-bar');
      const barCard = document.getElementById('channel-card-bar');
      if (barCash) barCash.style.width = `${cashPct}%`;
      if (barUpi) barUpi.style.width = `${upiPct}%`;
      if (barCard) barCard.style.width = `${cardPct}%`;

      const ratioEl = document.getElementById('channel-ratio-text');
      if (ratioEl) ratioEl.textContent = `${cashPct}% Cash · ${upiPct}% UPI · ${cardPct}% Card`;

      if (typeof renderPaymentsLedger === 'function') renderPaymentsLedger(txList);
      if (typeof window.renderPaymentsPage === 'function') window.renderPaymentsPage(true);
    };

    // Route internal shortcuts
    total = window.total;
    by = window.by;
    calculateExpectedRevenue = window.calculateExpectedRevenue;
    updateDashboardTransactions = window.updateDashboardTransactions;
    initPaymentsTab = window.initPaymentsTab;

    // ── Business Reports View Controller & Analytics Engine ────────────
    window._reportsShiftRange = 'month';
    window._reportsActionTab = 'dues';

    function escapeRepHtml(str) {
      return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    function escapeRepJsArg(str) {
      return String(str == null ? '' : str).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    }

    function parseRepDate(raw) {
      if (!raw) return null;
      if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
      if (typeof raw.toDate === 'function') {
        const dt = raw.toDate();
        return (dt && !isNaN(dt.getTime())) ? dt : null;
      }
      if (typeof raw.seconds === 'number') {
        const dt = new Date(raw.seconds * 1000);
        return isNaN(dt.getTime()) ? null : dt;
      }
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const ymdOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (ymdOnly) {
          return new Date(parseInt(ymdOnly[1], 10), parseInt(ymdOnly[2], 10) - 1, parseInt(ymdOnly[3], 10), 12, 0, 0);
        }
        const dt = new Date(trimmed);
        return isNaN(dt.getTime()) ? null : dt;
      }
      return null;
    }

    function parseRepTimeHour(timeStr) {
      if (!timeStr || typeof timeStr !== 'string') return null;
      const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i);
      if (!m) return null;
      let hour = parseInt(m[1], 10);
      const ampm = m[3] ? m[3].toLowerCase() : '';
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      if (isNaN(hour) || hour < 0 || hour > 23) return null;
      return hour;
    }

    function hasExplicitTimePart(raw) {
      if (!raw) return false;
      if (raw instanceof Date || typeof raw.toDate === 'function' || typeof raw.seconds === 'number') return true;
      if (typeof raw === 'string') {
        return /T\d{2}:\d{2}|\d{1,2}:\d{2}/.test(raw);
      }
      return false;
    }

    function resolveRepTxHour(tx) {
      if (!tx) return null;
      const timeHour = parseRepTimeHour(tx.time);
      if (timeHour !== null) return timeHour;
      const candidates = [tx.paymentDate, tx.createdAt, tx.timestamp, tx.date, tx.d];
      for (const cand of candidates) {
        if (hasExplicitTimePart(cand)) {
          const dt = parseRepDate(cand);
          if (dt) return dt.getHours();
        }
      }
      return null;
    }

    function resolveRepCheckinHour(timestampVal, timeStr) {
      const fromTimeStr = parseRepTimeHour(timeStr);
      if (fromTimeStr !== null) return fromTimeStr;
      if (hasExplicitTimePart(timestampVal)) {
        const dt = parseRepDate(timestampVal);
        if (dt) return dt.getHours();
      }
      return null;
    }

    function classifyRepShift(hour) {
      if (typeof hour !== 'number' || isNaN(hour)) return 'offhours';
      if (hour >= 5 && hour < 12) return 'morning';
      if (hour >= 16 && hour < 23) return 'evening';
      return 'offhours';
    }

    function getRepMemberPlanPrice(member, plansList) {
      if (!member) return 0;
      const plansArr = Array.isArray(plansList)
        ? plansList
        : ((typeof allPlans !== 'undefined' && Array.isArray(allPlans)) ? allPlans : (Array.isArray(window.allPlans) ? window.allPlans : []));
      const planStr = String(member.plan || member.planName || '').trim().toLowerCase();

      if (planStr) {
        const matchedPlan = plansArr.find(p => String(p?.name || '').trim().toLowerCase() === planStr);
        if (matchedPlan && !isNaN(Number(matchedPlan.price)) && Number(matchedPlan.price) > 0) {
          return Number(matchedPlan.price);
        }
      }

      const memberCandidates = [member.fee, member.planAmount, member.dueAmount, member.amount, member.lastPaidAmount];
      for (const c of memberCandidates) {
        const num = Number(c);
        if (!isNaN(num) && num > 0) return num;
      }

      if (planStr && typeof PLAN_DEFAULT_PRICES !== 'undefined' && PLAN_DEFAULT_PRICES) {
        for (const [key, val] of Object.entries(PLAN_DEFAULT_PRICES)) {
          if (key.toLowerCase() === planStr && Number(val) > 0) return Number(val);
        }
      }

      return 0;
    }

    function formatRepCompactRupee(amount) {
      const n = safeFinite(amount, 0);
      if (n <= 0) return '₹0';
      if (n >= 1000) {
        const k = Math.round(n / 100) / 10;
        return '₹' + (Number.isInteger(k) ? k : k.toFixed(1)) + 'k';
      }
      return '₹' + Math.round(n).toLocaleString('en-IN');
    }

    function computeReportsData(membersList, txList, plansList, options = {}) {
      const now = options.now instanceof Date && !isNaN(options.now.getTime()) ? new Date(options.now) : new Date();
      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const todayStr = iso(todayMidnight);
      const curYear = now.getFullYear();
      const curMonth = now.getMonth();
      const curMonthPrefix = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;
      const shiftRange = options.shiftRange === 'today' ? 'today' : 'month';

      const members = Array.isArray(membersList) ? membersList : [];
      const transactions = Array.isArray(txList) ? txList : [];
      const plans = Array.isArray(plansList) ? plansList : [];

      const monthNamesFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthLabel = `${monthNamesFull[curMonth]} ${curYear}`;

      // 1. Monthly Collection & Mode Split
      let monthlyTotal = 0;
      let cashTotal = 0;
      let upiTotal = 0;
      let cardTotal = 0;
      const monthlyTxList = [];

      // Prepare Shift Buckets
      const shifts = {
        range: shiftRange,
        morning: { total: 0, cash: 0, upi: 0, card: 0, checkins: 0 },
        evening: { total: 0, cash: 0, upi: 0, card: 0, checkins: 0 },
        offhours: { total: 0, checkins: 0 }
      };

      // Prepare Last 6 Months Buckets (5 months ago -> current month)
      const growthBuckets = [];
      for (let offset = 5; offset >= 0; offset--) {
        const d = new Date(curYear, curMonth - offset, 1);
        growthBuckets.push({
          year: d.getFullYear(),
          month: d.getMonth(),
          label: monthNamesShort[d.getMonth()],
          amount: 0,
          isCurrent: offset === 0
        });
      }

      transactions.forEach(t => {
        if (!t) return;
        const amt = Number(t.amount);
        const safeAmt = (Number.isFinite(amt) && amt > 0) ? amt : 0;
        const dt = (typeof getEntryPaymentDate === 'function')
          ? getEntryPaymentDate(t)
          : parseRepDate(t.paymentDate || t.d || t.date || t.timestamp || t.createdAt);
        if (!dt) return;

        const tYear = dt.getFullYear();
        const tMonth = dt.getMonth();
        const tIso = iso(dt);
        const modeLower = String(t.mode || 'Cash').trim().toLowerCase();

        // Monthly KPI accumulation
        if (tYear === curYear && tMonth === curMonth) {
          monthlyTotal += safeAmt;
          if (modeLower === 'upi') upiTotal += safeAmt;
          else if (modeLower === 'card') cardTotal += safeAmt;
          else cashTotal += safeAmt;
          monthlyTxList.push({ ...t, _parsedDate: dt, _isoDate: tIso, amount: safeAmt });
        }

        // Last 6 Months Growth Trend
        const gb = growthBuckets.find(b => b.year === tYear && b.month === tMonth);
        if (gb) {
          gb.amount += safeAmt;
        }

        // Shift-Wise Collection accumulation
        const matchesShiftPeriod = shiftRange === 'today'
          ? (tIso === todayStr)
          : (tYear === curYear && tMonth === curMonth);

        if (matchesShiftPeriod) {
          const bucketKey = classifyRepShift(resolveRepTxHour(t));
          if (bucketKey === 'morning' || bucketKey === 'evening') {
            shifts[bucketKey].total += safeAmt;
            if (modeLower === 'upi') shifts[bucketKey].upi += safeAmt;
            else if (modeLower === 'card') shifts[bucketKey].card += safeAmt;
            else shifts[bucketKey].cash += safeAmt;
          } else {
            shifts.offhours.total += safeAmt;
          }
        }
      });

      const modeSum = cashTotal + upiTotal + cardTotal;
      let cashPct = 0, upiPct = 0, cardPct = 0;
      if (modeSum > 0) {
        cashPct = Math.round((cashTotal / modeSum) * 100);
        upiPct = Math.round((upiTotal / modeSum) * 100);
        cardPct = Math.round((cardTotal / modeSum) * 100);
      }

      const maxGrowth = Math.max(...growthBuckets.map(b => b.amount), 0);
      const growth = growthBuckets.map(b => ({
        ...b,
        compactLabel: formatRepCompactRupee(b.amount),
        heightPct: (maxGrowth > 0 && b.amount > 0) ? Math.max(8, Math.round((b.amount / maxGrowth) * 100)) : 0
      }));

      // 2. Members Analysis: Pending Dues, Next 30 Days Forecast, Unpaid Check-ins & Check-in Shifts
      const duesItems = [];
      let duesTotal = 0;
      const forecastItems = [];
      let forecastTotal = 0;
      const unpaidCheckinItems = [];

      // Check if an explicit attendance log array exists; otherwise tally from member records
      const explicitAttendanceLogs = Array.isArray(window.attendanceData) && window.attendanceData.length > 0
        ? window.attendanceData
        : (Array.isArray(window.allAttendance) && window.allAttendance.length > 0 ? window.allAttendance : null);

      if (explicitAttendanceLogs) {
        explicitAttendanceLogs.forEach(a => {
          if (!a) return;
          const dt = parseRepDate(a.timestamp || a.createdAt || a.date || a.d);
          if (!dt) return;
          const aIso = iso(dt);
          const inPeriod = shiftRange === 'today'
            ? (aIso === todayStr)
            : (dt.getFullYear() === curYear && dt.getMonth() === curMonth);
          if (!inPeriod) return;
          const hr = resolveRepCheckinHour(a.timestamp || a.createdAt, a.time || a.lastCheckInTime);
          const bk = classifyRepShift(hr);
          shifts[bk].checkins += 1;
        });
      }

      members.forEach(m => {
        if (!m) return;
        const statusLower = String(m.status || '').trim().toLowerCase();
        const payStatusLower = String(m.paymentStatus || '').trim().toLowerCase();
        const expRaw = m.expiryDate || m.planExpiryDate || m.expiry;
        const expDate = parseRepDate(expRaw);
        let diffDays = null;
        let expIso = '';
        if (expDate) {
          const expZero = new Date(expDate.getFullYear(), expDate.getMonth(), expDate.getDate());
          diffDays = Math.round((expZero.getTime() - todayMidnight.getTime()) / 86400000);
          expIso = iso(expZero);
        }

        const hasExplicitPending = typeof m.pendingAmount === 'number' && Number.isFinite(m.pendingAmount);
        const explicitPending = hasExplicitPending ? Math.max(0, safeFinite(m.pendingAmount, 0)) : null;
        const fee = Math.max(0, safeFinite(getRepMemberPlanPrice(m, plans), 0));
        const isExpiredByDate = diffDays !== null && diffDays < 0;
        const isExpiredStatus = statusLower === 'expired';
        const isUnpaidStatus = payStatusLower === 'unpaid' || payStatusLower === 'pending' || payStatusLower === 'due';
        const isInactiveStatus = statusLower === 'inactive';

        const expFormatted = expDate
          ? expDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
          : '—';

        const effectiveDueAmount = (hasExplicitPending && explicitPending > 0) ? explicitPending : fee;
        const shouldIncludeDue = hasExplicitPending
          ? (explicitPending > 0 || isUnpaidStatus)
          : (isExpiredByDate || isExpiredStatus || isUnpaidStatus);

        // Pending Dues: explicit pending balance, or expired/unpaid legacy plans
        if (shouldIncludeDue && effectiveDueAmount > 0) {
          duesTotal += effectiveDueAmount;
          duesItems.push({
            member: m,
            docId: m.id || m.memberId || '',
            memberId: m.memberId || m.id || 'GYM-ID',
            name: m.name || 'Member',
            phone: m.phone || m.phoneNumber || m.mobile || m.contact || '',
            plan: m.plan || m.planName || 'Monthly',
            expDateFormatted: expFormatted,
            expIso: expIso,
            daysLeft: diffDays !== null ? diffDays : -9999,
            isExpiredByDate: isExpiredByDate || isExpiredStatus,
            dueAmount: effectiveDueAmount
          });
        } else if (!isInactiveStatus && diffDays !== null && diffDays >= 0 && diffDays <= 30) {
          // Next 30 Days Forecast: active members expiring in 0..30 days
          forecastTotal += fee;
          forecastItems.push({
            member: m,
            docId: m.id || m.memberId || '',
            name: m.name || 'Member',
            daysLeft: diffDays,
            expectedAmount: fee
          });
        }

        // Shift Check-in counting from member history if no separate attendance logs array
        const hist = Array.isArray(m.attendanceHistory) ? [...m.attendanceHistory] : [];
        if (m.lastCheckIn && !hist.includes(m.lastCheckIn)) {
          hist.push(m.lastCheckIn);
        }
        const uniqueDates = [...new Set(hist.filter(d => typeof d === 'string' && d.trim().length >= 10).map(d => d.trim().slice(0, 10)))];

        if (!explicitAttendanceLogs) {
          const perDateLogs = (m.attendanceTimestamps && typeof m.attendanceTimestamps === 'object') ? m.attendanceTimestamps : null;
          if (shiftRange === 'today') {
            if (uniqueDates.includes(todayStr)) {
              const hr = resolveRepCheckinHour(m.lastCheckInTimestamp, m.lastCheckInTime);
              shifts[classifyRepShift(hr)].checkins += 1;
            }
          } else {
            uniqueDates.forEach(dStr => {
              if (!dStr.startsWith(curMonthPrefix)) return;
              let hr = null;
              if (perDateLogs && perDateLogs[dStr]) {
                hr = resolveRepCheckinHour(perDateLogs[dStr], typeof perDateLogs[dStr] === 'string' ? perDateLogs[dStr] : '');
              } else if (dStr === m.lastCheckIn || (m.lastCheckInTimestamp && iso(parseRepDate(m.lastCheckInTimestamp) || new Date(0)) === dStr)) {
                hr = resolveRepCheckinHour(m.lastCheckInTimestamp, m.lastCheckInTime);
              } else {
                hr = resolveRepCheckinHour(m.lastCheckInTimestamp, m.lastCheckInTime);
              }
              shifts[classifyRepShift(hr)].checkins += 1;
            });
          }
        }

        // Unpaid Check-ins Detection: expired/unpaid members who have checked in after expiry or today
        if (isExpiredByDate || isExpiredStatus || isUnpaidStatus) {
          const checkedInToday = uniqueDates.includes(todayStr);
          let postExpiryVisits = 0;
          if (expIso) {
            postExpiryVisits = uniqueDates.filter(d => d > expIso).length;
          }
          const explicitUnpaidVisits = Math.max(0, safeFinite(m.unpaidVisits, 0));
          const unpaidVisitsCount = Math.max(postExpiryVisits, explicitUnpaidVisits, checkedInToday ? 1 : 0);

          if (unpaidVisitsCount > 0) {
            unpaidCheckinItems.push({
              member: m,
              docId: m.id || m.memberId || '',
              memberId: m.memberId || m.id || 'GYM-ID',
              name: m.name || 'Member',
              phone: m.phone || m.phoneNumber || m.mobile || m.contact || '',
              plan: m.plan || m.planName || 'Monthly',
              expDateFormatted: expFormatted,
              daysLeft: diffDays !== null ? diffDays : -9999,
              dueAmount: fee,
              unpaidVisits: unpaidVisitsCount,
              lastCheckIn: m.lastCheckIn || (uniqueDates.sort().reverse()[0] || ''),
              isExpiredLabel: (isExpiredByDate || isExpiredStatus) ? 'Expired' : 'Unpaid'
            });
          }
        }
      });

      // Sort Pending Dues: most recently expired first (days closest to 0: e.g., -1, -2, -10...)
      duesItems.sort((a, b) => {
        if (b.daysLeft !== a.daysLeft) return b.daysLeft - a.daysLeft;
        return b.dueAmount - a.dueAmount;
      });

      // Sort Unpaid Check-ins: most recent visit / highest unpaid count first
      unpaidCheckinItems.sort((a, b) => {
        if (a.lastCheckIn !== b.lastCheckIn) return String(b.lastCheckIn).localeCompare(String(a.lastCheckIn));
        return b.unpaidVisits - a.unpaidVisits;
      });

      return {
        monthLabel,
        yearMonthKey: curMonthPrefix,
        monthly: {
          total: monthlyTotal,
          cash: cashTotal,
          upi: upiTotal,
          card: cardTotal,
          cashPct,
          upiPct,
          cardPct,
          txList: monthlyTxList
        },
        dues: {
          total: duesTotal,
          count: duesItems.length,
          items: duesItems
        },
        forecast: {
          total: forecastTotal,
          count: forecastItems.length,
          items: forecastItems
        },
        shifts,
        growth,
        unpaidCheckins: unpaidCheckinItems
      };
    }
    window.computeReportsData = computeReportsData;

    function renderReportsView() {
      const mList = (typeof allMembers !== 'undefined' && Array.isArray(allMembers)) ? allMembers : (Array.isArray(window.allMembers) ? window.allMembers : []);
      const tList = (typeof allTransactions !== 'undefined' && Array.isArray(allTransactions)) ? allTransactions : (Array.isArray(window.allTransactions) ? window.allTransactions : []);
      const pList = (typeof allPlans !== 'undefined' && Array.isArray(allPlans)) ? allPlans : (Array.isArray(window.allPlans) ? window.allPlans : []);

      const data = computeReportsData(mList, tList, pList, {
        shiftRange: window._reportsShiftRange || 'month'
      });

      // Month badge & printable white-label header
      const monthLabelEl = document.getElementById('rep-month-label');
      if (monthLabelEl) monthLabelEl.textContent = data.monthLabel;
      if (typeof syncReportPrintHeader === 'function') syncReportPrintHeader(gymProfile);

      // KPI Card 1: Monthly Collection & 3-segment bar
      const colEl = document.getElementById('rep-kpi-collected');
      if (colEl) colEl.textContent = formatRupee(data.monthly.total);
      const barCash = document.getElementById('rep-bar-cash');
      const barUpi = document.getElementById('rep-bar-upi');
      const barCard = document.getElementById('rep-bar-card');
      const repCashPct = Math.min(100, Math.max(0, safeFinite(data.monthly.cashPct, 0)));
      const repUpiPct = Math.min(100, Math.max(0, safeFinite(data.monthly.upiPct, 0)));
      const repCardPct = Math.min(100, Math.max(0, safeFinite(data.monthly.cardPct, 0)));
      if (barCash) { barCash.style.width = `${repCashPct}%`; barCash.title = `Cash ${repCashPct}%`; }
      if (barUpi) { barUpi.style.width = `${repUpiPct}%`; barUpi.title = `UPI ${repUpiPct}%`; }
      if (barCard) { barCard.style.width = `${repCardPct}%`; barCard.title = `Card ${repCardPct}%`; }
      const modeSplitEl = document.getElementById('rep-kpi-mode-split');
      if (modeSplitEl) {
        modeSplitEl.textContent = `Cash: ${formatRupee(data.monthly.cash)} · UPI: ${formatRupee(data.monthly.upi)} · Card: ${formatRupee(data.monthly.card)}`;
      }

      // KPI Card 2: Pending Fees
      const duesEl = document.getElementById('rep-kpi-dues');
      if (duesEl) duesEl.textContent = formatRupee(data.dues.total);
      const duesCountEl = document.getElementById('rep-kpi-dues-count');
      if (duesCountEl) {
        duesCountEl.textContent = `${data.dues.count} ${data.dues.count === 1 ? 'Member' : 'Members'} unpaid`;
      }

      // KPI Card 3: Next 30 Days Fees
      const forecastEl = document.getElementById('rep-kpi-forecast');
      if (forecastEl) forecastEl.textContent = formatRupee(data.forecast.total);
      const forecastCountEl = document.getElementById('rep-kpi-forecast-count');
      if (forecastCountEl) {
        forecastCountEl.textContent = `From ${data.forecast.count} ${data.forecast.count === 1 ? 'member' : 'members'}`;
      }

      // Shift Cards
      const mTotalEl = document.getElementById('rep-morning-total');
      const mSplitEl = document.getElementById('rep-morning-split');
      const mChkEl = document.getElementById('rep-morning-checkins');
      if (mTotalEl) mTotalEl.textContent = formatRupee(data.shifts.morning.total);
      if (mSplitEl) {
        const cardPart = data.shifts.morning.card > 0 ? ` · Card ${formatRupee(data.shifts.morning.card)}` : '';
        mSplitEl.textContent = `Cash ${formatRupee(data.shifts.morning.cash)} · UPI ${formatRupee(data.shifts.morning.upi)}${cardPart}`;
      }
      if (mChkEl) mChkEl.textContent = `${data.shifts.morning.checkins} ${data.shifts.morning.checkins === 1 ? 'Member came' : 'Members came'}`;

      const eTotalEl = document.getElementById('rep-evening-total');
      const eSplitEl = document.getElementById('rep-evening-split');
      const eChkEl = document.getElementById('rep-evening-checkins');
      if (eTotalEl) eTotalEl.textContent = formatRupee(data.shifts.evening.total);
      if (eSplitEl) {
        const cardPart = data.shifts.evening.card > 0 ? ` · Card ${formatRupee(data.shifts.evening.card)}` : '';
        eSplitEl.textContent = `Cash ${formatRupee(data.shifts.evening.cash)} · UPI ${formatRupee(data.shifts.evening.upi)}${cardPart}`;
      }
      if (eChkEl) eChkEl.textContent = `${data.shifts.evening.checkins} ${data.shifts.evening.checkins === 1 ? 'Member came' : 'Members came'}`;

      const offNoteEl = document.getElementById('rep-offhours-note');
      if (offNoteEl) {
        if (data.shifts.offhours.total > 0 || data.shifts.offhours.checkins > 0) {
          offNoteEl.textContent = `Other Time (Afternoon / Night): ${formatRupee(data.shifts.offhours.total)} collected · ${data.shifts.offhours.checkins} ${data.shifts.offhours.checkins === 1 ? 'member' : 'members'}`;
          offNoteEl.classList.remove('hidden');
        } else {
          offNoteEl.classList.add('hidden');
        }
      }

      // Sync Shift Toggle Buttons UI
      const btnMonth = document.getElementById('rep-shift-btn-month');
      const btnToday = document.getElementById('rep-shift-btn-today');
      if (btnMonth && btnToday) {
        if (data.shifts.range === 'today') {
          btnToday.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-2xs transition-all cursor-pointer';
          btnMonth.className = 'px-3 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all cursor-pointer';
        } else {
          btnMonth.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-2xs transition-all cursor-pointer';
          btnToday.className = 'px-3 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all cursor-pointer';
        }
      }

      // Last 6 Months Fees 6-Bar Chart
      const barsContainer = document.getElementById('rep-growth-bars');
      if (barsContainer) {
        barsContainer.innerHTML = data.growth.map(b => {
          const barVisual = b.amount > 0
            ? (b.isCurrent
              ? `style="height: ${b.heightPct}%; min-height: 6px; max-height: calc(100% - 22px);" class="w-full max-w-[38px] rounded-t-lg bg-gradient-to-t from-blue-600 to-indigo-500 shadow-sm shadow-blue-500/25 transition-all duration-500"`
              : `style="height: ${b.heightPct}%; min-height: 6px; max-height: calc(100% - 22px);" class="w-full max-w-[38px] rounded-t-lg bg-indigo-200/90 hover:bg-indigo-300 transition-all duration-500"`)
            : `style="height: 6px;" class="w-full max-w-[38px] rounded-full bg-slate-200 transition-all duration-500"`;

          const topValCls = b.isCurrent
            ? 'text-[11px] font-bold text-blue-700 mb-1 whitespace-nowrap'
            : 'text-[11px] font-bold text-slate-600 mb-1 whitespace-nowrap';
          const monthCls = b.isCurrent
            ? 'text-xs font-bold text-blue-700 pt-1'
            : 'text-xs font-semibold text-slate-500 pt-1';

          return `
            <div class="flex flex-col items-center justify-end h-full gap-1.5 min-w-0" title="${escapeRepHtml(b.label)} ${b.year}: ${formatRupee(b.amount)}">
              <div class="w-full flex-1 flex flex-col items-center justify-end min-h-0">
                <span class="${topValCls}">${escapeRepHtml(b.compactLabel)}</span>
                <div ${barVisual}></div>
              </div>
              <span class="${monthCls}">${escapeRepHtml(b.label)}</span>
            </div>
          `;
        }).join('');
      }

      // Bottom Section Counts & Action Tabs
      const duesBadge = document.getElementById('rep-tab-dues-count');
      const unpaidBadge = document.getElementById('rep-tab-unpaid-count');
      if (duesBadge) duesBadge.textContent = data.dues.count;
      if (unpaidBadge) unpaidBadge.textContent = data.unpaidCheckins.length;

      const activeTab = window._reportsActionTab === 'unpaid' ? 'unpaid' : 'dues';
      const tabDuesBtn = document.getElementById('rep-tab-dues');
      const tabUnpaidBtn = document.getElementById('rep-tab-unpaid');
      if (tabDuesBtn && tabUnpaidBtn) {
        if (activeTab === 'dues') {
          tabDuesBtn.className = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-slate-900 text-white transition-all cursor-pointer';
          if (duesBadge) duesBadge.className = 'px-1.5 py-0.5 rounded-full text-[10px] bg-white/20 text-white font-mono';
          tabUnpaidBtn.className = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition-all cursor-pointer';
          if (unpaidBadge) unpaidBadge.className = 'px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200 text-slate-700 font-mono';
        } else {
          tabUnpaidBtn.className = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-slate-900 text-white transition-all cursor-pointer';
          if (unpaidBadge) unpaidBadge.className = 'px-1.5 py-0.5 rounded-full text-[10px] bg-white/20 text-white font-mono';
          tabDuesBtn.className = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition-all cursor-pointer';
          if (duesBadge) duesBadge.className = 'px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200 text-slate-700 font-mono';
        }
      }

      const listEl = document.getElementById('rep-action-list');
      if (listEl) {
        const itemsToRender = activeTab === 'unpaid' ? data.unpaidCheckins : data.dues.items;
        if (itemsToRender.length === 0) {
          const emptyMsg = activeTab === 'unpaid'
            ? 'No one is coming without fees today!'
            : 'No pending fees right now!';
          listEl.innerHTML = `
            <div class="py-10 text-center">
              <div class="w-10 h-10 mx-auto rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-600 flex items-center justify-center mb-2">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p class="text-sm font-semibold text-slate-700">${emptyMsg}</p>
            </div>
          `;
        } else {
          const WA_ICON_PATH = 'M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z';
          listEl.innerHTML = itemsToRender.map(item => {
            const name = item.name || 'Member';
            const initial = name ? name[0].toUpperCase() : 'M';
            const avatarColor = (typeof getAvatarColor === 'function') ? getAvatarColor(name) : '#2F6BFF';
            const safeJsName = escapeRepJsArg(name);
            const safeJsPhone = escapeRepJsArg(item.phone || '');
            const safeJsExp = escapeRepJsArg(item.expDateFormatted || '—');
            const safeJsDocId = escapeRepJsArg(item.docId || item.memberId || '');
            const dueAmtNum = Math.max(0, safeFinite(item?.dueAmount, 0));

            let metaHtml = '';
            if (activeTab === 'unpaid') {
              const safeVisits = Math.max(0, Math.round(safeFinite(item?.unpaidVisits, 0)));
              const visitsWord = safeVisits === 1 ? 'unpaid visit' : 'unpaid visits';
              metaHtml = `<p class="text-xs text-slate-500 font-medium leading-snug mt-0.5 break-words">${escapeRepHtml(item.memberId)} · ${safeVisits} ${visitsWord} · ${escapeRepHtml(item.isExpiredLabel || 'Expired')}</p>`;
            } else {
              let expMeta = 'Unpaid Plan';
              const itemDaysLeft = Number(item?.daysLeft);
              if (Number.isFinite(itemDaysLeft) && itemDaysLeft !== -9999) {
                const absDays = Math.abs(itemDaysLeft);
                if (itemDaysLeft < 0) {
                  expMeta = absDays === 1 ? 'Expired 1 day ago' : `Expired ${absDays} days ago`;
                } else if (itemDaysLeft === 0) {
                  expMeta = 'Expires today';
                } else if (itemDaysLeft > 0) {
                  expMeta = `${item.plan || 'Plan'} · ${itemDaysLeft}d left`;
                }
              } else if (item.isExpiredByDate) {
                expMeta = 'Expired';
              }
              metaHtml = `
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1 text-xs leading-snug">
                  <span class="text-slate-500 font-medium">${escapeRepHtml(item.memberId)} · ${escapeRepHtml(expMeta)}</span>
                  <span class="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200/80 text-[11px] font-bold whitespace-nowrap">${formatRupee(dueAmtNum)} Due</span>
                </div>
              `;
            }

            return `
              <div class="rep-due-row py-3 flex items-center justify-between gap-2.5">
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                  <div class="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 shadow-xs"
                    style="background: ${avatarColor}; color: #fff;">
                    ${escapeRepHtml(initial)}
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="font-bold text-sm text-slate-900 truncate leading-tight">${escapeRepHtml(name)}</p>
                    ${metaHtml}
                  </div>
                </div>
                <div class="rep-no-print flex items-center gap-1.5 shrink-0">
                  <button type="button"
                    onclick="window.sendWhatsAppReminder('${safeJsName}', '${safeJsPhone}', '${safeJsExp}', ${dueAmtNum})"
                    class="inline-flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:px-3 sm:h-8 rounded-full sm:rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                    title="Send WhatsApp reminder to ${escapeRepHtml(name)}">
                    <svg class="w-3.5 h-3.5 fill-current text-white shrink-0" viewBox="0 0 24 24"><path d="${WA_ICON_PATH}"/></svg>
                    <span class="hidden sm:inline">WhatsApp</span>
                  </button>
                  <button type="button"
                    onclick="window.openMemberRenewDrawer('${safeJsDocId}')"
                    class="inline-flex items-center justify-center px-3 h-8 text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-xs shadow-blue-500/25 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                    title="Add Fees">
                    Add Fees
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      return data;
    }
    window.renderReportsView = renderReportsView;

    window.setReportsShiftRange = function (range) {
      window._reportsShiftRange = range === 'today' ? 'today' : 'month';
      renderReportsView();
    };

    window.setReportsActionTab = function (tab) {
      window._reportsActionTab = tab === 'unpaid' ? 'unpaid' : 'dues';
      renderReportsView();
    };

    function csvEscapeCell(val) {
      const str = String(val == null ? '' : val);
      return `"${str.replace(/"/g, '""')}"`;
    }

    function buildReportsBackupCSVContent(data) {
      const rows = [];
      rows.push(['GYMPRO MONTHLY BUSINESS BACKUP', data.monthLabel]);
      rows.push([]);
      rows.push(['--- MONTHLY SUMMARY ---']);
      rows.push(['Metric', 'Value']);
      rows.push(['Month', data.monthLabel]);
      rows.push(['Monthly Collection (INR)', data.monthly.total]);
      rows.push(['Cash Collection (INR)', data.monthly.cash]);
      rows.push(['UPI Collection (INR)', data.monthly.upi]);
      rows.push(['Card Collection (INR)', data.monthly.card]);
      rows.push(['Pending Dues Total (INR)', data.dues.total]);
      rows.push(['Pending Dues Members', data.dues.count]);
      rows.push(['Next 30 Days Forecast (INR)', data.forecast.total]);
      rows.push(['Expected Upcoming Renewals', data.forecast.count]);
      rows.push([`Morning Shift (${data.shifts.range === 'today' ? 'Today' : 'This Month'}) Collection (INR)`, data.shifts.morning.total]);
      rows.push([`Morning Shift Check-ins`, data.shifts.morning.checkins]);
      rows.push([`Evening Shift (${data.shifts.range === 'today' ? 'Today' : 'This Month'}) Collection (INR)`, data.shifts.evening.total]);
      rows.push([`Evening Shift Check-ins`, data.shifts.evening.checkins]);
      rows.push([]);

      rows.push(['--- PENDING DUES LIST ---']);
      rows.push(['Member ID', 'Name', 'Phone', 'Plan', 'Expiry Date', 'Days Left', 'Due Amount (INR)']);
      if (data.dues.items.length === 0) {
        rows.push(['None', 'All dues cleared', '', '', '', '', 0]);
      } else {
        data.dues.items.forEach(item => {
          rows.push([
            item.memberId,
            item.name,
            item.phone,
            item.plan,
            item.expDateFormatted,
            item.daysLeft === -9999 ? 'Expired' : item.daysLeft,
            item.dueAmount
          ]);
        });
      }
      rows.push([]);

      rows.push(['--- CURRENT MONTH TRANSACTIONS ---']);
      rows.push(['Date', 'Time', 'Member Name', 'Member ID', 'Type', 'Mode', 'Amount (INR)']);
      if (data.monthly.txList.length === 0) {
        rows.push(['None', '', 'No transactions recorded this month', '', '', '', 0]);
      } else {
        data.monthly.txList.forEach(t => {
          rows.push([
            t._isoDate || t.date || '',
            t.time || '',
            t.name || '',
            t.memberId || '',
            t.type || 'Payment',
            t.mode || 'Cash',
            Number(t.amount) || 0
          ]);
        });
      }

      return '\uFEFF' + rows.map(r => r.map(csvEscapeCell).join(',')).join('\r\n');
    }
    window.buildReportsBackupCSVContent = buildReportsBackupCSVContent;

    window.exportReportsBackupCSV = function () {
      const data = renderReportsView();
      const csvContent = buildReportsBackupCSVContent(data);
      const filename = `GymPro_Monthly_Backup_${data.yearMonthKey}.csv`;

      if (typeof document !== 'undefined' && typeof Blob !== 'undefined') {
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (typeof showToast === 'function') {
          showToast(`Exported ${filename}`, 'success');
        }
      }
      return { filename, csvContent };
    };

    window.printMonthlyReport = function () {
      renderReportsView();
      if (typeof window.print === 'function') {
        window.print();
      }
    };

    // Initialize Dashboard Weekly Chart
    if (typeof setupWeeklyChartListeners === 'function') setupWeeklyChartListeners();
    if (typeof renderWeeklyChart === 'function') renderWeeklyChart();
