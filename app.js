// =========================================================
// FILE: app.js
// Mesin Survey Report Lapangan (Vue 3 + IndexedDB + jsPDF + pdf-lib)
// =========================================================
const { createApp, ref, reactive, computed, onMounted, nextTick, watch } = Vue;

// IndexedDB Helper (Kapasitas Besar untuk Foto & PDF Offline)
const DB_NAME = 'PuraSurveyLapanganDB';
const STORE_NAME = 'drafts';
const AUTOSAVE_KEY = '__autosave_temp__';

const openIDB = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'localId' });
        }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});

const idbGetAll = async () => {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
        req.onsuccess = () => res((req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
        req.onerror = () => rej(req.error);
    });
};

const idbGet = async (id) => {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
        req.onsuccess = () => res(req.result || null);
        req.onerror = () => rej(req.error);
    });
};

const idbPut = async (obj) => {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(JSON.parse(JSON.stringify(obj)));
        tx.oncomplete = () => res(true);
        tx.onerror = () => rej(tx.error);
    });
};

const idbDelete = async (id) => {
    const db = await openIDB();
    return new Promise((res, rej) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => res(true);
        tx.onerror = () => rej(tx.error);
    });
};

createApp({
    setup() {
        const today = new Date().toISOString().split('T')[0];
        const isDark = ref(localStorage.getItem('sl_dark') === '1');
        const isLoading = ref(false);
        const loadingMessage = ref('Memproses...');
        const showForm = ref(false);
        const activeTab = ref('report');
        const draftList = ref([]);
        const searchDraft = ref('');
        const showProfileModal = ref(false);

        // 5 Pilihan Tema Warna
        const themeList = [
            { id: 'emerald', name: 'Emerald', color: '#059669' },
            { id: 'ocean',   name: 'Ocean',   color: '#0284c7' },
            { id: 'royal',   name: 'Royal',   color: '#7c3aed' },
            { id: 'sunset',  name: 'Sunset',  color: '#e11d48' },
            { id: 'amber',   name: 'Amber',   color: '#d97706' }
        ];
        const activeTheme = ref(localStorage.getItem('sl_theme') || 'emerald');
        const showThemePicker = ref(false);

        const applyThemeClass = (themeId) => {
            const root = document.documentElement;
            themeList.forEach(t => root.classList.remove('theme-' + t.id));
            const chosen = themeList.find(t => t.id === themeId) || themeList[0];
            root.classList.add('theme-' + chosen.id);
            const meta = document.getElementById('meta-theme-color');
            if (meta) meta.setAttribute('content', chosen.color);
        };

        const setTheme = (themeId) => {
            activeTheme.value = themeId;
            localStorage.setItem('sl_theme', themeId);
            applyThemeClass(themeId);
            showThemePicker.value = false;
        };

        // Auto-save & Recovery state
        const hasAutosave = ref(false);
        const autosavePreview = ref('');
        const autoSaveLabel = ref('');
        let autoSaveTimer = null;

        // Voice-to-Text state
        const activeVoiceTarget = ref('');
        let activeRecognition = null;

        const savedProf = JSON.parse(localStorage.getItem('sl_profile') || '{}');
        const profile = reactive({
            name: savedProf.name || '',
            email: savedProf.email || '',
            unit: savedProf.unit || 'COLLECTOR',
            ttd: savedProf.ttd || ''
        });

        // Canvas TTD di Profil
        let sigDrawing = false;
        const hasDrawnSig = ref(!!profile.ttd);

        const initSigCanvas = () => {
            nextTick(() => {
                const canvas = document.getElementById('slTtdCanvas');
                if (!canvas) return;
                const ctx = canvas.getContext('2d');
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                if (profile.ttd) {
                    const img = new Image();
                    img.onload = () => {
                        const r = Math.min(canvas.width / img.width, canvas.height / img.height);
                        const w = img.width * r, h = img.height * r;
                        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
                    };
                    img.src = profile.ttd;
                }
            });
        };

        const openProfileModal = () => {
            showProfileModal.value = true;
            hasDrawnSig.value = !!profile.ttd;
            initSigCanvas();
        };

        const getSigPos = (e, canvas) => {
            const rect = canvas.getBoundingClientRect();
            const pt = e.touches ? e.touches[0] : e;
            return {
                x: (pt.clientX - rect.left) * (canvas.width / rect.width),
                y: (pt.clientY - rect.top) * (canvas.height / rect.height)
            };
        };

        const startSigDraw = (e) => {
            const canvas = document.getElementById('slTtdCanvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const pos = getSigPos(e, canvas);
            sigDrawing = true;
            hasDrawnSig.value = true;
            ctx.lineWidth = 2.4;
            ctx.lineCap = 'round';
            ctx.strokeStyle = '#0f172a';
            ctx.beginPath();
            ctx.moveTo(pos.x, pos.y);
        };

        const moveSigDraw = (e) => {
            if (!sigDrawing) return;
            const canvas = document.getElementById('slTtdCanvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const pos = getSigPos(e, canvas);
            ctx.lineTo(pos.x, pos.y);
            ctx.stroke();
        };

        const endSigDraw = () => {
            if (!sigDrawing) return;
            sigDrawing = false;
            const canvas = document.getElementById('slTtdCanvas');
            if (canvas) profile.ttd = canvas.toDataURL('image/png');
        };

        const clearTtdCanvas = () => {
            const canvas = document.getElementById('slTtdCanvas');
            if (canvas) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
            profile.ttd = '';
            hasDrawnSig.value = false;
        };

        const uploadTtdProfile = (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const rd = new FileReader();
            rd.onload = (ev) => {
                profile.ttd = ev.target.result;
                hasDrawnSig.value = true;
                initSigCanvas();
            };
            rd.readAsDataURL(file);
            e.target.value = '';
        };

        const toggleDark = () => {
            isDark.value = !isDark.value;
            document.documentElement.classList.toggle('dark', isDark.value);
            localStorage.setItem('sl_dark', isDark.value ? '1' : '0');
        };

        const saveProfile = () => {
            profile.name = (profile.name || '').toUpperCase().trim();
            profile.unit = (profile.unit || '').toUpperCase().trim();
            localStorage.setItem('sl_profile', JSON.stringify(profile));
            showProfileModal.value = false;
        };

        const formatShortTime = (ts) => {
            if (!ts) return '';
            const d = new Date(ts);
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const hh = String(d.getHours()).padStart(2, '0');
            const mn = String(d.getMinutes()).padStart(2, '0');
            return `${dd}/${mm} ${hh}:${mn}`;
        };

        const reportFieldsPart1 = [
            { key: 'line_of_biz', label: 'Line of Biz' },
            { key: 'lama_operasional', label: 'Lama Operasional' },
            { key: 'status_kepemilikan', label: 'Status Kepemilikan Lokasi' },
            { key: 'perkiraan_modal', label: 'Perkiraan Modal (Disetor)' },
            { key: 'perkiraan_total_asset', label: 'Perkiraan Total Asset' },
            { key: 'pemegang_saham_mayoritas', label: 'Pemegang Saham Mayoritas' },
            { key: 'jumlah_karyawan', label: 'Jumlah Karyawan' },
            { key: 'merk_produk', label: 'Merk Produk' },
            { key: 'wilayah_pemasaran', label: 'Wilayah Pemasaran' },
            { key: 'pembeli_utama', label: 'Pembeli Utama & % Kontribusi' },
            { key: 'industri_pembeli', label: 'Industri Pembeli' },
            { key: 'top_untuk_pembeli', label: 'TOP untuk Pembeli' }
        ];
        const reportFieldsPart2 = [
            { key: 'kapasitas_produksi', label: 'Kapasitas Maksimal Produksi / Bln' },
            { key: 'jumlah_mesin', label: 'Jumlah Mesin Produksi' },
            { key: 'utilisasi_produksi', label: 'Utilisasi Produksi / Bln' },
            { key: 'harga_jual_produk', label: 'Harga Jual Produk' },
            { key: 'posisi_produk_pasar', label: 'Posisi Produk di Pasar' },
            { key: 'tren_penjualan', label: 'Tren Penjualan (YoY & %)' },
            { key: 'bahan_baku_utama', label: 'Bahan Baku Utama' },
            { key: 'konsumsi_bahan_baku', label: 'Konsumsi Bahan Baku / Bln' },
            { key: 'harga_bahan_baku', label: 'Harga Bahan Baku Utama' },
            { key: 'kontribusi_produk_pura', label: 'Kontribusi Produk Pura / Bln' },
            { key: 'supplier_utama', label: 'Supplier Utama' }
        ];
        const regFields = [
            { key: 'jenis_usaha', label: 'Jenis Usaha' },
            { key: 'alamat_kantor', label: 'Alamat Kantor (HO)', wide: true },
            { key: 'kota_kantor', label: 'Kota Kantor' },
            { key: 'alamat_kirim_barang', label: 'Alamat Kirim Barang', wide: true },
            { key: 'alamat_kirim_invoice', label: 'Alamat Kirim Invoice', wide: true },
            { key: 'presiden_direktur', label: 'Presiden Direktur' },
            { key: 'pic_purchasing', label: 'PIC Purchasing' },
            { key: 'pic_keuangan', label: 'PIC Keuangan' },
            { key: 'pic_admin', label: 'PIC Admin' },
            { key: 'npwp_sppkp', label: 'NPWP / SPPKP' },
            { key: 'telepon', label: 'Telepon' },
            { key: 'email_perusahaan', label: 'Email Perusahaan' },
            { key: 'nama_pemilik', label: 'Nama Pemilik / Owner' },
            { key: 'hp_pemilik', label: 'No. HP Pemilik' },
            { key: 'nik_pemilik', label: 'NIK Pemilik' },
            { key: 'detail_order_po', label: 'Detail Order / PO', wide: true },
            { key: 'nilai_order_po', label: 'Nilai Order / PO' },
            { key: 'top_order', label: 'TOP Order' },
            { key: 'via_bank', label: 'Via Bank' }
        ];
        const daftarLampiran = [
            'Copy Akte Perusahaan', 'Copy SIUP / TDP', 'Copy NPWP Perusahaan', 'Copy SPPKP / SKT',
            'Copy KTP Pemilik / Direktur', 'Copy KK (customer perorangan)', 'Copy Surat keterangan Merk',
            'Copy NPWP Pribadi', 'Laporan/Informasi Keuangan: Sendiri/ Parent co.', 'Rekening Koran'
        ];

        const makeEmptyForm = () => ({
            localId: null,
            exportedAt: null,
            kode_customer: '-',
            nama_customer: '',
            alamat_visit: '',
            tanggal_visit: today,
            pic_customer: '',
            surveyor_name: profile.name || '',
            surveyor_email: profile.email || '',
            surveyor_unit: profile.unit || '',
            ttd_surveyor: profile.ttd || null,
            data_survey_report: { performa_pembayaran_buyer: '', performa_pembayaran_ket: '', omzet_per_bulan: '', observasi: '', informasi_tambahan: '' },
            data_kunjungan: {
                mode: 'upload',
                scan_file_b64: '',
                bertemu_dengan: [{ nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }],
                team_kunjungan: [{ nama: profile.name || '', jabatan: profile.unit || '', hp:'' }, { nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }],
                permohonan_top_hari: '', permohonan_top_dasar: 'Barang / Invoice', mekanisme_pembayaran: [], jadwal_pickup_giro: '', note: ''
            },
            data_registrasi: {
                mode: 'upload',
                scan_file_b64: '',
                jenis_pengajuan: 'Customer Baru',
                lampiran: [],
                lampiran_files_b64: {},
                catatan: '',
                diajukan_oleh: profile.name || ''
            },
            foto_dokumentasi_b64: []
        });

        const form = reactive(makeEmptyForm());

        // Filter & Statistik Draft
        const filteredDraftList = computed(() => {
            const q = searchDraft.value.trim().toLowerCase();
            if (!q) return draftList.value;
            return draftList.value.filter(d =>
                (d.nama_customer && d.nama_customer.toLowerCase().includes(q)) ||
                (d.alamat_visit && d.alamat_visit.toLowerCase().includes(q)) ||
                (d.surveyor_name && d.surveyor_name.toLowerCase().includes(q)) ||
                (d.tanggal_visit && String(d.tanggal_visit).includes(q))
            );
        });

        const draftStats = computed(() => {
            const total = draftList.value.length;
            const exported = draftList.value.filter(d => !!d.exportedAt).length;
            return { total, exported, pending: total - exported };
        });

        // Progress Kelengkapan Form
        const formProgress = computed(() => {
            const rep = form.data_survey_report || {};
            const kunj = form.data_kunjungan || {};
            const reg = form.data_registrasi || {};

            let score = 0;
            const maxScore = 10;

            if ((form.nama_customer || '').trim()) score++;
            if ((form.alamat_visit || '').trim()) score++;
            if ((form.pic_customer || '').trim()) score++;

            const repFilledCount = [
                ...reportFieldsPart1.map(f => f.key),
                ...reportFieldsPart2.map(f => f.key),
                'performa_pembayaran_buyer', 'omzet_per_bulan', 'detail_top', 'metode_pembayaran', 'observasi'
            ].filter(k => String(rep[k] || '').trim() !== '').length;

            if (repFilledCount >= 3) score++;
            if (repFilledCount >= 10) score++;
            if ((rep.observasi || '').trim()) score++;

            const hasKunj = !!(kunj.scan_file_b64 || (kunj.bertemu_dengan || []).some(b => b && b.nama) || kunj.permohonan_top_hari);
            if (hasKunj) score++;

            const hasReg = !!(reg.scan_file_b64 || reg.jenis_usaha || reg.npwp_sppkp || reg.nama_pemilik);
            if (hasReg) score++;

            const hasLamp = Object.keys(reg.lampiran_files_b64 || {}).length > 0;
            if (hasLamp) score++;

            const hasFoto = (form.foto_dokumentasi_b64 || []).length > 0;
            if (hasFoto) score++;

            return {
                percent: Math.min(100, Math.round((score / maxScore) * 100)),
                filledTabs: {
                    report: repFilledCount > 0,
                    kunjungan: hasKunj,
                    registrasi: hasReg || hasLamp,
                    dokumentasi: hasFoto
                }
            };
        });

        // Navigasi cepat antar tab
        const tabOrder = ['report', 'kunjungan', 'registrasi', 'dokumentasi'];
        const scrollToTabs = () => {
            nextTick(() => {
                const el = document.getElementById('tab-anchor');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        };
        const goNextTab = () => {
            const idx = tabOrder.indexOf(activeTab.value);
            if (idx >= 0 && idx < tabOrder.length - 1) {
                activeTab.value = tabOrder[idx + 1];
                scrollToTabs();
            }
        };
        const goPrevTab = () => {
            const idx = tabOrder.indexOf(activeTab.value);
            if (idx > 0) {
                activeTab.value = tabOrder[idx - 1];
                scrollToTabs();
            }
        };

        const applyDraftToForm = (item) => {
            const base = makeEmptyForm();
            const copy = JSON.parse(JSON.stringify(item));
            Object.assign(form, base, copy);
            form.data_survey_report = { ...base.data_survey_report, ...(copy.data_survey_report || {}) };
            const kunjSrc = copy.data_kunjungan || {};
            const hasDigitalKunj = (kunjSrc.bertemu_dengan || []).some(b => b && b.nama) || !!kunjSrc.permohonan_top_hari;
            form.data_kunjungan = {
                ...base.data_kunjungan,
                ...kunjSrc,
                mode: kunjSrc.mode ? kunjSrc.mode : (kunjSrc.scan_file_b64 ? 'upload' : (hasDigitalKunj ? 'form' : 'upload')),
                scan_file_b64: kunjSrc.scan_file_b64 || ''
            };
            const regSrc = copy.data_registrasi || {};
            const hasDigitalReg = !!(regSrc.jenis_usaha || regSrc.npwp_sppkp || regSrc.nama_pemilik || regSrc.detail_order_po);
            form.data_registrasi = {
                ...base.data_registrasi,
                ...regSrc,
                mode: regSrc.mode ? regSrc.mode : (regSrc.scan_file_b64 ? 'upload' : (hasDigitalReg ? 'form' : 'upload')),
                scan_file_b64: regSrc.scan_file_b64 || '',
                lampiran: Array.isArray(regSrc.lampiran) ? regSrc.lampiran : [],
                lampiran_files_b64: (regSrc.lampiran_files_b64 && typeof regSrc.lampiran_files_b64 === 'object') ? regSrc.lampiran_files_b64 : {}
            };
            form.foto_dokumentasi_b64 = Array.isArray(copy.foto_dokumentasi_b64) ? copy.foto_dokumentasi_b64 : [];
        };

        const openNewForm = () => {
            Object.assign(form, makeEmptyForm());
            autoSaveLabel.value = '';
            activeTab.value = 'report';
            showForm.value = true;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const editDraft = (item) => {
            applyDraftToForm(item);
            autoSaveLabel.value = '';
            activeTab.value = 'report';
            showForm.value = true;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const clearAutosave = async () => {
            if (autoSaveTimer) clearTimeout(autoSaveTimer);
            try { await idbDelete(AUTOSAVE_KEY); } catch (e) {}
            hasAutosave.value = false;
            autosavePreview.value = '';
        };

        const closeFormCancel = async () => {
            await clearAutosave();
            showForm.value = false;
        };

        const checkAutosave = async () => {
            try {
                const temp = await idbGet(AUTOSAVE_KEY);
                if (temp && temp.payload) {
                    hasAutosave.value = true;
                    autosavePreview.value = temp.payload.nama_customer || '';
                } else {
                    hasAutosave.value = false;
                    autosavePreview.value = '';
                }
            } catch (e) {}
        };

        const restoreAutosave = async () => {
            const temp = await idbGet(AUTOSAVE_KEY);
            if (!temp || !temp.payload) return;
            applyDraftToForm(temp.payload);
            autoSaveLabel.value = 'Dipulihkan dari Auto-Save';
            activeTab.value = 'report';
            showForm.value = true;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const discardAutosave = async () => {
            if (!confirm('Buang ketikan sementara yang belum disimpan?')) return;
            await clearAutosave();
        };

        // Auto-save otomatis tiap 1,5 detik saat form sedang terbuka
        watch(form, () => {
            if (!showForm.value) return;
            if (autoSaveTimer) clearTimeout(autoSaveTimer);
            autoSaveTimer = setTimeout(async () => {
                if (!showForm.value) return;
                try {
                    const snap = JSON.parse(JSON.stringify(form));
                    await idbPut({ localId: AUTOSAVE_KEY, updatedAt: Date.now(), payload: snap });
                    if (snap.localId && snap.nama_customer && snap.nama_customer.trim()) {
                        snap.nama_customer = snap.nama_customer.toUpperCase().trim();
                        snap.updatedAt = Date.now();
                        await idbPut(snap);
                        await loadDrafts();
                    }
                    const now = new Date();
                    autoSaveLabel.value = `Auto-save ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                } catch (e) {}
            }, 1500);
        }, { deep: true });

        const loadDrafts = async () => {
            const all = await idbGetAll();
            draftList.value = all.filter(x => x.localId !== AUTOSAVE_KEY);
        };

        const saveDraft = async () => {
            if (!form.nama_customer.trim()) return alert('⚠️ Nama Customer wajib diisi!');
            if (!form.localId) form.localId = 'sl_' + Date.now();
            form.nama_customer = form.nama_customer.toUpperCase().trim();
            form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
            form.updatedAt = Date.now();
            await idbPut(form);
            await clearAutosave();
            await loadDrafts();
            showForm.value = false;
            alert('✅ Draft tersimpan aman di memori perangkat!');
        };

        const deleteDraft = async (id) => {
            if (!confirm('Hapus draft ini dari perangkat?')) return;
            await idbDelete(id);
            await loadDrafts();
        };

        const compressImageToDataUrl = (file, maxDim = 1000, quality = 0.72) => new Promise((resolve, reject) => {
            const rd = new FileReader();
            rd.onload = (ev) => {
                const img = new Image();
                img.onload = () => {
                    let w = img.width, h = img.height;
                    if (w > h && w > maxDim) { h = Math.round((h * maxDim) / w); w = maxDim; }
                    else if (h >= w && h > maxDim) { w = Math.round((w * maxDim) / h); h = maxDim; }
                    const c = document.createElement('canvas'); c.width = w; c.height = h;
                    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    resolve(c.toDataURL('image/jpeg', quality));
                };
                img.onerror = reject; img.src = ev.target.result;
            };
            rd.onerror = reject; rd.readAsDataURL(file);
        });

        const mergeFilesToPdfBase64 = async (files) => {
            const { PDFDocument } = window.PDFLib;
            const merged = await PDFDocument.create();
            for (const f of files) {
                if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
                    const doc = await PDFDocument.load(await f.arrayBuffer());
                    const pgs = await merged.copyPages(doc, doc.getPageIndices());
                    pgs.forEach(p => merged.addPage(p));
                } else if (f.type.startsWith('image/')) {
                    const dataUrl = await compressImageToDataUrl(f, 1300, 0.74);
                    const bin = atob(dataUrl.split(',')[1]);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    const jpg = await merged.embedJpg(bytes);
                    const page = merged.addPage(jpg.width > jpg.height ? [841.89, 595.28] : [595.28, 841.89]);
                    const { width, height } = page.getSize();
                    const ratio = Math.min((width - 40) / jpg.width, (height - 40) / jpg.height);
                    page.drawImage(jpg, { x: (width - jpg.width * ratio) / 2, y: (height - jpg.height * ratio) / 2, width: jpg.width * ratio, height: jpg.height * ratio });
                }
            }
            const outBytes = await merged.save({ useObjectStreams: false });
            let b64 = ''; const chunk = 0x8000;
            for (let i = 0; i < outBytes.length; i += chunk) b64 += String.fromCharCode.apply(null, outBytes.subarray(i, i + chunk));
            return 'data:application/pdf;base64,' + btoa(b64);
        };

        const uploadFotoLokal = async (e) => {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres foto...';
            try {
                for (const f of files) {
                    const dataUrl = await compressImageToDataUrl(f, 1000, 0.72);
                    form.foto_dokumentasi_b64.push(dataUrl);
                }
            } finally { isLoading.value = false; e.target.value = ''; }
        };

        const uploadLampiranLokal = async (e, jenisLamp) => {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            isLoading.value = true; loadingMessage.value = `Mengompres ${jenisLamp} ke PDF...`;
            try {
                form.data_registrasi.lampiran_files_b64[jenisLamp] = await mergeFilesToPdfBase64(files);
                if (!form.data_registrasi.lampiran.includes(jenisLamp)) form.data_registrasi.lampiran.push(jenisLamp);
            } catch (err) { alert('❌ Gagal memproses lampiran.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };

        const uploadKunjunganLokal = async (e) => {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres Form Kunjungan ke PDF...';
            try {
                form.data_kunjungan.scan_file_b64 = await mergeFilesToPdfBase64(files);
                form.data_kunjungan.mode = 'upload';
            } catch (err) { alert('❌ Gagal memproses file Form Kunjungan.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };

        const uploadRegistrasiLokal = async (e) => {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres Form Registrasi ke PDF...';
            try {
                form.data_registrasi.scan_file_b64 = await mergeFilesToPdfBase64(files);
                form.data_registrasi.mode = 'upload';
            } catch (err) { alert('❌ Gagal memproses file Form Registrasi.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };

        // ========================================================
        // 🔥 DIKTE SUARA (VOICE-TO-TEXT BAHASA INDONESIA) 🔥
        // ========================================================
        const toggleVoice = (target) => {
            const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!SR) return alert('⚠️ Browser HP ini belum mendukung fitur Dikte Suara. Coba pakai Chrome.');

            if (activeVoiceTarget.value === target && activeRecognition) {
                try { activeRecognition.stop(); } catch (e) {}
                activeVoiceTarget.value = '';
                return;
            }
            if (activeRecognition) {
                try { activeRecognition.stop(); } catch (e) {}
            }

            try {
                const rec = new SR();
                rec.lang = 'id-ID';
                rec.interimResults = false;
                rec.maxAlternatives = 1;
                activeRecognition = rec;
                activeVoiceTarget.value = target;

                rec.onresult = (event) => {
                    const spoken = (event.results?.[0]?.[0]?.transcript || '').trim();
                    if (!spoken) return;
                    const appendText = (cur, txt) => (cur && String(cur).trim()) ? `${String(cur).trim()} ${txt}` : txt;
                    if (target === 'alamat_visit') form.alamat_visit = appendText(form.alamat_visit, spoken);
                    else if (target === 'kunjungan_note') form.data_kunjungan.note = appendText(form.data_kunjungan.note, spoken);
                    else if (target in form.data_survey_report) form.data_survey_report[target] = appendText(form.data_survey_report[target], spoken);
                };
                rec.onerror = () => { activeVoiceTarget.value = ''; };
                rec.onend = () => { activeVoiceTarget.value = ''; };
                rec.start();
            } catch (err) {
                activeVoiceTarget.value = '';
                alert('❌ Gagal menyalakan mikrofon.');
            }
        };

        const applyListFormat = (fieldKey, mode) => {
            const raw = String(form.data_survey_report[fieldKey] || '');
            if (!raw.trim()) { form.data_survey_report[fieldKey] = mode === 'bullet' ? '• ' : (mode === 'number' ? '1. ' : ''); return; }
            let n = 1;
            form.data_survey_report[fieldKey] = raw.split('\n').map(l => {
                const c = l.replace(/^\s*(?:•|-|\*|\d+\.)\s*/, '').replace(/^['`’]+\s*/, '');
                if (!c.trim()) return '';
                return mode === 'bullet' ? `• ${c}` : (mode === 'number' ? `${n++}. ${c}` : c);
            }).join('\n');
        };

        const handleListEnter = (e, fieldKey) => {
            const el = e.target, val = String(form.data_survey_report[fieldKey] || '');
            const start = el.selectionStart, end = el.selectionEnd;
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const cur = val.slice(lineStart, start);
            const nm = cur.match(/^(\s*)(\d+)\.\s(.*)$/), bm = cur.match(/^(\s*)(•|-)\s(.*)$/);
            if (!nm && !bm) return;
            e.preventDefault();
            let ins = '', from = start;
            if (nm) { if (!nm[3].trim()) from = lineStart; else ins = `\n${nm[1]}${parseInt(nm[2],10)+1}. `; }
            else { if (!bm[3].trim()) from = lineStart; else ins = `\n${bm[1]}${bm[2]} `; }
            form.data_survey_report[fieldKey] = val.slice(0, from) + ins + val.slice(end);
            setTimeout(() => { el.selectionStart = el.selectionEnd = from + ins.length; }, 0);
        };

        // ========================================================
        // 🔥 PREVIEW FILE PDF LOKAL (SCAN & LAMPIRAN DI HP) 🔥
        // ========================================================
        const dataUrlToUint8Array = (dataUrl) => {
            const b64 = String(dataUrl).split(',')[1] || '';
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes;
        };

        const previewLocalPdf = async (b64DataUrl, fileName = 'Dokumen.pdf') => {
            if (!b64DataUrl) return;
            try {
                const bytes = dataUrlToUint8Array(b64DataUrl);
                const blob = new Blob([bytes], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const win = window.open(url, '_blank');
                if (!win) {
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                }
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            } catch (err) {
                alert('❌ Gagal membuka file PDF: ' + err.message);
            }
        };

        // ========================================================
        // 🔥 MESIN CETAK & SHARE PDF LANGSUNG DARI HP (OFFLINE) 🔥
        // ========================================================
        const fmtTglSurvey = (tglStr, denganHari = false) => {
            if (!tglStr) return '-';
            const clean = String(tglStr).split('T')[0];
            const p = clean.split('-');
            if (p.length !== 3) return clean;
            const bln = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
            const hari = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
            const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
            const tglTeks = `${p[2]} ${bln[Number(p[1]) - 1] || p[1]} ${p[0]}`;
            return denganHari ? `${hari[dt.getDay()]}, ${tglTeks}` : tglTeks;
        };

        const chk = (cond) => cond ? '[X]' : '[  ]';

        const loadImgEl = (url) => new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        });

        const buildHangingIndentHooks = (doc, colWidthMm, targetColIdx = 0) => ({
            didParseCell: (data) => {
                if (data.section !== 'body' || data.column.index !== targetColIdx) return;
                const rawObj = data.cell.raw;
                const raw = (rawObj && typeof rawObj === 'object' && 'content' in rawObj)
                    ? String(rawObj.content || '')
                    : (Array.isArray(rawObj) ? rawObj.join('\n') : String(rawObj || ''));

                if (!/^\s*(?:•|-|\d+\.)\s+/m.test(raw)) return;

                const fontSize = data.cell.styles.fontSize || 8;
                const fontName = data.cell.styles.font || 'helvetica';
                const fontStyle = data.cell.styles.fontStyle || 'normal';
                doc.setFont(fontName, fontStyle);
                doc.setFontSize(fontSize);

                const padL = data.cell.padding('left');
                const padR = data.cell.padding('right');
                const maxW = Math.max(20, colWidthMm - padL - padR);
                const indentW = 5.5;
                const parsedLines = [];

                raw.split('\n').forEach((line) => {
                    const m = line.match(/^\s*(•|-|\d+\.)\s+(.*)$/);
                    if (m) {
                        const marker = m[1];
                        const bodyText = m[2].replace(/^['`’]+\s*/, '');
                        const wrapped = doc.splitTextToSize(bodyText || ' ', maxW - indentW);
                        wrapped.forEach((wLine, idx) => {
                            parsedLines.push({ marker: idx === 0 ? marker : '', text: wLine, indented: true });
                        });
                    } else {
                        const wrapped = doc.splitTextToSize(line || ' ', maxW);
                        wrapped.forEach((wLine) => {
                            parsedLines.push({ marker: '', text: wLine, indented: false });
                        });
                    }
                });

                data.cell._hangingLines = parsedLines;
                data.cell._indentW = indentW;
                data.cell.text = parsedLines.map(() => ' ');
            },
            didDrawCell: (data) => {
                if (data.section !== 'body' || !data.cell._hangingLines) return;
                const lines = data.cell._hangingLines;
                const indentW = data.cell._indentW || 5.5;
                const fontSize = data.cell.styles.fontSize || 8;
                const fontName = data.cell.styles.font || 'helvetica';
                const fontStyle = data.cell.styles.fontStyle || 'normal';
                const factor = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15;
                const lineH = (fontSize * factor) / doc.internal.scaleFactor;
                const startX = data.cell.x + data.cell.padding('left');
                let curY = data.cell.y + data.cell.padding('top') + (fontSize / doc.internal.scaleFactor) * 0.85;

                doc.setFont(fontName, fontStyle);
                doc.setFontSize(fontSize);
                doc.setTextColor(0, 0, 0);

                lines.forEach((ln) => {
                    if (ln.marker) doc.text(ln.marker, startX, curY);
                    doc.text(ln.text, ln.indented ? startX + indentW : startX, curY);
                    curY += lineH;
                });
            }
        });

        const renderSurveyReportPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const rep = src.data_survey_report || {};
            const v = (val) => (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '-';

            doc.setTextColor(0, 0, 0);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
            doc.text('SURVEY REPORT', 105, 16, { align: 'center' });
            doc.setLineWidth(0.5); doc.line(80, 18, 130, 18);

            doc.autoTable({
                startY: 22, margin: { left: 14, right: 14 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold', fillColor: [245, 245, 245] }, 1: { cellWidth: 136 } },
                body: [
                    ['CUSTOMER', `${v(src.nama_customer).toUpperCase()}${src.kode_customer && src.kode_customer !== '-' ? ' (' + src.kode_customer + ')' : ''}`],
                    ['ALAMAT VISIT', v(src.alamat_visit)],
                    ['TANGGAL VISIT', fmtTglSurvey(src.tanggal_visit, true)],
                    ['PIC CUSTOMER (Nama & Posisi)', v(src.pic_customer)],
                    ['SURVEYOR', v(src.surveyor_name).toUpperCase()]
                ]
            });

            const perf = rep.performa_pembayaran_buyer || '';
            const perfText = `${chk(perf === 'Baik')} Baik (OD <= 7 hr)   ${chk(perf === 'Fair')} Fair (7 < OD < 30 hr)   ${chk(perf === 'Buruk')} Buruk (OD >= 30 hr)` +
                (rep.performa_pembayaran_ket ? `\nCatatan: ${rep.performa_pembayaran_ket}` : '');

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 4, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.8, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], valign: 'middle' },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 },
                columnStyles: { 0: { cellWidth: 74, fontStyle: 'bold' }, 1: { cellWidth: 108 } },
                head: [[{ content: 'HASIL INVESTIGASI OPERASIONAL', colSpan: 2 }]],
                body: [
                    ['Line of biz', v(rep.line_of_biz)],
                    ['Lama Operasional (bukan tahun berdiri, kecuali sama)', v(rep.lama_operasional)],
                    ['Status Kepemilikan (Kantor/Pabrik/Gudang/Lokasi Usaha)', v(rep.status_kepemilikan)],
                    ['Perkiraan modal (Modal disetor)', v(rep.perkiraan_modal)],
                    ['Perkiraan total asset', v(rep.perkiraan_total_asset)],
                    ['Pemegang saham mayoritas', v(rep.pemegang_saham_mayoritas)],
                    ['Jumlah Karyawan', v(rep.jumlah_karyawan)],
                    ['Merk produk', v(rep.merk_produk)],
                    ['Wilayah Pemasaran', v(rep.wilayah_pemasaran)],
                    ['Pembeli utama & % kontribusi (Distributor/End user)', v(rep.pembeli_utama)],
                    ['Industri Pembeli (satu/beberapa industri)', v(rep.industri_pembeli)],
                    ['TOP untuk Pembeli', v(rep.top_untuk_pembeli)],
                    ['Performa pembayaran buyer', perfText],
                    ['Nilai (klaim) omzet penjualan / bulan', v(rep.omzet_per_bulan)],
                    ['Kapasitas maksimal produksi / bulan', v(rep.kapasitas_produksi)],
                    ['Jumlah mesin produksi', v(rep.jumlah_mesin)],
                    ['Utilisasi Produksi / bulan (Kg/Pcs/Ton)', v(rep.utilisasi_produksi)],
                    ['Harga jual produk', v(rep.harga_jual_produk)],
                    ['Posisi produk Customer di pasar', v(rep.posisi_produk_pasar)],
                    ['Tren penjualan (YoY & % kenaikan/penurunan)', v(rep.tren_penjualan)],
                    ['Bahan baku utama (Jenis bahan)', v(rep.bahan_baku_utama)],
                    ['Konsumsi bahan baku utama / bulan', v(rep.konsumsi_bahan_baku)],
                    ['Harga bahan baku utama (per kg/ton/box/dll)', v(rep.harga_bahan_baku)],
                    ['Kontribusi produk Pura thd kebutuhan bahan baku / bln', v(rep.kontribusi_produk_pura)],
                    ['Supplier Utama', v(rep.supplier_utama)]
                ],
                ...buildHangingIndentHooks(doc, 108, 1)
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 5, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], valign: 'middle' },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 },
                columnStyles: { 0: { cellWidth: 74, fontStyle: 'bold' }, 1: { cellWidth: 108 } },
                head: [[{ content: 'TRANSAKSI DENGAN PURA', colSpan: 2 }]],
                body: [
                    ['Alamat pengiriman barang (jika beda dgn NPWP/SAKTI & status gudang)', v(rep.alamat_pengiriman)],
                    ['PIC Customer untuk konfirmasi invoice & pengaturan pembayaran', v(rep.pic_invoice_bayar)],
                    ['Hari khusus penerimaan invoice (apabila ada)', v(rep.hari_khusus_invoice)],
                    ['Dokumen penagihan (Syarat dokumen penagihan)', v(rep.dokumen_penagihan)],
                    ['Detail TOP (STI/STB/Tgl atau hari khusus apabila ada)', v(rep.detail_top)],
                    ['Metode pembayaran (Transfer/Giro/SKBDN/dll)', v(rep.metode_pembayaran)]
                ]
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 5, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 },
                head: [['HASIL OBSERVASI (Kegiatan operasional Pabrik, Kantor, Gudang ketika Visit)']],
                body: [[{ content: v(rep.observasi), styles: { minCellHeight: 22 } }]],
                ...buildHangingIndentHooks(doc, 182, 0)
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 4, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 },
                head: [['INFORMASI TAMBAHAN (apabila ada)']],
                body: [[{ content: v(rep.informasi_tambahan), styles: { minCellHeight: 16 } }]],
                ...buildHangingIndentHooks(doc, 182, 0)
            });

            let yTtd = doc.lastAutoTable.finalY + 10;
            if (yTtd + 30 > 285) { doc.addPage('a4', 'portrait'); yTtd = 22; }
            doc.setFontSize(8.5); doc.setFont('helvetica', 'normal');
            doc.text('TTD Surveyor,', 162, yTtd, { align: 'center' });
            const sigImg = src.ttd_surveyor || profile.ttd;
            if (sigImg) {
                try { doc.addImage(sigImg, 'PNG', 147, yTtd + 3, 30, 15, undefined, 'FAST'); } catch (e) {}
            }
            doc.setFont('helvetica', 'bold');
            doc.text(`( ${v(src.surveyor_name || profile.name).toUpperCase()} )`, 162, yTtd + 23, { align: 'center' });
        };

        const renderKunjunganPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const k = src.data_kunjungan || {};
            const v = (val) => (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '';

            doc.setTextColor(0, 0, 0);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
            doc.text('PURA GROUP', 15, 16);
            doc.setFontSize(14);
            doc.text('FORM KUNJUNGAN KE CUSTOMER', 105, 24, { align: 'center' });
            doc.setLineWidth(0.5); doc.line(60, 26, 150, 26);

            doc.autoTable({
                startY: 31, margin: { left: 15, right: 15 }, theme: 'plain',
                styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.5, textColor: [0, 0, 0] },
                columnStyles: { 0: { cellWidth: 34, fontStyle: 'bold' }, 1: { cellWidth: 4 }, 2: { cellWidth: 142 } },
                body: [
                    ['Hari / Tanggal', ':', fmtTglSurvey(src.tanggal_visit, true)],
                    ['Nama Customer', ':', `${v(src.nama_customer).toUpperCase()}${src.kode_customer && src.kode_customer !== '-' ? ' (' + src.kode_customer + ')' : ''}`],
                    ['Alamat', ':', v(src.alamat_visit) || '-']
                ]
            });

            const listBertemu = Array.isArray(k.bertemu_dengan) ? k.bertemu_dengan : [{}, {}, {}];
            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 5, margin: { left: 15, right: 15 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.2, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
                columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 66 }, 2: { cellWidth: 54 }, 3: { cellWidth: 48 } },
                head: [
                    [{ content: 'BERTEMU DENGAN (PIHAK CUSTOMER)', colSpan: 4, styles: { halign: 'left' } }],
                    ['No', 'Nama', 'Jabatan', 'No. Handphone']
                ],
                body: [0, 1, 2].map(i => [String(i + 1), v(listBertemu[i]?.nama), v(listBertemu[i]?.jabatan), v(listBertemu[i]?.hp)])
            });

            const listTeam = Array.isArray(k.team_kunjungan) ? k.team_kunjungan : [{}, {}, {}];
            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 5, margin: { left: 15, right: 15 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.2, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
                columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 66 }, 2: { cellWidth: 54 }, 3: { cellWidth: 48 } },
                head: [
                    [{ content: 'TEAM KUNJUNGAN (PURA GROUP)', colSpan: 4, styles: { halign: 'left' } }],
                    ['No', 'Nama', 'Jabatan', 'No. Handphone']
                ],
                body: [0, 1, 2].map(i => [String(i + 1), v(listTeam[i]?.nama), v(listTeam[i]?.jabatan), v(listTeam[i]?.hp)])
            });

            const mek = Array.isArray(k.mekanisme_pembayaran) ? k.mekanisme_pembayaran : [];
            const mekStr = `${chk(mek.includes('Transfer'))} Transfer    ${chk(mek.includes('Cover Giro'))} Cover Giro    ${chk(mek.includes('Bayar Cash Via Bank'))} Bayar Cash Via Bank`;
            const topStr = k.permohonan_top_hari
                ? `${k.permohonan_top_hari} Hari setelah terima ${k.permohonan_top_dasar || 'Barang / Invoice'}`
                : `........ Hari setelah terima ${k.permohonan_top_dasar || 'Barang / Invoice'}`;

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 6, margin: { left: 15, right: 15 }, theme: 'grid',
                styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.5, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
                headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left' },
                columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' }, 1: { cellWidth: 128 } },
                head: [[{ content: 'PERMOHONAN TOP & PAYMENT STATEMENT', colSpan: 2 }]],
                body: [
                    [{ content: 'Pernyataan pembayaran yang menyatakan bahwa ini mewakili perusahaan / perorangan dalam Hal Permohonan Tempo Pembayaran (TOP) selaku Customer / pembeli kepada PT. PURA BARUTAMA selaku Supplier / penjual:', colSpan: 2, styles: { fontStyle: 'italic', fontSize: 8 } }],
                    ['Permohonan TOP', topStr],
                    ['Mekanisme Pembayaran', mekStr],
                    ['Jadwal Pick-Up Giro', v(k.jadwal_pickup_giro) || '-'],
                    ['Note', { content: v(k.note) || '-', styles: { minCellHeight: 16 } }]
                ]
            });

            let ySig = doc.lastAutoTable.finalY + 14;
            if (ySig + 42 > 285) { doc.addPage('a4', 'portrait'); ySig = 25; }
            doc.setFontSize(9); doc.setFont('helvetica', 'bold');
            doc.text('PT. PURA BARUTAMA', 55, ySig, { align: 'center' });
            doc.text('CUSTOMER', 155, ySig, { align: 'center' });
            const sigImg = src.ttd_surveyor || profile.ttd;
            if (sigImg) {
                try { doc.addImage(sigImg, 'PNG', 40, ySig + 4, 30, 15, undefined, 'FAST'); } catch (e) {}
            }
            doc.text(`( ${v(src.surveyor_name || profile.name).toUpperCase() || '..............................'} )`, 55, ySig + 25, { align: 'center' });
            doc.text(`( ${v(listBertemu[0]?.nama).toUpperCase() || '..............................'} )`, 155, ySig + 25, { align: 'center' });

            doc.setFontSize(7.5); doc.setFont('helvetica', 'italic');
            doc.text('Keterangan:', 15, ySig + 36);
            doc.text('1. Izin kunjungan setelah Konfirmasi dengan Pihak Customer dan diketahui sales atau admin sales', 15, ySig + 40);
            doc.text('2. Customer menandatangani dan memberikan stempel perusahaan sebagai Bukti Kunjungan', 15, ySig + 44);
        };

        const renderRegistrasiPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const r = src.data_registrasi || {};
            const v = (val) => (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '-';

            doc.setTextColor(0, 0, 0);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
            doc.text('FORM REGISTRASI / UPDATE CUSTOMER', 105, 14, { align: 'center' });
            doc.setFontSize(8); doc.setFont('helvetica', 'normal');
            doc.text(`Tanggal: ${fmtTglSurvey(src.tanggal_visit)}`, 14, 20);
            doc.text(`${chk(r.jenis_pengajuan === 'Customer Baru')} Customer Baru     ${chk(r.jenis_pengajuan === 'Update data/informasi')} Update data / informasi`, 196, 20, { align: 'right' });

            const tblStyle = { font: 'helvetica', fontSize: 7.5, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], valign: 'middle' };
            const headStyle = { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 8 };

            doc.autoTable({
                startY: 23, margin: { left: 14, right: 14 }, theme: 'grid', styles: tblStyle, headStyles: headStyle,
                columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold' }, 1: { cellWidth: 76 }, 2: { cellWidth: 26, fontStyle: 'bold' }, 3: { cellWidth: 38 } },
                head: [[{ content: 'INFORMASI UMUM', colSpan: 4 }]],
                body: [
                    ['Nama Customer', v(src.nama_customer).toUpperCase(), 'Kode Customer', v(src.kode_customer).toUpperCase()],
                    ['Jenis Usaha', { content: v(r.jenis_usaha), colSpan: 3 }],
                    ['Alamat Kantor (HO)', v(r.alamat_kantor), 'Kota', v(r.kota_kantor)],
                    ['Alamat Kirim Barang', { content: v(r.alamat_kirim_barang), colSpan: 3 }],
                    ['Alamat Kirim Invoice', { content: v(r.alamat_kirim_invoice), colSpan: 3 }]
                ]
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 3, margin: { left: 14, right: 14 }, theme: 'grid', styles: tblStyle, headStyles: headStyle,
                columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold' }, 1: { cellWidth: 52 }, 2: { cellWidth: 38, fontStyle: 'bold' }, 3: { cellWidth: 50 } },
                head: [[{ content: 'INFORMASI PERUSAHAAN & PEMILIK', colSpan: 4 }]],
                body: [
                    ['Presiden Direktur', v(r.presiden_direktur), 'PIC Purchasing', v(r.pic_purchasing)],
                    ['PIC Keuangan', v(r.pic_keuangan), 'PIC Admin', v(r.pic_admin)],
                    ['NPWP / (SPPKP)', v(r.npwp_sppkp), 'Telepon', v(r.telepon)],
                    ['Email Perusahaan', v(r.email_perusahaan), 'Nama Pemilik / Owner', v(r.nama_pemilik)],
                    ['No. HP Pemilik', v(r.hp_pemilik), 'NIK Pemilik', v(r.nik_pemilik)]
                ]
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 3, margin: { left: 14, right: 14 }, theme: 'grid', styles: tblStyle, headStyles: headStyle,
                columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold' }, 1: { cellWidth: 52 }, 2: { cellWidth: 38, fontStyle: 'bold' }, 3: { cellWidth: 50 } },
                head: [[{ content: 'INFORMASI ORDER', colSpan: 4 }]],
                body: [
                    ['Detail Order / PO', { content: v(r.detail_order_po), colSpan: 3 }],
                    ['Nilai Order / PO', v(r.nilai_order_po), 'TOP Order', v(r.top_order)],
                    ['Via Bank', { content: v(r.via_bank), colSpan: 3 }]
                ]
            });

            const lp = Array.isArray(r.lampiran) ? r.lampiran : [];
            const lampPairs = [
                ['Copy Akte Perusahaan', 'Copy KK (customer perorangan)'],
                ['Copy SIUP / TDP', 'Copy Surat keterangan Merk'],
                ['Copy NPWP Perusahaan', 'Copy NPWP Pribadi'],
                ['Copy SPPKP / SKT', 'Laporan/Informasi Keuangan: Sendiri/ Parent co.'],
                ['Copy KTP Pemilik / Direktur', 'Rekening Koran']
            ];
            doc.autoTable({
                startY: doc.lastAutoTable.finalY + 3, margin: { left: 14, right: 14 }, theme: 'grid', styles: tblStyle, headStyles: headStyle,
                columnStyles: { 0: { cellWidth: 91 }, 1: { cellWidth: 91 } },
                head: [[{ content: 'LAMPIRAN KELENGKAPAN DATA', colSpan: 2 }]],
                body: [
                    ...lampPairs.map(([a, b]) => [`${chk(lp.includes(a))} ${a}`, `${chk(lp.includes(b))} ${b}`]),
                    [{ content: `Catatan: ${v(r.catatan)}`, colSpan: 2 }]
                ]
            });

            let yTtd = doc.lastAutoTable.finalY + 8;
            if (yTtd + 28 > 286) { doc.addPage('a4', 'portrait'); yTtd = 20; }
            doc.setFontSize(8); doc.setFont('helvetica', 'normal');
            doc.text('Diajukan oleh,', 162, yTtd, { align: 'center' });
            const sigImg = src.ttd_surveyor || profile.ttd;
            if (sigImg) {
                try { doc.addImage(sigImg, 'PNG', 147, yTtd + 2, 30, 14, undefined, 'FAST'); } catch (e) {}
            }
            doc.setFont('helvetica', 'bold');
            doc.text(`( ${v(r.diajukan_oleh || src.surveyor_name || profile.name).toUpperCase()} )`, 162, yTtd + 20, { align: 'center' });
        };

        const renderDokumentasiPdf = async (doc, src, isFirstPage) => {
            const fotos = Array.isArray(src.foto_dokumentasi_b64) ? src.foto_dokumentasi_b64.filter(Boolean) : [];
            if (fotos.length === 0) return false;

            const v = (val) => (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '-';
            const totalPages = Math.ceil(fotos.length / 4);

            for (let pIdx = 0; pIdx < totalPages; pIdx++) {
                if (!isFirstPage || pIdx > 0) doc.addPage('a4', 'portrait');

                doc.setTextColor(0, 0, 0);
                doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
                doc.text('DOKUMENTASI CUSTOMER', 105, 16, { align: 'center' });

                const frameX = 14, frameY = 21, frameW = 182, frameH = 258, headerH = 38;
                doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.35);
                doc.rect(frameX, frameY, frameW, frameH);
                doc.line(frameX, frameY + headerH, frameX + frameW, frameY + headerH);

                doc.setFontSize(9); doc.setFont('helvetica', 'normal');
                const lblX = frameX + 4, sepX = frameX + 44, valX = frameX + 48, maxValW = frameW - 52;
                let curY = frameY + 7.5;

                const drawInfoRow = (label, textVal, maxLines = 1) => {
                    doc.text(label, lblX, curY);
                    doc.text(':', sepX, curY);
                    const lines = doc.splitTextToSize(textVal, maxValW).slice(0, maxLines);
                    doc.text(lines, valX, curY);
                    curY += Math.max(1, lines.length) * 4.8 + 2.2;
                };
                drawInfoRow('CUSTOMER', v(src.nama_customer).toUpperCase(), 1);
                drawInfoRow('ALAMAT VISIT', v(src.alamat_visit), 2);
                drawInfoRow('TANGGAL VISIT', fmtTglSurvey(src.tanggal_visit), 1);
                drawInfoRow('PIC OF CUSTOMER', v(src.pic_customer), 1);

                const chunk = fotos.slice(pIdx * 4, pIdx * 4 + 4);
                const padX = 6, padY = 6, gapX = 6, gapY = 8;
                const cellW = (frameW - padX * 2 - gapX) / 2;
                const cellH = (frameH - headerH - padY * 2 - gapY) / 2;

                for (let i = 0; i < chunk.length; i++) {
                    const col = i % 2, row = Math.floor(i / 2);
                    const boxX = frameX + padX + col * (cellW + gapX);
                    const boxY = frameY + headerH + padY + row * (cellH + gapY);
                    const imgEl = await loadImgEl(chunk[i]);
                    if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                        const ratio = Math.min(cellW / imgEl.naturalWidth, cellH / imgEl.naturalHeight);
                        const drawW = imgEl.naturalWidth * ratio, drawH = imgEl.naturalHeight * ratio;
                        try {
                            doc.addImage(imgEl, 'JPEG', boxX + (cellW - drawW) / 2, boxY + (cellH - drawH) / 2, drawW, drawH, undefined, 'FAST');
                        } catch (e) {}
                    }
                }

                if (totalPages > 1) {
                    doc.setFontSize(7.5); doc.setFont('helvetica', 'italic');
                    doc.text(`Halaman ${pIdx + 1} dari ${totalPages}`, frameX + frameW, frameY + frameH + 5, { align: 'right' });
                }
            }
            return true;
        };

        const cetakPdfLapangan = async (rowData = null, jenisForm = 'all') => {
            if (!window.jspdf) return alert('Library jsPDF belum termuat!');
            const src = rowData || form;
            if (!src.nama_customer || !String(src.nama_customer).trim()) {
                return alert('⚠️ Nama Customer wajib diisi dulu!');
            }

            if (!rowData) {
                const lanjut = confirm(
                    '⚠️ PERHATIAN SEBELUM DOWNLOAD PDF!\n\n' +
                    'Mengunduh PDF HANYA membuat file laporan untuk dibaca/dikirim WA, BELUM mengirim data ke Database Kantor.\n\n' +
                    '• Klik [OK] untuk otomatis menyimpan Draft di HP lalu lanjut Download PDF.\n' +
                    '• Setelah selesai, jangan lupa klik tombol "Simpan & Export ke Kantor (.JSON)".'
                );
                if (!lanjut) return;

                if (!form.localId) form.localId = 'sl_' + Date.now();
                form.nama_customer = form.nama_customer.toUpperCase().trim();
                form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
                form.updatedAt = Date.now();
                await idbPut(form);
                await loadDrafts();
            }

            isLoading.value = true;
            loadingMessage.value = 'Menyiapkan dokumen PDF...';

            try {
                const kunjScanB64 = (src.data_kunjungan?.mode === 'upload' && src.data_kunjungan?.scan_file_b64)
                    ? src.data_kunjungan.scan_file_b64
                    : '';
                const regScanB64 = (src.data_registrasi?.mode === 'upload' && src.data_registrasi?.scan_file_b64)
                    ? src.data_registrasi.scan_file_b64
                    : '';

                const safeCust = String(src.nama_customer).replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').substring(0, 35);
                const tglClean = String(src.tanggal_visit || today).split('T')[0].split('-').reverse().join('_');
                const labelMap = {
                    report: 'Survey_Report',
                    kunjungan: 'Form_Kunjungan',
                    registrasi: 'Form_Registrasi',
                    dokumentasi: 'Dokumentasi_Customer',
                    all: 'Paket_Survey_Lengkap'
                };
                const fileName = `${labelMap[jenisForm] || 'Survey'}_${safeCust}_${tglClean}.pdf`;

                let finalBlob = null;

                if (jenisForm === 'kunjungan' && kunjScanB64) {
                    finalBlob = new Blob([dataUrlToUint8Array(kunjScanB64)], { type: 'application/pdf' });
                } else if (jenisForm === 'registrasi' && regScanB64) {
                    const lampList = Object.values(src.data_registrasi?.lampiran_files_b64 || {})
                        .filter((b) => typeof b === 'string' && b.includes('base64,'));
                    if (lampList.length > 0 && window.PDFLib) {
                        loadingMessage.value = `Menggabungkan Form Registrasi & ${lampList.length} lampiran PDF...`;
                        const { PDFDocument } = window.PDFLib;
                        const mergedDoc = await PDFDocument.create();
                        for (const b64Pdf of [regScanB64, ...lampList]) {
                            try {
                                const lDoc = await PDFDocument.load(dataUrlToUint8Array(b64Pdf));
                                const lPages = await mergedDoc.copyPages(lDoc, lDoc.getPageIndices());
                                lPages.forEach((p) => mergedDoc.addPage(p));
                            } catch (e) {}
                        }
                        finalBlob = new Blob([await mergedDoc.save({ useObjectStreams: false })], { type: 'application/pdf' });
                    } else {
                        finalBlob = new Blob([dataUrlToUint8Array(regScanB64)], { type: 'application/pdf' });
                    }
                } else {
                    const { jsPDF } = window.jspdf;
                    const doc = new jsPDF('portrait', 'mm', 'a4');
                    let firstPage = true;

                    if (jenisForm === 'report' || jenisForm === 'all') {
                        renderSurveyReportPdf(doc, src, firstPage);
                        firstPage = false;
                    }
                    if ((jenisForm === 'kunjungan' || jenisForm === 'all') && !kunjScanB64) {
                        renderKunjunganPdf(doc, src, firstPage);
                        firstPage = false;
                    }
                    if ((jenisForm === 'registrasi' || jenisForm === 'all') && !regScanB64) {
                        renderRegistrasiPdf(doc, src, firstPage);
                        firstPage = false;
                    }
                    if (jenisForm === 'dokumentasi' || jenisForm === 'all') {
                        const adaFoto = await renderDokumentasiPdf(doc, src, firstPage);
                        if (adaFoto) firstPage = false;
                        else if (jenisForm === 'dokumentasi') {
                            isLoading.value = false;
                            return alert('⚠️ Belum ada foto dokumentasi pada draft ini!');
                        }
                    }

                    finalBlob = doc.output('blob');

                    const extraB64List = [];
                    if (jenisForm === 'all' && kunjScanB64) extraB64List.push(kunjScanB64);
                    if (jenisForm === 'all' && regScanB64) extraB64List.push(regScanB64);
                    const lampMap = src.data_registrasi?.lampiran_files_b64 || {};
                    if (jenisForm === 'registrasi' || jenisForm === 'all') {
                        Object.values(lampMap).forEach((b) => {
                            if (typeof b === 'string' && b.includes('base64,')) extraB64List.push(b);
                        });
                    }

                    if (extraB64List.length > 0 && window.PDFLib) {
                        loadingMessage.value = `Menggabungkan ${extraB64List.length} lampiran PDF...`;
                        const { PDFDocument } = window.PDFLib;
                        const mergedDoc = await PDFDocument.create();
                        const mainDoc = await PDFDocument.load(doc.output('arraybuffer'));
                        const mainPages = await mergedDoc.copyPages(mainDoc, mainDoc.getPageIndices());
                        mainPages.forEach((p) => mergedDoc.addPage(p));

                        for (const b64Pdf of extraB64List) {
                            try {
                                const lDoc = await PDFDocument.load(dataUrlToUint8Array(b64Pdf));
                                const lPages = await mergedDoc.copyPages(lDoc, lDoc.getPageIndices());
                                lPages.forEach((p) => mergedDoc.addPage(p));
                            } catch (e) {}
                        }
                        const mergedBytes = await mergedDoc.save({ useObjectStreams: false });
                        finalBlob = new Blob([mergedBytes], { type: 'application/pdf' });
                    }
                }

                isLoading.value = false;

                const filePdf = new File([finalBlob], fileName, { type: 'application/pdf' });
                if (navigator.canShare && navigator.canShare({ files: [filePdf] })) {
                    try {
                        await navigator.share({ files: [filePdf], title: fileName });
                        return;
                    } catch (err) {
                        if (err && err.name === 'AbortError') return;
                    }
                }

                const url = URL.createObjectURL(finalBlob);
                const a = document.createElement('a');
                a.href = url; a.download = fileName;
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 10000);
            } catch (err) {
                isLoading.value = false;
                console.error('Gagal cetak PDF:', err);
                alert('❌ Gagal membuat PDF: ' + err.message);
            }
        };

        const exportPaket = async (item) => {
            const copyItem = JSON.parse(JSON.stringify(item));
            copyItem.ttd_surveyor = copyItem.ttd_surveyor || profile.ttd || null;
            copyItem.exportedAt = Date.now();

            if (copyItem.localId) {
                await idbPut(copyItem);
                if (form.localId === copyItem.localId) form.exportedAt = copyItem.exportedAt;
                await loadDrafts();
            }

            const safeName = String(copyItem.nama_customer || 'Customer').replace(/[^a-zA-Z0-9]/g, '_').substring(0, 35);
            const fname = `Survey_${safeName}_${copyItem.tanggal_visit}.json`;
            const payload = JSON.stringify({ app: 'PURA_SURVEY_LAPANGAN', version: 1, paket: copyItem });
            const blob = new Blob([payload], { type: 'application/json' });
            const file = new File([blob], fname, { type: 'application/json' });

            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({ files: [file], title: fname, text: `Paket Survey: ${copyItem.nama_customer}` });
                    return;
                } catch (e) { if (e && e.name === 'AbortError') return; }
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = fname;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        };

        const saveAndExportKantor = async () => {
            if (!form.nama_customer.trim()) return alert('⚠️ Nama Customer wajib diisi dulu!');
            if (!form.localId) form.localId = 'sl_' + Date.now();
            form.nama_customer = form.nama_customer.toUpperCase().trim();
            form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
            form.updatedAt = Date.now();
            await idbPut(form);
            await clearAutosave();
            await loadDrafts();
            await exportPaket(JSON.parse(JSON.stringify(form)));
        };

        const importPaketHp = async (e) => {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            isLoading.value = true;
            loadingMessage.value = 'Membuka file .JSON...';
            let sukses = 0;
            try {
                for (const f of files) {
                    try {
                        const parsed = JSON.parse(await f.text());
                        const pkt = parsed.paket || parsed;
                        if (!pkt || !pkt.nama_customer) continue;
                        if (!pkt.localId || pkt.localId === AUTOSAVE_KEY) pkt.localId = 'sl_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
                        pkt.updatedAt = Date.now();
                        await idbPut(pkt);
                        sukses++;
                    } catch (errFile) {}
                }
                await loadDrafts();
                alert(sukses > 0 ? `✅ Berhasil membuka ${sukses} file draft .JSON ke perangkat ini!` : '⚠️ File bukan paket Survey .JSON yang valid.');
            } finally {
                isLoading.value = false;
                e.target.value = '';
            }
        };

        onMounted(async () => {
            if (isDark.value) document.documentElement.classList.add('dark');
            applyThemeClass(activeTheme.value);
            await loadDrafts();
            await checkAutosave();
            if (!profile.name) openProfileModal();
        });

        return {
            isDark, toggleDark, isLoading, loadingMessage, showForm, activeTab, draftList, searchDraft, filteredDraftList, draftStats,
            themeList, activeTheme, showThemePicker, setTheme, formProgress, goNextTab, goPrevTab,
            showProfileModal, profile, saveProfile, openProfileModal, hasDrawnSig, startSigDraw, moveSigDraw, endSigDraw, clearTtdCanvas, uploadTtdProfile,
            hasAutosave, autosavePreview, autoSaveLabel, restoreAutosave, discardAutosave, closeFormCancel,
            activeVoiceTarget, toggleVoice, formatShortTime, previewLocalPdf, importPaketHp,
            reportFieldsPart1, reportFieldsPart2, regFields, daftarLampiran, form, openNewForm, editDraft, saveDraft, deleteDraft,
            uploadFotoLokal, uploadLampiranLokal, uploadKunjunganLokal, uploadRegistrasiLokal, applyListFormat, handleListEnter,
            cetakPdfLapangan, exportPaket, saveAndExportKantor
        };
    }
}).mount('#app');

// =========================================================
// 1. CEK UPDATE OTOMATIS DARI sw.js DI GITHUB (ANTI-CACHE)
// =========================================================
const SL_VER_KEY = 'pura_survey_lapangan_version';

if (navigator.onLine) {
    fetch('./sw.js?t=' + Date.now(), { cache: 'no-store' })
        .then((r) => r.text())
        .then((txt) => {
            const mVer = txt.match(/CACHE_NAME\s*=\s*['"]survey-lapangan-(.*?)['"]/);
            const mDate = txt.match(/CACHE_DATE\s*=\s*['"](.*?)['"]/);
            if (!mVer) return;

            const latestVer = mVer[1].trim();
            const latestDate = mDate ? mDate[1].trim() : '-';

            const tempelVersi = () => {
                document.querySelectorAll('.sl-version-text').forEach((el) => el.textContent = latestVer);
                document.querySelectorAll('.sl-date-text').forEach((el) => el.textContent = latestDate);
            };
            tempelVersi();
            setTimeout(tempelVersi, 600);

            const savedVer = localStorage.getItem(SL_VER_KEY);
            if (!savedVer) {
                localStorage.setItem(SL_VER_KEY, latestVer);
            } else if (savedVer !== latestVer) {
                localStorage.setItem(SL_VER_KEY, latestVer);
                const reloadFresh = () => {
                    const url = new URL(window.location.href);
                    url.searchParams.set('v', latestVer + '_' + Date.now());
                    window.location.replace(url.toString());
                };
                if ('caches' in window) {
                    caches.keys()
                        .then((names) => Promise.all(names.map((n) => caches.delete(n))))
                        .finally(reloadFresh);
                } else {
                    reloadFresh();
                }
            }
        })
        .catch(() => {});
}

// =========================================================
// 2. DAFTARKAN SERVICE WORKER (AUTO-RELOAD SAAT UPDATE)
// =========================================================
if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
            refreshing = true;
            window.location.reload();
        }
    });

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { scope: './' })
            .then((reg) => { reg.update(); })
            .catch((err) => console.warn('SW gagal daftar:', err));
    });
}

// =========================================================
// 3. TOMBOL INSTAL PWA DI HP
// =========================================================
let deferredSLPrompt = null;
const btnInstallSL = document.getElementById('btn-install-sl');

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredSLPrompt = e;
    if (btnInstallSL) btnInstallSL.classList.remove('hidden');
});

window.installSurveyApp = function () {
    if (!deferredSLPrompt) return;
    btnInstallSL.classList.add('hidden');
    deferredSLPrompt.prompt();
    deferredSLPrompt.userChoice.finally(() => { deferredSLPrompt = null; });
};

window.addEventListener('appinstalled', () => {
    if (btnInstallSL) btnInstallSL.classList.add('hidden');
});
