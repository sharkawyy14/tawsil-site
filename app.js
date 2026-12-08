/* توصيل — تطبيق إدارة طلبات التوصيل والتحصيل. واجهة عربية RTL، بيانات محلية على الجهاز. */
/* eslint-disable */
import { config as FILE_CONFIG } from './config.js';
import { createBackend } from './backend.js';

const AREAS = ['مدينة نصر', 'المعادي', 'فيصل', 'الهرم', 'التجمع الخامس', 'مصر الجديدة', 'المنيل', 'الدقي', 'شبرا', 'حلوان', 'المقطم', 'عين شمس', '6 أكتوبر', 'الشيخ زايد'];

const DEFAULT_ZONE_PRICES = { 'مدينة نصر': 45, 'المعادي': 50, 'فيصل': 50, 'الهرم': 55, 'التجمع الخامس': 50, 'مصر الجديدة': 45, 'المنيل': 45, 'الدقي': 50, 'شبرا': 45, 'حلوان': 60, 'المقطم': 50, 'عين شمس': 50, '6 أكتوبر': 55, 'الشيخ زايد': 55 };

/* سعر التوصيل بيتحدد من منطقة التسليم. التاجر مش بيغيّره.
   كل منطقة: سعر التاجر، أجر المندوب، وطريقة العمولة (نسبة أو مبلغ ثابت). */
let zoneStore = null;
function zoneDefaults() {
    try {
        if (typeof data !== 'undefined' && data && data.zoneDefaults) return data.zoneDefaults;
    } catch (e) { /* ignore */ }
    return { commissionMode: 'percent', commissionValue: 1, riderFee: null };
}
function zoneList() {
    const stored = zoneStore || [];
    const d = zoneDefaults();
    if (!stored.length) {
        return AREAS.map((a) => ({ name: a, price: Number(DEFAULT_ZONE_PRICES[a]) || 45, riderFee: 0, commissionMode: d.commissionMode, commissionValue: d.commissionValue }));
    }
    return stored.filter((z) => z && z.name).map((z) => ({
        name: String(z.name),
        price: Number(z.price) || 0,
        riderFee: Number(z.riderFee) || 0,
        commissionMode: z.commissionMode === 'fixed' ? 'fixed' : 'percent',
        commissionValue: Number(z.commissionValue) || 0,
    })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
function zoneInfo(area) {
    const z = zoneList().find((x) => x.name === area);
    return z || { name: area, price: 45, riderFee: 0, commissionMode: 'percent', commissionValue: 0 };
}
function zonePrice(area) { return zoneInfo(area).price; }
/* عمولة التحصيل: نسبة من الكاش اللي اتحصّل، أو مبلغ ثابت على الأوردر */
function commissionAmount(zone, cod) {
    if (!zone) return 0;
    const v = Number(zone.commissionValue) || 0;
    if (zone.commissionMode === 'fixed') return Math.round(v * 100) / 100;
    return Math.round(Number(cod) * v) / 100;
}
function commissionLabel(mode, value) {
    return mode === 'fixed' ? ('ثابت ' + money(value)) : (String(Number(value) || 0) + '%');
}
/* الموقع على الخريطة: بنقبل لينك جوجل ماب أو إحداثيات، وبنوحّدهم لصيغة واحدة */
function normalizeMaps(raw) {
    const s = String(raw || '').trim();
    if (!s) return { url: '' };
    const coord = s.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (coord) {
        const la = Number(coord[1]);
        const ln = Number(coord[2]);
        if (Math.abs(la) <= 90 && Math.abs(ln) <= 180) return { url: 'https://www.google.com/maps?q=' + la + ',' + ln };
        return { error: 'الإحداثيات مش صح — اكتب خط العرض وخط الطول بالشكل ده: 30.0444,31.2357' };
    }
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { return { error: 'اللينك مش صالح' }; }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const allowed = ['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'google.com', 'google.com.eg', 'maps.google.com.eg', 'g.co'];
    const ok = allowed.some((h) => host === h || host.endsWith('.' + h));
    if (!ok) return { error: 'ده مش لينك جوجل ماب' };
    return { url: u.toString() };
}
/* اللينك اللي المندوب بيفتحه: لينك الموقع لو موجود، وإلا بحث بالعنوان المكتوب */
function mapsHref(o) {
    const url = (o && o.mapsUrl) ? String(o.mapsUrl) : '';
    if (url) return url;
    const q = [o && o.address, o && o.area].filter(Boolean).join('، ');
    return q ? ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q)) : '';
}

/* جوه التطبيق الـ WebView بيسلّم اللينك الخارجي لتطبيق الخرايط، لكن target=_blank بيتوه فيه.
   بنمسك الضغطة هنا: جوّا التطبيق نفتح في نفس الإطار (الـ WebView بيحوّلها لتطبيق الخرايط)،
   وبرّا التطبيق نفتح تاب جديد زي أي لينك عادي. */
/* نسخ الرقم: المحاولة الأولى بالمتصفح، ولو مرفوضة بنستخدم خانة مخفية */
function copyText(txt) {
    const v = String(txt || '');
    if (!v) return;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(v).catch(function () { fallbackCopy(v); });
            return;
        }
    } catch (e) {}
    fallbackCopy(v);
}
function fallbackCopy(v) {
    try {
        const ta = document.createElement('textarea');
        ta.value = v;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    } catch (e) {}
}
const APP_APK_URL = 'https://xklmaipzfxeqlpkalgtz.supabase.co/storage/v1/object/public/tawsil-app/tawsil-latest.apk';
const SHELL_VER = (function () {
    try {
        if (typeof window !== 'undefined' && window.TawsilShell && window.TawsilShell.version) {
            return String(window.TawsilShell.version() || '');
        }
    } catch (e) {}
    return '';
})();

const IN_APP_SHELL = (typeof location !== 'undefined' && location.hostname === 'appassets.androidplatform.net');
document.addEventListener('click', function (ev) {
    const a = ev.target && ev.target.closest ? ev.target.closest('a.tp-map-link, a.tp-map-btn') : null;
    if (!a) return;
    const url = a.getAttribute('href');
    if (!url) return;
    ev.preventDefault();
    if (IN_APP_SHELL) { location.href = url; return; }
    const w = window.open(url, '_blank', 'noopener');
    if (!w) location.href = url;
}, true);

/* زرار الاتصال: لو التطبيق فيه جسر بننادي عليه (اتصال مباشر أو شاشة الرقم)، وإلا اللينك بيتصرف لوحده */
document.addEventListener('click', function (ev) {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[data-call]') : null;
    if (!a) return;
    const num = a.getAttribute('data-call');
    if (!num) return;
    try {
        if (typeof window !== 'undefined' && window.TawsilShell && window.TawsilShell.call) {
            ev.preventDefault();
            window.TawsilShell.call(num);
        }
    } catch (e) {
        try { location.href = 'tel:' + num; } catch (e2) {}
    }
}, true);

/* الشحنة «مع المندوب» = لسه ما اتقفلتش: معاه أو في الطريق. أول ما تتسلّم أو تفشل أو ترجع للتاجر بتخرج من قايمة شغله. */
const OPEN_WITH_RIDER = ['picked', 'out'];
/* رقم نسخة الواجهة — بيتزود مع كل إصدار، وبيظهر في الإعدادات عشان نعرف الجهاز شايل أنهي نسخة */
const APP_BUILD = 88;
/* والقايمة التانية (التسليمات) بتاخد المقفول كله: اتسلّم أو اترفض أو رجع للتاجر — القايمتين متكاملتين */
const CLOSED_OUTCOMES = ['delivered', 'failed'];

const FLOW = {
    new: { label: 'جديد', cls: 'st-new', next: [['warehouse', 'استلمتها في المخزن']] },
    warehouse: { label: 'في المخزن', cls: 'st-wh', next: [['picked', 'سلّمتها للمندوب'], ['returned', 'رجع للتاجر']] },
    picked: { label: 'مع المندوب', cls: 'st-picked', next: [['out', 'خرج للتوصيل'], ['returned', 'رجع للتاجر']] },
    out: { label: 'في الطريق', cls: 'st-out', next: [['delivered', 'اتسلّم والفلوس اتحصّلت'], ['failed', 'محاولة فاشلة']] },
    arrived: { label: 'تم الوصول للعميل', cls: 'st-out', next: [] },
    delivered: { label: 'اتسلّم', cls: 'st-ok', next: [] },
    failed: { label: 'محاولة فاشلة', cls: 'st-bad', next: [['out', 'إعادة محاولة'], ['returned', 'رجع للتاجر']] },
    returned: { label: 'رجع للتاجر', cls: 'st-back', next: [] },
};

const STORE_KEY = 'tawsil.v1';

/* ---------- helpers ---------- */
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = (p) => p + Math.random().toString(36).slice(2, 8);
const nf = (n) => new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 0 }).format(Number(n) || 0);
const money = (n) => nf(n) + ' ج.م';
const dayKey = (d) => { const x = new Date(d); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); };
const isToday = (d) => d && dayKey(d) === dayKey(new Date());
const fmtWhen = (iso) => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const fmtClock = (iso) => { const d = new Date(iso); return d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }); };

function enc(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function dec(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
}

/* اللينك بيشيل كود الشحنة والحالة والتوقيتات بس. مفيش اسم عميل ولا موبايل ولا عنوان ولا مبالغ ولا اسم تاجر. */
function trackingPayload(o) {
    return {
        c: o.code,
        s: o.status,
        t: (o.events || []).map((e) => [e.s, e.at]),
    };
}

/* ---------- storage ---------- */
function loadState() {
    try {
        const raw = window.localStorage.getItem(STORE_KEY);
        if (raw) return JSON.parse(raw);
    } catch (e) { /* storage blocked */ }
    return null;
}
function saveState(data) {
    try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(data));
        return true;
    } catch (e) { return false; }
}

/* ---------- seed ---------- */
function seed() {
    const now = new Date();
    const at = (dayOffset, h, m) => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, m, 0, 0);
        return d.toISOString();
    };
    const merchants = [
        { id: 'm1', name: 'نور ستايل', phone: '01001234567', area: 'مدينة نصر', fee: 45, commission: 1, owner: 'أحمد نور', tiers: [{ from: 0, price: 45 }, { from: 100, price: 40 }, { from: 300, price: 35 }] },
        { id: 'm2', name: 'صيدلية الحياة', phone: '01109876543', area: 'المعادي', fee: 40, commission: 1, owner: 'د. هالة', tiers: [{ from: 0, price: 40 }, { from: 100, price: 36 }, { from: 300, price: 32 }] },
        { id: 'm3', name: 'كيك بوتيك', phone: '01223334455', area: 'فيصل', fee: 50, commission: 1.5, owner: 'مروة', tiers: [{ from: 0, price: 50 }, { from: 100, price: 45 }, { from: 300, price: 40 }] },
        { id: 'm4', name: 'تكنو زون', phone: '01005556677', area: 'الهرم', fee: 55, commission: 1, owner: 'سامح', tiers: [{ from: 0, price: 55 }, { from: 100, price: 48 }, { from: 300, price: 42 }] },
    ];
    const riders = [
        { id: 'r1', name: 'أحمد سيد', phone: '01011112222', active: true },
        { id: 'r2', name: 'محمود عبد الله', phone: '01022223333', active: true },
        { id: 'r3', name: 'كريم فتحي', phone: '01033334444', active: true },
    ];
    const rows = [
        ['m1', 'سارة محمد', '01098765432', '٥ شارع مصطفى النحاس، الدور ٣', 'مدينة نصر', 850, 'r1', ['new', at(0, 11, 10)]],
        ['m1', 'هند عادل', '01012345678', '١٢ شارع عباس العقاد، الدور ٢', 'مدينة نصر', 420, 'r1', ['new', at(0, 12, 5)]],
        ['m1', 'منى رأفت', '01115558888', '٧ شارع الطيران', 'مدينة نصر', 1250, 'r1', ['picked', at(0, 10, 40)], 'out'],
        ['m2', 'أمينة فؤاد', '01277778888', '٣ شارع ٩، المعادي', 'المعادي', 260, 'r2', ['delivered', at(0, 9, 20)]],
        ['m2', 'خالد سمير', '01066554433', '١٥ شارع ٢١٦', 'المعادي', 175, 'r2', ['delivered', at(0, 10, 5)]],
        ['m3', 'ياسمين عمر', '01555667788', '٢ شارع الملك فيصل', 'فيصل', 640, 'r3', ['out', at(0, 13, 0)]],
        ['m3', 'ريم حسن', '01233445566', '٢٢ شارع العشرين', 'فيصل', 300, 'r3', ['failed', at(0, 14, 15)]],
        ['m4', 'عمر إبراهيم', '01199887766', '٩ شارع الهرم الرئيسي', 'الهرم', 2400, 'r3', ['out', at(0, 12, 45)]],
        ['m1', 'داليا منير', '01000112233', '٤ شارع النصر', 'مدينة نصر', 990, 'r1', ['delivered', at(-1, 16, 30)]],
        ['m2', 'طارق يحيى', '01144556677', '١٠ شارع ٧٧', 'المعادي', 145, 'r2', ['delivered', at(-1, 17, 10)]],
        ['m3', 'سلمى عاطف', '01055667788', '٦ شارع فيصل', 'فيصل', 520, 'r3', ['delivered', at(-1, 18, 0)]],
        ['m4', 'حسن علي', '01288990011', '٣ شارع العريش', 'الهرم', 1750, 'r2', ['returned', at(-1, 15, 20)]],
        ['m1', 'نورهان سامي', '01566778899', '١٨ شارع مكرم عبيد', 'مدينة نصر', 680, 'r1', ['delivered', at(-2, 14, 0)]],
        ['m4', 'أيمن رشاد', '01077889900', '٥ شارع ترسا', 'الهرم', 3100, 'r2', ['delivered', at(-2, 19, 30)]],
        ['m1', 'فاطمة علي', '01011223344', '٨ شارع حسن مأمون، الدور ٤', 'مدينة نصر', 540, 'r1', ['out', at(0, 13, 40)]],
        ['m1', 'عمرو صلاح', '01099887766', '٢٣ شارع مصطفى النحاس', 'مدينة نصر', 320, 'r1', ['picked', at(0, 14, 20)]],
        ['m1', 'نادية فتحي', '01555443322', '٤١ شارع عباس العقاد', 'مدينة نصر', 1100, 'r1', ['failed', at(0, 15, 0)]],
    ];
    const orders = rows.map((row, i) => {
        const [merchantId, customer, phone, address, area, cod, riderId, first] = row;
        const merchant = merchants.find((m) => m.id === merchantId);
        const created = first[1];
        const events = [{ s: 'new', at: created }];
        const chain = first.slice(2);
        const path = { picked: ['picked'], out: ['picked', 'out'], delivered: ['picked', 'out', 'delivered'], failed: ['picked', 'out', 'failed'], returned: ['picked', 'returned'] }[first[0]] || [];
        const all = chain.concat(path);
        all.forEach((s, k) => {
            const base = new Date(created).getTime() + (k + 1) * 55 * 60 * 1000;
            events.push({ s, at: new Date(base).toISOString() });
        });
        const status = events[events.length - 1].s;
        const deliveredAt = status === 'delivered' ? events[events.length - 1].at : null;
        return {
            id: 'o' + (i + 1),
            code: 'TS-' + (1041 + i),
            merchantId, customer, phone, address, area,
            cod: Number(cod),
            fee: merchant.fee,
            commission: Math.round((Number(cod) * merchant.commission) / 100),
            status,
            riderId,
            createdAt: created,
            deliveredAt,
            cashSettledAt: status === 'delivered' && i < 9 ? events[events.length - 1].at : null,
            events,
        };
    });
    return { merchants, riders, orders, handovers: [], adjustments: [] };
}

/* ---------- app ---------- */
export function mountApp(root, opts) {
    const options = opts || {};
    const fileConfig = options.config || FILE_CONFIG || {};
    const remote = fileConfig && fileConfig.supabaseUrl && fileConfig.supabaseAnonKey ? createBackend(fileConfig) : null;
    let data = remote ? { merchants: [], riders: [], orders: [], handovers: [], adjustments: [] } : loadState();
    let persist = true;
    if (!data) { data = seed(); persist = saveState(data); }
    const A = { email: '', authed: false, busy: false, error: '', needUpdate: false, loading: false, restoring: false };

    const S = {
        view: remote ? 'login' : 'dash',
        callNum: '',
        callShow: false,
        riderFrom: '',
        riderTo: '',
        riderQuick: 'today',
        role: 'admin',
        merchantId: 'm1',
        filter: 'all',
        q: '',
        sel: null,
        selMerchant: null,
        note: '',
        toast: '',
        trackToken: '',
        trackData: null,
        trackLoading: false,
        trackError: '',
        riderId: '',
        failFor: '',
        pendingFail: null,
        failOther: '',
        proofPath: {},
        proofBusy: '',
        proofUrls: {},
        camFor: '',
        confirmDeliver: '',
        confirmArrive: '',
        confirmReset: '',
        confirmDelRider: '',
        wipeStage: '',
        pendingOrder: null,
        confirmPost: null,
        lastCode: '',
        editMerchant: '',
        editRider: '',
        acctFor: '',
        adjFor: '',
        guardId: '',
        guardText: '',
        moneyPeriod: 'day',
    };

    /* لينك العميل: الصفحة العامة بتفتح بكود الشحنة في العنوان (?code= أو ?track=)
       من غير تسجيل دخول، وبتعرض الحالة والتوقيت بس. */
    try {
        const qs = new URLSearchParams(String((typeof location !== 'undefined' && location.search) || ''));
        const codeFromUrl = String(qs.get('code') || qs.get('track') || '').trim();
        if (codeFromUrl) { S.trackToken = codeFromUrl; S.view = 'track'; }
    } catch (e) {}
    if (options.staticMode) {
        const route = (((typeof window !== 'undefined' && window.instinctFile) || {}).initialRoute) || '/';
        const map = { '/orders': 'orders', '/riders': 'riders', '/merchants': 'merchants', '/new': 'new', '/settings': 'settings', '/track': 'track', '/order': 'order', '/merchant': 'merchant' };
        if (map[route]) S.view = map[route];
        if (route === '/rider') { S.role = 'rider'; S.riderId = (data.riders[0] || {}).id || ''; S.view = 'rider'; }
        if (route === '/order') S.sel = data.orders[data.orders.length - 1].id;
        if (route === '/merchant') S.selMerchant = 'm1';
        if (route === '/trackview') {
            const o = data.orders.find((x) => x.id === 'o6') || data.orders[0];
            S.trackToken = enc(trackingPayload(o));
        }
    }

    const embedded = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();

    function save() { persist = saveState(data); }
    function merchantOf(o) { return data.merchants.find((m) => m.id === o.merchantId) || { name: '—', fee: 0, commission: 0 }; }
    function riderOf(id) { return data.riders.find((r) => r.id === id) || null; }
    /* التصفير: الشحنات المقفولة قبل تاريخ تصفير التاجر مش بتظهر له، والمسؤول بيشوف كل حاجة */
    function afterReset(o, kind, id) {
        const cut = resetCutoff(kind, id);
        if (!cut) return true;
        const t = new Date(o.createdAt).getTime();
        return !(isFinite(t) && t < cut);
    }
    function visibleOrders() {
        let list = data.orders.slice();
        if (S.role === 'merchant') list = list.filter((o) => o.merchantId === S.merchantId && afterReset(o, 'merchant', S.merchantId));
        return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    function setStatus(order, status, note) {
        if (!FLOW[status]) return;
        const at = new Date().toISOString();
        order.status = status;
        order.events = order.events || [];
        order.events.push({ s: status, at, note: note || '' });
        if (status === 'delivered') order.deliveredAt = at;
    }
    /* بعد ما المندوب يقفل شحنة (تسليم أو محاولة فاشلة) بيرجع لقائمة «المسندة ليّ» يشوف اللي بعدها */
    function afterRiderClose() {
        S.confirmDeliver = '';
        S.failFor = '';
        S.pendingFail = null;
        S.camFor = '';
        S.confirmPostCancel = '';
        S.postponeFor = '';
        if (S.role !== 'rider') return;
        pushHist();
        S.view = 'assigned';
        S.sel = null;
        setTimeout(function () { window.scrollTo(0, 0); }, 0);
    }
    function cashInHand(riderId) {
        const base = data.orders.filter((o) => o.riderId === riderId && o.status === 'delivered' && !o.cashSettledAt)
            .reduce((sum, o) => sum + o.cod, 0);
        /* تسويات الكاش المسجلة بتتضاف للرصيد لحد ما تتقفل مع تسليم */
        const adj = (data.adjustments || []).filter((a) => a.riderId === riderId && a.kind === 'cash' && !a.settledAt)
            .reduce((sum, a) => sum + a.delta, 0);
        return base + adj;
    }

    /* ملخص المندوب: من نفس سجلات الشحنات والتسويات اللي الحساب مبني عليها */
    function riderSummary(rid) {
        const del = data.orders.filter((o) => o.riderId === rid && o.status === 'delivered');
        const collected = del.reduce((sum, o) => sum + o.cod, 0);
        const settled = del.filter((o) => o.cashSettledAt).reduce((sum, o) => sum + o.cod, 0);
        return { delivered: del.length, collected: collected, settled: settled, cash: cashInHand(rid) };
    }

    function userName(id) {
        const u = (data.users || []).find((x) => x.id === id);
        return u ? (u.name || u.username || '') : '—';
    }
    function ordersInHand(riderId) {
        return data.orders.filter((o) => o.riderId === riderId && OPEN_WITH_RIDER.includes(o.status));
    }
    /* وقت إغلاق الشحنة: آخر حركة عليها */
    function closedAt(o) {
        const evs = o.events || [];
        const last = evs.length ? evs[evs.length - 1].at : null;
        return new Date(last || o.deliveredAt || o.createdAt).getTime();
    }

    /* توقيت القاهرة: عدادات المندوب والتقارير بتتصفّر مع يوم جديد في مصر، مش بتوقيت الجهاز */
    function cairoOffsetMinutes(d) {
        try {
            const dtf = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const p = {};
            dtf.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
            const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
            return Math.round((asUTC - d.getTime()) / 60000);
        } catch (e) { return 120; }
    }
    function cairoMidnight(daysAgo) {
        const now = new Date();
        const off = cairoOffsetMinutes(now);
        const shifted = new Date(now.getTime() + off * 60000);
        const base = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - (daysAgo || 0));
        const off2 = cairoOffsetMinutes(new Date(base - off * 60000));
        return new Date(base - off2 * 60000);
    }
    /* النهاردة بتوقيت القاهرة (مش بتوقيت الجهاز) — نفس اللي الشيت بيحسب عليه */
    function isTodayCairo(d) {
        if (!d) return false;
        const t = new Date(d).getTime();
        return isFinite(t) && t >= cairoMidnight(0).getTime() && t < cairoMidnight(-1).getTime();
    }
    /* تاريخ اليوم بتوقيت القاهرة على شكل YYYY-MM-DD، وأدوات الفترة اللي المندوب بيختارها */
    function todayStr() {
        const now = new Date();
        const off = cairoOffsetMinutes(now);
        const sh = new Date(now.getTime() + off * 60000);
        return sh.getUTCFullYear() + '-' + String(sh.getUTCMonth() + 1).padStart(2, '0') + '-' + String(sh.getUTCDate()).padStart(2, '0');
    }
    function addDaysStr(str, n) {
        const p = String(str || '').split('-').map(Number);
        if (p.length !== 3 || !p[0]) return str;
        const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + (n || 0)));
        return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    }
    function cairoDateStart(str) {
        const p = String(str || '').split('-').map(Number);
        if (p.length !== 3 || !p[0]) return null;
        const noon = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
        const off = cairoOffsetMinutes(noon);
        return new Date(Date.UTC(p[0], p[1] - 1, p[2]) - off * 60000);
    }
    function cairoDateEnd(str) {
        const st = cairoDateStart(str);
        return st ? new Date(st.getTime() + 86400000 - 1) : null;
    }
    function inRiderPeriod(v) {
        const per = riderPeriod();
        const t = new Date(v == null ? 0 : v).getTime();
        return isFinite(t) && t >= per.start && t <= per.end;
    }
    /* الفترة اللي شاشة المندوب بتتحسب عليها — الافتراضي النهاردة بتوقيت القاهرة */
    function riderPeriod() {
        const t = todayStr();
        const a = S.riderFrom || t;
        const b = S.riderTo || a;
        const st = cairoDateStart(a) || cairoMidnight(0);
        const en = cairoDateEnd(b) || new Date();
        return { start: st.getTime(), end: en.getTime(), from: a, to: b };
    }
    function fmtPeriodDay(str) {
        const p = String(str || '').split('-').map(Number);
        if (p.length !== 3 || !p[0]) return '';
        return new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
    }

    function cairoMonthStart() {
        const now = new Date();
        const off = cairoOffsetMinutes(now);
        const shifted = new Date(now.getTime() + off * 60000);
        const base = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
        const off2 = cairoOffsetMinutes(new Date(base - off * 60000));
        return new Date(base - off2 * 60000);
    }
    function periodStart(kind) {
        if (kind === 'week') return cairoMidnight(6);
        if (kind === 'month') return cairoMonthStart();
        return cairoMidnight(0);
    }
    function atOrAfter(value, start) {
        if (!value) return false;
        const t = new Date(value).getTime();
        return isFinite(t) && t >= start.getTime();
    }
    function statement(merchantId) {
        const all = data.orders.filter((o) => o.merchantId === merchantId && afterReset(o, 'merchant', merchantId));
        const done = all.filter((o) => o.status === 'delivered');
        const collected = done.reduce((s, o) => s + o.cod, 0);
        const fees = done.reduce((s, o) => s + o.fee + o.commission, 0);
        return {
            all,
            done,
            failed: all.filter((o) => ['failed', 'returned'].includes(o.status)),
            moving: all.filter((o) => ['new', 'warehouse', 'picked', 'out'].includes(o.status)),
            /* تقسيمة داشبورد التاجر — كل شحنة في خانة واحدة بس عشان المجموع يساوي الإجمالي */
            wh: all.filter((o) => ['new', 'warehouse'].includes(o.status)),
            route: all.filter((o) => ['picked', 'out'].includes(o.status)),
            codCollected: collected,
            feesDue: fees,
            settlement: collected - fees,
        };
    }

    /* صفحة التحميل: نفس العنوان العام اللي بيتبني منه لينك التتبع */
    function downloadPage() {
        const rawBase = (fileConfig && fileConfig.publicBase) ? String(fileConfig.publicBase).replace(/#.*$/, '') : '';
        return rawBase;
    }

    function errText(e) {
        const raw = (e && e.message) ? String(e.message) : '';
        if (e && e.permission) {
            return 'السيرفر رفض العملية (مش مسموح). حدّث التطبيق من صفحة التحميل وافتحه تاني. لو لسه بتحصل، ابعت الرسالة دي للمسؤول: ' + (raw || 'permission denied');
        }
        return raw || 'حصل خطأ';
    }

    function loginView() {
        return '<div class="tp-login">' +
            '<div class="tp-login-hero">' +
            '<div class="tp-login-mark">ت</div>' +
            '<h1 class="tp-login-name">توصيل</h1>' +
            '<p class="tp-login-tag">أوردراتك ومناديبك وتحصيلك في مكان واحد. التاجر يشوف أوردراته وحسابه، والمندوب يشوف شحناته وكاشه.</p>' +
            '</div>' +
            '<div class="tp-login-card">' +
            '<h2>تسجيل الدخول</h2>' +
            '<p class="tp-hint">ادخل بالإيميل وكلمة السر اللي المسؤول عملك.</p>' +
            '<div class="tp-field"><label for="tp-login-email">الإيميل أو اسم المستخدم</label>' +
            '<input id="tp-login-email" dir="ltr" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="name@example.com أو اسم المستخدم" value="' + esc(loginPrefill()) + '" /></div>' +
            '<div class="tp-field"><label for="tp-login-password">كلمة السر</label>' +
            '<div class="tp-pass"><input id="tp-login-password" type="password" dir="ltr" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="••••••••" />' +
            '<button type="button" class="tp-eye" data-act="toggle-login-pass" aria-label="إظهار كلمة السر">👁</button></div></div>' +
            (A.error ? '<div class="tp-warn-line">' + esc(A.error) + '</div>' : '') +
            (A.needUpdate && downloadPage() ? '<a class="tp-btn tp-btn-primary tp-btn-block" href="' + esc(downloadPage()) + '" target="_blank" rel="noopener">افتح صفحة التحميل</a>' : '') +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block tp-btn-tall" data-act="login">' + (A.busy ? 'جاري الدخول…' : 'دخول') + '</button>' +
            '<p class="tp-login-foot">الحساب بيتعمل من المسؤول، ومفيش تسجيل ذاتي. لو نسيت كلمة السر كلمه.</p>' +
            '</div></div>';
    }

    /* التصفير: تاريخ قطع لكل مندوب ولكل تاجر، وواحد لصفحة المسؤول. الشحنات نفسها مش بتتمسح ولا بتتعدل. */
    function resetCutoff(kind, id) {
        const list = (data.resets || []).filter((r) => r.kind === kind && (kind === 'admin' || r.targetId === id));
        if (!list.length) return 0;
        return list.reduce((mx, r) => Math.max(mx, new Date(r.at).getTime() || 0), 0);
    }
    /* الشحنات المقفولة قبل التصفير بتختفي من شاشات المندوب والتاجر؛ الشحنات اللي لسه شغالة بتفضل ظاهرة */
    function applyResets() {
        if (!data || !data.orders) return;
        if (S.role === 'admin') return;
        const cut = S.role === 'rider' ? resetCutoff('rider', S.riderId) : resetCutoff('merchant', S.merchantId);
        if (!cut) return;
        data.orders = data.orders.filter((o) => {
            const t = new Date(o.createdAt).getTime();
            return !(isFinite(t) && t < cut);
        });
    }
    /* أرقام لوحة المسؤول بتتحسب على كل الشحنات من نص ليل القاهرة — التصفير مش بيخفيها */
    function resetSection(kind, id, name) {
        const cut = resetCutoff(kind, id);
        const key = (kind === 'rider' ? 'r-' : kind === 'merchant' ? 'm-' : 'a-') + id;
        let html = '<section class="tp-sec"><h3>' + (kind === 'admin' ? 'تصفير صفحة المسؤول' : 'تصفير حساب ' + (kind === 'rider' ? 'المندوب' : 'التاجر')) + '</h3>';
        if (cut) html += '<p class="tp-hint">آخر تصفير: ' + fmtWhen(new Date(cut).toISOString()) + '</p>';
        if (S.confirmReset === key) {
            html += '<div class="tp-assign-confirm"><p>هتصفّر ' + esc(name) + '؟ الأرقام بتبدأ من الصفر، والشحنات القديمة بتختفي من شاشته. الشحنات نفسها مش بتتمسح.</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="reset-confirm" data-kind="' + kind + '" data-id="' + (id || '') + '">أيوه، صفّر</button>' +
                '<button type="button" class="tp-btn" data-act="reset-cancel">إلغاء</button></div></div>';
        } else {
            html += '<button type="button" class="tp-btn tp-btn-block" data-act="reset-ask" data-kind="' + kind + '" data-id="' + (id || '') + '">' + (kind === 'admin' ? 'تصفير صفحة المسؤول' : 'تصفير الحساب') + '</button>';
        }
        html += '</section>';
        return html;
    }

    /* حذف المندوب نهائي: حسابه بيتشال، شحناته ترجع المخزن من غير مندوب، الشحنات والسجل والصور بتفضل */
    function deleteRiderSection(r, cash, inHandN, allN) {
        let html = '<section class="tp-sec tp-danger-sec"><h3>حذف المندوب</h3>';
        if (S.confirmDelRider === r.id) {
            html += '<div class="tp-assign-confirm">' +
                '<p>هيتم حذف <b>' + esc(r.name) + '</b> نهائي، ومش هيرجع تاني.</p>' +
                '<ul class="tp-kill-list">' +
                '<li><span>حساب الدخول</span><span>هيتشال — مش هيدخل التطبيق</span></li>' +
                '<li><span>شحناته (' + nf(allN) + ')</span><span>بتفضل زي ما هي، بس من غير مندوب</span></li>' +
                (inHandN ? '<li><span>شحنات في العهدة (' + nf(inHandN) + ')</span><span>ترجع «في المخزن» وتسندها لمندوب تاني</span></li>' : '') +
                (cash > 0 ? '<li><span>كاش معاه (' + money(cash) + ')</span><span>هيتقفل ويتسجل في التسليمات قبل الحذف</span></li>' : '') +
                '</ul>' +
                '<p>الشحنات اللي سلّمها وسجل الحالات والصور مش بتتمسح. مفيش رجوع بعد الحذف.</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-danger" data-act="del-rider-full" data-id="' + r.id + '">أيوه، احذف المندوب</button>' +
                '<button type="button" class="tp-btn" data-act="del-rider-cancel">إلغاء</button></div></div>';
        } else {
            html += '<p class="tp-hint">بيشيل حسابه من التطبيق، وشحناته اللي في العهدة ترجع «في المخزن» من غير مندوب عشان تسندها لحد تاني. الشحنات والصور والسجل بتفضل.</p>' +
                '<button type="button" class="tp-btn tp-btn-danger tp-btn-block" data-act="del-rider-ask" data-id="' + r.id + '">حذف المندوب</button>';
        }
        html += '</section>';
        return html;
    }

    /* تصفير كل حاجة: مسح كامل لبيانات التشغيل، وحساب المسؤول بس اللي بيفضل */
    function wipeSection() {
        const nOrders = (data.orders || []).length;
        const nMerch = (data.merchants || []).length;
        const nRiders = (data.riders || []).length;
        let html = '<section class="tp-sec tp-danger-sec"><h3>تصفير كل حاجة</h3>';
        html += '<p class="tp-hint">بيمسح كل بيانات التشغيل عشان تبدأ من الأول: كل الشحنات (' + nf(nOrders) + ') وسجلها وصورها، كل التجار (' + nf(nMerch) + ') وحساباتهم، كل المناديب (' + nf(nRiders) + ') وحساباتهم، والتصفيرات والتحصيلات.</p>' +
            '<p class="tp-hint">مش هيفضل غير حساب المسؤول، وأسعار المناطق والتصنيفات والإعدادات.</p>';
        if (S.wipeStage === 'confirm') {
            html += '<div class="tp-assign-confirm">' +
                '<p><b>مش هينفع ترجع تاني.</b> مفيش استرجاع من التطبيق بعد المسح.</p>' +
                '<label>اكتب كلمة <b>امسح</b> في الخانة دي عشان تتأكد<input class="tp-wipe-input" id="wipe-word" placeholder="امسح" autocomplete="off" /></label>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-danger" data-act="wipe-go">امسح كل حاجة نهائي</button>' +
                '<button type="button" class="tp-btn" data-act="wipe-cancel">إلغاء</button></div></div>';
        } else {
            html += '<button type="button" class="tp-btn tp-btn-danger tp-btn-block" data-act="wipe-ask">تصفير كل حاجة</button>';
        }
        html += '</section>';
        return html;
    }

    async function loadRemote() {
        const d = await remote.loadAll();
        data = d;
        applyResets();
        S.lastLoad = Date.now();
        if (S.role !== 'admin' && !S.merchantId && d.merchants[0]) S.merchantId = d.merchants[0].id;
    }

    async function afterLogin() {
        const prof = await remote.profile();
        S.role = prof.role === 'admin' ? 'admin' : prof.role === 'rider' ? 'rider' : 'merchant';
        S.merchantId = prof.merchant_id || '';
        S.riderId = prof.rider_id || '';
        A.authed = true;
        await loadRemote();
        S.view = S.role === 'admin' ? 'dash' : S.role === 'rider' ? 'rider' : 'new';
    }

    function doLogin() {
        const email = field('tp-login-email');
        const box = root.querySelector('#tp-login-password');
        const password = box ? box.value : '';
        A.email = email;
        A.error = ''; A.needUpdate = false;
        A.busy = true;
        render();
        remote.signIn(email, password)
            .then(afterLogin)
            .then(function () { A.busy = false; render(); })
            .catch(function (e) { A.busy = false; A.authed = false; A.error = errText(e); A.needUpdate = !!(e && e.permission); render(); });
    }

    function doLogout() {
        remote.signOut().then(function () {
            A.authed = false;
            data = { merchants: [], riders: [], orders: [], handovers: [], adjustments: [] };
            S.view = 'login';
            render();
        });
    }

    function remoteFail(e) {
        if (e && e.permission) { toast(errText(e)); return; }
        toast((e && e.message) || 'مقدرتش أنفّذ العملية');
    }

    function monthVolume(merchantId) {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        return data.orders.filter((o) => o.merchantId === merchantId
            && ['delivered', 'failed'].includes(o.status)
            && new Date(o.createdAt).getTime() >= start).length;
    }

    function tiersOf(m) {
        const list = (m && m.tiers && m.tiers.length ? m.tiers : [{ from: 0, price: (m && m.fee) || 45 }]).slice();
        return list.sort((a, b) => a.from - b.from);
    }

    function tierPrice(m) {
        const volume = monthVolume(m.id);
        let price = tiersOf(m)[0].price;
        tiersOf(m).forEach((t) => { if (volume >= t.from) price = t.price; });
        return { price, volume };
    }

    function trackingLink(o) {
        /* اللينك بيتبني من عنوان عام معروف، مش من عنوان الصفحة نفسها
           (جوّا التطبيق العنوان الداخلي appassets.androidplatform.net ومش بيفتح في براوزر) */
        const rawBase = (fileConfig && fileConfig.publicBase)
            ? String(fileConfig.publicBase).replace(/#.*$/, '')
            : '';
        /* من غير عنوان عام معروف مفيش لينك: مش بنبعت للعميل عنوان داخلي مش بيفتح */
        if (!rawBase) return '';
        /* لينك العميل: الصفحة العامة بتقرا الكود من ?code= */
        if (remote) return rawBase + '?code=' + encodeURIComponent(o.trackToken || o.code || '');
        return rawBase + '#track=' + enc(trackingPayload(o));
    }

    function toast(msg) {
        S.toast = msg;
        render();
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => { S.toast = ''; render(); }, 2600);
    }

    /* تحديث قسري: يمسح الكاش ويسجّل الـ SW من جديد وينزّل آخر نسخة */
    function hardUpdate() {
        try { toast('بنحدّث التطبيق…'); } catch (e) {}
        try {
            if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then(function (rs) {
                rs.forEach(function (r) { r.unregister(); });
            }).catch(function () {});
        } catch (e) {}
        try {
            if (typeof caches !== 'undefined') caches.keys().then(function (ks) {
                ks.forEach(function (k) { caches.delete(k); });
            }).catch(function () {});
        } catch (e) {}
        window.setTimeout(function () {
            try { location.replace(location.pathname + '?v=' + Date.now()); }
            catch (e) { try { location.reload(); } catch (e2) {} }
        }, 500);
    }
    let toastTimer = 0;

    /* ---------- pieces ---------- */
    function statusBadge(o) {
        const f = FLOW[o.status] || FLOW.new;
        return '<span class="tp-badge ' + f.cls + '">' + f.label + '</span>';
    }

    /* تصنيف الأوردر: قايمة بتتظبط من الإعدادات، مش ثابتة في الكود */
    function loginPrefill() {
        const mail = String(A.email || '');
        if (!mail) return '';
        if (mail.indexOf('@users.tawsil.local') > 0) return mail.split('@')[0];
        return mail;
    }

    function accountLabel() {
        const mail = String(A.email || '');
        const u = (data.users || []).find((x) => String(x.email || '').toLowerCase() === mail.toLowerCase());
        if (u && u.username) return '@' + u.username + (u.email ? ' · ' + u.email : '');
        if (mail && mail.indexOf('@users.tawsil.local') > 0) return '@' + mail.split('@')[0];
        return mail || '—';
    }

    function catList() {
        const list = (data.categories || []).filter(Boolean);
        return list.length ? list : ['قابل للكسر', 'ملابس', 'اكسسوارات', 'أخرى'];
    }
    function catOptions(sel) {
        return '<option value="">بدون تصنيف</option>' + catList().map((c) => '<option value="' + esc(c) + '"' + (c === sel ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
    }
    function catChip(o) {
        return o && o.category ? '<span class="tp-cat">' + esc(o.category) + '</span>' : '';
    }

    /* تاريخ التأجيل: بنعرضه بالعربي المختصر */
    function fmtDay(d) {
        if (!d) return '';
        const dt = new Date(String(d).slice(0, 10) + 'T00:00:00');
        if (isNaN(dt.getTime())) return '';
        return dt.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
    }
    /* التأجيل ممكن يكون يوم كامل أو ساعة محددة — بنعرض الاتنين */
    function fmtPost(d) {
        if (!d) return '';
        const raw = String(d);
        const dt = new Date(raw);
        if (isNaN(dt.getTime())) return '';
        const day = dt.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
        if (raw.length <= 10) return day;
        return day + ' · ' + dt.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
    }

    function postWhen(o) { return (o && (o.postponedAt || o.postponedUntil)) || ''; }
    function postponeChip(o) {
        const w = postWhen(o);
        return w ? '<span class="tp-cat tp-post">مؤجل · ' + esc(fmtPost(w)) + '</span>' : '';
    }
    /* المندوب آخره «تم التسليم» — الإرجاع للتاجر للمسؤول والتاجر بس */
    /* ألوان ثابتة لأزرار الحالة: التسليم أخضر، المحاولة الفاشلة أحمر، الخروج للتوصيل أزرق */
    function statusBtnCls(status, extra) {
        const base = 'tp-btn' + (extra ? ' ' + extra : '');
        if (status === 'delivered') return base + ' tp-act-deliver';
        if (status === 'failed') return base + ' tp-act-fail';
        if (status === 'out') return base + ' tp-act-out';
        return base;
    }
    function nextStatuses(o) {
        const all = (FLOW[o.status] || {}).next || [];
        if (S.role !== 'rider') return all;
        return all.filter((n) => n[0] !== 'returned' && n[0] !== 'warehouse');
    }
    function handoverState(h) {
        if (!h) return '';
        if (h.status === 'pending') return 'مستني تأكيد المسؤول';
        if (h.status === 'rejected') return 'مرفوض' + (h.rejectReason ? ' · ' + h.rejectReason : '');
        return 'اتأكد';
    }
    function dayOptions() {
        const local = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        const mk = (n, label) => {
            const d = new Date(); d.setDate(d.getDate() + n);
            const iso = local(d);
            return '<option value="' + iso + '">' + label + ' · ' + fmtDay(iso) + '</option>';
        };
        const mkHrs = (n, label) => {
            const d = new Date(Date.now() + n * 3600000);
            const iso = d.toISOString();
            return '<option value="' + iso + '">' + label + ' · ' + fmtPost(iso) + '</option>';
        };
        return mkHrs(1, 'ساعة') + mkHrs(2, 'ساعتين') + mk(1, 'بكرة') + mk(2, 'بعد بكرة') + mk(3, 'بعد ٣ أيام');
    }

    /* سطر التواريخ: اتسجلت امتى، واتسلّمت امتى لو اتسلّمت */
    function orderWhenLine(o) {
        let line = 'اتسجلت ' + fmtWhen(o.createdAt);
        if (o.status === 'delivered' && o.deliveredAt) line += ' · اتسلّمت ' + fmtWhen(o.deliveredAt);
        else if (o.status === 'failed') line += ' · محاولة فاشلة' + (o.reason ? ': ' + esc(o.reason) : '');
        return line;
    }

    function orderCard(o) {
        const m = merchantOf(o);
        const r = riderOf(o.riderId);
        return '<button type="button" class="tp-order" data-act="open" data-id="' + o.id + '">' +
            '<div class="tp-order-top"><span class="tp-code">' + esc(o.code) + '</span>' + statusBadge(o) + catChip(o) + '</div>' +
            '<div class="tp-order-mid"><span class="tp-cust">' + esc(o.customer) + '</span><span class="tp-area">' + esc(o.area) + '</span></div>' +
            '<div class="tp-order-bot"><span>' + esc(m.name) + '</span><span class="tp-cod">' + money(o.cod) + '</span></div>' +
            '<div class="tp-rider-line">' + (r ? 'المندوب: ' + esc(r.name) : 'لسه مش مسند لمندوب') + '</div>' +
            '<div class="tp-order-when">' + orderWhenLine(o) + '</div>' +
            '</button>';
    }

    function kpi(value, label, tone, tap) {
        if (!tap) return '<div class="tp-kpi ' + (tone || '') + '"><b>' + value + '</b><span>' + label + '</span></div>';
        return '<button type="button" class="tp-kpi is-tap ' + (tone || '') + '" data-act="kpi" data-kpi="' + tap + '"><b>' + value + '</b><span>' + label + '</span></button>';
    }

    /* ---------- views ---------- */
    function dashView() {
        const list = visibleOrders();
        const today = list.filter((o) => isTodayCairo(o.createdAt));
        const delivered = today.filter((o) => o.status === 'delivered');
        const failed = today.filter((o) => ['failed', 'returned'].includes(o.status));
        const collect = delivered.reduce((s, o) => s + o.cod, 0);
        const revenue = delivered.reduce((s, o) => s + o.fee + o.commission, 0);
        const custody = data.riders.reduce((s, r) => s + cashInHand(r.id), 0);
        let html = '<div class="tp-hero">' +
            '<div class="tp-hero-label">النهاردة ' + new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }) + '</div>' +
            '<div class="tp-kpis tp-kpis-counts">' +
            kpi(nf(today.length), 'أوردر', '', 'd-today') +
            kpi(nf(delivered.length), 'اتسلّم', 'ok', 'd-delivered') +
            kpi(nf(failed.length), 'فشل', failed.length ? 'bad' : '', 'd-failed') +
            '</div>' +
            '<div class="tp-kpis tp-kpis-money">' +
            kpi(money(collect), 'تحصيل عملاء', 'cod', 'd-cod') +
            kpi(money(revenue), 'إيراد توصيل', 'fee', 'd-revenue') +
            '</div></div>';
        html += '<div class="tp-actions"><button type="button" class="tp-btn tp-btn-primary" data-act="go" data-view="new">+ أوردر جديد</button>' +
            '<button type="button" class="tp-btn" data-act="go" data-view="orders">كل الأوردرات</button></div>';
        if (S.role === 'admin') {
            html += '<section class="tp-sec"><h3>عهدة المناديب</h3>';
            html += '<div class="tp-note-line">كاش التحصيل اللي لسه مع المناديب: <b>' + money(custody) + '</b> — فلوس عملاء ومستحق تسليمها للتجار، مش إيراد.</div>';
            data.riders.forEach((r) => {
                const inHand = ordersInHand(r.id).length;
                const cash = cashInHand(r.id);
                html += '<div class="tp-rider-row is-tap" data-act="rider" data-id="' + r.id + '">' +
                    '<div class="tp-rider-main"><b>' + esc(r.name) + '</b><span>' + nf(inHand) + ' شحنة في العهدة · كاش ' + money(cash) + '</span></div>' +
                    (cash > 0 ? '<button type="button" class="tp-btn tp-btn-sm" data-act="handover" data-id="' + r.id + '">تسليم كاش</button>' : '') +
                    '</div>';
            });
            html += '</section>';
        } else {
            const st = statement(S.merchantId);
            html += '<section class="tp-sec"><h3>حسابك</h3><div class="tp-kpis tp-kpis-2">' +
                kpi(nf(st.all.length), 'أوردر') + kpi(nf(st.done.length), 'اتسلّم', 'ok') +
                kpi(money(st.codCollected), 'تحصيل من العملاء', 'cod') + kpi(money(st.feesDue), 'مصاريف توصيل', 'fee') +
                '</div></section>';
        }
        html += '<section class="tp-sec"><h3>آخر الأوردرات</h3>';
        const recent = list.slice(0, 5);
        html += recent.length ? recent.map(orderCard).join('') : '<p class="tp-empty">مفيش أوردرات لسه.</p>';
        html += '</section>';
        if (S.role === 'admin') html += resetSection('admin', '', 'صفحة المسؤول');
        if (S.role === 'admin') html += wipeSection();
        return html;
    }

    /* مجموعات الحالة زي داشبورد التاجر: كل شحنة في مجموعة واحدة */
    const STATUS_GROUPS = { 'g-wh': ['new', 'warehouse'], 'g-route': ['picked', 'out'], 'g-done': ['delivered'], 'g-bad': ['failed', 'returned'] };

    function ordersView() {
        const isMerchant = S.role === 'merchant';
        const filters = isMerchant
            ? [['all', 'الكل'], ['g-wh', 'في المخزن'], ['g-route', 'في الطريق'], ['g-done', 'تم التسليم'], ['g-bad', 'فشل']]
            : [['all', 'الكل'], ['new', 'جديد'], ['warehouse', 'في المخزن'], ['picked', 'مع المندوب'], ['out', 'في الطريق'], ['delivered', 'اتسلّم'], ['failed', 'فشل'], ['returned', 'مرتجع']];
        let list = visibleOrders();
        if (S.filter !== 'all') {
            const grp = STATUS_GROUPS[S.filter];
            list = grp ? list.filter((o) => grp.indexOf(o.status) !== -1) : list.filter((o) => o.status === S.filter);
        }
        if (S.q) {
            const q = S.q.trim();
            list = list.filter((o) => (o.customer + o.phone + o.code + merchantOf(o).name).includes(q));
        }
        let html = '<div class="tp-search"><input type="search" id="tp-q" value="' + esc(S.q) + '" placeholder="دور باسم العميل أو رقمه أو كود الشحنة" data-act="search" /></div>';
        html += '<div class="tp-chips">' + filters.map((f) =>
            '<button type="button" class="tp-chip' + (S.filter === f[0] ? ' is-on' : '') + '" data-act="filter" data-filter="' + f[0] + '">' + f[1] + '</button>').join('') + '</div>';
        html += '<div class="tp-count">' + nf(list.length) + (isMerchant ? ' شحنة' : ' أوردر') + '</div>';
        html += list.length ? list.map(orderCard).join('') : '<p class="tp-empty">' + (isMerchant ? 'مفيش شحنات في الخانة دي.' : 'مفيش أوردرات بالفلتر ده.') + '</p>';
        return html;
    }

    function newOrderView() {
        const isMerchant = S.role === 'merchant';
        const merchants = isMerchant ? data.merchants.filter((m) => m.id === S.merchantId) : data.merchants;
        const activeMerchant = merchants[0] || data.merchants[0];
        const firstArea = (zoneList()[0] || {}).name || AREAS[0];
        let html = '';
        if (!isMerchant) html += '';
        if (S.lastCode) {
            html += '<div class="tp-done">' +
                '<div class="tp-done-label">اتسجلت الشحنة</div>' +
                '<div class="tp-done-code" dir="ltr">' + esc(S.lastCode) + '</div>' +
                '<div class="tp-hint">الكود ده هو اللي بيتابع بيه العميل شحنته، وموجود كمان في قايمة أوردراتك تحت.</div>' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="clear-code">أوردر جديد تاني</button>' +
                '</div>';
        }
        if (S.pendingOrder) {
            const d = S.pendingOrder;
            html += '<div class="tp-assign-confirm"><p>هتسجل شحنة لـ <b>' + esc(d.customer) + '</b> · ' + esc(d.area) + ' بمبلغ <b>' + money(d.cod) + '</b> تحصيل من العميل؟</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="save-order-confirm">أيوه، سجّلها</button>' +
                '<button type="button" class="tp-btn" data-act="save-order-cancel">إلغاء</button></div></div>';
        }
        html += '<h2 class="tp-h2">أوردر جديد</h2>';
        html += '<div class="tp-price-note" id="tp-fee-line">سعر التوصيل للمنطقة دي: <b>' + money(zonePrice(firstArea)) + '</b> — بيتحدد من منطقة التسليم على السيرفر، ومش بيتغير من هنا.</div>';
        html += '<div class="tp-form">';
        if (!isMerchant) {
            html += '<label>التاجر<select id="tp-f-merchant">' + merchants.map((m) =>
                '<option value="' + m.id + '"' + (m.id === S.merchantId ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label>';
        }
        html += '<label>اسم العميل<input id="tp-f-customer" autocomplete="name" placeholder="مثال: سارة محمد" /></label>';
        html += '<label>رقم الموبايل<input id="tp-f-phone" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx" dir="ltr" /></label>';
        html += '<label>المنطقة<select id="tp-f-area">' + zoneList().map((z) => '<option value="' + esc(z.name) + '">' + esc(z.name) + ' · ' + money(z.price) + '</option>').join('') + '</select></label>';
        html += '<label>تصنيف الأوردر<select id="tp-f-cat">' + catOptions('') + '</select></label>';
        html += '<label>العنوان بالتفصيل<textarea id="tp-f-address" rows="2" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة"></textarea></label>';
        html += '<label>لينك الموقع على الخريطة (اختياري)<input id="tp-f-maps" dir="ltr" placeholder="الصق لينك جوجل ماب أو 30.0444,31.2357" /></label>';
        html += '<label>المبلغ المطلوب تحصيله من العميل (ج.م)<input id="tp-f-cod" inputmode="numeric" value="0" /></label>';
        html += '<label>ملاحظات (اختياري)<textarea id="tp-f-notes" rows="2" placeholder="وقت التسليم المناسب، تعليمات للمندوب"></textarea></label>';
        if (!isMerchant) {
            html += '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-order" data-status="new">حفظ الأوردر</button>';
            html += '<button type="button" class="tp-btn tp-btn-block" data-act="save-order" data-status="warehouse">استلام في المخزن</button>';
            html += '<p class="tp-hint">«استلام في المخزن» بيسجل الشحنة على إنها وصلت المخزن بالفعل.</p>';
        } else {
            html += '<button type="button" class="tp-btn tp-btn-primary tp-btn-block tp-btn-tall" data-act="save-order" data-status="new">سجّل الشحنة واستلم الكود</button>';
        }
        html += '</div>';
        if (isMerchant) {
            const mine = visibleOrders().slice(0, 6);
            html += '<section class="tp-sec"><h3>آخر أوردراتك</h3>';
            html += mine.length ? '<ul class="tp-mini">' + mine.map((o) =>
                '<li><button type="button" data-act="open" data-id="' + o.id + '"><span>' + esc(o.code) + ' · ' + esc(o.customer) + '</span><span>' + ((FLOW[o.status] || {}).label || '') + '</span></button></li>').join('') + '</ul>'
                : '<p class="tp-empty">لسه مفيش أوردرات.</p>';
            html += '</section>';
        }
        return html;
    }

    /* زرار الاتصال: اللينك tel: عادي، ولو التطبيق فيه جسر بننادي عليه مباشرة.
       كده الشغلة بتشتغل حتى لو الـ WebView نسخة قديمة أو الصفحة اتفتحت في المتصفح.
       (جوه التطبيق، عشان يشوف حالة لوحة الرقم S) */
    function callBtn(phone) {
        const n = String(phone == null ? '' : phone).replace(/[^\d+]/g, '');
        if (!n) return '';
        return '<button type="button" class="tp-callbtn" data-act="call-open" data-call="' + esc(n) + '">اتصل بالعميل</button>';
    }

    /* لوحة الرقم: اتصال ونسخ بس، وبتاخد عرض الكارت كله تحت بيانات الشحنة */
    function callPanelHtml(phone) {
        const n = String(phone == null ? '' : phone).replace(/[^\d+]/g, '');
        if (!n || !S.callShow || S.callNum !== n) return '';
        return '<div class="tp-callpanel">' +
            '<div class="tp-row-btns">' +
            '<a class="tp-btn tp-btn-primary" href="tel:' + esc(n) + '" data-call="' + esc(n) + '">اتصال</a>' +
            '<button type="button" class="tp-btn" data-act="call-copy" data-call="' + esc(n) + '">انسخ الرقم</button>' +
            '</div></div>';
    }

    function orderView() {
        const o = data.orders.find((x) => x.id === S.sel);
        if (!o) return '<p class="tp-empty">الأوردر مش موجود.</p>';
        const m = merchantOf(o);
        const r = riderOf(o.riderId);
        const link = trackingLink(o);
        let html = S.role === 'rider'
            ? '<button type="button" class="tp-back" data-act="go" data-view="assigned">→ الشحنات المسندة ليّ</button>'
            : '<button type="button" class="tp-back" data-act="go" data-view="orders">→ كل الأوردرات</button>';
        if (S.role === 'rider') html += refreshBar();
        html += '<div class="tp-order-head"><div><span class="tp-code">' + esc(o.code) + '</span>' + statusBadge(o) + '</div>' +
            '<div class="tp-order-amount">' + money(o.cod) + '</div></div>';
        html += '<div class="tp-facts">' +
            (S.role !== 'rider' ? '<div><span>التاجر</span><b>' + esc(m.name) + '</b></div>' : '') +
            '<div><span>العميل</span><b>' + esc(o.customer) + '</b></div>' +
            '<div><span>الموبايل</span><b dir="ltr">' + esc(o.phone) + '</b>' +
            (S.role === 'rider' && String(o.phone || '').replace(/\D/g, '')
                ? callBtn(o.phone)
                : '') +
            '</div>' +
            '<div' + (S.role === 'rider' ? ' class="tp-wide"' : '') + '><span>المنطقة</span><b>' + esc(o.area) + '</b></div>' +
            '<div' + (S.role === 'rider' ? ' class="tp-wide"' : '') + '><span>التصنيف</span><b>' + (o.category ? esc(o.category) : 'بدون تصنيف') + '</b></div>' +
            '<div class="tp-wide"><span>العنوان</span><b>' + esc(o.address) + '</b></div>' +
            (o.notes ? '<div class="tp-wide"><span>ملاحظات</span><b>' + esc(o.notes) + '</b></div>' : '') +
            (o.mapsUrl ? '<div class="tp-wide"><span>الموقع على الخريطة</span><b><a class="tp-map-link" href="' + esc(o.mapsUrl) + '" target="_blank" rel="noopener">افتح على الخريطة ↗</a></b></div>' : '') +
            (S.role !== 'rider' ? '<div' + (S.role === 'admin' ? '' : ' class="tp-wide"') + '><span>سعر التوصيل</span><b>' + money(o.fee) + '</b></div>' : '') +
            (S.role === 'admin' ? '<div><span>عمولة تحصيل</span><b>' + money(o.commission) + (o.commissionMode ? ' <small class="tp-sub">(' + esc(commissionLabel(o.commissionMode, o.commissionValue)) + ')</small>' : '') + '</b></div>' : '') +
            (S.role === 'admin' ? '<div><span>أجر المندوب</span><b>' + money(o.riderFee || 0) + '</b></div>' : '') +
            '</div>';
        if (S.role === 'rider') html += callPanelHtml(o.phone);
        if (o.reason) html += '<div class="tp-warn-line">سبب الفشل: ' + esc(o.reason) + '</div>';
        if (o.deliveryPhoto) {
            const pu = S.proofUrls[o.deliveryPhoto];
            if (pu === undefined) loadProofUrl(o.deliveryPhoto);
            const okImg = pu && pu !== 'loading' && pu !== 'x';
            html += '<section class="tp-sec"><h3>صورة التسليم</h3>' +
                (okImg ? '<img class="tp-proof-img" src="' + esc(pu) + '" alt="صورة التسليم عند الباب" />' : '<p class="tp-hint">بنجيب صورة التسليم…</p>') +
                '</section>';
        }
        if (S.role === 'admin') {
            html += '<section class="tp-sec"><h3>تصنيف الأوردر</h3>' +
                '<div class="tp-assign"><select data-act="order-cat" data-id="' + o.id + '">' + catOptions(o.category) + '</select></div>' +
                '<p class="tp-hint">التصنيف بيظهر للمندوب على الشحنة (مثل «قابل للكسر»). القايمة بتتعدل من الإعدادات.</p></section>';
        }
        if (S.role === 'admin') {
            html += '<section class="tp-sec"><h3>سعر الشحنة</h3>' +
                '<p class="tp-hint">السعر المسجل على الشحنة دي. تغييره بيسجل في السجل وبيأثر على كشف الحساب من هنا ورايح.</p>' +
                '<div class="tp-price-row"><input id="tp-price" inputmode="numeric" value="' + esc(String(o.fee)) + '" /><button type="button" class="tp-btn" data-act="set-price" data-id="' + o.id + '">تحديث السعر</button></div>' +
                (o.priceHistory && o.priceHistory.length ? '<ul class="tp-mini">' + o.priceHistory.slice().reverse().map((h) =>
                    '<li><div><span>' + money(h.from) + ' ← ' + money(h.to) + '</span><span>' + fmtWhen(h.at) + '</span></div></li>').join('') + '</ul>' : '') +
                '</section>';
            html += '<section class="tp-sec"><h3>إسناد لمندوب</h3>' +
                '<p class="tp-hint">اختار المندوب اللي هيستلم الشحنة. أول ما تسنده، الشحنة بتبقى «مع المندوب»، والتاريخ بيسجل مين خدها وامتى. تقدر تغيّر المندوب في أي وقت قبل التسليم.</p>' +
                '<div class="tp-assign">' +
                '<select data-act="rider-select" data-id="' + o.id + '">' +
                '<option value="">مفيش مندوب</option>' +
                data.riders.filter((x) => x.active !== false).map((x) => '<option value="' + x.id + '"' + (x.id === o.riderId ? ' selected' : '') + '>' + esc(x.name) + (x.phone ? ' · ' + esc(x.phone) : '') + '</option>').join('') +
                '</select>' + (r ? '<span class="tp-hint">' + nf(ordersInHand(r.id).length) + ' شحنة معاه دلوقتي</span>' : '') + '</div></section>';
        }
        const next = nextStatuses(o);
        if (S.role === 'rider' && o.status === 'out') html += (o.arrivedAt ? proofBlock(o) : arriveBlock(o));
        if (next.length) {
            html += '<section class="tp-sec"><h3>تحديث الحالة</h3><div class="tp-next">' +
                next.map((n) => {
                    if (n[0] === 'failed') return '<button type="button" class="' + statusBtnCls('failed') + (S.failFor === o.id ? ' is-selected' : '') + '" data-act="ask-fail" data-id="' + o.id + '">' + n[1] + '</button>';
                    if (n[0] === 'delivered' && S.role === 'rider') {
                        if (!o.arrivedAt) return '<button type="button" class="' + statusBtnCls('delivered', 'is-off') + '" data-act="need-arrive">' + n[1] + '</button>';
                        return '<button type="button" class="' + statusBtnCls('delivered', (S.proofPath[o.id] ? '' : 'is-off')) + '" data-act="deliver" data-id="' + o.id + '">' + n[1] + '</button>';
                    }
                    return '<button type="button" class="' + statusBtnCls(n[0]) + '" data-act="status" data-id="' + o.id + '" data-status="' + n[0] + '">' + n[1] + '</button>';
                }).join('') +
                '</div></section>';
        }
        html += failBlock(o);
        /* رجّع زي ما كان: بعد ما خرجت للتوصيل ولسه ما اتسلّمتش */
        if (S.role === 'rider' && o.status === 'out' && !o.deliveredAt && !o.cashSettledAt) {
            html += '<section class="tp-sec"><h3>رجّع زي ما كان</h3>' +
                '<p class="tp-hint">لو خرجت للتوصيل ولسه ما سلّمتش، ترجّعها «مع المندوب» زي الأول. الشحنة اللي اتسلّمت أو الكاش بتاعها اتقفل مش بترجع.</p>' +
                '<button type="button" class="tp-btn tp-btn-block" data-act="undo-out" data-id="' + o.id + '">' +
                (S.confirmUndo === o.id ? 'متأكد؟ اضغط تاني' : 'رجّع الشحنة زي ما كانت') + '</button></section>';
        }
        /* تأجيل الشحنة: للمندوب، والشحنة تفضل معاه */
        if (S.role === 'rider' && OPEN_WITH_RIDER.includes(o.status)) {
            html += '<section class="tp-sec"><h3>تأجيل الشحنة</h3>';
            if (postWhen(o)) {
                html += '<p class="tp-hint">الشحنة مؤجلة لـ <b>' + esc(fmtPost(postWhen(o))) + '</b>' + (o.postponeNote ? ' — ' + esc(o.postponeNote) : '') + '، ولسه معاك.</p>' +
                    '<div class="tp-row-btns">' +
                    '<button type="button" class="tp-btn" data-act="postpone-form" data-id="' + o.id + '">' + (S.postponeFor === o.id ? 'إلغاء' : 'تأجيل لموعد تاني') + '</button>' +
                    '<button type="button" class="tp-btn" data-act="postpone-cancel" data-id="' + o.id + '">' + (S.confirmPostCancel === o.id ? 'متأكد؟ اضغط تاني' : 'إلغاء التأجيل') + '</button>' +
                    '</div>';
            } else {
                html += '<p class="tp-hint">لو مش هتقدر تسلّمها النهاردة، أجّلها وتبقى معاك لحد التاريخ اللي تختاره.</p>' +
                    '<button type="button" class="tp-btn tp-btn-block" data-act="postpone-form" data-id="' + o.id + '">' + (S.postponeFor === o.id ? 'إلغاء' : 'تأجيل الشحنة') + '</button>';
            }
            if (S.postponeFor === o.id) {
                html += '<div class="tp-form tp-form-new">' +
                    '<label>لحد امتى<select id="post-date">' + dayOptions() + '</select></label>' +
                    '<label>سبب التأجيل (اختياري)<input id="post-note" placeholder="مثال: العميل طلب بكرة" /></label>' +
                    '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="postpone-save" data-id="' + o.id + '">متابعة التأجيل</button>' +
                    (S.confirmPost && S.confirmPost.id === o.id
                        ? '<div class="tp-assign-confirm"><p>هتأجل الشحنة <b>' + esc(o.code) + '</b> لحد <b>' + esc(fmtPost(S.confirmPost.when)) + '</b>' + (S.confirmPost.note ? ' — ' + esc(S.confirmPost.note) : '') + '؟</p>' +
                          '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="postpone-confirm" data-id="' + o.id + '">أيوه، أجّلها</button>' +
                          '<button type="button" class="tp-btn" data-act="postpone-dismiss" data-id="' + o.id + '">إلغاء</button></div></div>'
                        : '') +
                    '</div>';
            }
            html += '</section>';
        }
        /* لينك التتبع وأدواته للمسؤول والتاجر — المندوب شغله حالته بس */
        if (S.role !== 'rider') {
        html += '<section class="tp-sec"><h3>تتبع العميل</h3>';
        if (embedded) {
            html += '<p class="tp-hint">صفحة التتبع بتفتح للعميل من غير تسجيل دخول على أي موبايل. اللينك القابل للمشاركة بيتفعّل لما التطبيق يتحط على دومين مستقل. من هنا تشوف الصفحة زي ما العميل بيشوفها.</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="preview" data-id="' + o.id + '">شوفها زي العميل</button></div>';
        } else {
            html += '<p class="tp-hint">ابعته للتاجر أو للعميل على واتساب. بيفتح على أي موبايل من غير تسجيل دخول، وبيوري الحالة والتوقيت بس.</p>' +
                '<input class="tp-link" id="tp-link" readonly dir="ltr" value="' + esc(link) + '" />' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn" data-act="copy" data-id="' + o.id + '">انسخ اللينك</button>' +
                '<button type="button" class="tp-btn" data-act="preview" data-id="' + o.id + '">شوفها زي العميل</button></div>';
        }
        html += '</section>';
        }
        /* سجل الحالة للمسؤول والتاجر — المندوب محتاج الأفعال بس */
        if (S.role !== 'rider') {
            html += '<section class="tp-sec"><h3>سجل الحالة</h3><ol class="tp-timeline">' +
                (o.events || []).map((e) => '<li><b>' + (FLOW[e.s] || {}).label + '</b>' + (e.note ? ' <small class="tp-sub">' + esc(e.note) + '</small>' : '') + (e.photo ? ' <small class="tp-sub">📷 صورة التسليم</small>' : '') + '<span>' + fmtWhen(e.at) + '</span></li>').join('') +
                '</ol></section>';
        }
        return html;
    }

    function riderDetailView() {
        const r = riderOf(S.riderDetailId);
        if (!r) return '<p class="tp-empty">المندوب مش موجود. ارجع للمناديب واختار مندوب تاني.</p>';
        const inHand = ordersInHand(r.id).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const allDeliv = data.orders.filter((o) => o.riderId === r.id && o.status === 'delivered');
        const todayDeliv = allDeliv.filter((o) => isTodayCairo(o.deliveredAt));
        const cash = cashInHand(r.id);
        const cashToday = todayDeliv.reduce((s, o) => s + o.cod, 0);
        const hands = data.handovers.filter((h) => h.riderId === r.id).slice().reverse();
        const others = data.riders.filter((x) => x.id !== r.id && x.active !== false);
        let html = '<section class="tp-rd-head">' +
            '<div class="tp-rd-name"><b>' + esc(r.name) + '</b><span dir="ltr">' + esc(r.phone) + '</span></div>' +
            '</section>';
        /* خانات المندوب: سلّم / أجّل / معاه / فشل — مجموعها بيساوي كل شحناته */
        const mineAll = data.orders.filter((o) => o.riderId === r.id && o.status !== 'returned');
        const rDone = mineAll.filter((o) => o.status === 'delivered').length;
        const rFail = mineAll.filter((o) => o.status === 'failed').length;
        const rPost = mineAll.filter((o) => postWhen(o) && OPEN_WITH_RIDER.includes(o.status)).length;
        const rHand = mineAll.length - rDone - rFail - rPost;
        const rb = (cls, label, n, key) => '<button type="button" class="tp-brk ' + cls + '" data-act="rkpi" data-k="' + key + '" data-id="' + r.id + '">' +
            '<b>' + nf(n) + '</b><span>' + label + '</span></button>';
        html += '<div class="tp-hero tp-hero-rider">' +
            '<div class="tp-hero-label">شحنات ' + esc(r.name) + ' · اتسلّم النهاردة ' + nf(todayDeliv.length) + '</div>' +
            '<div class="tp-total"><b>' + nf(mineAll.length) + '</b><span>شحنة</span></div>' +
            '<div class="tp-brk-row two">' +
            rb('ok', 'سلّم', rDone, 'r-rd-done') +
            rb('post', 'أجّل', rPost, 'r-rd-post') +
            rb('live', 'معاه', rHand, 'r-rd-hand') +
            rb('bad', 'فشل', rFail, 'r-rd-fail') +
            '</div></div>';
        html += '<p class="tp-hint">اضغط على أي خانة تشوف شحناتها.</p>';
        const sum = riderSummary(r.id);
        html += '<div class="tp-kpis tp-kpis-money">' +
            kpi(money(cash), 'كاش في إيده', 'cod') +
            kpi(money(cashToday), 'تحصيل النهاردة', 'fee') +
            '</div>';
        html += '<div class="tp-kpis tp-kpis-money">' +
            kpi(money(sum.collected), 'إجمالي اللي حصّله', 'fee') +
            kpi(money(sum.settled), 'اتسلّم للمسؤول', 'ok') +
            '</div>';
        html += moneyDeliveries(r.id, S.moneyPeriod);
        html += cash > 0
            ? '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="handover" data-id="' + r.id + '">تسليم كاش ' + money(cash) + '</button>'
            : '<div class="tp-ok-line">مفيش كاش مستحق عليه</div>';
        /* طلبات المندوب: بيقول إنه سلّم الفلوس، والمسؤول هو اللي يأكّد */
        const pendingClaims = (data.handovers || []).filter((h) => h.riderId === r.id && h.status === 'pending');
        if (pendingClaims.length) {
            html += '<section class="tp-sec"><h3>طلبات تسليم كاش مستنية تأكيدك</h3>' + pendingClaims.map((h) =>
                '<div class="tp-claim">' +
                '<p class="tp-claim-line">المندوب بيقول إنه سلّم <b>' + money(h.amount) + '</b> · ' + nf(h.count) + ' شحنة · ' + fmtWhen(h.at) + '</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="confirm-handover" data-id="' + h.id + '">أكدت استلام الفلوس</button>' +
                '<button type="button" class="tp-btn" data-act="reject-handover" data-id="' + h.id + '">رفض</button></div>' +
                (S.rejectFor === h.id
                    ? '<div class="tp-form tp-form-new"><label>سبب الرفض<input id="rej-reason" placeholder="مثال: المبلغ ناقص 200 ج.م" /></label>' +
                    '<button type="button" class="tp-btn tp-btn-block" data-act="reject-save" data-id="' + h.id + '">تأكيد الرفض</button></div>'
                    : '') +
                '</div>').join('') + '</section>';
        }
        /* تعديل الفلوس: تسوية مسجلة بالسبب، مالهاش علاقة بتحصيل الشحنات ولا حساب التاجر */
        html += '<section class="tp-sec"><h3>تعديل الفلوس</h3>' +
            '<p class="tp-hint">أي تعديل بيتسجل بالسجل: مين عمله، امتى، الرقم قبل وبعد، والسبب. مبيغيّرش تحصيل شحنة اتسلّمت ولا حساب التاجر.</p>' +
            '<button type="button" class="tp-btn tp-btn-block" data-act="adj-form" data-id="' + r.id + '">' + (S.adjFor === r.id ? 'إلغاء' : 'تعديل الفلوس') + '</button>';
        if (S.adjFor === r.id) {
            const myOrders = data.orders.filter((o) => o.riderId === r.id).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 40);
            html += '<div class="tp-form tp-form-new">' +
                '<p class="tp-hint">الكاش اللي معاه دلوقتي: <b>' + money(cash) + '</b></p>' +
                '<label>الرصيد الصحيح للكاش (ج.م)<input id="adj-cash" inputmode="decimal" value="' + cash + '" /></label>' +
                '<label>أجر المندوب على شحنة (اختياري)<select id="adj-order"><option value="">— مفيش —</option>' +
                myOrders.map((o) => '<option value="' + o.id + '">' + esc(o.code) + ' · أجر ' + money(o.riderFee || 0) + '</option>').join('') + '</select></label>' +
                '<label>أجر المندوب الجديد (ج.م)<input id="adj-fee" inputmode="decimal" placeholder="سيبه فاضي لو مش عايز تغيّره" /></label>' +
                '<label>سبب التعديل<input id="adj-reason" placeholder="مثال: المندوب رجّع 50 ج.م نقدًا" /></label>' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="adj-save" data-id="' + r.id + '">حفظ التعديل</button>' +
                '</div>';
        }
        const adjs = (data.adjustments || []).filter((a) => a.riderId === r.id).slice(0, 20);
        html += adjs.length
            ? '<ul class="tp-mini">' + adjs.map((a) => '<li><div><span>' + (a.kind === 'cash' ? 'كاش' : 'أجر شحنة' + (a.orderId ? ' · ' + esc(((data.orders.find((o) => o.id === a.orderId)) || {}).code || '') : '')) +
                ' · قبل ' + money(a.amountBefore) + ' · بعد ' + money(a.amountAfter) + '</span><span>' + esc(a.reason) + ' · ' + esc(userName(a.by)) + ' · ' + fmtWhen(a.at) + '</span></div></li>').join('') + '</ul>'
            : '<p class="tp-empty">مفيش تعديلات مسجلة.</p>';
        html += '</section>';
        html += '<section class="tp-sec"><h3>الشحنات اللي معاه</h3>';
        if (!inHand.length) html += '<p class="tp-empty">مفيش شحنات في العهدة.</p>';
        else {
            html += '<ul class="tp-rd-list">' + inHand.map((o) =>
                '<li>' +
                '<button type="button" class="tp-rd-open" data-act="open" data-id="' + o.id + '">' +
                '<span class="tp-rd-code">' + esc(o.code) + '</span>' + catChip(o) +
                '<span class="tp-rd-who">' + esc(o.customer) + ' · ' + esc(o.area) + '</span>' +
                '<span class="tp-rd-meta">' + esc((FLOW[o.status] || {}).label || o.status) + ' · ' + money(o.cod) + '</span>' +
                '</button>' +
                (others.length ? '<select class="tp-rd-move" data-act="rider-select" data-id="' + o.id + '" aria-label="حوّل الشحنة لمندوب تاني"><option value="">حوّلها لمندوب…</option>' +
                    others.map((x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>').join('') + '</select>' : '') +
                '</li>').join('') + '</ul>';
        }
        html += '</section>';
        html += '<section class="tp-sec"><h3>اتسلّم النهاردة</h3>';
        html += todayDeliv.length
            ? '<ul class="tp-mini">' + todayDeliv.map((o) => '<li><button type="button" data-act="open" data-id="' + o.id + '"><span>' + esc(o.code) + ' · ' + esc(o.customer) + '</span><span>' + money(o.cod) + '</span></button></li>').join('') + '</ul>'
            : '<p class="tp-empty">لسه مفيش تسليم النهاردة.</p>';
        html += '</section>';
        html += '<section class="tp-sec"><h3>التسليمات النقدية</h3>';
        html += hands.length
            ? '<ul class="tp-mini">' + hands.map((h) => '<li><div><span>' + nf(h.count) + ' أوردر · ' + money(h.amount) + ' · ' + handoverState(h) + '</span><span>' + fmtWhen(h.confirmedAt || h.at) + '</span></div></li>').join('') + '</ul>'
            : '<p class="tp-empty">مفيش تسليمات كاش مسجلة.</p>';
        html += '</section>';
        if (S.role === 'admin') html += resetSection('rider', r.id, 'حساب ' + r.name);
        if (S.role === 'admin') html += deleteRiderSection(r, cash, inHand.length, mineAll.length);
        return html;
    }

    /* حساب لسجل مندوب/تاجر موجود: بنعمله ونربطه في خطوة واحدة */
    function acctForm(kind, rec) {
        const key = kind + '-' + rec.id;
        return '<div class="tp-pw-form">' +
            '<p class="tp-pw-who">حساب جديد لـ <b>' + esc(rec.name) + '</b>' + (rec.phone ? ' · ' + esc(rec.phone) : '') + '</p>' +
            '<input id="ac-' + key + '" dir="ltr" inputmode="text" placeholder="اسم المستخدم (حروف إنجليزى وأرقام ونقطة)" />' +
            '<div class="tp-pass"><input id="acp-' + key + '" type="password" dir="ltr" placeholder="كلمة سر (٨ حروف على الأقل)" />' +
            '<button type="button" class="tp-eye" data-act="peek" data-target="acp-' + key + '" aria-label="إظهار">👁</button></div>' +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="acct-save" data-kind="' + kind + '" data-id="' + rec.id + '">إنشاء الحساب وربطه</button>' +
            '<p class="tp-hint">الحساب بيتربط بالسجل ده في نفس الخطوة، وصاحبه بيدخل باسم المستخدم ده.</p></div>';
    }

    function ridersView() {
        let html = '<h2 class="tp-h2">المناديب</h2>';
        html += '<button type="button" class="tp-btn ' + (S.newRider ? '' : 'tp-btn-primary') + ' tp-btn-block" data-act="toggle-rider-form">' + (S.newRider ? 'إلغاء' : '＋ مندوب جديد') + '</button>';
        if (S.newRider) {
            html += '<div class="tp-form tp-form-new">' +
                '<label>اسم المندوب<input id="r-name" placeholder="اسم المندوب" /></label>' +
                '<label>موبايل المندوب<input id="r-phone" dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx" /></label>' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-rider">حفظ المندوب</button>' +
                '<p class="tp-hint">بعد الحفظ، هتلاقي جنبه زر «اعمل حساب» — بيعمل حسابه ويربطه بيه في خطوة واحدة.</p></div>';
        }
        const acctOf = {};
        (data.users || []).forEach((u) => { if (u.riderId) acctOf[u.riderId] = u; });
        html += '<div class="tp-note-line">إجمالي الكاش مع المناديب: <b>' + money(data.riders.reduce((s, r) => s + cashInHand(r.id), 0)) + '</b></div>';
        data.riders.forEach((r) => {
            const off = r.active === false;
            const inHand = ordersInHand(r.id);
            const cash = cashInHand(r.id);
            const done = data.orders.filter((o) => o.riderId === r.id && o.status === 'delivered' && isTodayCairo(o.deliveredAt));
            html += '<section class="tp-rider-card is-tap" data-act="rider" data-id="' + r.id + '">' +
                '<div class="tp-rider-head"><div><b>' + esc(r.name) + (off ? ' · موقوف' : '') + '</b><span dir="ltr">' + esc(r.phone) + '</span></div>' +
                '<div class="tp-rider-nums"><b>' + nf(inHand.length) + '</b><span>في العهدة</span></div>' +
                '<div class="tp-rider-nums"><b>' + money(cash) + '</b><span>كاش</span></div>' +
                '<span class="tp-rider-go" aria-hidden="true">‹</span></div>' +
                '<div class="tp-hint">سلّم ' + nf(done.length) + ' أوردر النهاردة</div>' +
                (inHand.length ? '<ul class="tp-mini">' + inHand.map((o) => '<li><button type="button" data-act="open" data-id="' + o.id + '"><span>' + esc(o.code) + ' · ' + esc(o.customer) + '</span><span>' + money(o.cod) + '</span></button></li>').join('') + '</ul>' : '') +
                (cash > 0 ? '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="handover" data-id="' + r.id + '">تسليم كاش ' + money(cash) + '</button>' : '<div class="tp-ok-line">العهدة مسلّمة</div>') +
                '</section>';
            html += '<div class="tp-user-btns">' +
                '<button type="button" class="tp-btn" data-act="edit-rider" data-id="' + r.id + '">' + (S.editRider === r.id ? 'إلغاء التعديل' : 'تعديل') + '</button>' +
                '<button type="button" class="tp-btn tp-btn-danger" data-act="del-rider-ask" data-id="' + r.id + '">حذف</button>' +
                '<button type="button" class="tp-btn" data-act="toggle-rider" data-id="' + r.id + '" data-active="' + (off ? '0' : '1') + '">' + (off ? 'تفعيل' : 'تعطيل') + '</button>' +
                (acctOf[r.id]
                    ? '<span class="tp-ok-line">حساب: @' + esc(acctOf[r.id].username || '') + '</span>'
                    : '<button type="button" class="tp-btn" data-act="acct-form" data-kind="rider" data-id="' + r.id + '">' + (S.acctFor === 'rider-' + r.id ? 'إلغاء' : 'اعمل حساب') + '</button>') +
                '</div>';
            if (S.acctFor === 'rider-' + r.id) html += acctForm('rider', r);
            if (S.editRider === r.id) html += riderEditForm(r);
            if (S.confirmDelRider === r.id) html += deleteRiderSection(r, cash, inHand.length, data.orders.filter((o) => o.riderId === r.id && o.status !== 'returned').length);
            if (S.guardId === r.id && S.guardText) html += guardBox(r.id, 'rider', off);
        });
        if (data.handovers.length) {
            html += '<section class="tp-sec"><h3>آخر التسليمات</h3><ul class="tp-mini">' +
                data.handovers.slice(-6).reverse().map((h) => '<li><div><span>' + esc((riderOf(h.riderId) || {}).name || h.riderName || '') + ' · ' + nf(h.count) + ' أوردر</span><span>' + money(h.amount) + ' · ' + fmtWhen(h.at) + '</span></div></li>').join('') +
                '</ul></section>';
        }
        return html;
    }

    function usersView() {
        if (S.role !== 'admin') return '<p class="tp-empty">الشاشة دي للمسؤول بس.</p>';
        const users = data.users || [];
        const roleAr = { admin: 'أدمن', merchant: 'تاجر', rider: 'مندوب' };
        const mName = (id) => (data.merchants.find((m) => m.id === id) || {}).name || '';
        const rName = (id) => (data.riders.find((r) => r.id === id) || {}).name || '';
        let html = '<h2 class="tp-h2">المستخدمين</h2>';
        html += '<p class="tp-hint">المسؤول بس بيعمل الحسابات، ومفيش تسجيل ذاتي. تعطيل الحساب بيقفل الدخول والقراءة من قاعدة البيانات نفسها، مش من الشاشة.</p>';
        if (!remote) html += '<p class="tp-hint">الشاشة دي بتشتغل على النسخة الأونلاين المتصلة بسوبابيز. النسخة المحلية للتجربة.</p>';
        html += '<div class="tp-form">';
        html += '<label>اسم المستخدم<input id="u-username" dir="ltr" inputmode="text" placeholder="مثال: ahmed.ali" /></label>';
        html += '<p class="tp-hint">اسم المستخدم هو اللي صاحب الحساب بيدخل بيه، ولازم يكون فريد.</p>';
        html += '<label>الإيميل (اختياري)<input id="u-email" inputmode="email" dir="ltr" placeholder="name@example.com — سيبه فاضي لو مش عايز" /></label>';
        html += '<label>الاسم<input id="u-name" placeholder="اسم صاحب الحساب" /></label>';
        html += '<label>الموبايل (للمندوب أو التاجر)<input id="u-phone" dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx" /></label>';
        html += '<div class="tp-field"><label for="u-pass">كلمة السر المبدئية</label>' +
            '<div class="tp-pass"><input id="u-pass" type="password" dir="ltr" placeholder="8 حروف على الأقل" />' +
            '<button type="button" class="tp-eye" data-act="peek" data-target="u-pass" aria-label="إظهار كلمة السر">👁</button></div></div>';
        html += '<label>الدور<select id="u-role"><option value="merchant">تاجر</option><option value="rider">مندوب</option><option value="admin">أدمن</option></select></label>';
        html += '<label>التاجر المرتبط<select id="u-merchant"><option value="new">— جديد: اعمل تاجر بالاسم والموبايل —</option><option value="">— مش مرتبط —</option>' +
            data.merchants.map((m) => '<option value="' + m.id + '">' + esc(m.name) + '</option>').join('') + '</select></label>';
        html += '<label>المندوب المرتبط<select id="u-rider"><option value="new">— جديد: اعمل مندوب بالاسم والموبايل —</option><option value="">— مش مرتبط —</option>' +
            data.riders.map((r) => '<option value="' + r.id + '">' + esc(r.name) + '</option>').join('') + '</select></label>';
        html += '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-user">إنشاء الحساب</button>';
        html += '<p class="tp-hint">لو الدور مندوب أو تاجر واخترت «جديد»، السيرفر بيعمل سجل المندوب/التاجر بنفس الاسم والموبايل ويربطه بالحساب في نفس الخطوة.</p>';
        html += '</div>';
        html += '<section class="tp-sec"><h3>الحسابات (' + nf(users.length) + ')</h3>';
        if (!users.length) html += '<p class="tp-empty">لسه مفيش حسابات.</p>';
        users.forEach((u) => {
            html += '<div class="tp-user' + (u.active ? '' : ' is-off') + '">' +
                '<div class="tp-user-top"><b dir="ltr">' + (u.username ? '@' + esc(u.username) : '—') + '</b><span>' + esc(roleAr[u.role] || u.role) + (u.active ? '' : ' · موقوف') + '</span></div>' +
                '<div class="tp-rider-line" dir="ltr">' + (u.email ? esc(u.email) : 'بدون إيميل') + '</div>' +
                '<div class="tp-rider-line">' + esc(u.name || '') +
                (u.merchantId ? ' · ' + esc(mName(u.merchantId)) : '') + (u.riderId ? ' · ' + esc(rName(u.riderId)) : '') + '</div>' +
                '<div class="tp-user-btns">' +
                '<button type="button" class="tp-btn" data-act="uname-form" data-id="' + u.id + '">' + (u.username ? 'تغيير الاسم' : 'اسم مستخدم') + '</button>' +
                '<button type="button" class="tp-btn" data-act="toggle-user" data-id="' + u.id + '" data-active="' + (u.active ? '1' : '0') + '">' + (u.active ? 'تعطيل' : 'تفعيل') + '</button>' +
                '<button type="button" class="tp-btn" data-act="pw-form" data-id="' + u.id + '">كلمة السر</button>' +
                '<button type="button" class="tp-btn" data-act="delete-user" data-id="' + u.id + '">' + (S.confirmDel === u.id ? 'متأكد؟ اضغط تاني' : 'حذف') + '</button>' +
                '</div>' +
                (S.unameUser === u.id ? '<div class="tp-pw-form">' +
                '<p class="tp-pw-who">اسم المستخدم لـ <b>' + esc(u.name || u.email || '') + '</b></p>' +
                '<input id="un-' + u.id + '" dir="ltr" inputmode="text" placeholder="حروف إنجليزى وأرقام ونقطة (٣-٢٠)" value="' + esc(u.username || '') + '" />' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="uname-save" data-id="' + u.id + '">حفظ اسم المستخدم</button>' +
                '<p class="tp-hint">الدخول بيقبل الاسم ده بدل الإيميل، وحروف كبيرة وصغيرة واحد.</p></div>' : '') +
                (S.pwUser === u.id ? '<div class="tp-pw-form">' +
                '<p class="tp-pw-who">كلمة سر جديدة لـ <b>' + esc(u.name || u.email || '') + '</b>' + (u.role ? ' · ' + esc(u.role) : '') + '</p>' +
                '<div class="tp-pass"><input id="pw-' + u.id + '" type="password" dir="ltr" placeholder="كلمة سر جديدة (٨ حروف على الأقل)" />' +
                '<button type="button" class="tp-eye" data-act="peek" data-target="pw-' + u.id + '" aria-label="إظهار">👁</button></div>' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="pw-save" data-id="' + u.id + '">حفظ كلمة السر</button>' +
                '<p class="tp-hint">أول ما تحفظ، الحساب ده يخرج من التطبيق ويطلب الدخول بالجديدة.</p></div>' : '') +
                '</div>';
        });
        html += '</section>';
        return html;
    }

    function zonesView() {
        if (S.role !== 'admin') return '<p class="tp-empty">الشاشة دي للمسؤول بس.</p>';
        const d = zoneDefaults();
        const modeOpts = (sel) => '<option value="percent"' + (sel === 'percent' ? ' selected' : '') + '>نسبة من التحصيل %</option>' +
            '<option value="fixed"' + (sel === 'fixed' ? ' selected' : '') + '>مبلغ ثابت لكل أوردر</option>';
        let html = '<h2 class="tp-h2">أسعار المناطق</h2>';
        html += '<p class="tp-hint">لكل منطقة سعرين: اللي بيتحسب على التاجر، واللي بياخده المندوب. الفرق بينهم هو هامش الشركة، وبيظهر هنا للمسؤول بس. أي تعديل بيأثر على الأوردرات الجديدة بس — الأوردر القديم بيفضل بأرقامه.</p>';
        html += '<section class="tp-zd"><h3>الافتراضي للمناطق الجديدة</h3>' +
            '<div class="tp-zd-grid">' +
            '<label>العمولة<select id="zd-mode">' + modeOpts(d.commissionMode) + '</select></label>' +
            '<label>القيمة<input id="zd-value" inputmode="decimal" dir="ltr" value="' + esc(String(d.commissionValue)) + '" /></label>' +
            '</div>' +
            '<button type="button" class="tp-btn tp-btn-block" data-act="save-zone-defaults">حفظ الافتراضي</button></section>';
        html += '<section class="tp-zd"><h3>＋ منطقة جديدة</h3>' +
            '<div class="tp-zd-grid">' +
            '<label class="tp-wide">اسم المنطقة<input id="zn-name" placeholder="مثال: العبور" /></label>' +
            '<label>سعر التاجر (ج.م)<input id="zn-price" inputmode="numeric" dir="ltr" placeholder="0" /></label>' +
            '<label>أجر المندوب (ج.م)<input id="zn-rider" inputmode="numeric" dir="ltr" placeholder="0" /></label>' +
            '<label>العمولة<select id="zn-mode">' + modeOpts(d.commissionMode) + '</select></label>' +
            '<label>قيمة العمولة<input id="zn-value" inputmode="decimal" dir="ltr" value="' + esc(String(d.commissionValue)) + '" /></label>' +
            '</div>' +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="add-zone">إضافة المنطقة</button></section>';
        html += '<div class="tp-zones">' + zoneList().map((z) => {
            const unset = !(z.riderFee > 0);
            const margin = unset ? null : z.price - z.riderFee;
            return '<div class="tp-zone-card' + (unset ? ' is-unset' : '') + '" data-zone-row="' + esc(z.name) + '">' +
                '<div class="tp-zone-top"><b>' + esc(z.name) + '</b>' + (unset ? '<span class="tp-zone-badge is-unset">أجر المندوب مش محدد</span> ' : '') +
                '<span class="tp-zone-badge' + (z.commissionMode === 'fixed' ? ' is-fixed' : '') + '">عمولة ' + esc(commissionLabel(z.commissionMode, z.commissionValue)) + '</span></div>' +
                '<div class="tp-zone-grid">' +
                '<label>للتاجر<input data-zone-price inputmode="numeric" dir="ltr" value="' + esc(String(z.price)) + '" /></label>' +
                '<label>للمندوب<input data-zone-rider inputmode="numeric" dir="ltr" value="' + esc(String(z.riderFee)) + '" /></label>' +
                '<label class="tp-zone-margin">الهامش<output data-zone-margin>' + (margin === null ? '—' : money(margin)) + '</output></label>' +
                '</div>' +
                '<div class="tp-zone-grid">' +
                '<label>نوع العمولة<select data-zone-mode>' + modeOpts(z.commissionMode) + '</select></label>' +
                '<label>قيمة العمولة<input data-zone-value inputmode="decimal" dir="ltr" value="' + esc(String(z.commissionValue)) + '" /></label>' +
                '</div></div>';
        }).join('') + '</div>';
        html += '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-zones">حفظ التعديلات</button>';
        html += '<p class="tp-hint">الحفظ مش بيغيّر أي أوردر قديم. سعر الشحنة وأجر المندوب والعمولة بيتقفلوا على الأوردر وقت إنشائه.</p>';
        return html;
    }

    function merchantEditForm(m) {
        const areas = AREAS.slice();
        if (m.area && areas.indexOf(m.area) === -1) areas.unshift(m.area);
        return '<div class="tp-form tp-form-new">' +
            '<label>اسم التاجر<input id="me-name" value="' + esc(m.name || '') + '" /></label>' +
            '<label>موبايل التاجر<input id="me-phone" dir="ltr" inputmode="tel" value="' + esc(m.phone || '') + '" /></label>' +
            '<label>المنطقة<select id="me-area">' + areas.map((a) => '<option value="' + esc(a) + '"' + (a === m.area ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select></label>' +
            '<label>سعر التوصيل الافتراضي (ج.م)<input id="me-fee" inputmode="numeric" dir="ltr" value="' + esc(String(m.fee === null || m.fee === undefined ? '' : m.fee)) + '" /></label>' +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-merchant-edit" data-id="' + m.id + '">حفظ التعديل</button>' +
            '<p class="tp-hint">التعديل بيمس الأوردرات الجديدة بس — الأوردرات القديمة بأرقامها. سعر التوصيل والعمولة لسه بيتظبطوا من أسعار المناطق.</p></div>';
    }

    function riderEditForm(r) {
        return '<div class="tp-form tp-form-new">' +
            '<label>اسم المندوب<input id="re-name" value="' + esc(r.name || '') + '" /></label>' +
            '<label>موبايل المندوب<input id="re-phone" dir="ltr" inputmode="tel" value="' + esc(r.phone || '') + '" /></label>' +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-rider-edit" data-id="' + r.id + '">حفظ التعديل</button>' +
            '<p class="tp-hint">الاسم والموبايل بس. الشحنات القديمة والكاش بتاعها مش بتتأثر.</p></div>';
    }

    function guardBox(id, kind, isOff) {
        const act = kind === 'merchant' ? 'toggle-merchant' : 'toggle-rider';
        const label = kind === 'merchant' ? 'عطّل التاجر بدل ما تمسحه' : 'عطّل المندوب بدل ما تمسحه';
        const btn = isOff ? '' : '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="' + act + '" data-id="' + id + '" data-active="1">' + label + '</button>';
        return '<div class="tp-guard"><b>مش هنمسحه</b><p>' + esc(S.guardText) + '</p>' + btn + '</div>';
    }

    function merchantsView() {
        let html = '<h2 class="tp-h2">التجار</h2>';
        html += '<div class="tp-row-btns">' +
            '<button type="button" class="tp-btn ' + (S.newMerchant ? '' : 'tp-btn-primary') + '" data-act="toggle-merchant-form">' + (S.newMerchant ? 'إلغاء' : '＋ تاجر جديد') + '</button>' +
            '<button type="button" class="tp-btn" data-act="go" data-view="zones">أسعار المناطق</button></div>';
        if (S.newMerchant) {
            html += '<div class="tp-form tp-form-new">' +
                '<label>اسم التاجر<input id="m-name" placeholder="اسم المحل أو الشركة" /></label>' +
                '<label>موبايل التاجر<input id="m-phone" dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx" /></label>' +
                '<label>المنطقة<select id="m-area">' + AREAS.map((a) => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('') + '</select></label>' +
                '<label>سعر التوصيل الافتراضي (ج.م)<input id="m-fee" inputmode="numeric" value="45" /></label>' +
                '<label>نسبة العمولة (%)<input id="m-comm" inputmode="numeric" value="1" /></label>' +
                '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="save-merchant">حفظ التاجر</button>' +
                '<p class="tp-hint">بعد الحفظ، هتلاقي جنبه زر «اعمل حساب» — بيعمل حسابه ويربطه بيه في خطوة واحدة.</p></div>';
        }
        const mAcct = {};
        (data.users || []).forEach((u) => { if (u.merchantId) mAcct[u.merchantId] = u; });
        data.merchants.forEach((m) => {
            const st = statement(m.id);
            const off = m.active === false;
            html += '<div class="tp-mcard' + (off ? ' is-off' : '') + '">';
            html += '<button type="button" class="tp-order" data-act="merchant" data-id="' + m.id + '">' +
                '<div class="tp-order-top"><span class="tp-cust">' + esc(m.name) + (off ? ' · موقوف' : '') + '</span><span class="tp-area">' + esc(m.area) + '</span></div>' +
                '<div class="tp-order-bot"><span>' + nf(st.all.length) + ' أوردر · ' + nf(st.done.length) + ' اتسلّم</span><span class="tp-cod">' + money(st.codCollected) + '</span></div>' +
                '<div class="tp-rider-line">تحصيل من العملاء · مصاريف ' + money(st.feesDue) + '</div></button>';
            html += '<div class="tp-user-btns">' +
                '<button type="button" class="tp-btn" data-act="edit-merchant" data-id="' + m.id + '">' + (S.editMerchant === m.id ? 'إلغاء التعديل' : 'تعديل') + '</button>' +
                '<button type="button" class="tp-btn" data-act="del-merchant" data-id="' + m.id + '">' + (S.confirmDel === 'm-' + m.id ? 'متأكد؟ اضغط تاني' : 'حذف') + '</button>' +
                '<button type="button" class="tp-btn" data-act="toggle-merchant" data-id="' + m.id + '" data-active="' + (off ? '0' : '1') + '">' + (off ? 'تفعيل' : 'تعطيل') + '</button>' +
                (mAcct[m.id]
                    ? '<span class="tp-ok-line">حساب: @' + esc(mAcct[m.id].username || '') + '</span>'
                    : '<button type="button" class="tp-btn" data-act="acct-form" data-kind="merchant" data-id="' + m.id + '">' + (S.acctFor === 'merchant-' + m.id ? 'إلغاء' : 'اعمل حساب') + '</button>') +
                '</div>';
            if (S.acctFor === 'merchant-' + m.id) html += acctForm('merchant', m);
            if (S.editMerchant === m.id) html += merchantEditForm(m);
            if (S.guardId === m.id && S.guardText) html += guardBox(m.id, 'merchant', off);
            html += '</div>';
        });
        return html;
    }

    function merchantView() {
        const m = data.merchants.find((x) => x.id === S.selMerchant) || data.merchants.find((x) => x.id === S.merchantId);
        if (!m) return '<p class="tp-empty">التاجر مش موجود.</p>';
        const st = statement(m.id);
        /* داشبورد التاجر: إجمالي شحناته، وتحتيه خانات بالحالة — نفس شكل داشبورد المندوب.
           المجموع = المخزن + الطريق + تم التسليم + فشل/مرتجع، بالظبط زي مجموع الخانات. */
        const whN = st.wh.length, routeN = st.route.length, doneN = st.done.length, badN = st.failed.length;
        const brk = (cls, label, n, key) => '<button type="button" class="tp-brk ' + cls + '" data-act="kpi" data-kpi="' + key + '">' +
            '<b>' + nf(n) + '</b><span>' + label + '</span></button>';
        /* تلات خانات بس زي ما طلب، والمجموع = مجموعهم بالظبط */
        let html = '<div class="tp-hero tp-hero-rider">' +
            '<div class="tp-hero-label">' + esc(m.name) + ' · شحنات في المتابعة</div>' +
            '<div class="tp-total"><b>' + nf(whN + routeN + doneN) + '</b><span>شحنة</span></div>' +
            '<div class="tp-brk-row">' +
            brk('live', 'في المخزن', whN, 'm-wh') +
            brk('live', 'في الطريق', routeN, 'm-route') +
            brk('ok', 'تم التسليم للعميل', doneN, 'm-done') +
            '</div></div>';
        html += '<p class="tp-hint">اضغط على أي خانة تشوف شحناتها، ومين المندوب المسؤول عن كل واحدة.';
        if (badN) html += ' الشحنات اللي فشلت أو رجعت (' + nf(badN) + ') في صفحة «شحناتي» تحت فلتر «فشل».';
        html += '</p>';
        html += '<div class="tp-money">' +
            '<button type="button" class="tp-money-box tp-money-cod is-tap" data-act="kpi" data-kpi="m-cod"><span>تحصيل من العملاء (فلوس التاجر)</span><b>' + money(st.codCollected) + '</b><small>كاش التحصيل على الأوردرات اللي اتسلّمت. ده مش إيراد الشركة.</small></button>' +
            '<button type="button" class="tp-money-box tp-money-fee is-tap" data-act="kpi" data-kpi="m-fee"><span>مصاريف التوصيل المستحقة</span><b>' + money(st.feesDue) + '</b><small>سعر التوصيل + العمولة على الأوردرات المسلّمة. ده إيراد الشركة.</small></button>' +
            '<div class="tp-money-box tp-money-net"><span>صافي التسوية مع التاجر</span><b>' + money(st.settlement) + '</b><small>الفلوس اللي بتتسلم للتاجر بعد خصم مصاريف التوصيل. الحساب ده بيتم في التسوية، مش بيغيّر إن التحصيل فلوسه.</small></div>' +
            '</div>';
        html += '<section class="tp-sec"><h3>أسعار التوصيل حسب المنطقة</h3>' +
            '<p class="tp-hint">سعر الشحنة بيتحدد من منطقة التسليم. ' + (S.role === 'admin' ? 'تقدر تعدل الأسعار من شاشة «أسعار المناطق».' : 'والسعر بيتحسب على التاجر من أسعار المناطق.') + '</p>' +
            '<ul class="tp-mini">' + zoneList().map((z) => '<li><div><span>' + esc(z.name) + '</span><span>' + money(z.price) + '</span></div></li>').join('') + '</ul>' +
            '</section>';
        if (S.role === 'admin') html += resetSection('merchant', m.id, 'حساب ' + m.name);
        html += '<section class="tp-sec"><h3>كشف حساب</h3>';
        html += '<button type="button" class="tp-btn tp-btn-block" data-act="kpi" data-kpi="m-all">كل شحنات التاجر · ' + nf(st.all.length) + '</button>';
        html += '<button type="button" class="tp-btn tp-btn-block" data-act="statement-copy" data-id="' + m.id + '">جهّز كشف حساب يتنسخ</button>';
        html += '<textarea class="tp-link" id="tp-statement" readonly rows="6" dir="rtl">' + esc(statementText(m)) + '</textarea>';
        html += '</section>';
        return html;
    }

    function statementText(m) {
        const st = statement(m.id);
        const lines = [];
        lines.push('كشف حساب — ' + m.name);
        lines.push('التاريخ: ' + new Date().toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }));
        lines.push('أوردرات: ' + st.all.length + ' · اتسلّمت: ' + st.done.length + ' · فشلت أو رجعت: ' + st.failed.length);
        lines.push('تحصيل من العملاء: ' + money(st.codCollected));
        lines.push('مصاريف التوصيل والعمولة: ' + money(st.feesDue));
        lines.push('صافي التسوية: ' + money(st.settlement));
        return lines.join('\n');
    }

    function trackPickerView() {
        let html = '<h2 class="tp-h2">تتبع العميل</h2><p class="tp-hint">اختار أوردر وشوف الصفحة اللي العميل بيفتحها من اللينك، واللينك جاهز للنسخ.</p>';
        html += visibleOrders().slice(0, 10).map(orderCard).join('');
        return html;
    }

    /* ---------- public tracking page ---------- */
    /* كلام قصير لكل حالة، بالمصري، من غير أي وعد بوقت */
    const TRACK_LINES = {
        new: 'استلمنا شحنتك وسجلناها عندنا. أول ما تتحرك هتلاقي الحالة اتغيرت هنا.',
        warehouse: 'شحنتك وصلت المخزن وهي في أمان. بنجهّزها تطلع مع المندوب.',
        picked: 'شحنتك مع المندوب دلوقتي، ومعه بيانات التوصيل.',
        out: 'المندوب في الطريق ليك. خليك قريب من تليفونك.',
        delivered: 'تم التوصيل. نورتنا، ويا رب الشحنة تكون عجبتك.',
        failed: 'المندوب حاول يوصل ومعرفش. عادي، بنظبطها.',
        returned: 'الشحنة رجعت للتاجر. كلم التاجر وهو يرتبها معاك.',
    };

    function trackHead(code) {
        const canBack = A.authed || (typeof history !== 'undefined' && history.length > 1);
        return '<div class="tp-track-head">' +
            (canBack ? '<button type="button" class="tp-track-back" data-act="track-back" aria-label="رجوع">→</button>' : '<div class="tp-track-dot"></div>') +
            '<div class="tp-brand">توصيل</div>' +
            (code ? '<div class="tp-track-code" dir="ltr">' + esc(code) + '</div>' : '<div class="tp-track-dot"></div>') +
            '</div>';
    }

    function trackRetry() {
        return '<div class="tp-track-retry">' +
            '<label for="tk-code">كود الشحنة أو لينك التتبع</label>' +
            '<div class="tp-pass"><input id="tk-code" dir="ltr" placeholder="TS-1051 أو اللينك كامل" />' +
            '<button type="button" class="tp-eye" data-act="track-paste" aria-label="لصق">📋</button></div>' +
            '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="track-try">دوّر على الشحنة</button>' +
            '</div>';
    }

    function trackView(token) {
        let payload = null;
        /* اللينك اللي التطبيق بيطلعه شايل الحالة والتوقيت جوّاه، فبيفتح من غير سيرفر. */
        try { const p = dec(token); if (p && p.c) payload = p; } catch (e) { payload = null; }
        if (!payload && remote) {
            if (S.trackToken !== token) { S.trackToken = token; S.trackData = null; S.trackLoading = false; S.trackError = ''; }
            if (S.trackData) {
                payload = { c: S.trackData.code, s: S.trackData.status, t: (S.trackData.events || []).map(function (e) { return [e.status, e.at]; }) };
            } else {
                if (!S.trackLoading) {
                    S.trackLoading = true;
                    remote.track(token)
                        .then(function (d) { S.trackData = d; S.trackLoading = false; render(); })
                        .catch(function () { S.trackError = 'مفيش شحنة بالكود ده. جرّب كود تاني أو الصق اللينك اللي وصلك.'; S.trackLoading = false; render(); });
                }
                return '<div class="tp-track">' + trackHead('') + '<p class="tp-hint">' + esc(S.trackError || 'بيتم تحميل حالة الشحنة…') + '</p>' + (S.trackError ? trackRetry() : '') + '</div>';
            }
        }
        if (!payload) return '<div class="tp-track">' + trackHead('') + '<p class="tp-hint">اللينك مش مقروء. جرّب كود الشحنة أو الصق اللينك اللي وصلك من التاجر.</p>' + trackRetry() + '</div>';
        const steps = [['new', 'اتسجل عند التاجر'], ['warehouse', 'وصل المخزن'], ['picked', 'اتسلم للمندوب'], ['out', 'خرج للتوصيل'], ['delivered', 'اتسلّم']];
        const events = payload.t || [];
        const last = events[events.length - 1] || ['new', new Date().toISOString()];
        const doneMap = {};
        events.forEach((e) => { doneMap[e[0]] = e[1]; });
        const failed = last[0] === 'failed' || last[0] === 'returned';
        let html = '<div class="tp-track">';
        html += trackHead(payload.c);
        html += '<p class="tp-track-trust">بنوصّل شحنات التجار في القاهرة والجيزة. الحالة هنا بتتحدّث أول ما تحصل، مش تقدير.</p>';
        html += '<div class="tp-track-status ' + (last[0] === 'delivered' ? 'is-ok' : failed ? 'is-bad' : 'is-live') + '">' + ((FLOW[last[0]] || {}).label || '') + '</div>';
        html += '<div class="tp-track-meta">آخر تحديث ' + fmtWhen(last[1]) + '</div>';
        html += '<ol class="tp-track-steps">';
        steps.forEach((s) => {
            const at = doneMap[s[0]];
            const isCurrent = last[0] === s[0];
            html += '<li class="' + (at ? 'is-done' : '') + (isCurrent ? ' is-current' : '') + '"><i></i><div><b>' + s[1] + '</b><span>' + (at ? fmtWhen(at) : 'لسه') + '</span></div></li>';
        });
        if (failed) {
            html += '<li class="is-bad"><i></i><div><b>' + ((FLOW[last[0]] || {}).label) + '</b><span>' + fmtWhen(last[1]) + '</span></div></li>';
        }
        html += '</ol>';
        html += '<p class="tp-track-line">' + esc(TRACK_LINES[last[0]] || TRACK_LINES.new) + '</p>';
        if (last[0] === 'delivered') {
            html += '<div class="tp-track-note"><b>شكراً ليك 🙏</b><br>لو حاجة مش عاجبانك في الشحنة، كلم التاجر اللي اشتريت منه وهو يظبطها معاك.</div>';
        } else if (failed) {
            html += '<div class="tp-track-note">مش مشكلة، بنحصل. كلم التاجر اللي اشتريت منه وهو يحددلك معاد تاني يناسبك.</div>';
        } else {
            html += '<div class="tp-track-note">لو محتاج تغيّر العنوان أو تستفسر، كلم التاجر اللي اشتريت منه.</div>';
        }
        html += '<div class="tp-track-foot">الصفحة دي بتعرض حالة الشحنة وتوقيتها بس. مفيش أي بيانات شخصية أو تسجيل دخول.</div>';
        html += '</div>';
        return html;
    }

    function myRiderId() {
        return S.riderId || ((data.riders[0] || {}).id || '');
    }

    function riderOrderCard(o) {
        const m = merchantOf(o);
        const next = nextStatuses(o);
        let html = '<section class="tp-rider-card">';
        html += '<div class="tp-order-top"><span class="tp-code">' + esc(o.code) + '</span>' + statusBadge(o) + catChip(o) + postponeChip(o) + '</div>';
        html += '<div class="tp-order-mid"><span class="tp-cust">' + esc(o.customer) + '</span><span class="tp-area">' + esc(o.area) + '</span></div>';
        html += '<div class="tp-facts tp-facts-sm">' +
            '<div class="tp-wide"><span>العنوان</span><b>' + esc(o.address) + '</b></div>' +
            '<div><span>التحصيل</span><b>' + money(o.cod) + '</b></div>' +
            '<div><span>الموبايل</span><b dir="ltr">' + esc(o.phone) + '</b></div>' +
            '</div>' +
            (mapsHref(o) ? '<a class="tp-btn tp-btn-sm tp-btn-block tp-map-btn" href="' + esc(mapsHref(o)) + '" target="_blank" rel="noopener">افتح الموقع على الخريطة ↗</a>' : '') +
            '<button type="button" class="tp-btn tp-btn-sm tp-btn-block" data-act="open" data-id="' + o.id + '">تفاصيل الشحنة</button>';
        if (o.status === 'failed' && o.reason) html += '<div class="tp-warn-line">سبب الفشل: ' + esc(o.reason) + '</div>';
        const fb = failBlock(o);
        if (fb) {
            html += fb;
        } else if (next.length) {
            html += '<div class="tp-next">' + next.map((n) =>
                n[0] === 'failed'
                    ? '<button type="button" class="' + statusBtnCls('failed', 'tp-btn-sm') + (S.failFor === o.id ? ' is-selected' : '') + '" data-act="ask-fail" data-id="' + o.id + '">' + n[1] + '</button>'
                    : n[0] === 'delivered' && S.role === 'rider'
                        ? (o.arrivedAt
                            ? '<button type="button" class="' + statusBtnCls('delivered', 'tp-btn-sm') + '" data-act="open" data-id="' + o.id + '">اتسلّم؟ افتح الشحنة وصوّر عند الباب</button>'
                            : '<button type="button" class="' + statusBtnCls('delivered', 'tp-btn-sm is-off') + '" data-act="arrive" data-id="' + o.id + '">تم الوصول للعميل</button>')
                        : '<button type="button" class="' + statusBtnCls(n[0], 'tp-btn-sm') + '" data-act="status" data-id="' + o.id + '" data-status="' + n[0] + '">' + n[1] + '</button>').join('') + '</div>';
        }
        html += '</section>';
        return html;
    }

    /* تحديث حقيقي من السيرفر — مش إعادة رسم بس */
    function refreshNow() {
        if (!remote) { render(); toast('اتحدّثت الشاشة'); return; }
        loadRemote()
            .then(function () { render(); toast('اتحدّثت الشحنات'); })
            .catch(function (e) { toast('مقدرتش أحدّث: ' + ((e && e.message) || 'الشبكة')); });
    }
    function refreshBar() {
        const t = S.lastLoad ? new Date(S.lastLoad).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }) : '—';
        return '<div class="tp-refresh"><button type="button" class="tp-btn tp-btn-sm" data-act="refresh">↻ تحديث الشحنات</button>' +
            '<span>آخر تحديث ' + esc(t) + ' · أو اسحب لتحت من أول الصفحة</span></div>';
    }

    /* التسليمات بالفلوس: كام شحنة اتسلّمت في الفترة وكام فلوس كانت معاها */
    function moneyDeliveries(riderId, period) {
        const start = periodStart(period);
        const delivered = data.orders.filter(function (o) {
            return o.status === 'delivered' && (!riderId || o.riderId === riderId) && atOrAfter(o.deliveredAt || closedAt(o), start);
        });
        const withCash = delivered.filter(function (o) { return Number(o.cod) > 0; });
        const total = withCash.reduce(function (sum, o) { return sum + Number(o.cod || 0); }, 0);
        const chips = [['day', 'النهاردة'], ['week', 'آخر ٧ أيام'], ['month', 'الشهر ده']].map(function (c) {
            return '<button type="button" class="tp-chip' + (period === c[0] ? ' is-on' : '') + '" data-act="money-period" data-p="' + c[0] + '">' + c[1] + '</button>';
        }).join('');
        return '<section class="tp-sec"><h3>التسليمات بالفلوس</h3>' +
            '<div class="tp-chips tp-chips-fit">' + chips + '</div>' +
            '<div class="tp-kpis tp-kpis-money">' +
            kpi(nf(withCash.length), 'تسليمات بالفلوس') +
            kpi(money(total), 'المبلغ اللي كان معاها') +
            '</div>' +
            '<p class="tp-hint">' + nf(delivered.length) + ' شحنة اتسلّمت في الفترة، منها ' + nf(withCash.length) + ' فيها فلوس للتحصيل. المبلغ ده فلوس التجار، مش إيراد الشركة.</p>' +
            '</section>';
    }

    /* اختيار الفترة في أول صفحة المندوب: أربع خيارات بس، وكل الأرقام بتتبعها */
    function riderPeriodBar() {
        const q = (k, label) => '<button type="button" class="tp-chip' + (S.riderQuick === k ? ' is-selected' : '') +
            '" data-act="rp-quick" data-k="' + k + '">' + label + '</button>';
        return '<section class="tp-sec tp-period">' +
            '<div class="tp-chips-fit four">' + q('today', 'النهاردة') + q('yesterday', 'امبارح') + q('week', 'آخر ٧ أيام') + q('month', 'الشهر ده') + '</div>' +
            '</section>';
    }

    function riderView() {
        const rid = myRiderId();
        const me = riderOf(rid) || { name: 'مندوب', phone: '' };
        /* شغل المندوب ما فيهوش «رجع للتاجر» — الشحنة بتقفل عنده على تسليم أو تأجيل أو فشل بس */
        const mine = data.orders.filter((o) => o.riderId === rid && o.status !== 'returned');
        /* كل الأرقام للفترة المختارة فوق (الافتراضي النهاردة) بتوقيت القاهرة */
        const per = riderPeriod();
        const inPer = (v) => {
            const t = new Date(v == null ? 0 : v).getTime();
            return isFinite(t) && t >= per.start && t <= per.end;
        };
        const doneToday = mine.filter((o) => o.status === 'delivered' && inPer(o.deliveredAt || closedAt(o)));
        const postToday = mine.filter((o) => !!postWhen(o) && inPer(o.postponedAt || closedAt(o)));
        const failToday = mine.filter((o) => o.status === 'failed' && inPer(closedAt(o)));
        const deliveredAll = mine.filter((o) => o.status === 'delivered');
        const postponed = mine.filter((o) => postWhen(o) && OPEN_WITH_RIDER.includes(o.status));
        /* المفتوحة اللي مش مؤجلة — عشان المجموع يساوي مجموع الخانات بالظبط */
        const openPlain = mine.filter((o) => OPEN_WITH_RIDER.includes(o.status) && !postWhen(o));
        const handPer = openPlain.filter((o) => inPer(closedAt(o)));
        const failedNow = mine.filter((o) => o.status === 'failed');
        const perTotal = doneToday.length + postToday.length + failToday.length + handPer.length;
        const cash = cashInHand(rid);
        /* الخانات التلاتة هي النتايج المقفولة بس، وكل واحدة بتفتح قايمتها لوحدها.
           الشحنات اللي لسه معاه مش بتتحسب هنا — مكانها «المسندة ليّ». */
        const pill = (cls, label, n, key) => '<button type="button" class="tp-brk ' + cls + '" data-act="kpi" data-kpi="' + key + '">' +
            '<b>' + nf(n) + '</b><span>' + label + '</span></button>';
        const sum = riderSummary(rid);
        let html = riderPeriodBar() + '<div class="tp-hero tp-hero-rider">' +
            '<div class="tp-hero-label">' + esc(me.name) + ' · ' + esc(fmtPeriodDay(per.from)) + (per.to !== per.from ? ' → ' + esc(fmtPeriodDay(per.to)) : '') + '</div>' +
            '<div class="tp-total"><b>' + nf(perTotal) + '</b><span>عدد الأوردرات</span></div>' +
            '<div class="tp-brk-row two">' +
            pill('ok', 'سلّم', doneToday.length, 'r-day-done') +
            pill('post', 'أجّل', postToday.length, 'r-day-post') +
            pill('live', 'معاه', handPer.length, 'r-now-hand') +
            pill('bad', 'فشل', failToday.length, 'r-day-fail') +
            '</div></div>' 

        html += refreshBar();
        const myHands = (data.handovers || []).filter((h) => h.riderId === rid);
        const pendingClaim = myHands.filter((h) => h.status === 'pending')[0];
        const lastClaim = myHands.slice().sort((a, b) => new Date(b.at) - new Date(a.at))[0];
        if (pendingClaim) {
            html += '<div class="tp-pending-claim">مستني تأكيد المسؤول: سلّمت ' + money(pendingClaim.amount) + ' · ' + fmtWhen(pendingClaim.at) + '</div>';
        } else if (cash > 0) {
            html += '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="claim-handover" data-id="' + rid + '">' +
                (S.confirmClaim === rid ? 'متأكد؟ اضغط تاني · ' + money(cash) : 'سلّمت الكاش للمسؤول · ' + money(cash)) + '</button>';
        }
        if (!pendingClaim && lastClaim && lastClaim.status === 'rejected') {
            html += '<div class="tp-warn-line">المسؤول رفض استلام الكاش' + (lastClaim.rejectReason ? ': ' + esc(lastClaim.rejectReason) : '') + ' — راجع الفلوس معاه.</div>';
        }
        /* صف فلوس واحد بدل أربع خانات مكررة */
        html += '<div class="tp-moneycard">' +
            '<div class="tp-money-main"><b>' + money(cash) + '</b><span>كاش تحصيل معاك</span></div>' +
            '<div class="tp-money-sub">' +
            '<div><b>' + money(sum.collected) + '</b><span>إجمالي اللي حصّلته</span></div>' +
            '<div><b>' + money(sum.settled) + '</b><span>اتسلّم للمسؤول</span></div>' +
            '</div></div>';

        return html;
    }

    /* الشحنات المسندة للمندوب: صفحة لوحدها عشان ما يتلخبطش */
    function assignedView() {
        const rid = myRiderId();
        const active = data.orders.filter((o) => o.riderId === rid && OPEN_WITH_RIDER.includes(o.status) && !postWhen(o))
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        let html = '<h2 class="tp-h2">الشحنات المسندة ليّ</h2>';
        html += refreshBar();
        html += active.length
            ? active.map(riderOrderCard).join('')
            : '<p class="tp-empty">مفيش شحنات مسندة ليك دلوقتي.</p>';
        return html;
    }

    /* المؤجلة: نفس شغل المندوب بس مستنية تاريخ، وبيتحكم فيها من هنا — تسليم أو تأجيل تاني أو محاولة فاشلة */
    function postponedView() {
        const rid = myRiderId();
        const when = (o) => {
            const t = new Date(postWhen(o)).getTime();
            return isFinite(t) ? t : 0;
        };
        const list = data.orders.filter((o) => o.riderId === rid && OPEN_WITH_RIDER.includes(o.status) && !!postWhen(o))
            .sort((a, b) => when(a) - when(b));
        let html = '<h2 class="tp-h2">الشحنات المؤجلة</h2>';
        html += refreshBar();
        html += list.length
            ? list.map(riderOrderCard).join('')
            : '<p class="tp-empty">مفيش شحنات مؤجلة دلوقتي.</p>';
        return html;
    }

    /* التسليمات: الشحنات اللي سلّمها، صفحة لوحدها */
    function deliveriesView() {
        const rid = myRiderId();
        const closed = data.orders.filter((o) => o.riderId === rid && o.status === 'delivered')
            .sort((a, b) => closedAt(b) - closedAt(a));
        let html = '<h2 class="tp-h2">الشحنات اللي اتسلّمت</h2>';
        html += refreshBar();
        if (!closed.length) {
            html += '<p class="tp-empty">لسه مفيش شحنات اتسلّمت.</p>';
            return html;
        }
        html += '<div class="tp-done-list">' + closed.map((o) => {
            const paid = !!o.cashSettledAt;
            const label = { delivered: 'اتسلّم', failed: 'فشل التسليم' }[o.status] || o.status;
            const state = o.status === 'delivered'
                ? '<div class="tp-done-state ' + (paid ? 'ok' : 'wait') + '">' + (paid ? 'الكاش اتسلّم للمسؤول' : 'الكاش لسه معاك') + '</div>'
                : '<div class="tp-done-state bad">' + label + (o.reason ? ' · ' + esc(o.reason) : '') + '</div>';
            return '<button type="button" class="tp-done-row" data-act="open" data-id="' + o.id + '">' +
                '<div class="tp-done-top"><span class="tp-code">' + esc(o.code) + '</span><span class="tp-done-when">' + fmtWhen(new Date(closedAt(o)).toISOString()) + '</span></div>' +
                '<div class="tp-done-mid"><span>' + esc(o.customer) + ' · ' + esc(o.area) + '</span><span>' + money(o.cod) + '</span></div>' +
                state +
                '</button>';
        }).join('') + '</div>';
        return html;
    }

    function settingsView() {
        const isRider = S.role === 'rider';
        let html = '<h2 class="tp-h2">الإعدادات</h2>';
        html += '<div class="tp-verline">نسخة التطبيق على الموبايل: <b>' +
            (SHELL_VER ? esc(SHELL_VER) : (IN_APP_SHELL ? 'قديمة — نزّل النسخة الجديدة' : 'بتشتغل من المتصفح')) +
            '</b><span>نسخة الواجهة: <b>' + APP_BUILD + '</b></span></div>';
        /* شاشة إعدادات المندوب: كلمة السر بس. مفيش وضع تشغيل ولا أي إعداد تاني */
        if (!isRider) {
        html += '<section class="tp-sec"><h3>وضع التشغيل</h3>';
        html += persist
            ? '<p class="tp-ok-line">البيانات بتتحفظ على الجهاز ده.</p>'
            : '<p class="tp-warn-line">المتصفح ده مش بيسمح بالحفظ، فالبيانات بتفضل في الصفحة بس. لو فتحته من لينك مستقل بيحفظ عادي.</p>';
        const roleAr2 = { admin: 'مسؤول (أدمن)', merchant: 'تاجر', rider: 'مندوب' };
        html += '<p class="tp-hint">الحساب الحالي: ' + esc(roleAr2[S.role] || S.role) + '</p>';
        html += '<p class="tp-hint">نسخة الواجهة: ' + APP_BUILD + '</p>';
        html += '<p class="tp-hint">نسخة التطبيق على الموبايل: ' + (SHELL_VER ? esc(SHELL_VER) : (IN_APP_SHELL ? 'قديمة — نزّل النسخة الجديدة من تحت' : 'بتشتغل من المتصفح')) + '</p>';
        /* مبدّل الأدوار ده بتاع النسخة التجريبية على الجهاز بس.
           أونلاين الدور جاي من السيرفر، ومينفعش حد يغيّره من الشاشة. */
        if (!remote) {
            html += '<div class="tp-row-btns"><button type="button" class="tp-btn" data-act="role" data-role="admin">أدمن</button><button type="button" class="tp-btn" data-act="role" data-role="merchant">تاجر</button><button type="button" class="tp-btn" data-act="role" data-role="rider">مندوب</button></div>';
            if (S.role === 'rider') {
                html += '<label class="tp-inline-label">المندوب<select data-act="pick-rider">' + data.riders.map((r) =>
                    '<option value="' + r.id + '"' + (r.id === myRiderId() ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label>';
            }
        }
        html += '</section>';
        }
        /* زر تحديث يدوي لكل الأدوار — أي موبايل عنده نسخة قديمة يلحق نفسه */
        html += '<section class="tp-sec"><h3>تحديث التطبيق</h3>' +
            '<p class="tp-hint">التطبيق بيحدّث نفسه أول ما تفتحه. لو حسّيت إن الشاشة قديمة، اضغط هنا ينزّل أحدث نسخة.</p>' +
            '<button type="button" class="tp-btn tp-btn-block" data-act="force-update">حدّث التطبيق الآن</button>' +
            '<p class="tp-hint">لو زرار الاتصال أو الكاميرا مش بيشتغل، نزّل نسخة التطبيق الجديدة وسطّبها فوق القديمة — بياناتك واسم الدخول بيفضلوا زي ما هما.</p>' +
            '<a class="tp-btn tp-btn-block tp-appdl" href="' + APP_APK_URL + '">نزّل نسخة التطبيق الجديدة</a></section>';
        /* قسم السيرفر للمسؤول بس — التاجر والمندوب مالهمش فيه */
        if (S.role === 'admin') {
            html += '<section class="tp-sec"><h3>تصنيفات الأوردر</h3>';
            html += '<p class="tp-hint">القايمة دي اللي بتظهر في «تصنيف الأوردر» وقت إنشاء شحنة، وبتظهر للمندوب على الشحنة. زوّد اللي تحتاجه وامسح اللي مش مستخدم.</p>';
            html += '<div class="tp-row-btns"><input id="cat-new" placeholder="تصنيف جديد، مثل: إلكترونيات" /><button type="button" class="tp-btn tp-btn-primary" data-act="add-category">إضافة</button></div>';
            html += '<ul class="tp-mini">' + catList().map((c) =>
                '<li><div><span>' + esc(c) + '</span><button type="button" class="tp-btn tp-btn-sm" data-act="del-category" data-name="' + esc(c) + '">مسح</button></div></li>').join('') + '</ul></section>';
            html += '<section class="tp-sec"><h3>السيرفر (Supabase)</h3>';
            html += '<p class="tp-hint">لما نوصّل المشروع بالسيرفر، الأوردرات والصلاحيات بتشتغل أونلاين لكل الأجهزة، والتاجر يشوف أوردراته بس.</p>';
            html += '<p class="tp-hint">' + (fileConfig && fileConfig.supabaseUrl ? 'مربوط: ' + esc(fileConfig.supabaseUrl) : 'مش مربوط بسيرفر دلوقتي — شغال ببيانات تجريبية على الجهاز.') + '</p>';
            html += '</section>';
        }
        if (remote) {
            html += '<section class="tp-sec"><h3>كلمة السر</h3>';
            if (A.pwOk) html += '<p class="tp-ok-line">' + esc(A.pwOk) + '</p>';
            if (S.myPw) {
                html += '<div class="tp-field"><label for="my-pw-cur">كلمة السر الحالية</label><div class="tp-pass"><input id="my-pw-cur" type="password" dir="ltr" autocomplete="current-password" placeholder="اكتبها للتأكيد" />' +
                    '<button type="button" class="tp-eye" data-act="peek" data-target="my-pw-cur" aria-label="إظهار">👁</button></div></div>' +
                    '<div class="tp-field"><label for="my-pw">كلمة السر الجديدة</label><div class="tp-pass"><input id="my-pw" type="password" dir="ltr" autocomplete="new-password" placeholder="٨ حروف على الأقل" />' +
                    '<button type="button" class="tp-eye" data-act="peek" data-target="my-pw" aria-label="إظهار">👁</button></div></div>' +
                    (A.pwError ? '<div class="tp-warn-line">' + esc(A.pwError) + '</div>' : '') +
                    '<button type="button" class="tp-btn tp-btn-primary tp-btn-block" data-act="my-pw-save">حفظ كلمة السر</button>' +
                    '<button type="button" class="tp-btn tp-btn-block" data-act="my-pw-cancel">إلغاء</button>';
            } else {
                html += '<button type="button" class="tp-btn tp-btn-block" data-act="my-pw-form">تغيير كلمة السر</button>';
            }
            html += '<p class="tp-hint">لازم تكتب كلمة السر الحالية. أول ما تتغير، القديمة بتبقى مش شغالة، وأي جهاز تاني داخل بالحساب ده يطلب الدخول من جديد.</p></section>';
            html += '<section class="tp-sec"><h3>الحساب</h3><p class="tp-hint">انت داخل بحساب: ' + esc(accountLabel()) + '</p>' +
                '<button type="button" class="tp-btn tp-btn-block" data-act="logout">خروج</button></section>';
        } else if (!isRider) {
            html += '<section class="tp-sec"><h3>بيانات التجربة</h3><button type="button" class="tp-btn tp-btn-block" data-act="reset">رجّع بيانات التجربة من الأول</button></section>';
        }
        return html;
    }

    /* ---------- shell ---------- */
    function tabList() {
        if (S.role === 'rider') return [];
        if (S.role === 'merchant') return [['new', 'أوردر جديد'], ['orders', 'شحناتي'], ['merchant', 'حسابي']];
        return [['new', 'أوردر جديد'], ['dash', 'الرئيسية'], ['orders', 'أوردرات'], ['riders', 'مناديب'], ['merchants', 'تجار'], ['users', 'مستخدمين'], ['track', 'تتبع']];
    }

    /* ---------- تنقّل: زرار رجوع ثابت + عنوان الشاشة ---------- */
    function pushHist() {
        S.hist = S.hist || [];
        S.hist.push({ view: S.view, sel: S.sel, selMerchant: S.selMerchant, filter: S.filter, list: S.list, listTitle: S.listTitle });
        if (S.hist.length > 40) S.hist.shift();
        if (typeof history !== 'undefined' && history.pushState) {
            try { history.pushState({ tp: S.hist.length }, ''); } catch (e) { }
        }
    }
    function navBack() {
        if (typeof history !== 'undefined' && history.state && history.state.tp) { history.back(); return true; }
        if (S.hist && S.hist.length) { goBack(); return true; }
        return false;
    }
    function goBack() {
        if (!S.hist || !S.hist.length) return;
        const p = S.hist.pop();
        S.view = p.view; S.sel = p.sel; S.selMerchant = p.selMerchant; S.filter = p.filter;
        S.list = p.list; S.listTitle = p.listTitle;
        render();
        if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    }
    function viewTitle() {
        if (S.view === 'dash') return 'توصيل';
        if (S.view === 'orders') return S.role === 'merchant' ? 'شحناتي' : 'الأوردرات';
        if (S.view === 'new') return 'أوردر جديد';
        if (S.view === 'order') { const o = data && data.orders ? data.orders.find((x) => x.id === S.sel) : null; return o ? 'أوردر ' + o.code : 'أوردر'; }
        if (S.view === 'riders') return 'المناديب';
        if (S.view === 'rider-detail') { const r = data && data.riders ? riderOf(S.riderDetailId) : null; return r ? r.name : 'المندوب'; }
        if (S.view === 'merchants') return 'التجار';
        if (S.view === 'merchant') { const m = data && data.merchants ? (data.merchants.find((x) => x.id === S.selMerchant) || data.merchants.find((x) => x.id === S.merchantId)) : null; return m ? m.name : 'التاجر'; }
        if (S.view === 'zones') return 'أسعار المناطق';
        if (S.view === 'users') return 'المستخدمين';
        if (S.view === 'track') return 'تتبع العميل';
        if (S.view === 'settings') return 'الإعدادات';
        if (S.view === 'rider') return 'شغلي';
        if (S.view === 'assigned') return 'المسندة ليّ';
        if (S.view === 'postponed') return 'الشحنات المؤجلة';
        if (S.view === 'deliveries') return 'اتسلّمت';
        if (S.view === 'list') return S.listTitle || 'الأوردرات';
        return 'توصيل';
    }

    /* كل رقم في لوحة الأرقام بيفتح قايمة الأوردرات بتاعته */
    const KPIS = {
        'm-all': { title: 'كل أوردرات التاجر', scope: 'merchant', pick: (st) => st.all },
        'm-wh': { title: 'في المخزن', scope: 'merchant', pick: (st) => st.wh },
        'm-route': { title: 'في الطريق', scope: 'merchant', pick: (st) => st.route },
        'm-done': { title: 'تم التسليم للعميل', scope: 'merchant', pick: (st) => st.done },
        'm-bad': { title: 'فشل أو رجع للتاجر', scope: 'merchant', pick: (st) => st.failed },
        'm-moving': { title: 'شغال دلوقتي', scope: 'merchant', pick: (st) => st.moving },
        'm-cod': { title: 'تحصيل من العملاء', scope: 'merchant', pick: (st) => st.done },
        'm-fee': { title: 'مصاريف التوصيل', scope: 'merchant', pick: (st) => st.done },
        'd-today': { title: 'أوردرات النهاردة', scope: 'all', pick: () => visibleOrders().filter((o) => isTodayCairo(o.createdAt)) },
        'd-delivered': { title: 'اتسلّم النهاردة', scope: 'all', pick: () => visibleOrders().filter((o) => o.status === 'delivered' && isTodayCairo(o.deliveredAt)) },
        'd-failed': { title: 'فشل أو مرتجع', scope: 'all', pick: () => visibleOrders().filter((o) => ['failed', 'returned'].includes(o.status)) },
        'd-cod': { title: 'تحصيل عملاء النهاردة', scope: 'all', pick: () => visibleOrders().filter((o) => o.status === 'delivered' && isTodayCairo(o.deliveredAt)) },
        'd-revenue': { title: 'إيراد توصيل النهاردة', scope: 'all', pick: () => visibleOrders().filter((o) => o.status === 'delivered' && isTodayCairo(o.deliveredAt)) },
        'r-inhand': { title: 'شحنات معاك', scope: 'rider', filter: (o) => OPEN_WITH_RIDER.includes(o.status) },
        'r-rd-done': { title: 'شحنات سلّمها', scope: 'rider', filter: (o) => o.status === 'delivered' },
        'r-rd-post': { title: 'شحنات أجّلها', scope: 'rider', filter: (o) => o.status !== 'returned' && !!postWhen(o) && OPEN_WITH_RIDER.includes(o.status) },
        'r-rd-hand': { title: 'شحنات معاه', scope: 'rider', filter: (o) => o.status !== 'returned' && o.status !== 'delivered' && o.status !== 'failed' && !(!!postWhen(o) && OPEN_WITH_RIDER.includes(o.status)) },
        'r-rd-fail': { title: 'شحنات فشلت', scope: 'rider', filter: (o) => o.status === 'failed' },
        'r-post': { title: 'شحنات مؤجّلة', scope: 'rider', filter: (o) => !!postWhen(o) && OPEN_WITH_RIDER.includes(o.status) },
        'r-done-all': { title: 'شحنات مستلمة', scope: 'rider', filter: (o) => o.status === 'delivered' },
        'r-fail': { title: 'شحنات فاشلة', scope: 'rider', filter: (o) => o.status === 'failed' },
        'r-done': { title: 'سلّمتها النهاردة', scope: 'rider', filter: (o) => o.status === 'delivered' && isTodayCairo(o.deliveredAt) },
        'r-cash': { title: 'كاش التحصيل معاك', scope: 'rider', filter: (o) => o.status === 'delivered' && !o.cashSettledAt },
        'r-day-done': { title: 'سلّمها النهاردة', scope: 'rider', filter: (o) => o.status === 'delivered' && inRiderPeriod(o.deliveredAt || closedAt(o)) },
        'r-day-post': { title: 'أجّلها النهاردة', scope: 'rider', filter: (o) => !!postWhen(o) && inRiderPeriod(o.postponedAt || closedAt(o)) },
        'r-day-fail': { title: 'فشلت النهاردة', scope: 'rider', filter: (o) => o.status === 'failed' && inRiderPeriod(closedAt(o)) },
        'r-now-hand': { title: 'معاه النهاردة', scope: 'rider', filter: (o) => OPEN_WITH_RIDER.includes(o.status) && !postWhen(o) && inRiderPeriod(closedAt(o)) },
    };

    /* خانة من خانات المندوب في شاشة المسؤول: بتفتح قايمة الشحنات بتاعة المندوب ده */
    function openRiderKpi(riderId, key) {
        const def = KPIS[key];
        if (!def) return;
        S.list = { key: key, riderId: riderId, merchantId: S.selMerchant || S.merchantId };
        S.listTitle = def.title;
        pushHist();
        S.view = 'list';
        render();
        if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    }

    function openKpi(key) {
        const def = KPIS[key];
        if (!def) return;
        S.list = { key: key, merchantId: S.selMerchant || S.merchantId, riderId: myRiderId() };
        S.listTitle = def.title;
        pushHist();
        S.view = 'list';
        render();
        if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    }

    function listView() {
        const L = S.list || {};
        const def = KPIS[L.key] || { title: 'الأوردرات', scope: 'all', pick: () => visibleOrders() };
        let rows = [];
        if (def.scope === 'merchant') rows = def.pick(statement(L.merchantId || S.selMerchant || S.merchantId));
        else if (def.scope === 'rider') rows = data.orders.filter((o) => o.riderId === (L.riderId || myRiderId())).filter(def.filter || (() => true));
        else rows = def.pick();
        rows = rows.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        let html = '<p class="tp-count">' + nf(rows.length) + ' أوردر · اضغط على أي أوردر تشوف تفاصيله ومين المندوب</p>';
        const card = def.scope === 'rider' ? riderOrderCard : orderCard;
        html += rows.length ? rows.map(card).join('') : '<p class="tp-empty">مفيش أوردرات في الخانة دي.</p>';
        return html;
    }

    /* تأكيد تحويل الشحنة من مندوب لمندوب */
    function assignConfirmBar() {
        const pa = S.pendingAssign;
        const o = data.orders.find((x) => x.id === pa.orderId);
        if (!o) { S.pendingAssign = null; return ''; }
        const from = o.riderId ? ((riderOf(o.riderId) || {}).name || 'مندوب') : 'من غير مندوب';
        const to = pa.riderId ? ((riderOf(pa.riderId) || {}).name || 'مندوب') : 'من غير مندوب';
        return '<div class="tp-assign-confirm">' +
            '<p>هتحوّل الشحنة <b>' + esc(o.code) + '</b> من <b>' + esc(from) + '</b> لـ <b>' + esc(to) + '</b>.</p>' +
            '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="assign-confirm">تأكيد التحويل</button>' +
            '<button type="button" class="tp-btn" data-act="assign-cancel">إلغاء</button></div></div>';
    }

    const FAIL_REASONS = ['العميل مش موجود', 'العميل رفض الاستلام', 'العنوان غلط'];

    /* محاولة فاشلة: السبب الأول، وبعدين تأكيد قبل ما تتسجل — مش بضغطة واحدة */
    function failBlock(o) {
        if (S.pendingFail && S.pendingFail.id === o.id) {
            return '<div class="tp-assign-confirm">' +
                '<p>هتسجل الشحنة <b>' + esc(o.code) + '</b> محاولة فاشلة، والسبب: <b>' + esc(S.pendingFail.reason) + '</b>.</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="fail-confirm" data-id="' + o.id + '">أيوه، سجّلها فاشلة</button>' +
                '<button type="button" class="tp-btn" data-act="fail-cancel">إلغاء</button></div></div>';
        }
        if (S.failFor === o.id) {
            /* قايمة منسدلة بسبب الفشل — يختار منها بدل خانات منفصلة */
            const cur = (S.pendingFail && S.pendingFail.id === o.id) ? S.pendingFail.reason : (S.failOther === o.id ? '__other' : '');
            return '<div class="tp-failpick">' +
                '<label class="tp-inline-label">سبب الفشل' +
                '<select data-act="fail-reason" data-id="' + o.id + '">' +
                '<option value=""' + (cur ? '' : ' selected') + '>اختار السبب</option>' +
                FAIL_REASONS.map(function (r) {
                    return '<option value="' + esc(r) + '"' + (cur === r ? ' selected' : '') + '>' + r + '</option>';
                }).join('') +
                '<option value="__other"' + (cur === '__other' ? ' selected' : '') + '>سبب آخر</option>' +
                '</select></label>' +
                '<button type="button" class="tp-chip tp-reason-cancel" data-act="fail-cancel">إلغاء</button>' +
                (cur === '__other'
                    ? '<div class="tp-failother"><input id="tp-fail-other" data-act="fail-other" data-id="' + o.id + '" placeholder="اكتب السبب بكلامك" />' +
                      '<button type="button" class="tp-btn tp-btn-sm" data-act="fail-other-save" data-id="' + o.id + '">متابعة</button></div>'
                    : '') +
                '</div>';
        }
        return '';
    }

    /* صورة التسليم عند الباب: شرط قبل تسجيل الشحنة مسلّمة من المندوب */
    /* الوصول للعميل: خطوة قبل التصوير والتسليم — بتتسجل بوقتها وبتظهر في سجل الشحنة */
    function arriveBlock(o) {
        let html = '<section class="tp-sec"><h3>الوصول للعميل</h3>';
        if (S.confirmArrive === o.id) {
            html += '<div class="tp-assign-confirm"><p>هتسجل إنك وصلت العميل في الشحنة <b>' + esc(o.code) + '</b>؟</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="arrive-confirm" data-id="' + o.id + '">أيوه، وصلت</button>' +
                '<button type="button" class="tp-btn" data-act="arrive-cancel" data-id="' + o.id + '">إلغاء</button></div></div>';
        } else {
            html += '<button type="button" class="tp-btn tp-btn-block" data-act="arrive" data-id="' + o.id + '">تم الوصول للعميل</button>';
        }
        html += '</section>';
        return html;
    }

    function proofBlock(o) {
        const path = S.proofPath[o.id] || '';
        const busy = S.proofBusy === o.id;
        let html = '<section class="tp-sec"><h3>صورة التسليم عند الباب</h3>';
        if (path) {
            html += '<p class="tp-hint">الصورة اترفعت وهتتحفظ مع الشحنة، وتظهر للمسؤول والتاجر في تفاصيل الشحنة.</p>' +
                '<button type="button" class="tp-btn tp-btn-sm tp-btn-block" data-act="proof-cam" data-id="' + o.id + '">غيّر الصورة</button>';
        } else {
            html += '<button type="button" class="tp-btn tp-btn-block" data-act="proof-cam" data-id="' + o.id + '">' + (busy ? 'بنرفع الصورة…' : 'صوّر عند الباب') + '</button>';
        }
        if (S.camFor === o.id) {
            html += '<div class="tp-cam">' +
                '<video id="cam-video" autoplay playsinline muted></video>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="proof-shot" data-id="' + o.id + '">التقط الصورة</button>' +
                '<button type="button" class="tp-btn" data-act="proof-gallery" data-id="' + o.id + '">من المعرض</button>' +
                '<button type="button" class="tp-btn" data-act="proof-close">إلغاء</button></div></div>';
        }
        html += '<input type="file" accept="image/*" capture="environment" id="proof-file-' + o.id + '" data-act="proof-file" data-id="' + o.id + '" style="display:none" />';
        if (S.confirmDeliver === o.id) {
            html += '<div class="tp-assign-confirm"><p>هتسجل الشحنة <b>' + esc(o.code) + '</b> «اتسلّمت والفلوس اتحصّلت»؟ مش هينفع ترجعها بعد كده.</p>' +
                '<div class="tp-row-btns"><button type="button" class="tp-btn tp-btn-primary" data-act="deliver-confirm" data-id="' + o.id + '">أيوه، سجّل التسليم</button>' +
                '<button type="button" class="tp-btn" data-act="deliver-cancel">إلغاء</button></div></div>';
        }
        html += '</section>';
        return html;
    }

    function loadProofUrl(path) {
        if (!path || S.proofUrls[path] !== undefined || !remote || !remote.proofUrl) return;
        S.proofUrls[path] = 'loading';
        remote.proofUrl(path)
            .then(function (u) { S.proofUrls[path] = u || 'x'; if (u) render(); })
            .catch(function () { S.proofUrls[path] = 'x'; });
    }

    function compressImage(file, maxSide, quality) {
        return new Promise(function (resolve, reject) {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = function () {
                const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                c.getContext('2d').drawImage(img, 0, 0, w, h);
                URL.revokeObjectURL(url);
                c.toBlob(function (b) { b ? resolve(b) : reject(new Error('مقدرتش أجهز الصورة')); }, 'image/jpeg', quality);
            };
            img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('الملف ده مش صورة')); };
            img.src = url;
        });
    }

    let camStream = null;
    function stopCam() {
        if (camStream) { try { camStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } camStream = null; }
    }
    function uploadProofBlob(id, blob) {
        if (!remote) { toast('الصورة على النسخة الأونلاين بس'); return; }
        S.proofBusy = id;
        render();
        remote.uploadProof(id, blob)
            .then(function (path) {
                S.proofPath[id] = path; S.proofBusy = ''; S.camFor = ''; stopCam();
                render(); toast('الصورة اترفعت ✓ دلوقتي تقدر تسجل التسليم');
            })
            .catch(function (e) { S.proofBusy = ''; render(); toast((e && e.message) || 'مقدرتش أرفع الصورة'); });
    }
    function openCam() {
        const v = document.getElementById('cam-video');
        if (!v) return;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            S.camFor = ''; render();
            toast('الكاميرا مش متاحة هنا — اختار صورة من المعرض');
            const inp = root.querySelector('[data-act="proof-file"]');
            if (inp) inp.click();
            return;
        }
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
            .then(function (stream) {
                camStream = stream;
                const box = document.getElementById('cam-video');
                if (box) { box.srcObject = stream; box.play(); }
            })
            .catch(function () {
                toast('مش قادر أفتح الكاميرا — اختار صورة من المعرض');
            });
    }

    function handleProof(input) {
        const id = input.getAttribute('data-id');
        const f = input.files && input.files[0];
        if (!id || !f) return;
        if (!remote) { toast('الصورة على النسخة الأونلاين بس'); return; }
        compressImage(f, 1280, 0.72)
            .then(function (blob) { uploadProofBlob(id, blob); })
            .catch(function (e) { toast((e && e.message) || 'مقدرتش أجهز الصورة'); });
    }

    function appShell() {
        /* حماية مركزية للمندوب: شغله هو وإعداداته بس.
           أي شاشة إدارية أو تجارية بتترجع لشغله، حتى لو حد وصّلها من مكان مش ظاهر. */
        /* المندوب بيدخل قوايم أرقامه هو بس (r-*)، وأي شاشة تانية بترجع لشغله */
        const riderOwnList = S.view === 'list' && S.list && String(S.list.key || '').indexOf('r-') === 0;
        if (S.role === 'rider' && !riderOwnList && ['dash', 'orders', 'new', 'riders', 'rider-detail', 'merchants', 'merchant', 'zones', 'users', 'list', 'track'].indexOf(S.view) >= 0) {
            S.view = 'rider';
            S.sel = null; S.selMerchant = null; S.riderDetailId = null;
        }
        const tabs = tabList();
        const active = S.view === 'order' ? (S.role === 'rider' ? 'rider' : 'orders') : S.view === 'merchant' ? (S.role === 'admin' ? 'merchants' : 'merchant') : S.view === 'rider-detail' ? 'riders' : S.view;
        let body = '';
        if (S.view === 'rider') body = riderView();
        else if (S.view === 'assigned') body = assignedView();
        else if (S.view === 'postponed') body = postponedView();
        else if (S.view === 'deliveries') body = deliveriesView();
        else if (S.view === 'dash') body = dashView();
        else if (S.view === 'orders') body = ordersView();
        else if (S.view === 'new') body = newOrderView();
        else if (S.view === 'order') body = orderView();
        else if (S.view === 'riders') body = ridersView();
        else if (S.view === 'rider-detail') body = riderDetailView();
        else if (S.view === 'merchants') body = merchantsView();
        else if (S.view === 'merchant') body = merchantView();
        else if (S.view === 'zones') body = zonesView();
        else if (S.view === 'users') body = usersView();
        else if (S.view === 'list') body = listView();
        else if (S.view === 'track') body = trackPickerView();
        else if (S.view === 'settings') body = settingsView();
        else body = dashView();

        if (remote && !A.authed) {
            if (A.restoring) return '<div class="tp-app tp-boot"><div class="tp-boot-dot"></div><span>جاري الفتح…</span></div>';
            return '<div class="tp-app">' + loginView() + '</div>';
        }
        const canBack = !!(S.hist && S.hist.length);
        let html = '<div class="tp-app' + (S.role === 'rider' ? ' tp-rider-mode' : '') + '">';
        html += '<header class="tp-appbar">' +
            (canBack ? '<button type="button" class="tp-backbtn" data-act="back" aria-label="رجوع">→</button>' : '<div class="tp-appdot"></div>') +
            '<div class="tp-titles"><div class="tp-title">' + esc(viewTitle()) + '</div>' +
            (canBack ? '' : '<div class="tp-sub">' + (S.role === 'admin' ? 'مسؤول' : S.role === 'merchant' ? 'تاجر' : 'مندوب') + '</div>') +
            '</div>' +
            '<button type="button" class="tp-gear" data-act="go" data-view="settings" aria-label="الإعدادات">⚙</button></header>';
        if (tabs.length) {
            html += '<nav class="tp-tabs">' + tabs.map((t) =>
                '<button type="button" class="' + (active === t[0] ? 'is-on' : '') + '" data-act="go" data-view="' + t[0] + '">' + t[1] + '</button>').join('') + '</nav>';
        }
        if (S.role !== 'rider') html += refreshBar();
        if (S.pendingAssign) html += assignConfirmBar();
        html += '<main class="tp-main">' + body + '</main>';
        if (S.toast) html += '<div class="tp-toast">' + esc(S.toast) + '</div>';
        html += '</div>';
        return html;
    }

    function render() {
        /* القفل بيتشال في كل رسمة، والتأكيدات اللي بتفتح بتحطه تاني — وإلا الصفحة بتقفل النزول */
        document.body.classList.remove('tp-modal-open');
        if (data && data.zones) zoneStore = data.zones;
        const hash = typeof location !== 'undefined' ? location.hash || '' : '';
        if (hash.indexOf('#track=') === 0) {
            root.innerHTML = trackView(hash.slice('#track='.length));
            return;
        }
        if (S.trackToken) {
            root.innerHTML = trackView(S.trackToken);
            return;
        }
        root.innerHTML = appShell();
        liftConfirms();
    }

    /* التأكيدات بتظهر مودال في نص الشاشة — مش في آخر الفورم بعيد عن عين المستخدم */
    function liftConfirms() {
        const items = root.querySelectorAll('.tp-assign-confirm');
        if (!items || !items.length) return;
        for (let i = 0; i < items.length; i++) {
            const el = items[i];
            if (el.parentNode && el.parentNode.classList && el.parentNode.classList.contains('tp-modal-card')) continue;
            const over = document.createElement('div');
            over.className = 'tp-modal';
            over.setAttribute('role', 'dialog');
            over.setAttribute('aria-modal', 'true');
            const card = document.createElement('div');
            card.className = 'tp-modal-card';
            if (el.parentNode) el.parentNode.insertBefore(over, el);
            card.appendChild(el);
            over.appendChild(card);
            document.body.classList.add('tp-modal-open');
        }
        /* لو مفيش تأكيد مفتوح، القفل بيتشال — وإلا الصفحة بتقفل النزول بعد أول تأكيد */
        if (!document.querySelector('.tp-modal')) document.body.classList.remove('tp-modal-open');
    }

    /* ---------- events ---------- */
    /* رجوع من صفحة التتبع: جوّا التطبيق بيرجع للشاشة اللي قبلها، وبرّا بيرجع للصفحة اللي جت منه. */
    function trackBack() {
        const hadHash = typeof location !== 'undefined' && location.hash.indexOf('#track=') === 0;
        S.trackToken = null; S.trackData = null; S.trackError = ''; S.trackLoading = false;
        if (hadHash && typeof history !== 'undefined' && history.length > 1) { history.back(); return true; }
        if (A.authed) { render(); return true; }
        if (typeof history !== 'undefined' && history.length > 1) { history.back(); return true; }
        return false;
    }

    function homeView() {
        return S.role === 'admin' ? 'dash' : S.role === 'rider' ? 'rider' : 'new';
    }

    function onClick(event) {
        const el = event.target.closest('[data-act]');
        if (!el) return;
        const act = el.getAttribute('data-act');
        const id = el.getAttribute('data-id');
        if (act === 'rp-quick') {
            const k = el.getAttribute('data-k') || 'today';
            const t = todayStr();
            S.riderQuick = k;
            if (k === 'today') { S.riderFrom = t; S.riderTo = t; }
            else if (k === 'yesterday') { const d = addDaysStr(t, -1); S.riderFrom = d; S.riderTo = d; }
            else if (k === 'week') { S.riderFrom = addDaysStr(t, -6); S.riderTo = t; }
            else if (k === 'month') { S.riderFrom = t.slice(0, 8) + '01'; S.riderTo = t; }
            render();
            return;
        }
        if (act === 'call-open') {
            const num = el.getAttribute('data-call') || '';
            /* الضغط على «اتصل بالعميل» بيفتح لوحة فيها اتصال ونسخ بس، والضغط تاني بيقفلها */
            if (S.callShow && S.callNum === num) { S.callShow = false; S.callNum = ''; render(); return; }
            S.callNum = num;
            S.callShow = true;
            render();
            return;
        }
        if (act === 'call-copy') {
            const num = el.getAttribute('data-call') || S.callNum || '';
            copyText(num);
            toast('الرقم اتنسخ: ' + num);
            return;
        }
        if (act === 'call-close') { S.callShow = false; render(); return; }
        else if (act === 'back') { if (!navBack()) goBack(); }
        else if (act === 'track-back') { if (!trackBack()) toast('مفيش صفحة قبل كده'); }
        else if (act === 'track-paste') {
            const box = document.getElementById('tk-code');
            if (box && typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
                navigator.clipboard.readText().then(function (t) { if (t) { box.value = t; } }).catch(function () { toast('الصق اللينك بإيدك'); });
            } else { toast('الصق اللينك بإيدك'); }
        }
        else if (act === 'track-try') {
            const box = document.getElementById('tk-code');
            let v = box ? String(box.value || '').trim() : '';
            if (!v) { toast('اكتب كود الشحنة أو الصق اللينك'); return; }
            const i = v.indexOf('#track=');
            if (i >= 0) v = v.slice(i + 7);
            if (data && data.orders) {
                const o = data.orders.find((x) => String(x.code).toLowerCase() === v.toLowerCase());
                if (o) { S.trackToken = null; S.trackData = null; S.trackError = ''; location.hash = '#track=' + enc(trackingPayload(o)); return; }
            }
            S.trackToken = null; S.trackData = null; S.trackError = ''; S.trackLoading = false;
            if (typeof location !== 'undefined' && location.hash === '#track=' + v) render();
            else location.hash = '#track=' + v;
        }
        else if (act === 'kpi') { openKpi(el.getAttribute('data-kpi')); }
        else if (act === 'go') { pushHist(); S.view = el.getAttribute('data-view'); S.sel = null; if (S.view !== 'merchant') S.selMerchant = null; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'open') { pushHist(); S.sel = id; S.view = 'order'; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'filter') { S.filter = el.getAttribute('data-filter'); render(); }
        else if (act === 'status') {
            const o = data.orders.find((x) => x.id === id);
            if (!o) return;
            const next = el.getAttribute('data-status');
            if (remote) {
                remote.updateOrder(o.id, { status: next })
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('الحالة اتحدثت: ' + FLOW[next].label); })
                    .catch(remoteFail);
            } else { setStatus(o, next, ''); save(); toast('الحالة اتحدثت: ' + FLOW[o.status].label); }
        } else if (act === 'handover') {
            if (S.role !== 'admin') return;
            const rider = riderOf(id);
            if (!rider) return;
            const pending = data.orders.filter((o) => o.riderId === id && o.status === 'delivered' && !o.cashSettledAt);
            const amount = pending.reduce((s, o) => s + o.cod, 0);
            if (!pending.length) return;
            if (remote) {
                remote.handover(id, amount, pending.length, '')
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('اتسجل تسليم ' + money(amount) + ' من ' + rider.name); })
                    .catch(remoteFail);
                return;
            }
            const at = new Date().toISOString();
            pending.forEach((o) => { o.cashSettledAt = at; });
            data.handovers.push({ id: uid('h'), riderId: id, amount, count: pending.length, at });
            save();
            toast('اتسجل تسليم ' + money(amount) + ' من ' + rider.name);
        } else if (act === 'refresh') {
            refreshNow();
        } else if (act === 'deliv-tab') {
            S.delivTab = el.getAttribute('data-tab');
            render();
        } else if (act === 'assign-confirm') {
            const pa = S.pendingAssign;
            if (!pa) return;
            const o = data.orders.find((x) => x.id === pa.orderId);
            if (!o) { S.pendingAssign = null; render(); return; }
            const toName = pa.riderId ? ((riderOf(pa.riderId) || {}).name || 'مندوب') : 'من غير مندوب';
            if (!remote) {
                S.pendingAssign = null;
                o.riderId = pa.riderId;
                if (pa.riderId && (o.status === 'new' || o.status === 'warehouse')) setStatus(o, 'picked', 'اتسلم من المخزن');
                save();
                render();
                toast('الشحنة اتحوّلت لـ ' + toName);
                return;
            }
            const patch = { rider_id: pa.riderId || null };
            if (pa.riderId && (o.status === 'new' || o.status === 'warehouse')) patch.status = 'picked';
            S.pendingAssign = null;
            remote.updateOrder(o.id, patch)
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast('الشحنة اتحوّلت لـ ' + toName); })
                .catch(remoteFail);
        } else if (act === 'assign-cancel') {
            S.pendingAssign = null;
            render();
        } else if (act === 'undo-out') {
            if (S.role !== 'rider') return;
            if (S.confirmUndo !== id) { S.confirmUndo = id; render(); return; }
            S.confirmUndo = '';
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.undoOut(id)
                .then(function () { return loadRemote(); })
                .then(function () { toast('الشحنة رجعت «مع المندوب»'); })
                .catch(function (e) { toast((e && e.message) || 'مقدرتش أرجّعها'); });
        } else if (act === 'postpone-form') {
            S.postponeFor = S.postponeFor === id ? '' : id;
            render();
        } else if (act === 'postpone-save') {
            const dEl = document.getElementById('post-date');
            const nEl = document.getElementById('post-note');
            const dateStr = dEl ? dEl.value : '';
            if (!dateStr) { toast('اختار مدة التأجيل'); return; }
            /* التأجيل محتاج تأكيد كمان — مش بيتنفذ بضغطة واحدة */
            S.confirmPost = { id: id, when: dateStr, note: nEl ? nEl.value : '' };
            render();
        } else if (act === 'postpone-dismiss') {
            S.confirmPost = null;
            render();
        } else if (act === 'postpone-confirm') {
            const cp = S.confirmPost;
            if (!cp || cp.id !== id) return;
            S.confirmPost = null;
            const dateStr = cp.when;
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.postponeOrder(id, dateStr, cp.note || '')
                .then(function () { S.postponeFor = ''; return loadRemote(); })
                .then(function () { afterRiderClose(); render(); toast('الشحنة اتأجلت لـ ' + fmtDay(dateStr) + ' ولسه معاك'); })
                .catch(remoteFail);
        } else if (act === 'postpone-cancel') {
            S.confirmPost = null;
            if (S.postponeFor === id) { S.postponeFor = ''; render(); return; }
            /* إلغاء التأجيل بيرجّع الشحنة عادية — محتاج تأكيد برضه */
            if (S.confirmPostCancel !== id) { S.confirmPostCancel = id; render(); return; }
            S.confirmPostCancel = '';
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.postponeOrder(id, null, '')
                .then(function () { return loadRemote(); })
                .then(function () { afterRiderClose(); render(); toast('اتشال التأجيل، الشحنة رجعت «المسندة ليّ»'); })
                .catch(remoteFail);
        } else if (act === 'claim-handover') {
            /* المندوب بيقول إنه سلّم الكاش — التأكيد عند المسؤول */
            if (S.role !== 'rider') return;
            if (S.confirmClaim !== id) { S.confirmClaim = id; render(); return; }
            S.confirmClaim = '';
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.claimHandover('')
                .then(function (res) { return loadRemote().then(function () { return res; }); })
                .then(function (res) {
                    const amt = res && res.amount !== undefined ? res.amount : null;
                    toast(amt === null ? 'الطلب اتبعت للمسؤول' : 'اتبعت للمسؤول يأكد استلام ' + money(amt));
                })
                .catch(function (e) { toast((e && e.message) || 'مقدرتش أبعت الطلب'); render(); });
        } else if (act === 'confirm-handover') {
            if (S.role !== 'admin') return;
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.confirmHandover(id)
                .then(function () { return loadRemote(); })
                .then(function () { toast('اتأكد استلام الكاش، والحساب اتقفل'); })
                .catch(function (e) { toast((e && e.message) || 'مقدرتش أأكد'); });
        } else if (act === 'reject-handover') {
            if (S.role !== 'admin') return;
            S.rejectFor = S.rejectFor === id ? '' : id;
            render();
        } else if (act === 'reject-save') {
            if (S.role !== 'admin') return;
            const rEl = document.getElementById('rej-reason');
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.rejectHandover(id, rEl ? rEl.value : '')
                .then(function () { S.rejectFor = ''; return loadRemote(); })
                .then(function () { toast('اترفض الطلب، والكاش فضل مع المندوب'); })
                .catch(function (e) { toast((e && e.message) || 'مقدرتش أرفض'); });
        } else if (act === 'rider') { pushHist(); S.riderDetailId = id; S.view = 'rider-detail'; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'merchant') { pushHist(); S.selMerchant = id; S.view = 'merchant'; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'role') {
            /* أونلاين الدور بييجي من السيرفر ومش بيتغيّر من الشاشة */
            if (remote) { toast('الدور بيتحدد من الحساب نفسه على السيرفر'); return; }
            S.role = el.getAttribute('data-role');
            S.view = S.role === 'admin' ? 'dash' : S.role === 'merchant' ? 'new' : 'rider';
            if (S.role === 'rider' && !S.riderId) S.riderId = (data.riders[0] || {}).id || '';
            render();
        } else if (act === 'toggle-login-pass') {
            const pw = document.getElementById('tp-login-password');
            if (pw) { const show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; el.textContent = show ? '🙈' : '👁'; }
        } else if (act === 'peek') {
            const tf = document.getElementById(el.getAttribute('data-target'));
            if (tf) { const show = tf.type === 'password'; tf.type = show ? 'text' : 'password'; el.textContent = show ? '🙈' : '👁'; }
        } else if (act === 'pw-form') { S.pwUser = S.pwUser === id ? '' : id; render(); }
        else if (act === 'uname-form') { S.unameUser = S.unameUser === id ? '' : id; render(); }
        else if (act === 'uname-save') {
            const box = document.getElementById('un-' + id);
            const val = box ? box.value.trim() : '';
            if (!/^[A-Za-z0-9._]{3,20}$/.test(val)) { toast('اسم المستخدم: حروف إنجليزى وأرقام ونقطة، من ٣ لـ ٢٠'); return; }
            if (!remote || !remote.setUsername) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setUsername(id, val)
                .then(function () { return loadRemote(); })
                .then(function () { S.unameUser = ''; render(); toast('اسم المستخدم اتسجل: ' + val.toLowerCase()); })
                .catch(function (e) {
                    const m = String((e && e.message) || '');
                    toast(m.indexOf('bad_username') !== -1 ? 'الاسم مش صالح' : (m.indexOf('duplicate') !== -1 || m.indexOf('unique') !== -1) ? 'الاسم ده محجوز لحساب تاني' : 'مقدرتش أحفظ: ' + m);
                });
        }
        else if (act === 'pw-save') {
            const box = document.getElementById('pw-' + id);
            const val = box ? box.value : '';
            if (!val || val.length < 8) { toast('كلمة السر ٨ حروف على الأقل'); return; }
            if (!remote || !remote.setUserPassword) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setUserPassword(id, val)
                .then(function () { S.pwUser = ''; render(); toast('كلمة السر اتغيرت — الحساب ده يطلب الدخول من جديد'); })
                .catch(function (e) { toast('مقدرتش أغيّر كلمة السر: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'my-pw-form') { S.myPw = true; A.pwOk = ''; A.pwError = ''; render(); }
        else if (act === 'my-pw-cancel') { S.myPw = false; A.pwError = ''; render(); }
        else if (act === 'my-pw-save') {
            const curBox = document.getElementById('my-pw-cur');
            const newBox = document.getElementById('my-pw');
            const cur = curBox ? curBox.value : '';
            const val = newBox ? newBox.value : '';
            A.pwOk = ''; A.pwError = '';
            if (!cur) { A.pwError = 'اكتب كلمة السر الحالية'; render(); return; }
            if (!val || val.length < 8) { A.pwError = 'كلمة السر الجديدة ٨ حروف على الأقل'; render(); return; }
            if (!remote || !remote.setMyPassword) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setMyPassword(cur, val)
                .then(function () { A.pwOk = 'تم. كلمة السر اتغيرت والقديمة مبقتش تنفع — استخدم الجديدة المرة الجاية.'; S.myPw = false; A.pwError = ''; render(); })
                .catch(function (e) {
                    const msg = e && e.message ? e.message : 'خطأ';
                    A.pwError = /invalid|credential|400/i.test(msg) ? 'كلمة السر الحالية غلط' : ('مقدرتش أغيّر كلمة السر: ' + msg);
                    render();
                });
        } else if (act === 'toggle-merchant-form') { S.newMerchant = !S.newMerchant; render(); }
        else if (act === 'save-merchant') {
            const m = { name: field('m-name'), phone: field('m-phone'), area: field('m-area'), fee: field('m-fee'), commission: field('m-comm') };
            if (!m.name) { toast('اكتب اسم التاجر'); return; }
            if (!remote || !remote.createMerchant) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.createMerchant(m)
                .then(function () { return loadRemote(); })
                .then(function () { S.newMerchant = false; render(); toast('اتضاف التاجر: ' + m.name); })
                .catch(function (e) { toast('مقدرتش أضيف التاجر: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'toggle-rider-form') { S.newRider = !S.newRider; render(); }
        else if (act === 'save-rider') {
            const r = { name: field('r-name'), phone: field('r-phone') };
            if (!r.name) { toast('اكتب اسم المندوب'); return; }
            if (!remote || !remote.createRider) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.createRider(r)
                .then(function () { return loadRemote(); })
                .then(function () { S.newRider = false; render(); toast('اتضاف المندوب: ' + r.name); })
                .catch(function (e) { toast('مقدرتش أضيف المندوب: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'save-user') {
            const u = {
                username: field('u-username'), email: field('u-email'), name: field('u-name'), phone: field('u-phone'), password: field('u-pass'),
                role: field('u-role'), merchantId: field('u-merchant'), riderId: field('u-rider'),
            };
            if (u.merchantId === 'new') u.merchantId = '';
            if (u.riderId === 'new') u.riderId = '';
            if ((u.role === 'rider' && !u.riderId) || (u.role === 'merchant' && !u.merchantId)) {
                if (!u.name) { toast('اكتب اسم ' + (u.role === 'rider' ? 'المندوب' : 'التاجر') + ' عشان السجل يتعمل'); return; }
            }
            if (!u.username) { toast('اكتب اسم المستخدم — هو اللي هيدخل بيه'); return; }
            if (!/^[A-Za-z0-9._]{3,20}$/.test(u.username)) { toast('اسم المستخدم: حروف إنجليزى وأرقام ونقطة، من ٣ لـ ٢٠'); return; }
            if (u.email && u.email.indexOf('@') < 0) { toast('الإيميل مش مظبوط — سيبه فاضي لو مش عايز إيميل'); return; }
            if (!u.password || u.password.length < 8) { toast('كلمة السر ٨ حروف على الأقل'); return; }
            if (!remote || !remote.createUser) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.createUser(u)
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast('الحساب اتعمل: @' + u.username + (u.email ? ' · ' + u.email : ' · بدون إيميل')); })
                .catch(function (e) {
                    const msg = e && e.message ? e.message : 'خطأ';
                    toast(/username_exists/i.test(msg) ? 'اسم المستخدم ده متاخد — اختار غيره'
                        : /email_exists/i.test(msg) ? 'الإيميل ده مستخدم في حساب تاني'
                        : 'مقدرتش أعمل الحساب: ' + msg);
                });
        } else if (act === 'adj-form') {
            S.adjFor = S.adjFor === id ? '' : id;
            render();
        } else if (act === 'adj-save') {
            const cashRaw = String(field('adj-cash') || '').trim();
            const reason = String(field('adj-reason') || '').trim();
            const orderId = field('adj-order') || '';
            const feeRaw = String(field('adj-fee') || '').trim();
            if (reason.length < 3) { toast('اكتب سبب التعديل — ده اللي بيتسجل في السجل'); return; }
            const cashVal = cashRaw === '' ? null : Number(cashRaw);
            if (cashVal !== null && (isNaN(cashVal) || cashVal < 0)) { toast('اكتب رقم صحيح للكاش'); return; }
            const feeVal = feeRaw === '' ? null : Number(feeRaw);
            if (feeVal !== null && (isNaN(feeVal) || feeVal < 0)) { toast('اكتب رقم صحيح لأجر الشحنة'); return; }
            if (feeVal !== null && !orderId) { toast('اختار الشحنة الأول'); return; }
            if (!remote || !remote.adjustMoney) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.adjustMoney(id, { cash: cashVal, orderId: orderId || null, orderFee: feeVal, reason: reason })
                .then(function () { return loadRemote(); })
                .then(function () { S.adjFor = ''; render(); toast('التعديل اتسجل في سجل المندوب'); })
                .catch(function (e) { toast('مقدرتش أسجل التعديل: ' + ((e && e.message) || 'خطأ')); });
        } else if (act === 'acct-form') {
            const kind = el.getAttribute('data-kind');
            const key = kind + '-' + id;
            S.acctFor = S.acctFor === key ? '' : key;
            render();
        } else if (act === 'acct-save') {
            const kind = el.getAttribute('data-kind');
            const key = kind + '-' + id;
            const uname = (document.getElementById('ac-' + key) || {}).value || '';
            const pw = (document.getElementById('acp-' + key) || {}).value || '';
            const rec = (kind === 'rider' ? data.riders : data.merchants).find((x) => x.id === id) || {};
            if (!/^[A-Za-z0-9._]{3,20}$/.test(uname)) { toast('اسم المستخدم: حروف إنجليزى وأرقام ونقطة، من ٣ لـ ٢٠'); return; }
            if (!pw || pw.length < 8) { toast('كلمة السر ٨ حروف على الأقل'); return; }
            if (!remote || !remote.createUser) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.createUser({
                role: kind, riderId: kind === 'rider' ? id : '', merchantId: kind === 'merchant' ? id : '',
                username: uname, password: pw, name: rec.name || '', phone: rec.phone || '',
            })
                .then(function () { return loadRemote(); })
                .then(function () { S.acctFor = ''; render(); toast('الحساب اتعمل واتربط: @' + uname); })
                .catch(function (e) {
                    const msg = (e && e.message) || 'خطأ';
                    toast(/username_exists/i.test(msg) ? 'اسم المستخدم ده متاخد — اختار غيره' : 'مقدرتش أعمل الحساب: ' + msg);
                });
        } else if (act === 'toggle-user') {
            const active = el.getAttribute('data-active') === '1';
            if (!remote || !remote.setUserActive) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setUserActive(id, !active)
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast(active ? 'الحساب اتوقف' : 'الحساب اتفعّل'); })
                .catch(function (e) { toast('مقدرتش أغيّر الحساب: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'delete-user') {
            if (S.confirmDel !== id) { S.confirmDel = id; render(); return; }
            S.confirmDel = '';
            if (!remote || !remote.deleteUser) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.deleteUser(id)
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast('الحساب اتمسح'); })
                .catch(function (e) { toast('مقدرتش أمسح الحساب: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'edit-merchant') {
            S.editMerchant = S.editMerchant === id ? '' : id;
            S.guardId = ''; S.guardText = ''; S.confirmDel = '';
            render();
        } else if (act === 'save-merchant-edit') {
            const m = { name: field('me-name'), phone: field('me-phone'), area: field('me-area'), fee: field('me-fee') };
            if (!m.name) { toast('اكتب اسم التاجر'); return; }
            if (!remote || !remote.saveMerchant) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.saveMerchant(id, m)
                .then(function (res) {
                    if (res && res.ok === false) { toast(res.reason === 'name_required' ? 'اكتب اسم التاجر' : 'مقدرتش أحفظ التعديل'); return null; }
                    return loadRemote().then(function () { S.editMerchant = ''; render(); toast('التعديل اتحفظ'); });
                })
                .catch(function (e) { toast('مقدرتش أحفظ التعديل: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'del-merchant') {
            if (S.confirmDel !== 'm-' + id) { S.confirmDel = 'm-' + id; S.guardId = ''; S.guardText = ''; render(); return; }
            S.confirmDel = '';
            if (!remote || !remote.deleteMerchant) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.deleteMerchant(id)
                .then(function (res) {
                    if (res && res.ok === false) {
                        S.guardId = id;
                        if (res.reason === 'has_orders') {
                            S.guardText = 'التاجر ده عنده أوردرات مسجلة (' + nf(res.orders) + '). لو اتمسح، الأوردرات دي وكشف حسابه وأرقامه هيتعلقوا من غير تاجر، ومش هينفع ترجعهم. عطّله بدل المسح: مش هيستقبل أوردرات جديدة ومش هيدخل التطبيق، وكل الأوردرات والكشف القديمين بيفضلوا زي ما هما.';
                        } else if (res.reason === 'has_account') {
                            S.guardText = 'فيه حساب دخول مربوط بالتاجر ده. امسح الحساب من شاشة المستخدمين الأول، وبعدها ينفع تمسح التاجر.';
                        } else {
                            S.guardText = 'مقدرتش أمسح التاجر. جرّب تاني.';
                        }
                        render();
                        return null;
                    }
                    return loadRemote().then(function () { S.guardId = ''; S.guardText = ''; render(); toast('التاجر اتمسح'); });
                })
                .catch(function (e) { toast('مقدرتش أمسح التاجر: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'toggle-merchant') {
            const wasActive = el.getAttribute('data-active') === '1';
            if (!remote || !remote.setMerchantActive) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setMerchantActive(id, !wasActive)
                .then(function () { return loadRemote(); })
                .then(function () { S.guardId = ''; S.guardText = ''; render(); toast(wasActive ? 'التاجر اتعطّل — مش هيستقبل أوردرات ومش هيدخل' : 'التاجر اتفعّل'); })
                .catch(function (e) { toast('مقدرتش أغيّر حالة التاجر: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'edit-rider') {
            S.editRider = S.editRider === id ? '' : id;
            S.guardId = ''; S.guardText = ''; S.confirmDel = '';
            render();
        } else if (act === 'save-rider-edit') {
            const r = { name: field('re-name'), phone: field('re-phone') };
            if (!r.name) { toast('اكتب اسم المندوب'); return; }
            if (!remote || !remote.saveRider) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.saveRider(id, r)
                .then(function (res) {
                    if (res && res.ok === false) { toast(res.reason === 'name_required' ? 'اكتب اسم المندوب' : 'مقدرتش أحفظ التعديل'); return null; }
                    return loadRemote().then(function () { S.editRider = ''; render(); toast('التعديل اتحفظ'); });
                })
                .catch(function (e) { toast('مقدرتش أحفظ التعديل: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'del-rider') {
            S.confirmDelRider = id; S.guardId = ''; S.guardText = ''; render(); return;
            S.confirmDel = '';
            if (!remote || !remote.deleteRider) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.deleteRider(id)
                .then(function (res) {
                    if (res && res.ok === false) {
                        S.guardId = id;
                        if (res.reason === 'has_orders') {
                            S.guardText = 'المندوب ده معاه شحنات مسجلة (' + nf(res.orders) + '). لو اتمسح، الشحنات دي وتاريخ التحصيل بتاعها هيتعلقوا من غير مندوب، ومش هينفع ترجعهم. عطّله بدل المسح: مش هيتقبل عليه شحنات جديدة ومش هيدخل التطبيق، وعهدته وكشفه القديم بيفضلوا زي ما هما.';
                        } else if (res.reason === 'has_account') {
                            S.guardText = 'فيه حساب دخول مربوط بالمندوب ده. امسح الحساب من شاشة المستخدمين الأول، وبعدها ينفع تمسح المندوب.';
                        } else {
                            S.guardText = 'مقدرتش أمسح المندوب. جرّب تاني.';
                        }
                        render();
                        return null;
                    }
                    return loadRemote().then(function () { S.guardId = ''; S.guardText = ''; render(); toast('المندوب اتمسح'); });
                })
                .catch(function (e) { toast('مقدرتش أمسح المندوب: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'toggle-rider') {
            const wasActive = el.getAttribute('data-active') === '1';
            if (!remote || !remote.setRiderActive) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.setRiderActive(id, !wasActive)
                .then(function () { return loadRemote(); })
                .then(function () { S.guardId = ''; S.guardText = ''; render(); toast(wasActive ? 'المندوب اتعطّل — مش هيتقبل عليه شحنات ومش هيدخل' : 'المندوب اتفعّل'); })
                .catch(function (e) { toast('مقدرتش أغيّر حالة المندوب: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'add-category') {
            const box = document.getElementById('cat-new');
            const name = box ? box.value.trim() : '';
            if (!name) { toast('اكتب اسم التصنيف'); return; }
            if (!remote || !remote.saveCategory) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.saveCategory(name)
                .then(function (res) {
                    if (res && res.ok === false) { toast(res.reason === 'too_long' ? 'الاسم طويل — ٣٠ حرف على الأكثر' : 'مقدرتش أضيف التصنيف'); return null; }
                    return loadRemote().then(function () { render(); toast('التصنيف اتضاف: ' + name); });
                })
                .catch(function (e) { toast('مقدرتش أضيف التصنيف: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'del-category') {
            const name = el.getAttribute('data-name') || '';
            if (!name) return;
            if (!remote || !remote.deleteCategory) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.deleteCategory(name)
                .then(function (res) {
                    return loadRemote().then(function () {
                        render();
                        toast(res && res.mode === 'deactivated'
                            ? 'التصنيف اتشال من القايمة — الأوردرات القديمة محتفظة بيه'
                            : 'التصنيف اتمسح');
                    });
                })
                .catch(function (e) { toast('مقدرتش أمسح التصنيف: ' + (e && e.message ? e.message : 'خطأ')); });
        } else if (act === 'save-zones') {
            const rows = [...root.querySelectorAll('[data-zone-row]')];
            const zones = rows.map((row) => ({
                name: row.getAttribute('data-zone-row'),
                price: Number((row.querySelector('[data-zone-price]') || {}).value) || 0,
                riderFee: Number((row.querySelector('[data-zone-rider]') || {}).value) || 0,
                commissionMode: ((row.querySelector('[data-zone-mode]') || {}).value === 'fixed') ? 'fixed' : 'percent',
                commissionValue: Number((row.querySelector('[data-zone-value]') || {}).value) || 0,
            })).filter((z) => z.name && z.price > 0);
            if (!zones.length) { toast('اكتب سعر لمنطقة واحدة على الأقل'); return; }
            const bad = zones.find((z) => z.riderFee > z.price);
            if (bad) { toast('أجر المندوب في ' + bad.name + ' أكبر من سعر التاجر'); return; }
            data.zones = zones;
            zoneStore = zones;
            if (remote && remote.updateZones) {
                remote.updateZones(zones)
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('الأسعار اتحفظت — الأوردرات القديمة زي ما هي'); })
                    .catch(remoteFail);
            } else {
                save();
                toast('الأسعار اتحفظت');
            }
        } else if (act === 'add-zone') {
            const name = field('zn-name');
            const price = Number(field('zn-price')) || 0;
            const riderFee = Number(field('zn-rider')) || 0;
            const commissionMode = field('zn-mode') === 'fixed' ? 'fixed' : 'percent';
            const commissionValue = Number(field('zn-value')) || 0;
            if (!name) { toast('اكتب اسم المنطقة'); return; }
            if (zoneList().some((z) => z.name === name)) { toast('المنطقة دي موجودة بالفعل'); return; }
            if (price <= 0) { toast('اكتب سعر التاجر للمنطقة'); return; }
            if (riderFee > price) { toast('أجر المندوب أكبر من سعر التاجر'); return; }
            const zones = zoneList().concat([{ name: name, price: price, riderFee: riderFee, commissionMode: commissionMode, commissionValue: commissionValue }]);
            data.zones = zones;
            zoneStore = zones;
            if (remote && remote.updateZones) {
                remote.updateZones(zones)
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('المنطقة اتضافت'); })
                    .catch(remoteFail);
            } else {
                save();
                toast('المنطقة اتضافت');
            }
        } else if (act === 'save-zone-defaults') {
            const def = { commissionMode: field('zd-mode') === 'fixed' ? 'fixed' : 'percent', commissionValue: Number(field('zd-value')) || 0, riderFee: null };
            data.zoneDefaults = def;
            if (remote && remote.saveZoneDefaults) {
                remote.saveZoneDefaults(def)
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('الافتراضي اتحفظ للمناطق الجديدة'); })
                    .catch(remoteFail);
            } else {
                save();
                toast('الافتراضي اتحفظ');
            }
        } else if (act === 'set-price') {
            const o = data.orders.find((x) => x.id === id);
            const box = root.querySelector('#tp-price');
            if (!o || !box) return;
            const next = Number(box.value);
            if (!next || next < 0) { toast('اكتب سعر صحيح'); return; }
            if (next === o.fee) { toast('السعر زي ما هو'); return; }
            const entry = { from: o.fee, to: next, at: new Date().toISOString(), by: 'admin' };
            if (remote) {
                const history = (o.priceHistory || []).concat([entry]);
                remote.updateOrder(o.id, { fee: next, price_history: history })
                    .then(function () { return loadRemote(); })
                    .then(function () { toast('سعر الشحنة بقى ' + money(next)); })
                    .catch(remoteFail);
            } else {
                o.priceHistory = (o.priceHistory || []).concat([entry]);
                o.fee = next;
                o.feeSource = 'admin';
                save();
                toast('سعر الشحنة بقى ' + money(next));
            }
        } else if (act === 'clear-code') { S.lastCode = ''; S.view = 'new'; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'ask-fail') { S.failFor = id; S.pendingFail = null; render(); }
        else if (act === 'fail-cancel') { S.failFor = ''; S.pendingFail = null; S.failOther = ''; render(); }
        else if (act === 'fail') {
            /* بنسجل السبب بس — التسجيل الفعلي محتاج تأكيد */
            S.failFor = '';
            S.pendingFail = { id: id, reason: el.getAttribute('data-reason') || '' };
            render();
        }
        else if (act === 'fail-other-save') {
            const box = root.querySelector('#tp-fail-other');
            const val = box ? String(box.value || '').trim() : '';
            if (val.length < 3) { toast('اكتب سبب الفشل بكلامك'); return; }
            S.failOther = '';
            S.pendingFail = { id: id, reason: val };
            render();
        }
        else if (act === 'fail-confirm') {
            const pf = S.pendingFail;
            if (!pf || pf.id !== id) return;
            const o = data.orders.find((x) => x.id === id);
            S.pendingFail = null;
            if (!o) { render(); return; }
            if (remote) {
                remote.updateOrder(o.id, { status: 'failed', failure_reason: pf.reason, postponed_at: null, postponed_until: null, postpone_note: '' })
                    .then(function () { return loadRemote(); })
                    .then(function () { afterRiderClose(); render(); toast('اتسجلت محاولة فاشلة: ' + pf.reason); })
                    .catch(function (e) { render(); remoteFail(e); });
            } else {
                o.reason = pf.reason;
                setStatus(o, 'failed', pf.reason);
                save();
                afterRiderClose();
                render();
                toast('اتسجلت محاولة فاشلة: ' + pf.reason);
            }
        }
        else if (act === 'proof-cam') {
            S.camFor = id;
            render();
            openCam();
        }
        else if (act === 'proof-gallery') {
            const inp = document.getElementById('proof-file-' + id);
            if (inp) inp.click(); else toast('مش لاقي اختيار الصورة');
        }
        else if (act === 'proof-close') {
            S.camFor = '';
            stopCam();
            render();
        }
        else if (act === 'proof-shot') {
            const v = document.getElementById('cam-video');
            if (!v || !v.videoWidth) { toast('الكاميرا لسه بتفتح، استنى لحظة'); return; }
            const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(v.videoWidth * scale));
            c.height = Math.max(1, Math.round(v.videoHeight * scale));
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            c.toBlob(function (b) { if (b) uploadProofBlob(id, b); else toast('مقدرتش أجهز الصورة'); }, 'image/jpeg', 0.72);
        }
        else if (act === 'reset-ask') { const k = el.getAttribute('data-kind'); S.confirmReset = (k === 'rider' ? 'r-' : k === 'merchant' ? 'm-' : 'a-') + (id || ''); render(); }
        else if (act === 'reset-cancel') { S.confirmReset = ''; render(); }
        else if (act === 'reset-confirm') {
            const k = el.getAttribute('data-kind');
            S.confirmReset = '';
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين فقط'); return; }
            remote.adminReset(k, id || null)
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast(k === 'admin' ? 'اتصفّرت صفحة المسؤول' : (k === 'rider' ? 'اتصفّر حساب المندوب' : 'اتصفّر حساب التاجر')); })
                .catch(function (e) { toast((e && e.message) || 'مقدرتش أصفّر'); });
        }

        else if (act === 'del-rider-ask') { S.confirmDelRider = id; S.confirmDel = ''; S.guardId = ''; S.guardText = ''; render(); }
        else if (act === 'del-rider-cancel') { S.confirmDelRider = ''; render(); }
        else if (act === 'del-rider-full') {
            if (!remote || !remote.deleteRiderFull) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            remote.deleteRiderFull(id)
                .then(function (res) {
                    if (res && res.ok === false) { toast(res.reason === 'not_found' ? 'المندوب مش موجود' : 'مقدرتش أحذف المندوب'); return null; }
                    S.confirmDelRider = '';
                    S.riderDetailId = null; S.view = 'riders';
                    return loadRemote().then(function () {
                        render();
                        toast('المندوب اتحذف · ' + nf(res.unassigned || 0) + ' شحنة رجعت المخزن من غير مندوب');
                    });
                })
                .catch(function (e) { toast('مقدرتش أحذف المندوب: ' + (e && e.message ? e.message : 'خطأ')); });
        }
        else if (act === 'wipe-ask') { S.wipeStage = 'confirm'; render(); }
        else if (act === 'wipe-cancel') { S.wipeStage = ''; render(); }
        else if (act === 'wipe-go') {
            const w = (field('wipe-word') || '').trim();
            if (w !== 'امسح') { toast('اكتب كلمة «امسح» الأول'); return; }
            if (!remote || !remote.wipeAll) { toast('الشاشة دي على النسخة الأونلاين بس'); return; }
            S.wipeStage = '';
            let photosOk = true;
            remote.photoPaths()
                .then(function (paths) {
                    return remote.wipePhotos(paths || []).catch(function () { photosOk = false; });
                })
                .then(function () { return remote.wipeAll(); })
                .then(function (res) {
                    S.sel = null; S.selMerchant = null; S.riderDetailId = null; S.view = 'home';
                    return loadRemote().then(function () {
                        render();
                        toast('اتمسح كل حاجة · ' + nf((res && res.orders) || 0) + ' شحنة و' + nf((res && res.merchants) || 0) + ' تاجر و' + nf((res && res.riders) || 0) + ' مندوب' + (photosOk ? '' : ' — الصور مقدرتش أمسحها من التخزين'));
                    });
                })
                .catch(function (e) { toast('مقدرتش أصفّر: ' + (e && e.message ? e.message : 'خطأ')); });
        }
        else if (act === 'need-arrive') { toast('سجّل الوصول الأول — «تم الوصول للعميل»'); render(); }
        else if (act === 'arrive') { S.sel = id; S.view = 'order'; S.confirmArrive = id; render(); window.scrollTo({ top: 0 }); }
        else if (act === 'arrive-cancel') { S.confirmArrive = ''; render(); }
        else if (act === 'arrive-confirm') {
            const o = data.orders.find((x) => x.id === id);
            S.confirmArrive = '';
            if (!o) { render(); return; }
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين فقط'); render(); return; }
            remote.updateOrder(o.id, { arrived_at: new Date().toISOString() })
                .then(function () { return loadRemote(); })
                .then(function () { render(); toast('اتسجل وصولك للعميل — صوّر عند الباب وسجّل التسليم'); })
                .catch(remoteFail);
        }
        else if (act === 'deliver') {
            const o = data.orders.find((x) => x.id === id);
            if (!o) return;
            const proof = S.proofPath[o.id] || '';
            if (!proof) { toast('صوّر الشحنة عند الباب الأول — الصورة شرط للتسليم'); render(); return; }
            /* تأكيد قبل التسجيل — الضغطة الأولى بتفتح التأكيد بس */
            if (S.confirmDeliver !== o.id) { S.confirmDeliver = o.id; render(); return; }
        }
        else if (act === 'deliver-cancel') {
            S.confirmDeliver = '';
            render();
        }
        else if (act === 'deliver-confirm') {
            const o = data.orders.find((x) => x.id === id);
            S.confirmDeliver = '';
            if (!o) { render(); return; }
            const proof = S.proofPath[o.id] || '';
            if (!proof) { toast('الصورة اتشالت — صوّر تاني'); render(); return; }
            if (!remote) { toast('الشاشة دي على النسخة الأونلاين فقط'); return; }
            remote.updateOrder(o.id, { status: 'delivered', delivery_photo: proof, postponed_at: null, postponed_until: null, postpone_note: '' })
                .then(function () { delete S.proofPath[o.id]; return loadRemote(); })
                .then(function () { afterRiderClose(); render(); toast('اتسجل التسليم مع صورة الباب — خد الشحنة اللي بعدها'); })
                .catch(remoteFail);
        }
        else if (act === 'copy') {
            const o = data.orders.find((x) => x.id === id);
            const link = o ? trackingLink(o) : '';
            copy(link, el);
        } else if (act === 'preview') {
            const o = data.orders.find((x) => x.id === id);
            if (o) { location.hash = '#track=' + enc(trackingPayload(o)); }
        } else if (act === 'statement-copy') {
            const m = data.merchants.find((x) => x.id === id);
            const box = root.querySelector('#tp-statement');
            if (box) { box.focus(); box.select(); }
            copy(m ? statementText(m) : '', el);
        } else if (act === 'login') { doLogin(); }
        else if (act === 'force-update') { hardUpdate(); }
        else if (act === 'money-period') { S.moneyPeriod = el.getAttribute('data-p') || 'day'; render(); }
        else if (act === 'logout') { doLogout(); }
        else if (act === 'save-order') { saveOrder(el.getAttribute('data-status')); }
        else if (act === 'rkpi') { openRiderKpi(id, el.getAttribute('data-k')); }
        else if (act === 'save-order-confirm') { commitOrder(); }
        else if (act === 'save-order-cancel') { S.pendingOrder = null; render(); }
        else if (act === 'reset') {
            data = seed(); save(); S.view = 'dash'; toast('رجعت بيانات التجربة');
        }
    }

    function copy(text, btn) {
        if (!text) { toast('لينك التتبع مش جاهز لسه — محتاج عنوان الموقع يتظبط الأول'); return; }
        const box = root.querySelector('#tp-link');
        if (box) { box.focus(); box.select(); }
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(() => toast('اتنسخ، جاهز للصق')).catch(() => toast('اللينك متحدد — اضغط مطول عليه وانسخه'));
                return;
            }
        } catch (e) { /* ignore */ }
        toast('اللينك متحدد — اضغط مطول عليه وانسخه');
    }

    function field(id) {
        const el = root.querySelector('#' + id);
        return el ? String(el.value || '').trim() : '';
    }

    function isDupCode(err) {
        const s = String((err && (err.message || err.error_description || err.details || err.hint)) || err || '');
        return /orders_code_key|duplicate/i.test(s);
    }
    /* لو الكود اتكرر (أوردر قديم بنفس الرقم) بنزوّد رقم ونحاول تاني */
    function createOrderRetry(order, tries) {
        return remote.createOrder(order).catch(function (err) {
            if (tries > 0 && isDupCode(err)) {
                const n = parseInt(String(order.code).replace(/\D/g, ''), 10) + 1;
                order.code = 'TS-' + n;
                return createOrderRetry(order, tries - 1);
            }
            throw err;
        });
    }

    /* خطوة تأكيد قبل تسجيل الشحنة — نفس نمط تأكيدات المندوب */
    function collectOrderDraft(status) {
        /* التاجر مش بيشوف اختيار التاجر في الفورم، فبناخد حسابه هو */
        const merchantId = field('tp-f-merchant') || S.merchantId || '';
        const merchant = data.merchants.find((m) => m.id === merchantId);
        if (!merchant) { toast('مش لاقي حساب التاجر — سجّل دخول تاني'); return null; }
        const customer = field('tp-f-customer');
        const phone = field('tp-f-phone');
        const address = field('tp-f-address');
        if (!customer || !phone || !address) { toast('اكتب اسم العميل ورقمه والعنوان'); return null; }
        const maps = normalizeMaps(field('tp-f-maps'));
        if (maps.error) { toast(maps.error); return null; }
        return {
            merchantId,
            status: status === 'warehouse' ? 'warehouse' : 'new',
            customer,
            phone,
            address,
            area: field('tp-f-area'),
            cod: Number(field('tp-f-cod')) || 0,
            mapsUrl: maps.url || '',
            category: field('tp-f-cat') || '',
            notes: field('tp-f-notes'),
        };
    }

    /* الضغطة الأولى بتجهّز المسودة وتفتح التأكيد بس — مفيش تسجيل من غير ضغطة تانية */
    function saveOrder(status) {
        const draft = collectOrderDraft(status);
        if (!draft) return;
        S.pendingOrder = draft;
        render();
        if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    }

    function commitOrder() {
        const d = S.pendingOrder;
        if (!d) { toast('مفيش شحنة جاهزة للحفظ — جرّب تاني'); render(); return; }
        const merchant = data.merchants.find((m) => m.id === d.merchantId);
        if (!merchant) { S.pendingOrder = null; toast('مش لاقي حساب التاجر — سجّل دخول تاني'); render(); return; }
        S.pendingOrder = null;
        const zone = zoneInfo(d.area);
        const fee = zone.price;
        const now = new Date().toISOString();
        /* الرقم بيتحسب من أعلى كود موجود، مش من عدد الأوردرات، عشان مايتكررش */
        let maxSeq = 1040;
        (data.orders || []).forEach(function (o) {
            const n = parseInt(String(o.code || '').replace(/\D/g, ''), 10);
            if (n > maxSeq) maxSeq = n;
        });
        const seq = maxSeq + 1;
        const order = {
            id: uid('o'),
            code: 'TS-' + seq,
            merchantId: d.merchantId,
            customer: d.customer,
            phone: d.phone,
            address: d.address,
            area: d.area,
            cod: d.cod,
            fee,
            feeSource: 'zone',
            commission: commissionAmount(zone, d.cod),
            commissionMode: zone.commissionMode,
            commissionValue: zone.commissionValue,
            riderFee: zone.riderFee,
            mapsUrl: d.mapsUrl,
            category: d.category,
            notes: d.notes,
            priceHistory: [],
            status: d.status,
            riderId: '',
            createdAt: now,
            deliveredAt: null,
            cashSettledAt: null,
            events: [{ s: d.status, at: now }],
        };
        if (remote) {
            let created = null;
            createOrderRetry(order, 6)
                .then(function (row) { created = row || null; if (row && row.id) S.sel = row.id; return loadRemote(); })
                .then(function () {
                    /* كود الشحنة بيديه السيرفر مش الشاشة — لازم نعرض اللي اتسجل فعلاً */
                    let code = (created && created.code) || '';
                    if (!code) {
                        const mine = data.orders.filter((o) => o.merchantId === d.merchantId)
                            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                        const fresh = mine[0];
                        if (fresh && (Date.now() - new Date(fresh.createdAt).getTime()) < 180000) code = fresh.code;
                    }
                    finishOrder(code || '');
                })
                .catch(remoteFail);
            return;
        }
        data.orders.push(order);
        save();
        finishOrder(order.code);
    }

    function finishOrder(code) {
        S.lastCode = code || '';
        if (S.role === 'merchant') { S.view = 'new'; render(); window.scrollTo({ top: 0 }); return; }
        S.view = 'orders';
        toast(code ? 'الأوردر اتسجل: ' + code : 'الشحنة اتبعتت للسيرفر بس مش ظاهرة في القايمة — اضغط «تحديث الشحنات»');
        window.scrollTo({ top: 0 });
    }

    function onChange(event) {
        const proofInput = event.target.closest('[data-act="proof-file"]');
        if (proofInput) { handleProof(proofInput); return; }
        const zone = event.target.closest('#tp-f-area');
        if (zone) {
            const price = zonePrice(zone.value);
            const feeBox = root.querySelector('#tp-f-fee');
            if (feeBox) feeBox.value = String(price);
            const line = root.querySelector('#tp-fee-line');
            if (line) line.innerHTML = 'سعر التوصيل للمنطقة دي: <b>' + money(price) + '</b> — بيتحدد من منطقة التسليم على السيرفر، ومش بيتغير من هنا.';
            return;
        }
        const failReason = event.target.closest('[data-act="fail-reason"]');
        if (failReason) {
            const oid = failReason.getAttribute('data-id');
            const val = failReason.value || '';
            /* «سبب آخر»: بنفتح خانة الكتابة بس — مفيش تأكيد قبل ما يكتب السبب بنفسه */
            if (val === '__other') {
                S.pendingFail = null;
                S.failOther = oid;
                render();
                const box = root.querySelector('#tp-fail-other');
                if (box) box.focus();
                return;
            }
            S.failOther = '';
            S.pendingFail = val ? { id: oid, reason: val } : null;
            render();
            return;
        }
        const pick = event.target.closest('[data-act="pick-rider"]');
        if (pick) { S.riderId = pick.value; render(); return; }
        const catSel = event.target.closest('[data-act="order-cat"]');
        if (catSel) {
            const oid = catSel.getAttribute('data-id');
            const val = catSel.value || '';
            const o = data.orders.find((x) => x.id === oid);
            if (!o) return;
            if (remote && remote.setOrderCategory) {
                remote.setOrderCategory(oid, val)
                    .then(function () { return loadRemote(); })
                    .then(function () { render(); toast(val ? 'التصنيف اتسجل: ' + val : 'التصنيف اتشال'); })
                    .catch(remoteFail);
                return;
            }
            o.category = val;
            save();
            render();
            return;
        }
        const el = event.target.closest('[data-act="rider-select"]');
        if (el) {
            const o = data.orders.find((x) => x.id === el.getAttribute('data-id'));
            if (!o) return;
            const value = el.value;
            /* القايمة الصغيرة في شاشة المندوب أول اختيار فيها فاضي — مش تحويل */
            if (!value && el.classList.contains('tp-rd-move')) { return; }
            if ((value || '') === (o.riderId || '')) { S.pendingAssign = null; render(); return; }
            /* مش بنحوّل على طول: بنعرض تأكيد الأول */
            S.pendingAssign = { orderId: o.id, riderId: value || '' };
            render();
        }
    }

    function onKeyDown(event) {
        if (event.key !== 'Enter') return;
        const inForm = event.target.closest && event.target.closest('.tp-form');
        if (inForm && event.target.tagName === 'INPUT') { event.preventDefault(); saveOrder(); }
    }

    function onInput(event) {
        const zr = event.target.closest ? event.target.closest('[data-zone-row]') : null;
        if (zr && event.target.matches('[data-zone-price],[data-zone-rider]')) {
            const p = Number((zr.querySelector('[data-zone-price]') || {}).value) || 0;
            const r = Number((zr.querySelector('[data-zone-rider]') || {}).value) || 0;
            const out = zr.querySelector('[data-zone-margin]');
            if (out) out.textContent = money(p - r);
            return;
        }
        const el = event.target.closest('[data-act="search"]');
        if (el) {
            S.q = el.value;
            const pos = el.selectionStart;
            render();
            const again = root.querySelector('#tp-q');
            if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } }
        }
    }

    const live = !options.staticMode;
    if (live) {
        /* سحب لتحت من أول الصفحة = تحديث (لكل الحسابات) */
        let pullStart = null, pullReady = false;
        root.addEventListener('touchstart', function (e) {
            if (!e.touches || !e.touches.length) return;
            if ((window.scrollY || 0) > 4) { pullStart = null; return; }
            pullStart = e.touches[0].clientY; pullReady = false;
        }, { passive: true });
        root.addEventListener('touchmove', function (e) {
            if (pullStart === null || !e.touches || !e.touches.length) return;
            if (e.touches[0].clientY - pullStart > 90) pullReady = true;
        }, { passive: true });
        root.addEventListener('touchend', function () {
            const go = pullReady;
            pullStart = null; pullReady = false;
            if (go) refreshNow();
        });
        root.addEventListener('click', function (ev) {
            /* أي ضغطة لازم يبقى لها رد فعل مرئي — مفيش ضغطة بتعدي في السكوت */
            try { onClick(ev); }
            catch (e) {
                try { toast('حصل خطأ غير متوقع — جرّب تاني' + (e && e.message ? ': ' + e.message : '')); } catch (e2) {}
            }
        });
        root.addEventListener('change', onChange);
        root.addEventListener('input', onInput);
        root.addEventListener('keydown', onKeyDown);
        if (typeof window.addEventListener === 'function') window.addEventListener('hashchange', render);
        if (typeof window.addEventListener === 'function') {
            window.addEventListener('popstate', function () { if (S.hist && S.hist.length) goBack(); });
            window.__tpBack = function () {
                try {
                    if (S.trackToken || (typeof location !== 'undefined' && location.hash.indexOf('#track=') === 0)) return trackBack();
                    return navBack();
                } catch (e) { return false; }
            };
        }
    }
    const savedSession = remote ? remote.restore() : null;
    const restoring = !!(savedSession && savedSession.user);
    if (restoring) A.restoring = true;
    render();
    if (remote) {
        const sess = savedSession;
        if (sess && sess.user) {
            /* المستخدم سجّل دخول قبل كده على الجهاز ده: بندخله على طول على شاشته حسب دوره. */
            A.email = sess.user.email || '';
            afterLogin().then(function () { A.restoring = false; render(); })
                .catch(function (e) {
                    A.authed = false;
                    A.restoring = false;
                    A.email = '';
                    A.error = errText(e);
                    A.needUpdate = !!(e && e.permission);
                    render();
                });
        }
    }

    return function destroy() {
        if (!live) return;
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('input', onInput);
        root.removeEventListener('keydown', onKeyDown);
        if (typeof window.removeEventListener === 'function') window.removeEventListener('hashchange', render);
    };
}

/* HTML أول شاشة بدون تفاعل — بيستخدمها البناء الثابت ومعاينات الصور. */
export function renderStatic(config) {
    const fake = { innerHTML: '', addEventListener() {}, removeEventListener() {}, querySelector() { return null; } };
    mountApp(fake, { config: config, staticMode: true });
    return fake.innerHTML;
}
