/* الاتصال بـ Supabase: تسجيل دخول + قراءة وكتابة عبر REST. الصلاحيات متطبقة في السيرفر (RLS) مش في الواجهة. */

const SESSION_KEY = 'tawsil.session.v1';

export function createBackend(cfg) {
    const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
    const key = cfg.supabaseAnonKey;
    let session = null;

    function remember(next) {
        session = next;
        try {
            if (next) window.localStorage.setItem(SESSION_KEY, JSON.stringify(next));
            else window.localStorage.removeItem(SESSION_KEY);
        } catch (e) { /* storage blocked */ }
    }

    function restore() {
        try {
            const raw = window.localStorage.getItem(SESSION_KEY);
            if (raw) session = JSON.parse(raw);
        } catch (e) { /* ignore */ }
        return session;
    }

    function headers(withAuth) {
        const h = { apikey: key, 'Content-Type': 'application/json' };
        if (withAuth && session && session.access_token) h.Authorization = 'Bearer ' + session.access_token;
        return h;
    }

    async function call(path, options) {
        const opts = options || {};
        const once = async function () {
            const res = await fetch(base + path, {
                method: opts.method || 'GET',
                headers: Object.assign(headers(opts.auth !== false), opts.headers || {}),
                body: opts.body ? JSON.stringify(opts.body) : undefined,
            });
            const text = await res.text();
            let payload = null;
            try { payload = text ? JSON.parse(text) : null; } catch (e) { payload = { message: text }; }
            if (!res.ok) {
                const message = (payload && (payload.message || payload.error_description || payload.error || payload.hint)) || ('خطأ ' + res.status);
                const error = new Error(message);
                error.status = res.status;
                /* مفيش صلاحية: غالبًا نسخة التطبيق قديمة على الموبايل */
                error.permission = res.status === 403 || /permission denied/i.test(message);
                throw error;
            }
            return payload;
        };
        try {
            return await once();
        } catch (e) {
            const expired = e && e.status === 401;
            const retryable = session && session.refresh_token && !opts.noRetry && path.indexOf('/auth/v1/token') === -1;
            if (expired && retryable) {
                await refresh();
                return await once();
            }
            throw e;
        }
    }

    /* توكن الدخول بيموت بعد ساعة. بنجدده بالـ refresh token عشان المستخدم يفضل داخل من غير ما يسجّل تاني. */
    async function refresh() {
        if (!session || !session.refresh_token) {
            remember(null);
            throw new Error('انتهت الجلسة، سجّل دخول تاني');
        }
        let data;
        try {
            data = await call('/auth/v1/token?grant_type=refresh_token', {
                method: 'POST', auth: false, noRetry: true,
                body: { refresh_token: session.refresh_token },
            });
        } catch (e) {
            remember(null);
            const err = new Error('انتهت الجلسة، سجّل دخول تاني');
            err.expired = true;
            throw err;
        }
        remember({
            access_token: data.access_token,
            refresh_token: data.refresh_token || session.refresh_token,
            user: data.user || session.user,
        });
        return data.user || session.user;
    }

    async function signIn(identifier, password) {
        const login = String(identifier || '').trim();
        let email = login;
        if (login.indexOf('@') === -1) {
            /* اسم المستخدم: السيرفر بيرجّع الإيميل المرتبط بيه، وبعدين ندخل بالإيميل */
            const found = await call('/rest/v1/rpc/login_email', { method: 'POST', auth: false, noRetry: true, body: { p_user: login } });
            email = typeof found === 'string' ? found : '';
            if (!email) throw new Error('الإيميل أو كلمة السر غلط.');
        }
        let data;
        try {
            data = await call('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } });
        } catch (e) {
            const m = String((e && e.message) || '') + String((e && e.body) || '');
            if (m.indexOf('banned') !== -1) throw new Error('الحساب موقوف. كلّم المسؤول.');
            if (m.indexOf('not_confirmed') !== -1) throw new Error('الإيميل لسه مش متأكد.');
            throw new Error('الإيميل أو كلمة السر غلط.');
        }
        remember({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user });
        return data.user;
    }

    async function signOut() {
        try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
        remember(null);
    }

    async function profile() {
        if (!session || !session.user) throw new Error('مفيش جلسة');
        const rows = await call('/rest/v1/profiles?select=role,merchant_id,rider_id,full_name&id=eq.' + session.user.id);
        return rows && rows[0] ? rows[0] : { role: 'merchant', merchant_id: null, rider_id: null, full_name: '' };
    }

    async function loadAll() {
        const [merchants, riders, orders, events, handovers, profiles, zones, settings, cats, adjs, proofs, resets] = await Promise.all([
            call('/rest/v1/merchants?select=id,name,phone,area,fee,commission_pct,price_tiers,active&order=name'),
            call('/rest/v1/riders?select=id,name,phone,active&order=name'),
            call('/rest/v1/orders_api?select=id,code,merchant_id,customer_name,customer_phone,address,area,cod,fee,commission,rider_fee,commission_mode,commission_value,maps_url,category,status,rider_id,created_at,delivered_at,cash_settled_at,track_token,failure_reason,price_history,postponed_until,postpone_note,arrived_at&order=created_at.desc&limit=500'),
            call('/rest/v1/order_events?select=order_id,status,note,at,photo&order=at&limit=5000'),
            call('/rest/v1/cash_handovers?select=id,rider_id,rider_name,amount,orders_count,at,status,claimed_by,confirmed_at,reject_reason&order=at&limit=200'),
            call('/rest/v1/profiles?select=id,role,email,full_name,is_active,merchant_id,rider_id,username&order=created_at'),
            call('/rest/v1/zones_api?select=name,price,rider_fee,commission_mode,commission_value&order=name'),
            call('/rest/v1/app_settings?select=key,value&key=eq.zone_defaults'),
            call('/rest/v1/order_categories_api?select=name,sort&order=sort'),
            call('/rest/v1/rider_adjustments?select=id,rider_id,kind,order_id,amount_before,amount_after,delta,reason,created_by,at&order=at.desc&limit=200'),
            call('/rest/v1/rpc/order_proofs', { method: 'POST', body: {} }),
            call('/rest/v1/resets?select=id,kind,target_id,at,amount,orders_count&order=at.desc&limit=200'),
        ]);
        const byOrder = {};
        (events || []).forEach((e) => {
            if (!byOrder[e.order_id]) byOrder[e.order_id] = [];
            byOrder[e.order_id].push({ s: e.status, at: e.at, note: e.note || '', photo: e.photo || '' });
        });
        /* صورة التسليم بتتقري من دالة مخصوصة، عشان مساحة الصور محجوزة للمسؤول والتاجر صاحب الشحنة والمندوب */
        const proofBy = {};
        const postBy = {};
        (proofs || []).forEach((p) => {
            if (!p) return;
            if (p.delivery_photo) proofBy[p.id] = p.delivery_photo;
            if (p.postponed_at) postBy[p.id] = p.postponed_at;
        });
        return {
            merchants: (merchants || []).map((m) => ({ id: m.id, name: m.name, phone: m.phone, area: m.area, fee: Number(m.fee), commission: Number(m.commission_pct), owner: '', active: m.active !== false, tiers: Array.isArray(m.price_tiers) && m.price_tiers.length ? m.price_tiers : [{ from: 0, price: Number(m.fee) }] })),
            riders: (riders || []).map((r) => ({ id: r.id, name: r.name, phone: r.phone, active: r.active })),
            orders: (orders || []).map((o) => ({
                id: o.id,
                code: o.code,
                merchantId: o.merchant_id,
                customer: o.customer_name,
                phone: o.customer_phone,
                address: o.address,
                area: o.area,
                cod: Number(o.cod),
                fee: Number(o.fee),
                commission: Number(o.commission),
                riderFee: Number(o.rider_fee) || 0,
                commissionMode: o.commission_mode || '',
                commissionValue: o.commission_value === null || o.commission_value === undefined ? null : Number(o.commission_value),
                mapsUrl: o.maps_url || '',
                category: o.category || '',
                status: o.status,
                riderId: o.rider_id || '',
                createdAt: o.created_at,
                deliveredAt: o.delivered_at,
                cashSettledAt: o.cash_settled_at,
                trackToken: o.track_token,
                reason: o.failure_reason || '',
                postponedUntil: o.postponed_until || '',
                postponeNote: o.postpone_note || '',
                deliveryPhoto: proofBy[o.id] || '',
                postponedAt: postBy[o.id] || '',
                arrivedAt: o.arrived_at || '',
                priceHistory: Array.isArray(o.price_history) ? o.price_history : [],
                events: byOrder[o.id] || [{ s: o.status, at: o.created_at }],
            })),
            resets: (resets || []).map((r) => ({ id: r.id, kind: r.kind, targetId: r.target_id || '', at: r.at, amount: r.amount === null ? null : Number(r.amount), ordersCount: r.orders_count || 0 })),
            handovers: (handovers || []).map((h) => ({
                id: h.id, riderId: h.rider_id, riderName: h.rider_name || '', amount: Number(h.amount), count: h.orders_count, at: h.at,
                status: h.status || 'confirmed', claimedBy: h.claimed_by || '', confirmedAt: h.confirmed_at || null,
                rejectReason: h.reject_reason || '',
            })),
            zones: (zones || []).map((z) => ({ name: z.name, price: Number(z.price), riderFee: Number(z.rider_fee) || 0, commissionMode: z.commission_mode || 'percent', commissionValue: Number(z.commission_value) || 0 })),
            categories: (cats || []).map((c) => c.name),
            adjustments: (adjs || []).map((a) => ({
                id: a.id, riderId: a.rider_id, kind: a.kind, orderId: a.order_id || '',
                amountBefore: Number(a.amount_before), amountAfter: Number(a.amount_after), delta: Number(a.delta),
                reason: a.reason || '', by: a.created_by || '', at: a.at,
            })),
            zoneDefaults: (function () {
                const row = (settings || [])[0];
                if (!row) return { commissionMode: 'percent', commissionValue: 1, riderFee: null };
                try {
                    const v = JSON.parse(row.value);
                    return {
                        commissionMode: v.commission_mode === 'fixed' ? 'fixed' : 'percent',
                        commissionValue: Number(v.commission_value) || 0,
                        riderFee: v.rider_fee === null || v.rider_fee === undefined ? null : Number(v.rider_fee),
                    };
                } catch (e) { return { commissionMode: 'percent', commissionValue: 1, riderFee: null }; }
            })(),
            users: (profiles || []).map((p) => ({
                id: p.id, role: p.role, email: p.email || '', name: p.full_name || '',
                active: p.is_active !== false, merchantId: p.merchant_id || '', riderId: p.rider_id || '', username: p.username || '',
            })),
        };
    }

    async function createOrder(o) {
        const rows = await call('/rest/v1/orders', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: {
                merchant_id: o.merchantId,
                customer_name: o.customer,
                customer_phone: o.phone,
                address: o.address,
                area: o.area,
                cod: o.cod,
                fee: o.fee,
                commission: o.commission,
                rider_fee: o.riderFee || 0,
                maps_url: o.mapsUrl || null,
                category: o.category || null,
                commission_mode: o.commissionMode || null,
                commission_value: o.commissionValue === undefined || o.commissionValue === null ? null : o.commissionValue,
                status: o.status === 'warehouse' ? 'warehouse' : 'new',
            },
        });
        return rows && rows[0];
    }

    async function updateOrder(id, patch) {
        await call('/rest/v1/orders?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: patch,
        });
    }

    async function handover(riderId, amount, count, note) {
        await call('/rest/v1/cash_handovers', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: { rider_id: riderId, amount: amount, orders_count: count, note: note || '' },
        });
        const at = new Date().toISOString();
        await call('/rest/v1/orders?rider_id=eq.' + encodeURIComponent(riderId) + '&status=eq.delivered&cash_settled_at=is.null', {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: { cash_settled_at: at },
        });
        /* تسويات الكاش اللي اتسجلت بتتقفل مع التسليم، عشان ما تتخصمش تاني في الدورة الجاية */
        await call('/rest/v1/rider_adjustments?rider_id=eq.' + encodeURIComponent(riderId) + '&kind=eq.cash&settled_at=is.null', {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: { settled_at: at },
        });
        return at;
    }

    /* حفظ المناطق: كل منطقة سعرها للتاجر، وأجر المندوب، وطريقة العمولة. الـ upsert بالاسم. */
    async function updateZones(zones) {
        if (!zones || !zones.length) return true;
        await call('/rest/v1/rpc/save_zones', {
            method: 'POST',
            body: {
                p_zones: zones.map((z) => ({
                    name: z.name,
                    price: Number(z.price) || 0,
                    rider_fee: Number(z.riderFee) || 0,
                    commission_mode: z.commissionMode === 'fixed' ? 'fixed' : 'percent',
                    commission_value: Number(z.commissionValue) || 0,
                })),
            },
        });
        return true;
    }

    async function deleteZone(name) {
        await call('/rest/v1/rpc/delete_zone', { method: 'POST', body: { p_name: name } });
        return true;
    }

    /* الافتراضي اللي المناطق الجديدة بتبدأ منه */
    async function saveZoneDefaults(d) {
        await call('/rest/v1/app_settings', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: [{ key: 'zone_defaults', value: JSON.stringify({ commission_mode: d.commissionMode, commission_value: Number(d.commissionValue) || 0, rider_fee: d.riderFee === null || d.riderFee === undefined ? null : Number(d.riderFee) }) }],
        });
        return true;
    }

    async function updateMerchant(id, patch) {
        await call('/rest/v1/merchants?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: patch,
        });
    }

    async function track(token) {
        const data = await call('/rest/v1/rpc/track_order', { method: 'POST', auth: false, body: { token: token } });
        return data;
    }

    function rpc(fn, args) {
        return call('/rest/v1/rpc/' + fn, { method: 'POST', body: args });
    }

    /* التاجر والمناديب سجلات مستقلة عن الحساب. الحساب بيتعمل بعدين ويتربط بالسجل. */
    async function createMerchant(m) {
        const fee = Number(m.fee) || 45;
        const rows = await call('/rest/v1/merchants', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: {
                name: m.name, phone: m.phone || null, area: m.area || null,
                fee: fee, commission_pct: Number(m.commission) || 0,
                price_tiers: [{ from: 0, price: fee }],
            },
        });
        return rows && rows[0] ? rows[0].id : null;
    }

    async function createRider(r) {
        const rows = await call('/rest/v1/riders', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: { name: r.name, phone: r.phone || null, active: true },
        });
        return rows && rows[0] ? rows[0].id : null;
    }

    async function createUser(u) {
        return rpc('admin_create_user', {
            p_email: u.email || null, p_password: u.password, p_role: u.role,
            p_merchant: u.merchantId || null, p_rider: u.riderId || null, p_name: u.name || null,
            p_username: u.username || null, p_phone: u.phone || null,
        });
    }

    /* تعديل فلوس المندوب: بيتسجل كتسوية بسبب، مش استبدال صامت */
    function adjustMoney(riderId, a) {
        return rpc('admin_adjust_money', {
            p_rider: riderId,
            p_cash: a.cash === null || a.cash === undefined ? null : a.cash,
            p_order: a.orderId || null,
            p_order_fee: a.orderFee === null || a.orderFee === undefined ? null : a.orderFee,
            p_reason: a.reason,
        });
    }

    /* المسؤول بيحط كلمة سر جديدة لأي حساب، والسيرفر بيمسح جلساته القديمة. */
    function setUserPassword(id, password) {
        return rpc('admin_set_password', { p_user: id, p_password: password });
    }

    /* المستخدم بيغيّر كلمة السر بنفسه: نتأكد من القديمة الأول، وبعدين نغيّرها. */
    async function setMyPassword(currentPassword, nextPassword) {
        const email = session && session.user ? session.user.email : null;
        if (!email) throw new Error('مش قادر أقرأ إيميل الحساب');
        const res = await call('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email: email, password: currentPassword } });
        if (res && res.access_token) remember(res);
        await call('/auth/v1/user', { method: 'PUT', body: { password: nextPassword } });
        return true;
    }

    async function setUserActive(id, active) {
        return rpc('admin_set_active', { p_user: id, p_active: !!active });
    }

    /* اسم المستخدم: المسؤول بيحطه لأي حساب، والدخول بيقبله بدل الإيميل */
    async function setUsername(id, name) {
        return rpc('set_username', { p_user: id, p_name: name });
    }

    async function deleteUser(id) {
        return rpc('admin_delete_user', { p_user: id });
    }

    /* تعديل ومسح التجار والمناديب. السيرفر بيرفض المسح لو فيه أوردرات أو حساب مربوط. */
    function saveMerchant(id, m) {
        return rpc('admin_save_merchant', {
            p_id: id, p_name: m.name, p_phone: m.phone || null, p_area: m.area || null,
            p_fee: m.fee === '' || m.fee === null || m.fee === undefined ? null : Number(m.fee),
            p_commission: m.commission === '' || m.commission === null || m.commission === undefined ? null : Number(m.commission),
        });
    }

    function deleteMerchant(id) {
        return rpc('admin_delete_merchant', { p_id: id });
    }

    function setMerchantActive(id, active) {
        return rpc('admin_set_merchant_active', { p_id: id, p_active: !!active });
    }

    /* المندوب بيعلن إنه سلّم الكاش، والمسؤول يأكّد أو يرفض */
    async function claimHandover(note) {
        return rpc('rider_claim_handover', { p_note: note || null });
    }
    async function confirmHandover(id) {
        return rpc('admin_confirm_handover', { p_id: id });
    }
    async function rejectHandover(id, reason) {
        return rpc('admin_reject_handover', { p_id: id, p_reason: reason || null });
    }
    /* رجوع الشحنة زي ما كانت: من «في الطريق» لـ «مع المندوب» */
    async function undoOut(id) {
        return rpc('rider_undo_out', { p_order: id });
    }
    /* صورة التسليم: بترفع على مخزن خاص (delivery-proofs) وبترجع مسارها، والمسار بيتحفظ على الشحنة */
    async function uploadProof(orderId, blob) {
        if (!session || !session.access_token) throw new Error('مفيش جلسة');
        const path = orderId + '/' + Date.now() + '.jpg';
        const res = await fetch(base + '/storage/v1/object/delivery-proofs/' + path, {
            method: 'POST',
            headers: {
                apikey: key,
                Authorization: 'Bearer ' + session.access_token,
                'Content-Type': 'image/jpeg',
                'x-upsert': 'false',
                'cache-control': '3600',
            },
            body: blob,
        });
        if (!res.ok) throw new Error('رفع الصورة فشل: ' + String(await res.text()).slice(0, 120));
        return path;
    }

    /* لينك موقّع مؤقت للصورة (المخزن خاص) */
    async function proofUrl(path) {
        if (!path) return '';
        const r = await call('/storage/v1/object/sign/delivery-proofs/' + path, { method: 'POST', body: { expiresIn: 3600 } });
        const s = (r && (r.signedURL || r.signedUrl)) || '';
        if (!s) return '';
        return base + '/storage/v1' + (s.charAt(0) === '/' ? s : '/' + s);
    }

    /* تأجيل شحنة: بتفضل مع المندوب وبتاخد تاريخ رجوع */
    async function postponeOrder(id, when, note) {
        /* when ممكن يكون تاريخ يوم (YYYY-MM-DD) أو وقت كامل (ISO) للساعة/الساعتين */
        const w = when || '';
        const patch = { postpone_note: note || '' };
        if (w.length <= 10) { patch.postponed_until = w || null; patch.postponed_at = null; }
        else { patch.postponed_at = w; patch.postponed_until = null; }
        await updateOrder(id, patch);
    }

    function saveRider(id, r) {
        return rpc('admin_save_rider', { p_id: id, p_name: r.name, p_phone: r.phone || null });
    }

    function deleteRider(id) {
        return rpc('admin_delete_rider', { p_id: id });
    }

    function setRiderActive(id, active) {
        return rpc('admin_set_rider_active', { p_id: id, p_active: !!active });
    }

    function setOrderCategory(id, category) {
        return updateOrder(id, { category: category || null });
    }

    function saveCategory(name) {
        return rpc('admin_save_category', { p_name: name });
    }

    function deleteCategory(name) {
        return rpc('admin_delete_category', { p_name: name });
    }

    /* حذف مندوب نهائي: الشحنات ترجع المخزن، الحساب يتشال */
    async function deleteRiderFull(id) {
        return rpc('admin_delete_rider_full', { p_id: id });
    }
    /* مسح كامل: أول حاجة نجيب مسارات الصور، نمسحها من التخزين، وبعدين نمسح البيانات */
    async function photoPaths() {
        return rpc('admin_photo_paths', {});
    }
    async function wipePhotos(paths) {
        if (!paths || !paths.length) return true;
        const res = await fetch(base + '/storage/v1/object/delivery-proofs', {
            method: 'DELETE',
            headers: { apikey: key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefixes: paths }),
        });
        if (!res.ok) throw new Error('مسح الصور فشل: ' + String(await res.text()).slice(0, 120));
        return true;
    }
    async function wipeAll() {
        return rpc('admin_wipe_all', {});
    }

    async function adminReset(kind, targetId) {
        return call('/rest/v1/rpc/admin_reset', { method: 'POST', body: { p_kind: kind, p_target: targetId || null } });
    }

    return { restore, refresh, signIn, signOut, profile, loadAll, createOrder, updateOrder, setOrderCategory, saveCategory, deleteCategory, updateMerchant, handover, track, createMerchant, createRider, createUser, adjustMoney, claimHandover, confirmHandover, rejectHandover, postponeOrder, undoOut, uploadProof, proofUrl, setUserPassword, setMyPassword, setUserActive, setUsername, deleteUser, saveMerchant, deleteMerchant, setMerchantActive, saveRider, deleteRider, deleteRiderFull, photoPaths, wipePhotos, wipeAll, setRiderActive, updateZones, deleteZone, saveZoneDefaults, adminReset, session: () => session };
}
