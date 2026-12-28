// =========================================================
// FILE: app.js
// Aplikasi E-Form Terpadu (PPD + Kasbon BSKK + Survey Report)
// =========================================================
const { createApp, ref, reactive, computed, onMounted, nextTick, watch } = Vue;

// =========================================================
// INJEKSI FONT FIGTREE LIGHT (NORMAL) & BOLD KE jsPDF
// =========================================================
window.efFigtreeLightB64 = '';
window.efFigtreeBoldB64 = '';

const loadFigtreeLightForPDF = (() => {
    let promise = null;
    const toBase64 = (buf) => {
        let bin = '';
        const bytes = new Uint8Array(buf);
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return window.btoa(bin);
    };
    const fetchFirstOk = async (urls) => {
        for (const u of urls) {
            try {
                const res = await fetch(u);
                if (res.ok) return await res.arrayBuffer();
            } catch (e) {}
        }
        return null;
    };
    return () => {
        if (promise) return promise;
        promise = (async () => {
            try {
                const cLight = localStorage.getItem('ef_figtree_light_b64');
                const cBold = localStorage.getItem('ef_figtree_bold_b64');
                if (cLight && cBold) {
                    window.efFigtreeLightB64 = cLight;
                    window.efFigtreeBoldB64 = cBold;
                } else {
                    const [bufLight, bufBold] = await Promise.all([
                        fetchFirstOk([
                            './fonts/Figtree-Light.ttf',
                            'https://cdn.jsdelivr.net/fontsource/fonts/figtree@latest/latin-300-normal.ttf'
                        ]),
                        fetchFirstOk([
                            './fonts/Figtree-Bold.ttf',
                            'https://cdn.jsdelivr.net/fontsource/fonts/figtree@latest/latin-700-normal.ttf'
                        ])
                    ]);
                    if (bufLight) {
                        window.efFigtreeLightB64 = toBase64(bufLight);
                        try { localStorage.setItem('ef_figtree_light_b64', window.efFigtreeLightB64); } catch (e) {}
                    }
                    if (bufBold) {
                        window.efFigtreeBoldB64 = toBase64(bufBold);
                        try { localStorage.setItem('ef_figtree_bold_b64', window.efFigtreeBoldB64); } catch (e) {}
                    }
                }

                if (window.jspdf && window.jspdf.jsPDF && !window.jspdf._figtreePatched && window.efFigtreeLightB64) {
                    const OrigJsPDF = window.jspdf.jsPDF;
                    window.jspdf.jsPDF = function (...args) {
                        const doc = new OrigJsPDF(...args);
                        doc.addFileToVFS('Figtree-Light.ttf', window.efFigtreeLightB64);
                        doc.addFont('Figtree-Light.ttf', 'Figtree', 'normal');
                        doc.addFont('Figtree-Light.ttf', 'Figtree', 'italic');
                        if (window.efFigtreeBoldB64) {
                            doc.addFileToVFS('Figtree-Bold.ttf', window.efFigtreeBoldB64);
                            doc.addFont('Figtree-Bold.ttf', 'Figtree', 'bold');
                            doc.addFont('Figtree-Bold.ttf', 'Figtree', 'bolditalic');
                        }
                        const origSetFont = doc.setFont;
                        doc.setFont = function (_fontName, fontStyle) {
                            const st = (fontStyle === 'bold' || fontStyle === 'bolditalic') && window.efFigtreeBoldB64 ? fontStyle : 'normal';
                            return origSetFont.call(this, 'Figtree', st);
                        };
                        doc.setFont('Figtree', 'normal');
                        return doc;
                    };
                    window.jspdf._figtreePatched = true;
                }
            } catch (e) {
                console.warn('Fallback ke font standar PDF:', e);
            }
        })();
        return promise;
    };
})();
loadFigtreeLightForPDF();

const DB_NAME = 'EFormMobileDB';
const STORE_NAME = 'drafts';
const AUTOSAVE_KEY = '__autosave_temp__';

const openIDB = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'localId' });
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

// Helper Terbilang Rupiah
const terbilangAngka = (nilai) => {
    const n = Math.floor(Math.abs(Number(nilai) || 0));
    if (n === 0) return 'Nol';
    const huruf = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
    const conv = (x) => {
        if (x < 12) return huruf[x];
        if (x < 20) return conv(x - 10) + ' Belas';
        if (x < 100) return conv(Math.floor(x / 10)) + ' Puluh' + (x % 10 ? ' ' + conv(x % 10) : '');
        if (x < 200) return 'Seratus' + (x - 100 ? ' ' + conv(x - 100) : '');
        if (x < 1000) return conv(Math.floor(x / 100)) + ' Ratus' + (x % 100 ? ' ' + conv(x % 100) : '');
        if (x < 2000) return 'Seribu' + (x - 1000 ? ' ' + conv(x - 1000) : '');
        if (x < 1000000) return conv(Math.floor(x / 1000)) + ' Ribu' + (x % 1000 ? ' ' + conv(x % 1000) : '');
        if (x < 1000000000) return conv(Math.floor(x / 1000000)) + ' Juta' + (x % 1000000 ? ' ' + conv(x % 1000000) : '');
        return conv(Math.floor(x / 1000000000)) + ' Miliar' + (x % 1000000000 ? ' ' + conv(x % 1000000000) : '');
    };
    return conv(n).replace(/\s+/g, ' ').trim();
};

createApp({
    setup() {
        const today = new Date().toISOString().split('T')[0];
        const isDark = ref(localStorage.getItem('ef_dark') === '1');
        const isLoading = ref(false);
        const loadingMessage = ref('Memproses...');
        const activeModule = ref('survey');
        const showForm = ref(false);
        const showPpdForm = ref(false);
        const showBskkForm = ref(false);
        const activeTab = ref('report');
        const draftList = ref([]);
        const searchDraft = ref('');
        const showProfileModal = ref(false);

        const isAnyFormOpen = computed(() => showForm.value || showPpdForm.value || showBskkForm.value);

        // 5 Pilihan Tema Warna
        const themeList = [
            { id: 'emerald', name: 'Emerald', color: '#059669' },
            { id: 'ocean',   name: 'Ocean',   color: '#0284c7' },
            { id: 'royal',   name: 'Royal',   color: '#7c3aed' },
            { id: 'sunset',  name: 'Sunset',  color: '#e11d48' },
            { id: 'amber',   name: 'Amber',   color: '#d97706' }
        ];
        const activeTheme = ref(localStorage.getItem('ef_theme') || 'emerald');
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
            localStorage.setItem('ef_theme', themeId);
            applyThemeClass(themeId);
            showThemePicker.value = false;
        };

        watch(activeModule, (v) => localStorage.setItem('ef_last_module', v));

        // Profil & Divisi
        const savedProf = JSON.parse(localStorage.getItem('ef_profile') || localStorage.getItem('sl_profile') || '{}');
        const normUnit = (u) => {
            const up = String(u || '').toUpperCase();
            if (up.includes('SALES')) return 'SALES';
            if (up.includes('COLLECTOR')) return 'COLLECTOR';
            return up ? 'ADMIN / LAINNYA' : 'SALES';
        };
        const profile = reactive({
            name: savedProf.name || '',
            email: savedProf.email || '',
            unit: savedProf.unit ? normUnit(savedProf.unit) : 'SALES',
            ttd: savedProf.ttd || ''
        });

        const canAccessSurvey = computed(() => profile.unit !== 'SALES');

        // Canvas TTD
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
        const openProfileModal = () => { showProfileModal.value = true; hasDrawnSig.value = !!profile.ttd; initSigCanvas(); };
        const getSigPos = (e, c) => {
            const r = c.getBoundingClientRect(), pt = e.touches ? e.touches[0] : e;
            return { x: (pt.clientX - r.left) * (c.width / r.width), y: (pt.clientY - r.top) * (c.height / r.height) };
        };
        const startSigDraw = (e) => {
            const c = document.getElementById('slTtdCanvas'); if (!c) return;
            const ctx = c.getContext('2d'), p = getSigPos(e, c);
            sigDrawing = true; hasDrawnSig.value = true;
            ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.strokeStyle = '#0f172a';
            ctx.beginPath(); ctx.moveTo(p.x, p.y);
        };
        const moveSigDraw = (e) => {
            if (!sigDrawing) return;
            const c = document.getElementById('slTtdCanvas'); if (!c) return;
            const ctx = c.getContext('2d'), p = getSigPos(e, c);
            ctx.lineTo(p.x, p.y); ctx.stroke();
        };
        const endSigDraw = () => {
            if (!sigDrawing) return; sigDrawing = false;
            const c = document.getElementById('slTtdCanvas');
            if (c) profile.ttd = c.toDataURL('image/png');
        };
        const clearTtdCanvas = () => {
            const c = document.getElementById('slTtdCanvas');
            if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
            profile.ttd = ''; hasDrawnSig.value = false;
        };
        const uploadTtdProfile = (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const rd = new FileReader();
            rd.onload = (ev) => { profile.ttd = ev.target.result; hasDrawnSig.value = true; initSigCanvas(); };
            rd.readAsDataURL(f); e.target.value = '';
        };
        const toggleDark = () => {
            isDark.value = !isDark.value;
            document.documentElement.classList.toggle('dark', isDark.value);
            localStorage.setItem('ef_dark', isDark.value ? '1' : '0');
        };
        const saveProfile = () => {
            if (!profile.name.trim()) return alert('⚠️ Nama Lengkap wajib diisi!');
            profile.name = profile.name.toUpperCase().trim();
            localStorage.setItem('ef_profile', JSON.stringify(profile));
            if (profile.unit === 'SALES' && activeModule.value === 'survey') activeModule.value = 'ppd';
            showProfileModal.value = false;
        };

        // Formatters
        const parseNum = (val) => parseInt(String(val || '').replace(/\D/g, ''), 10) || 0;
        const formatDots = (val) => {
            const n = parseNum(val);
            return n ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
        };
        const formatRp = (val) => 'Rp ' + (parseNum(val)).toLocaleString('id-ID');
        const terbilang = (val) => terbilangAngka(val);
        const formatShortTime = (ts) => {
            if (!ts) return '';
            const d = new Date(ts);
            return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
        };

        // Pembagian Draft per Modul
        const ppdDrafts = computed(() => draftList.value.filter(d => d.docType === 'ppd'));
        const bskkDrafts = computed(() => draftList.value.filter(d => d.docType === 'bskk'));
        const surveyDrafts = computed(() => draftList.value.filter(d => !d.docType || d.docType === 'survey'));

        const filteredPpdDrafts = computed(() => {
            const q = searchDraft.value.trim().toLowerCase();
            if (!q) return ppdDrafts.value;
            return ppdDrafts.value.filter(d =>
                (d.tujuan && d.tujuan.toLowerCase().includes(q)) ||
                (d.keperluan && d.keperluan.toLowerCase().includes(q)) ||
                (d.tglMulai && d.tglMulai.includes(q))
            );
        });
        const filteredBskkDrafts = computed(() => {
            const q = searchDraft.value.trim().toLowerCase();
            if (!q) return bskkDrafts.value;
            return bskkDrafts.value.filter(d =>
                (d.ket && d.ket.toLowerCase().includes(q)) ||
                (d.tglTrans && d.tglTrans.includes(q))
            );
        });
        const filteredSurveyDrafts = computed(() => {
            const q = searchDraft.value.trim().toLowerCase();
            if (!q) return surveyDrafts.value;
            return surveyDrafts.value.filter(d =>
                (d.nama_customer && d.nama_customer.toLowerCase().includes(q)) ||
                (d.alamat_visit && d.alamat_visit.toLowerCase().includes(q)) ||
                (d.surveyor_name && d.surveyor_name.toLowerCase().includes(q)) ||
                (d.tanggal_visit && String(d.tanggal_visit).includes(q))
            );
        });
        const draftStats = computed(() => {
            const total = surveyDrafts.value.length;
            const exported = surveyDrafts.value.filter(d => !!d.exportedAt).length;
            return { total, exported, pending: total - exported };
        });

        // Helper Kompresi Gambar & PDF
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

        const dataUrlToUint8Array = (dataUrl) => {
            const b64 = String(dataUrl).split(',')[1] || '';
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes;
        };

        const loadImgEl = (url) => new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        });

        // Preload kop_pbt.png di background (jika file diunggah ke repo, otomatis menempel di PDF tanpa delay)
        let cachedKopImg = null;
        loadImgEl('./kop_pbt.png').then((img) => {
            if (img && img.naturalWidth > 0) cachedKopImg = img;
        });
        const loadKopImg = () => cachedKopImg;

        const pdfPreview = reactive({
            open: false,
            loading: false,
            fileName: 'Dokumen.pdf',
            pages: 0,
            zoom: 100,
            blob: null
        });

        const closePdfPreviewModal = () => {
            pdfPreview.open = false;
            pdfPreview.loading = false;
            pdfPreview.pages = 0;
            pdfPreview.zoom = 100;
            pdfPreview.blob = null;
            const c = document.getElementById('efPdfCanvasContainer');
            if (c) c.innerHTML = '';
        };

        const downloadPreviewPdf = () => {
            if (!pdfPreview.blob) return;
            const url = URL.createObjectURL(pdfPreview.blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = pdfPreview.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        };

        const openPdfPreviewModal = async (blob, fileName = 'Dokumen.pdf') => {
            if (!blob) return;
            pdfPreview.fileName = fileName;
            pdfPreview.blob = blob;
            pdfPreview.zoom = 100;
            pdfPreview.pages = 0;
            pdfPreview.loading = true;
            pdfPreview.open = true;

            await nextTick();
            await new Promise((r) => setTimeout(r, 80));
            const container = document.getElementById('efPdfCanvasContainer');
            if (!container) { pdfPreview.loading = false; return; }
            container.innerHTML = '';

            if (!window.pdfjsLib) {
                container.innerHTML = '<div class="p-6 text-center text-xs font-bold text-amber-700 bg-amber-50 rounded-2xl">Library Preview PDF belum termuat. Silakan klik tombol Download di atas.</div>';
                pdfPreview.loading = false;
                return;
            }

            try {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                const arrayBuffer = await blob.arrayBuffer();
                const pdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
                pdfPreview.pages = pdfDoc.numPages;
                const scale = window.innerWidth < 640 ? 1.5 : 2.0;

                for (let p = 1; p <= pdfDoc.numPages; p++) {
                    const page = await pdfDoc.getPage(p);
                    const vp = page.getViewport({ scale });
                    const wrap = document.createElement('div');
                    wrap.className = 'bg-white shadow-xl rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700';

                    const lbl = document.createElement('div');
                    lbl.className = 'px-3 py-1.5 bg-slate-100 text-slate-500 text-[10px] font-bold uppercase flex justify-between border-b';
                    lbl.innerHTML = `<span>Halaman ${p} dari ${pdfDoc.numPages}</span><span>A4</span>`;

                    const canvas = document.createElement('canvas');
                    canvas.width = vp.width;
                    canvas.height = vp.height;
                    canvas.style.cssText = 'width:100%;height:auto;display:block;';
                    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;

                    wrap.appendChild(lbl);
                    wrap.appendChild(canvas);
                    container.appendChild(wrap);
                }
            } catch (err) {
                container.innerHTML = '<div class="p-6 text-center text-xs font-bold text-rose-600 bg-rose-50 rounded-2xl">Gagal merender pratinjau PDF. Gunakan tombol Download di atas.</div>';
            } finally {
                pdfPreview.loading = false;
            }
        };

        const previewLocalPdf = async (b64DataUrl, fileName = 'Dokumen.pdf') => {
            if (!b64DataUrl) return;
            try {
                const blob = new Blob([dataUrlToUint8Array(b64DataUrl)], { type: 'application/pdf' });
                await openPdfPreviewModal(blob, fileName.replace(/[^a-zA-Z0-9._-]/g, '_'));
            } catch (err) { alert('❌ Gagal membuka file PDF: ' + err.message); }
        };

        const WA_ADMIN_NUMBER = '6285741660015';
        const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        const shareModal = reactive({
            open: false,
            mode: 'pdf', // 'pdf' | 'json'
            title: '',
            fileName: '',
            blobUrl: '',
            blob: null,
            mimeType: 'application/pdf',
            shareText: '',
            waUrl: '',
            waWebUrl: '',
            isMobile: isMobileDevice
        });

        const closeShareModal = () => {
            shareModal.open = false;
            if (shareModal.blobUrl) {
                const oldUrl = shareModal.blobUrl;
                shareModal.blobUrl = '';
                setTimeout(() => URL.revokeObjectURL(oldUrl), 3000);
            }
            shareModal.blob = null;
        };

        const triggerNativeShare = async () => {
            if (!shareModal.blob) return;
            const file = new File([shareModal.blob], shareModal.fileName, { type: shareModal.mimeType });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({
                        files: [file],
                        title: shareModal.fileName,
                        text: shareModal.shareText || ''
                    });
                    return;
                } catch (e) {
                    if (e && e.name === 'AbortError') return;
                }
            }
            const a = document.createElement('a');
            a.href = shareModal.blobUrl;
            a.download = shareModal.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        };

        const downloadShareFile = () => {
            if (!shareModal.blobUrl) return;
            const a = document.createElement('a');
            a.href = shareModal.blobUrl;
            a.download = shareModal.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        };

        const openFileShareModal = (blob, fileName, mimeType, shareText = '', mode = 'pdf', autoOpenWa = false) => {
            if (shareModal.blobUrl) URL.revokeObjectURL(shareModal.blobUrl);
            const url = URL.createObjectURL(blob);
            const finalText = shareText || `Halo, kirim dokumen E-Form (PDF):\n• Nama: ${(profile.name || '-').toUpperCase()}\n• Judul File: ${fileName}\n\n(File PDF terlampir)`;
            shareModal.mode = mode;
            shareModal.title = mode === 'json' ? 'File .JSON Siap Dikirim ke WA' : 'Dokumen PDF Siap';
            shareModal.fileName = fileName;
            shareModal.blob = blob;
            shareModal.blobUrl = url;
            shareModal.mimeType = mimeType;
            shareModal.shareText = finalText;
            const encText = encodeURIComponent(finalText);
            shareModal.waWebUrl = `https://web.whatsapp.com/send?phone=${WA_ADMIN_NUMBER}&text=${encText}`;
            shareModal.waUrl = isMobileDevice
                ? `https://wa.me/${WA_ADMIN_NUMBER}?text=${encText}`
                : shareModal.waWebUrl;
            shareModal.open = true;

            if (mode === 'json') {
                // Unduh otomatis file .JSON ke perangkat
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            }
        };

        const shareOrDownloadBlob = async (blob, fileName, mimeType, shareText = '') => {
            openFileShareModal(blob, fileName, mimeType, shareText, 'pdf', false);
        };

        // =========================================================
        // 1. LOGIKA PPD (PERJALANAN DINAS — SAMA DENGAN KANTOR)
        // =========================================================
        const presetTransport = ['KERETA API', 'BUS', 'PESAWAT', 'TRAVEL', 'OJOL / TAKSI', 'KENDARAAN PRIBADI'];

        const cekStatusLibur = (tglStr) => {
            if (!tglStr) return { isLibur: false, namaLibur: '' };
            const p = String(tglStr).split('T')[0].split('-');
            if (p.length !== 3) return { isLibur: false, namaLibur: '' };
            const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay();
            if (d === 0) return { isLibur: true, namaLibur: 'HARI MINGGU' };
            if (d === 6) return { isLibur: true, namaLibur: 'HARI SABTU' };
            return { isLibur: false, namaLibur: '' };
        };

        const formatDateID = (tglStr) => {
            if (!tglStr) return '';
            const p = String(tglStr).split('T')[0].split('-');
            if (p.length !== 3) return tglStr;
            const hari = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
            const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
            return `${hari[dt.getDay()]}, ${p[2]}/${p[1]}/${p[0]}`;
        };

        const splitCustomerSmart = (raw) => {
            if (!raw) return [];
            const text = String(raw).trim();
            if (!text || text === '-') return [];
            if (text.includes(';')) {
                return [...new Set(text.split(';').map(s => s.replace(/^[,\s]+|[,\s]+$/g, '').trim()).filter(s => s && s !== '-'))];
            }
            const protectedText = text.replace(/,\s*(?=(PT|CV|UD|PD|FA|TBK|PERSERO|CO|LTD|INC)\.?(?=\s*(?:,|$|\b(?:TBK|PERSERO)\b)))/gi, '__COMMA_ENTITY__');
            return [...new Set(protectedText.split(',').map(s => s.replace(/__COMMA_ENTITY__/g, ', ').replace(/\s*,\s*/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').trim()).filter(s => s && s !== '-'))];
        };

        const makeEmptyPpd = () => ({
            localId: null, docType: 'ppd', exportedAt: null,
            tglPengajuan: today, tglMulai: today, tglSelesai: today,
            tujuan: '', transportasi: '', biaya: 0, biayaFormatted: '', keperluan: '',
            jadwal: [], lampiranNama: '', lampiranB64: '', autoBuatKasbon: false,
            nama_pemohon: profile.name || '', bagian: profile.unit || '', email: profile.email || '', ttd_pemohon: profile.ttd || null
        });
        const ppdForm = reactive(makeEmptyPpd());

        // Modal Tambah/Edit Jadwal (sama dengan usePpd.js)
        const showJadwalModal = ref(false);
        const isEditJadwal = ref(false);
        const editJadwalIndex = ref(-1);
        const tempJadwal = reactive({
            tgl: today, kota: '', kotaItems: [], kotaSearch: '',
            perusahaan: '', perusahaanItems: [], perusahaanSearch: '',
            keperluan: '', omzet: ''
        });
        const infoLiburJadwal = computed(() => cekStatusLibur(tempJadwal.tgl));

        const ppdKeperluanHistory = computed(() => {
            const set = new Set();
            ppdDrafts.value.forEach(p => {
                (p.jadwal || []).forEach(j => {
                    const k = String(j.keperluan || '').trim().toUpperCase();
                    if (k && k !== '-') set.add(k);
                });
            });
            return Array.from(set).slice(0, 8);
        });

        const syncPpdHeader = () => {
            if (!ppdForm.jadwal || ppdForm.jadwal.length === 0) {
                ppdForm.tglMulai = ppdForm.tglPengajuan || today;
                ppdForm.tglSelesai = ppdForm.tglPengajuan || today;
                ppdForm.tujuan = '';
                ppdForm.keperluan = '';
                return;
            }
            ppdForm.jadwal.sort((a, b) => new Date(a.tgl) - new Date(b.tgl));
            ppdForm.tglMulai = ppdForm.jadwal[0].tgl;
            ppdForm.tglSelesai = ppdForm.jadwal[ppdForm.jadwal.length - 1].tgl;

            const semuaKota = [];
            const semuaKep = [];
            ppdForm.jadwal.forEach(j => {
                if (j.kota) semuaKota.push(...String(j.kota).split(',').map(s => s.trim().toUpperCase()).filter(Boolean));
                if (j.keperluan) semuaKep.push(String(j.keperluan).trim().toUpperCase());
            });
            ppdForm.tujuan = [...new Set(semuaKota)].join(', ');
            ppdForm.keperluan = [...new Set(semuaKep)].join(', ');
        };

        const openNewPpd = () => {
            Object.assign(ppdForm, makeEmptyPpd());
            showPpdForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        const editPpdDraft = (item) => {
            Object.assign(ppdForm, makeEmptyPpd(), JSON.parse(JSON.stringify(item)));
            ppdForm.biayaFormatted = formatDots(ppdForm.biaya);
            showPpdForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const openJadwalModal = (index = -1) => {
            if (index >= 0 && ppdForm.jadwal[index]) {
                isEditJadwal.value = true;
                editJadwalIndex.value = index;
                const src = ppdForm.jadwal[index];
                const kItems = String(src.kota || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
                const cItems = splitCustomerSmart(src.perusahaan);
                Object.assign(tempJadwal, {
                    tgl: src.tgl || today,
                    kota: kItems.join(', '), kotaItems: kItems, kotaSearch: '',
                    perusahaan: cItems.join('; '), perusahaanItems: cItems, perusahaanSearch: '',
                    keperluan: src.keperluan || '',
                    omzet: formatDots(src.omzet)
                });
            } else {
                isEditJadwal.value = false;
                editJadwalIndex.value = -1;
                const last = ppdForm.jadwal.length > 0 ? ppdForm.jadwal[ppdForm.jadwal.length - 1] : null;
                let nextTgl = today;
                if (last && last.tgl && String(last.tgl).includes('-')) {
                    const [y, m, d] = String(last.tgl).split('-').map(Number);
                    const nxt = new Date(y, m - 1, d + 1);
                    nextTgl = `${nxt.getFullYear()}-${String(nxt.getMonth() + 1).padStart(2, '0')}-${String(nxt.getDate()).padStart(2, '0')}`;
                }
                Object.assign(tempJadwal, {
                    tgl: nextTgl, kota: '', kotaItems: [], kotaSearch: '',
                    perusahaan: '', perusahaanItems: [], perusahaanSearch: '',
                    keperluan: '', omzet: ''
                });
            }
            showJadwalModal.value = true;
        };

        const addKotaChipJadwal = (raw = null) => {
            const src = String(raw !== null ? raw : tempJadwal.kotaSearch || '').toUpperCase();
            src.split(',').map(s => s.trim()).filter(Boolean).forEach(k => {
                if (!tempJadwal.kotaItems.includes(k)) tempJadwal.kotaItems.push(k);
            });
            tempJadwal.kota = tempJadwal.kotaItems.join(', ');
            tempJadwal.kotaSearch = '';
        };
        const removeKotaChipJadwal = (idx) => {
            tempJadwal.kotaItems.splice(idx, 1);
            tempJadwal.kota = tempJadwal.kotaItems.join(', ');
        };

        const addCustomerChipJadwal = (raw = null) => {
            const src = String(raw !== null ? raw : tempJadwal.perusahaanSearch || '').toUpperCase();
            const list = src.includes(';') ? src.split(';').map(s => s.trim()).filter(Boolean) : [src.trim()].filter(Boolean);
            list.forEach(c => {
                const clean = c.replace(/^[,\s]+|[,\s]+$/g, '').trim();
                if (clean && !tempJadwal.perusahaanItems.includes(clean)) tempJadwal.perusahaanItems.push(clean);
            });
            tempJadwal.perusahaan = tempJadwal.perusahaanItems.join('; ');
            tempJadwal.perusahaanSearch = '';
        };
        const removeCustomerChipJadwal = (idx) => {
            tempJadwal.perusahaanItems.splice(idx, 1);
            tempJadwal.perusahaan = tempJadwal.perusahaanItems.join('; ');
        };

        const formatOmzetJadwal = () => { tempJadwal.omzet = formatDots(tempJadwal.omzet); };

        const saveJadwalModal = (tambahLagi = false) => {
            if (tempJadwal.kotaSearch && tempJadwal.kotaSearch.trim()) addKotaChipJadwal();
            if (tempJadwal.perusahaanSearch && tempJadwal.perusahaanSearch.trim()) addCustomerChipJadwal();

            const cleanKota = tempJadwal.kotaItems.join(', ');
            const cleanPerusahaan = tempJadwal.perusahaanItems.join('; ');
            const cleanKep = String(tempJadwal.keperluan || '').toUpperCase().trim();

            if (!tempJadwal.tgl || !cleanKota || !cleanPerusahaan) {
                return alert('⚠️ Tanggal, Kota Tujuan, dan Instansi/Perusahaan wajib diisi!');
            }

            const itemBersih = {
                tgl: tempJadwal.tgl,
                kota: cleanKota,
                perusahaan: cleanPerusahaan,
                keperluan: cleanKep,
                omzet: tempJadwal.omzet || ''
            };

            if (isEditJadwal.value && editJadwalIndex.value >= 0) {
                Object.assign(ppdForm.jadwal[editJadwalIndex.value], itemBersih);
            } else {
                ppdForm.jadwal.push(itemBersih);
            }
            syncPpdHeader();

            if (tambahLagi) {
                tempJadwal.perusahaan = '';
                tempJadwal.perusahaanItems = [];
                tempJadwal.perusahaanSearch = '';
                tempJadwal.keperluan = '';
                tempJadwal.omzet = '';
                isEditJadwal.value = false;
                editJadwalIndex.value = -1;
                nextTick(() => { const el = document.getElementById('inputCustomerJadwalWeb'); if (el) el.focus(); });
            } else {
                showJadwalModal.value = false;
            }
        };

        const cancelJadwalModal = () => { showJadwalModal.value = false; };
        const removePpdJadwal = (idx) => {
            if (!confirm('Yakin ingin menghapus jadwal ini?')) return;
            ppdForm.jadwal.splice(idx, 1);
            syncPpdHeader();
        };

        const onPpdBiayaInput = () => {
            ppdForm.biaya = parseNum(ppdForm.biayaFormatted);
            ppdForm.biayaFormatted = formatDots(ppdForm.biaya);
        };

        const uploadPpdLampiran = async (e) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres lampiran PPD...';
            try {
                ppdForm.lampiranB64 = await mergeFilesToPdfBase64(files);
                ppdForm.lampiranNama = files.length === 1 ? files[0].name : `${files.length}_file_lampiran.pdf`;
            } catch (err) { alert('❌ Gagal memproses lampiran PPD.'); }
            finally { isLoading.value = false; if (e.target) e.target.value = ''; }
        };

        const handlePastePpd = (event) => {
            const items = (event.clipboardData || window.clipboardData)?.items;
            if (!items) return;
            const pastedFiles = [];
            for (let i = 0; i < items.length; i++) {
                if (items[i].type && items[i].type.indexOf('image') !== -1) {
                    const blob = items[i].getAsFile();
                    if (blob) pastedFiles.push(new File([blob], `Screenshot_${Date.now()}_${i}.png`, { type: blob.type }));
                }
            }
            if (pastedFiles.length > 0) {
                event.preventDefault();
                uploadPpdLampiran({ target: { files: pastedFiles } });
            }
        };

        const buildLinkedKasbonFromPpd = (ppdObj) => ({
            localId: 'bskk_from_' + ppdObj.localId,
            docType: 'bskk',
            exportedAt: ppdObj.exportedAt || null,
            tglDokumen: ppdObj.tglPengajuan || ppdObj.tglMulai || today,
            tglTrans: ppdObj.tglMulai || today,
            tglPeny: ppdObj.tglSelesai || ppdObj.tglMulai || today,
            ket: ppdObj.tujuan ? `BON OPERASIONAL (DINAS ${ppdObj.tujuan})` : (ppdObj.keperluan || 'BON OPERASIONAL PERJALANAN DINAS'),
            jumlah: parseNum(ppdObj.biaya),
            jumlahFormatted: formatDots(ppdObj.biaya),
            nama: ppdObj.nama_pemohon || profile.name || '',
            bagian: ppdObj.bagian || profile.unit || '',
            email: ppdObj.email || profile.email || '',
            sigImage: ppdObj.ttd_pemohon || profile.ttd || null,
            updatedAt: Date.now()
        });

        const savePpdCore = async () => {
            if (!ppdForm.jadwal || ppdForm.jadwal.length === 0) {
                alert('⚠️ Langkah 1 belum diisi!\n\nSilakan tambahkan minimal 1 Jadwal Kunjungan terlebih dahulu.');
                openJadwalModal(-1);
                return null;
            }
            syncPpdHeader();
            const nominalBiaya = parseNum(ppdForm.biayaFormatted) || parseNum(ppdForm.biaya) || 0;
            ppdForm.biaya = nominalBiaya;

            if (ppdForm.autoBuatKasbon && nominalBiaya <= 0) {
                alert('⚠️ Perkiraan Biaya masih Rp 0. Isi nominal biaya di Langkah 2 atau hilangkan centang Kasbon.');
                return null;
            }
            if (!ppdForm.localId) ppdForm.localId = 'ppd_' + Date.now();
            ppdForm.tujuan = ppdForm.tujuan.toUpperCase().trim();
            ppdForm.transportasi = (ppdForm.transportasi || '').toUpperCase().trim();
            ppdForm.keperluan = (ppdForm.keperluan || '').toUpperCase().trim();
            ppdForm.nama_pemohon = profile.name || ppdForm.nama_pemohon;
            ppdForm.bagian = profile.unit || ppdForm.bagian;
            ppdForm.email = profile.email || ppdForm.email;
            ppdForm.ttd_pemohon = profile.ttd || ppdForm.ttd_pemohon || null;
            ppdForm.updatedAt = Date.now();
            await idbPut(ppdForm);

            let linkedKasbon = null;
            if (ppdForm.autoBuatKasbon && nominalBiaya > 0) {
                linkedKasbon = buildLinkedKasbonFromPpd(ppdForm);
                await idbPut(linkedKasbon);
            }
            await loadDrafts();
            return { ppd: JSON.parse(JSON.stringify(ppdForm)), kasbon: linkedKasbon };
        };

        const savePpdDraft = async () => {
            const res = await savePpdCore();
            if (!res) return;
            showPpdForm.value = false;
            alert(res.kasbon ? '✅ Draft PPD & Kasbon otomatis tersimpan di HP!' : '✅ Draft PPD tersimpan di HP!');
        };

        const exportPpdPaket = async (item) => {
            const copy = JSON.parse(JSON.stringify(item));
            copy.ttd_pemohon = copy.ttd_pemohon || profile.ttd || null;
            copy.exportedAt = Date.now();
            await idbPut(copy);

            let linkedKasbon = null;
            if (copy.autoBuatKasbon && parseNum(copy.biaya) > 0) {
                linkedKasbon = buildLinkedKasbonFromPpd(copy);
                linkedKasbon.exportedAt = copy.exportedAt;
                await idbPut(linkedKasbon);
            }
            await loadDrafts();

            const safeTuj = String(copy.tujuan || 'Dinas').replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
            const fname = `${linkedKasbon ? 'PPD_Kasbon' : 'PPD'}_${safeTuj}_${copy.tglMulai}.json`;
            const payload = JSON.stringify({
                app: 'EFORM_MOBILE',
                type: linkedKasbon ? 'PPD_BSKK' : 'PPD',
                version: 2,
                ppd: copy,
                kasbon: linkedKasbon
            });
            const pengirim = (copy.nama_pemohon || profile.name || '-').toUpperCase();
            const waText = `Halo, kirim data E-Form (${linkedKasbon ? 'PPD + Kasbon' : 'PPD'}):\n• Nama: ${pengirim}\n• Judul File: ${fname}\n\n(Mohon lampirkan file .JSON yang baru terunduh)`;
            openFileShareModal(new Blob([payload], { type: 'application/json' }), fname, 'application/json', waText, 'json', true);
        };

        const saveAndExportPpd = async () => {
            const res = await savePpdCore();
            if (!res) return;
            showPpdForm.value = false;
            await exportPpdPaket(res.ppd);
        };

        const fmtDateSlash = (dStr) => {
            if (!dStr) return '-';
            const p = String(dStr).split('T')[0].split('-');
            return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : dStr;
        };

        const fmtDateShort2 = (dStr) => {
            if (!dStr) return '-';
            const p = String(dStr).split('T')[0].split('-');
            return p.length === 3 ? `${p[2]}/${p[1]}/${p[0].slice(-2)}` : dStr;
        };

        const fmtDateDisplayUpper = (dStr) => {
            if (!dStr) return '-';
            const p = String(dStr).split('T')[0].split('-');
            if (p.length !== 3) return String(dStr).toUpperCase();
            const bln = ['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'];
            return `${Number(p[2])} ${bln[Number(p[1]) - 1] || p[1]} ${p[0]}`;
        };

        const toTitleCasePdf = (str) => String(str || '').replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.substr(1).toLowerCase());

        const renderBskkPdfPage = (doc, src, isFirstPage = true) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const pdfFont = window.efFigtreeLightB64 ? 'Figtree' : 'helvetica';
            const kopImg = loadKopImg();
            if (kopImg) doc.addImage(kopImg, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
            const yOff = kopImg ? 0 : -22;

            const namaPemohon = String(src.nama || profile.name || '-').toUpperCase();
            const bagianPemohon = String(src.bagian || profile.unit || '-').toUpperCase();
            const nominalVal = parseNum(src.jumlah);
            const nominalFmt = formatDots(nominalVal) || '0';

            doc.setTextColor(0, 0, 0);
            doc.setFont(pdfFont, 'bold'); doc.setFontSize(18);
            doc.text('BON SEMENTARA KAS KECIL', 105, 50 + yOff, { align: 'center' });

            doc.setFont(pdfFont, 'normal'); doc.setFontSize(9);
            let startY = 65 + yOff;

            doc.text('NAMA', 15, startY); doc.text(`: ${namaPemohon}`, 45, startY);
            doc.text('NIK', 130, startY); doc.text(': -', 150, startY); startY += 6;

            doc.text('BAGIAN', 15, startY); doc.text(`: ${bagianPemohon}`, 45, startY);
            doc.text('UNIT', 130, startY); doc.text(': PGR', 150, startY); startY += 6;

            const libTrans = cekStatusLibur(src.tglTrans);
            const libPeny = cekStatusLibur(src.tglPeny);

            doc.text('TGL RENC. TRANS.', 15, startY);
            if (libTrans.isLibur) { doc.setTextColor(220, 38, 38); doc.setFont(pdfFont, 'bold'); }
            doc.text(`: ${fmtDateSlash(src.tglTrans)}${libTrans.isLibur ? ' (' + libTrans.namaLibur.replace('HARI ', '') + ')' : ''}`, 45, startY);
            doc.setTextColor(0, 0, 0); doc.setFont(pdfFont, 'normal');
            doc.text('NO. BSKK', 130, startY); doc.text(': -', 150, startY); startY += 6;

            doc.text('TGL RENC. PENY.', 15, startY);
            if (libPeny.isLibur) { doc.setTextColor(220, 38, 38); doc.setFont(pdfFont, 'bold'); }
            doc.text(`: ${fmtDateSlash(src.tglPeny)}${libPeny.isLibur ? ' (' + libPeny.namaLibur.replace('HARI ', '') + ')' : ''}`, 45, startY);
            doc.setTextColor(0, 0, 0); doc.setFont(pdfFont, 'normal');
            doc.text('TANGGAL', 130, startY); doc.text(`: ${fmtDateSlash(src.tglDokumen || today)}`, 150, startY);
            startY += 10;

            doc.autoTable({
                startY,
                head: [['NO', 'KETERANGAN', 'JUMLAH']],
                body: [['1', String(src.ket || '-').replace(/,\s*$/, '').toUpperCase(), `Rp ${nominalFmt}`]],
                theme: 'plain',
                styles: { font: pdfFont, fontSize: 9, lineColor: [0, 0, 0], lineWidth: 0.3, cellPadding: 4, textColor: [0, 0, 0] },
                headStyles: { fillColor: [240, 240, 240], halign: 'center', fontStyle: 'bold' },
                margin: { left: 15, right: 10 },
                columnStyles: { 0: { cellWidth: 15, halign: 'center' }, 1: { cellWidth: 130, minCellHeight: 50 }, 2: { cellWidth: 40, halign: 'right' } }
            });

            doc.autoTable({
                startY: doc.lastAutoTable.finalY,
                body: [['TOTAL', `Rp ${nominalFmt}`]],
                theme: 'plain',
                styles: { font: pdfFont, fontSize: 9, fontStyle: 'bold', lineColor: [0, 0, 0], lineWidth: 0.3, cellPadding: 4, textColor: [0, 0, 0] },
                margin: { left: 15, right: 10 },
                columnStyles: { 0: { cellWidth: 145, halign: 'right' }, 1: { cellWidth: 40, halign: 'right' } }
            });

            let finalY = doc.lastAutoTable.finalY + 8;
            doc.setFontSize(9); doc.setFont(pdfFont, 'normal');
            doc.text('TERBILANG', 15, finalY); doc.text(':', 40, finalY);
            doc.setFont(pdfFont, 'bold');
            doc.text(`${terbilangAngka(nominalVal).toUpperCase()} RUPIAH`, 43, finalY);

            finalY += 4; doc.setLineWidth(0.3); doc.line(15, finalY, 200, finalY);
            finalY += 15;

            doc.setFontSize(8); doc.setFont(pdfFont, 'normal');
            doc.text(`KUDUS, ${fmtDateDisplayUpper(src.tglDokumen || today)}`, 144.5, finalY, { align: 'center' });
            finalY += 5;

            doc.setFont(pdfFont, 'bold');
            doc.text('PERSETUJUAN,', 70.5, finalY, { align: 'center' });
            doc.text('DIBUAT,', 144.5, finalY, { align: 'center' });
            doc.text('DIBAYAR,', 181.5, finalY, { align: 'center' });
            finalY += 25;

            const sig = src.sigImage || profile.ttd;
            if (sig) { try { doc.addImage(sig, 'PNG', 144.5 - 15, finalY - 18, 30, 15, undefined, 'FAST'); } catch (e) {} }

            const ttdCols = [
                { x: 33.5, title: 'PIMPINAN', nama: '' },
                { x: 70.5, title: 'COST CONTROL', nama: '' },
                { x: 107.5, title: 'KABAG YBS.', nama: 'AGUS RIYANTO' },
                { x: 144.5, title: 'PEMOHON', nama: namaPemohon },
                { x: 181.5, title: 'KASIR', nama: 'MARIS T.W.' }
            ];

            doc.setLineWidth(0.3);
            ttdCols.forEach((col) => {
                if (col.nama) {
                    const splitNama = doc.splitTextToSize(col.nama, 32);
                    const startYNama = finalY - ((splitNama.length - 1) * 3.5);
                    doc.setFont(pdfFont, 'bold');
                    doc.text(splitNama, col.x, startYNama, { align: 'center' });
                }
                doc.line(col.x - 15, finalY + 1, col.x + 15, finalY + 1);
                doc.setFont(pdfFont, 'normal');
                doc.text(col.title, col.x, finalY + 5, { align: 'center' });
            });

            let terimaY = finalY + 15;
            doc.setFontSize(8); doc.setFont(pdfFont, 'bold');
            doc.text('DITERIMA,', 163, terimaY, { align: 'center' });
            terimaY += 20;

            const splitPenerima = doc.splitTextToSize(namaPemohon, 35);
            const yStartPenerima = terimaY - ((splitPenerima.length - 1) * 3.5);
            doc.text(splitPenerima, 163, yStartPenerima, { align: 'center' });
            doc.line(163 - 15, terimaY + 1, 163 + 15, terimaY + 1);
            doc.setFont(pdfFont, 'normal');
            doc.text('PEMOHON', 163, terimaY + 5, { align: 'center' });
        };

        const renderPpdPdfPage = (doc, src, isFirstPage = true) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const pdfFont = window.efFigtreeLightB64 ? 'Figtree' : 'helvetica';
            const kopImg = loadKopImg();
            if (kopImg) doc.addImage(kopImg, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
            const yOff = kopImg ? 0 : -22;

            const namaPemohon = String(src.nama_pemohon || profile.name || '-').toUpperCase();
            const unitPemohon = String(
                (!src.nama_pemohon || String(src.nama_pemohon).toUpperCase() === String(profile.name || '').toUpperCase())
                    ? (profile.unit || src.bagian || '-')
                    : (src.bagian || profile.unit || '-')
            ).toUpperCase();
            const biayaFmt = formatDots(src.biaya) || '0';

            doc.setTextColor(0, 0, 0);
            doc.setFontSize(15); doc.setFont(pdfFont, 'bold');
            doc.text('PENGAJUAN PERJALANAN DINAS', 107.5, 50 + yOff, { align: 'center' });
            doc.setFontSize(11); doc.setFont(pdfFont, 'normal');
            doc.text('PWK - JATENG', 107.5, 55 + yOff, { align: 'center' });

            const tglMulaiStr = fmtDateDisplayUpper(src.tglMulai);
            const tglSelesaiStr = fmtDateDisplayUpper(src.tglSelesai || src.tglMulai);
            const d1 = new Date(src.tglMulai || today);
            const d2 = new Date(src.tglSelesai || src.tglMulai || today);
            const jmlHari = Math.max(1, Math.ceil(Math.abs(d2 - d1) / (1000 * 60 * 60 * 24)) + 1);

            const libMulai = cekStatusLibur(src.tglMulai);
            let tglGabungan = (tglMulaiStr === tglSelesaiStr)
                ? `${tglMulaiStr} (1 HARI)`
                : `${tglMulaiStr} S/D ${tglSelesaiStr} (${jmlHari} HARI)`;
            if (libMulai.isLibur) tglGabungan += ` (${libMulai.namaLibur})`;

            doc.setFontSize(9); doc.setFont(pdfFont, 'normal');
            let startY = 63 + yOff;
            const lineH = 4.5;

            doc.text('Nama', 25, startY); doc.text(':', 68, startY); doc.text(namaPemohon, 70, startY); startY += lineH;
            doc.text('Bagian / Divisi', 25, startY); doc.text(':', 68, startY); doc.text(unitPemohon, 70, startY); startY += lineH;

            doc.text('Rencana Tanggal Perjalanan', 25, startY); doc.text(':', 68, startY);
            if (libMulai.isLibur) { doc.setTextColor(220, 38, 38); doc.setFont(pdfFont, 'bold'); }
            doc.text(tglGabungan, 70, startY);
            doc.setTextColor(0, 0, 0); doc.setFont(pdfFont, 'normal'); startY += lineH;

            doc.text('Tujuan Perjalanan', 25, startY); doc.text(':', 68, startY);
            const splitTujuan = doc.splitTextToSize(String(src.tujuan || '-').replace(/,\s*$/, '').toUpperCase(), 118);
            doc.text(splitTujuan, 70, startY); startY += (splitTujuan.length * lineH);

            doc.text('Perkiraan Biaya', 25, startY); doc.text(':', 68, startY);
            doc.text(`Rp ${biayaFmt},-`, 70, startY); startY += lineH;

            doc.text('Transportasi', 25, startY); doc.text(':', 68, startY);
            doc.text(String(src.transportasi || '-').toUpperCase(), 70, startY); startY += lineH;

            doc.text('Keperluan', 25, startY); doc.text(':', 68, startY);
            const splitKep = doc.splitTextToSize(String(src.keperluan || '-').toUpperCase(), 118);
            doc.text(splitKep, 70, startY); startY += (splitKep.length * lineH) + 2;

            doc.setFont(pdfFont, 'bold');
            doc.text('LAMPIRAN IJIN PERJALANAN DINAS LUAR KOTA', 25, startY);

            const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
            const body = (src.jadwal || []).map((j) => {
                const p = String(j.tgl || '').split('T')[0].split('-');
                const dt = p.length === 3 ? new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])) : new Date();
                const hariKe = dt.getDay();
                const isLib = hariKe === 0 || hariKe === 6;
                const gayaTgl = { halign: 'center', valign: 'middle' };
                if (isLib) { gayaTgl.textColor = [220, 38, 38]; gayaTgl.fontStyle = 'bold'; }
                let teksTgl = `${namaHari[hariKe]},\n${fmtDateShort2(j.tgl)}`;
                if (isLib) teksTgl += '\n(Libur)';

                return [
                    { content: teksTgl, styles: gayaTgl },
                    String(j.kota || '').replace(/,\s*$/, '').toUpperCase(),
                    String(j.perusahaan || '').replace(/[;,\s]+$/, '').toUpperCase(),
                    String(j.keperluan || '').toUpperCase(),
                    String(j.omzet || '').toUpperCase()
                ];
            });

            // Auto-merge Tanggal & Kota yang sama (persis usePpd.js)
            if (body.length > 0) {
                let tempTgl = null, tglCellRef = null, tempKota = null, kotaCellRef = null;
                for (let i = 0; i < body.length; i++) {
                    const curTgl = typeof body[i][0] === 'object' ? body[i][0].content : body[i][0];
                    const curTglStyles = (typeof body[i][0] === 'object' && body[i][0].styles) ? body[i][0].styles : {};
                    const curKota = typeof body[i][1] === 'object' ? body[i][1].content : body[i][1];
                    const isSameTgl = (curTgl === tempTgl);
                    const mergeTgl = isSameTgl;
                    const mergeKota = isSameTgl && (curKota === tempKota);

                    if (!mergeTgl) {
                        tempTgl = curTgl;
                        body[i][0] = { content: curTgl, rowSpan: 1, styles: { valign: 'middle', halign: 'center', ...curTglStyles } };
                        tglCellRef = body[i][0];
                    } else {
                        tglCellRef.rowSpan++;
                    }
                    if (!mergeKota) {
                        tempKota = curKota;
                        body[i][1] = { content: curKota, rowSpan: 1, styles: { valign: 'middle', halign: 'center' } };
                        kotaCellRef = body[i][1];
                    } else {
                        kotaCellRef.rowSpan++;
                    }
                    if (mergeKota) body[i].splice(1, 1);
                    if (mergeTgl) body[i].splice(0, 1);
                }
            }

            doc.autoTable({
                startY: startY + 4,
                head: [['TGL', 'KOTA', 'PERUSAHAAN', 'KEPERLUAN', 'PERKIRAAN\nOMZET']],
                body: body.length > 0 ? body : [['-', '-', '-', '-', '']],
                theme: 'plain',
                styles: { font: pdfFont, fontSize: 7, lineColor: [0, 0, 0], lineWidth: 0.1, cellPadding: 0.8, minCellHeight: 4, valign: 'middle', textColor: [0, 0, 0] },
                headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], halign: 'center', fontStyle: 'bold', fontSize: 7 },
                columnStyles: { 0: { cellWidth: 18, halign: 'center' }, 1: { cellWidth: 27 }, 2: { cellWidth: 45 }, 3: { cellWidth: 45 }, 4: { cellWidth: 30 } },
                margin: { top: kopImg ? 50 : 25, bottom: 25, left: 25, right: 20 },
                pageBreak: 'auto', showHead: 'everyPage',
                willDrawCell: (data) => {
                    if (data.section === 'body' && data.column.index === 4) {
                        if (!data.cell.rawOmzet) data.cell.rawOmzet = data.cell.text[0] || '';
                        data.cell.text = [''];
                    }
                },
                didDrawCell: (data) => {
                    if (data.section === 'body' && data.column.index === 4 && data.cell.rawOmzet) {
                        const text = String(data.cell.rawOmzet).trim();
                        if (!text || text === '-') return;
                        const cleanNum = text.replace(/RP/ig, '').replace(/\./g, '').replace(/,/g, '').replace(/-/g, '').trim();
                        const midY = data.cell.y + (data.cell.height / 2);
                        doc.setFontSize(7); doc.setFont(pdfFont, 'normal');
                        if (isNaN(cleanNum) || cleanNum === '') {
                            doc.text(text, data.cell.x + (data.cell.width / 2), midY, { align: 'center', baseline: 'middle' });
                            return;
                        }
                        const fmtNum = cleanNum.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
                        doc.text('Rp', data.cell.x + 1.5, midY, { baseline: 'middle' });
                        doc.text(`${fmtNum},-`, data.cell.x + data.cell.width - 1.5, midY, { align: 'right', baseline: 'middle' });
                    }
                }
            });

            let finalY = doc.lastAutoTable.finalY + 6;
            const pageHeight = doc.internal.pageSize.getHeight();
            if (finalY + 75 > pageHeight) { doc.addPage(); finalY = 45; }

            doc.setFont(pdfFont, 'normal'); doc.setFontSize(9);
            doc.text('Saran dari atasan:', 25, finalY);
            doc.text('.......................................................................................................................................', 25, finalY + 5);
            finalY += 23;

            const isCollector = /collector|kolektor/i.test(unitPemohon);
            const pemohonX = isCollector ? 170 : 150;
            doc.text(`KUDUS, ${fmtDateDisplayUpper(src.tglPengajuan || today)}`, pemohonX, finalY, { align: 'center' });
            finalY += 8;

            const sig = src.ttd_pemohon || profile.ttd;
            const unitClean = unitPemohon.split('/')[0].trim();
            const labelPemohon = unitClean.toLowerCase().includes('collector')
                ? toTitleCasePdf(unitClean)
                : `Sales ${toTitleCasePdf(unitClean)}`;

            if (isCollector) {
                doc.text('Menyetujui,', 72.5, finalY, { align: 'center' });
                doc.text('Pemohon,', pemohonX, finalY, { align: 'center' });
                finalY += 20;
                if (sig) { try { doc.addImage(sig, 'PNG', pemohonX - 15, finalY - 16, 30, 15, undefined, 'FAST'); } catch (e) {} }

                doc.setFont(pdfFont, 'bold');
                doc.text('AGUS RIYANTO', 40, finalY, { align: 'center' });
                let wAp = doc.getTextWidth('AGUS RIYANTO');
                doc.setLineWidth(0.2); doc.line(40 - (wAp / 2), finalY + 1, 40 + (wAp / 2), finalY + 1);

                doc.text('SULISTIANTO', 105, finalY, { align: 'center' });
                let wSul = doc.getTextWidth('SULISTIANTO');
                doc.line(105 - (wSul / 2), finalY + 1, 105 + (wSul / 2), finalY + 1);

                const splitPem = doc.splitTextToSize(namaPemohon, 45);
                const yStartPem = finalY - ((splitPem.length - 1) * 4);
                doc.text(splitPem, pemohonX, yStartPem, { align: 'center' });
                const maxWPp = Math.max(...splitPem.map((t) => doc.getTextWidth(t)));
                doc.line(pemohonX - (maxWPp / 2), finalY + 1, pemohonX + (maxWPp / 2), finalY + 1);

                doc.setFont(pdfFont, 'normal');
                doc.text('Wakil Koordinator Sales', 40, finalY + 5, { align: 'center' });
                doc.text('Koordinator Collector', 105, finalY + 5, { align: 'center' });
                doc.text(labelPemohon, pemohonX, finalY + 5, { align: 'center' });
            } else {
                doc.text('Menyetujui,', 50, finalY, { align: 'center' });
                doc.text('Pemohon,', pemohonX, finalY, { align: 'center' });
                finalY += 20;
                if (sig) { try { doc.addImage(sig, 'PNG', pemohonX - 15, finalY - 16, 30, 15, undefined, 'FAST'); } catch (e) {} }

                doc.setFont(pdfFont, 'bold');
                doc.text('AGUS RIYANTO', 50, finalY, { align: 'center' });
                let wAp = doc.getTextWidth('AGUS RIYANTO');
                doc.setLineWidth(0.2); doc.line(50 - (wAp / 2), finalY + 1, 50 + (wAp / 2), finalY + 1);

                const splitPem = doc.splitTextToSize(namaPemohon, 45);
                const yStartPem = finalY - ((splitPem.length - 1) * 4);
                doc.text(splitPem, pemohonX, yStartPem, { align: 'center' });
                const maxWPp = Math.max(...splitPem.map((t) => doc.getTextWidth(t)));
                doc.line(pemohonX - (maxWPp / 2), finalY + 1, pemohonX + (maxWPp / 2), finalY + 1);

                doc.setFont(pdfFont, 'normal');
                doc.text('Wakil Koordinator Sales', 50, finalY + 5, { align: 'center' });
                doc.text(labelPemohon, pemohonX, finalY + 5, { align: 'center' });
            }
        };

        const cetakPdfPpd = async (rowData = null) => {
            if (!window.jspdf) return alert('Library jsPDF belum termuat!');
            if (!rowData) syncPpdHeader();
            const src = rowData || ppdForm;
            if ((!src.jadwal || src.jadwal.length === 0) && !src.tujuan) return alert('⚠️ Isi minimal 1 Jadwal Kunjungan dulu!');
            isLoading.value = true; loadingMessage.value = 'Menyiapkan PDF PPD...';
            try {
                await loadFigtreeLightForPDF();
                const { jsPDF } = window.jspdf;
                const doc = new jsPDF('portrait', 'mm', 'a4');

                // PERSIS KANTOR: Jika Kasbon dicentang, Hal 1 = Kasbon (BSKK), Hal 2 = PPD
                const gabungKasbon = !!(src.autoBuatKasbon && parseNum(src.biaya) > 0);
                if (gabungKasbon) {
                    const linkedKb = buildLinkedKasbonFromPpd(src);
                    renderBskkPdfPage(doc, linkedKb, true);
                    renderPpdPdfPage(doc, src, false);
                } else {
                    renderPpdPdfPage(doc, src, true);
                }

                let finalBlob = doc.output('blob');
                if (src.lampiranB64 && window.PDFLib) {
                    const { PDFDocument } = window.PDFLib;
                    const merged = await PDFDocument.create();
                    const d1 = await PDFDocument.load(doc.output('arraybuffer'));
                    (await merged.copyPages(d1, d1.getPageIndices())).forEach(p => merged.addPage(p));
                    const d2 = await PDFDocument.load(dataUrlToUint8Array(src.lampiranB64));
                    (await merged.copyPages(d2, d2.getPageIndices())).forEach(p => merged.addPage(p));
                    finalBlob = new Blob([await merged.save({ useObjectStreams: false })], { type: 'application/pdf' });
                }

                isLoading.value = false;
                const safeNama = String(src.nama_pemohon || profile.name || 'Karyawan').replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_');
                const tglParts = String(src.tglMulai || today).split('-');
                const tglFile = tglParts.length === 3 ? `${tglParts[2]}_${tglParts[1]}_${tglParts[0]}` : today.replace(/-/g, '_');
                const prefixFile = gabungKasbon ? 'PPD_dan_Kasbon' : 'PPD';
                await shareOrDownloadBlob(finalBlob, `${prefixFile}_${safeNama}_per_${tglFile}.pdf`, 'application/pdf');
            } catch (err) {
                isLoading.value = false;
                alert('❌ Gagal membuat PDF PPD: ' + err.message);
            }
        };

        // =========================================================
        // 2. LOGIKA KASBON (BSKK)
        // =========================================================
        const makeEmptyBskk = () => ({
            localId: null, docType: 'bskk', exportedAt: null,
            tglDokumen: today, tglTrans: today, tglPeny: today,
            ket: '', jumlah: 0, jumlahFormatted: '',
            nama: profile.name || '', bagian: profile.unit || '', email: profile.email || '', sigImage: profile.ttd || null
        });
        const bskkForm = reactive(makeEmptyBskk());

        const infoLiburTrans = computed(() => cekStatusLibur(bskkForm.tglTrans));
        const infoLiburPeny = computed(() => cekStatusLibur(bskkForm.tglPeny));

        const bskkKetHistory = computed(() => {
            const set = new Set();
            bskkDrafts.value.forEach(b => {
                const k = String(b.ket || '').trim().toUpperCase();
                if (k && k !== '-') set.add(k);
            });
            return Array.from(set).slice(0, 8);
        });

        // Modal Tarik Kasbon dari Draft PPD
        const showPullKasbonModal = ref(false);
        const ppdCandidatesForKasbon = ref([]);
        const selectedPpdForKasbon = ref([]);

        const openPullKasbonModal = () => {
            const candidates = ppdDrafts.value.filter(p => {
                if (parseNum(p.biaya) <= 0) return false;
                const sudahAda = bskkDrafts.value.some(b =>
                    b.localId === 'bskk_from_' + p.localId ||
                    (b.tglTrans === p.tglMulai && parseNum(b.jumlah) === parseNum(p.biaya))
                );
                return !sudahAda;
            });
            ppdCandidatesForKasbon.value = candidates;
            selectedPpdForKasbon.value = candidates.length === 1 ? [candidates[0].localId] : [];
            showPullKasbonModal.value = true;
        };

        const toggleSelectAllPullKasbon = (e) => {
            selectedPpdForKasbon.value = e.target.checked ? ppdCandidatesForKasbon.value.map(p => p.localId) : [];
        };

        const executePullKasbonFromPpd = async () => {
            if (selectedPpdForKasbon.value.length === 0) return;
            const targets = ppdCandidatesForKasbon.value.filter(p => selectedPpdForKasbon.value.includes(p.localId));
            for (const p of targets) {
                const kb = buildLinkedKasbonFromPpd(p);
                kb.exportedAt = null;
                await idbPut(kb);
            }
            await loadDrafts();
            showPullKasbonModal.value = false;
            selectedPpdForKasbon.value = [];
            alert(`✅ Berhasil menarik ${targets.length} Kasbon dari draft PPD!`);
        };

        const openNewBskk = () => {
            Object.assign(bskkForm, makeEmptyBskk());
            showBskkForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        const editBskkDraft = (item) => {
            Object.assign(bskkForm, makeEmptyBskk(), JSON.parse(JSON.stringify(item)));
            bskkForm.jumlahFormatted = formatDots(bskkForm.jumlah);
            showBskkForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        const onBskkJumlahInput = () => {
            bskkForm.jumlah = parseNum(bskkForm.jumlahFormatted);
            bskkForm.jumlahFormatted = formatDots(bskkForm.jumlah);
        };

        const saveBskkCore = async () => {
            if (!bskkForm.ket.trim()) { alert('⚠️ Keterangan Kasbon wajib diisi!'); return null; }
            if (parseNum(bskkForm.jumlah) <= 0) { alert('⚠️ Nominal Kasbon harus lebih dari Rp 0!'); return null; }
            if (!bskkForm.localId) bskkForm.localId = 'bskk_' + Date.now();
            bskkForm.ket = bskkForm.ket.toUpperCase().trim();
            bskkForm.nama = (bskkForm.nama || profile.name || '').toUpperCase().trim();
            bskkForm.bagian = (bskkForm.bagian || profile.unit || '').toUpperCase().trim();
            bskkForm.email = profile.email || bskkForm.email;
            bskkForm.sigImage = profile.ttd || bskkForm.sigImage || null;
            bskkForm.updatedAt = Date.now();
            await idbPut(bskkForm);
            await loadDrafts();
            return JSON.parse(JSON.stringify(bskkForm));
        };

        const saveBskkDraft = async () => {
            const saved = await saveBskkCore();
            if (!saved) return;
            showBskkForm.value = false;
            alert('✅ Draft Kasbon (BSKK) tersimpan di HP!');
        };

        const exportBskkPaket = async (item) => {
            const copy = JSON.parse(JSON.stringify(item));
            copy.sigImage = copy.sigImage || profile.ttd || null;
            copy.exportedAt = Date.now();
            await idbPut(copy);
            await loadDrafts();

            const safeKet = String(copy.ket || 'Kasbon').replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
            const fname = `Kasbon_${safeKet}_${copy.tglTrans}.json`;
            const payload = JSON.stringify({ app: 'EFORM_MOBILE', type: 'BSKK', version: 2, kasbon: copy });
            const pengirim = (copy.nama || profile.name || '-').toUpperCase();
            const waText = `Halo, kirim data E-Form (Kasbon / BSKK):\n• Nama: ${pengirim}\n• Judul File: ${fname}\n\n(Mohon lampirkan file .JSON yang baru terunduh)`;
            openFileShareModal(new Blob([payload], { type: 'application/json' }), fname, 'application/json', waText, 'json', true);
        };

        const saveAndExportBskk = async () => {
            const saved = await saveBskkCore();
            if (!saved) return;
            showBskkForm.value = false;
            await exportBskkPaket(saved);
        };

        const cetakPdfBskk = async (rowData = null) => {
            if (!window.jspdf) return alert('Library jsPDF belum termuat!');
            const src = rowData || bskkForm;
            if (!src.ket || parseNum(src.jumlah) <= 0) return alert('⚠️ Lengkapi keterangan & nominal Kasbon dulu!');
            isLoading.value = true; loadingMessage.value = 'Menyiapkan PDF Kasbon...';
            try {
                await loadFigtreeLightForPDF();
                const { jsPDF } = window.jspdf;
                const doc = new jsPDF('portrait', 'mm', 'a4');
                await renderBskkPdfPage(doc, src, true);
                isLoading.value = false;
                const safeKet = String(src.ket).replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
                await shareOrDownloadBlob(doc.output('blob'), `BSKK_${safeKet}_${src.tglTrans}.pdf`, 'application/pdf');
            } catch (err) {
                isLoading.value = false;
                alert('❌ Gagal membuat PDF Kasbon: ' + err.message);
            }
        };

        // =========================================================
        // 3. LOGIKA SURVEY REPORT
        // =========================================================
        const hasAutosave = ref(false);
        const autosavePreview = ref('');
        const autoSaveLabel = ref('');
        let autoSaveTimer = null;

        const reportFieldsPart1 = [
            { key: 'line_of_biz', label: 'Line of Biz' }, { key: 'lama_operasional', label: 'Lama Operasional' },
            { key: 'status_kepemilikan', label: 'Status Kepemilikan Lokasi' }, { key: 'perkiraan_modal', label: 'Perkiraan Modal (Disetor)' },
            { key: 'perkiraan_total_asset', label: 'Perkiraan Total Asset' }, { key: 'pemegang_saham_mayoritas', label: 'Pemegang Saham Mayoritas' },
            { key: 'jumlah_karyawan', label: 'Jumlah Karyawan' }, { key: 'merk_produk', label: 'Merk Produk' },
            { key: 'wilayah_pemasaran', label: 'Wilayah Pemasaran' }, { key: 'pembeli_utama', label: 'Pembeli Utama & % Kontribusi' },
            { key: 'industri_pembeli', label: 'Industri Pembeli' }, { key: 'top_untuk_pembeli', label: 'TOP untuk Pembeli' }
        ];
        const reportFieldsPart2 = [
            { key: 'kapasitas_produksi', label: 'Kapasitas Maksimal Produksi / Bln' }, { key: 'jumlah_mesin', label: 'Jumlah Mesin Produksi' },
            { key: 'utilisasi_produksi', label: 'Utilisasi Produksi / Bln' }, { key: 'harga_jual_produk', label: 'Harga Jual Produk' },
            { key: 'posisi_produk_pasar', label: 'Posisi Produk di Pasar' }, { key: 'tren_penjualan', label: 'Tren Penjualan (YoY & %)' },
            { key: 'bahan_baku_utama', label: 'Bahan Baku Utama' }, { key: 'konsumsi_bahan_baku', label: 'Konsumsi Bahan Baku / Bln' },
            { key: 'harga_bahan_baku', label: 'Harga Bahan Baku Utama' }, { key: 'kontribusi_produk_pura', label: 'Kontribusi Produk Pura / Bln' },
            { key: 'supplier_utama', label: 'Supplier Utama' }
        ];
        const regFields = [
            { key: 'jenis_usaha', label: 'Jenis Usaha' }, { key: 'alamat_kantor', label: 'Alamat Kantor (HO)', wide: true },
            { key: 'kota_kantor', label: 'Kota Kantor' }, { key: 'alamat_kirim_barang', label: 'Alamat Kirim Barang', wide: true },
            { key: 'alamat_kirim_invoice', label: 'Alamat Kirim Invoice', wide: true }, { key: 'presiden_direktur', label: 'Presiden Direktur' },
            { key: 'pic_purchasing', label: 'PIC Purchasing' }, { key: 'pic_keuangan', label: 'PIC Keuangan' },
            { key: 'pic_admin', label: 'PIC Admin' }, { key: 'npwp_sppkp', label: 'NPWP / SPPKP' },
            { key: 'telepon', label: 'Telepon' }, { key: 'email_perusahaan', label: 'Email Perusahaan' },
            { key: 'nama_pemilik', label: 'Nama Pemilik / Owner' }, { key: 'hp_pemilik', label: 'No. HP Pemilik' },
            { key: 'nik_pemilik', label: 'NIK Pemilik' }, { key: 'detail_order_po', label: 'Detail Order / PO', wide: true },
            { key: 'nilai_order_po', label: 'Nilai Order / PO' }, { key: 'top_order', label: 'TOP Order' }, { key: 'via_bank', label: 'Via Bank' }
        ];
        const daftarLampiran = [
            'Copy Akte Perusahaan', 'Copy SIUP / TDP', 'Copy NPWP Perusahaan', 'Copy SPPKP / SKT',
            'Copy KTP Pemilik / Direktur', 'Copy KK (customer perorangan)', 'Copy Surat keterangan Merk',
            'Copy NPWP Pribadi', 'Laporan/Informasi Keuangan: Sendiri/ Parent co.', 'Rekening Koran'
        ];

        const makeEmptyForm = () => ({
            localId: null, docType: 'survey', exportedAt: null,
            kode_customer: '-', nama_customer: '', alamat_visit: '', tanggal_visit: today, pic_customer: '',
            surveyor_name: profile.name || '', surveyor_email: profile.email || '', surveyor_unit: profile.unit || '', ttd_surveyor: profile.ttd || null,
            data_survey_report: { performa_pembayaran_buyer: '', performa_pembayaran_ket: '', omzet_per_bulan: '', observasi: '', informasi_tambahan: '' },
            data_kunjungan: {
                mode: 'upload', scan_file_b64: '',
                bertemu_dengan: [{ nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }],
                team_kunjungan: [{ nama: profile.name || '', jabatan: profile.unit || '', hp:'' }, { nama:'', jabatan:'', hp:'' }, { nama:'', jabatan:'', hp:'' }],
                permohonan_top_hari: '', permohonan_top_dasar: 'Barang / Invoice', mekanisme_pembayaran: [], jadwal_pickup_giro: '', note: ''
            },
            data_registrasi: {
                mode: 'upload', scan_file_b64: '', jenis_pengajuan: 'Customer Baru',
                lampiran: [], lampiran_files_b64: {}, catatan: '', diajukan_oleh: profile.name || ''
            },
            foto_dokumentasi_b64: []
        });
        const form = reactive(makeEmptyForm());

        const formProgress = computed(() => {
            const rep = form.data_survey_report || {}, kunj = form.data_kunjungan || {}, reg = form.data_registrasi || {};
            let score = 0;
            if ((form.nama_customer || '').trim()) score++;
            if ((form.alamat_visit || '').trim()) score++;
            if ((form.pic_customer || '').trim()) score++;
            const repCnt = [...reportFieldsPart1.map(f => f.key), ...reportFieldsPart2.map(f => f.key), 'performa_pembayaran_buyer', 'omzet_per_bulan', 'detail_top', 'metode_pembayaran', 'observasi']
                .filter(k => String(rep[k] || '').trim() !== '').length;
            if (repCnt >= 3) score++; if (repCnt >= 10) score++; if ((rep.observasi || '').trim()) score++;
            const hasKunj = !!(kunj.scan_file_b64 || (kunj.bertemu_dengan || []).some(b => b && b.nama) || kunj.permohonan_top_hari);
            const hasReg = !!(reg.scan_file_b64 || reg.jenis_usaha || reg.npwp_sppkp || reg.nama_pemilik);
            const hasLamp = Object.keys(reg.lampiran_files_b64 || {}).length > 0;
            const hasFoto = (form.foto_dokumentasi_b64 || []).length > 0;
            if (hasKunj) score++; if (hasReg) score++; if (hasLamp) score++; if (hasFoto) score++;
            return { percent: Math.min(100, Math.round((score / 10) * 100)), filledTabs: { report: repCnt > 0, kunjungan: hasKunj, registrasi: hasReg || hasLamp, dokumentasi: hasFoto } };
        });

        const tabOrder = ['report', 'kunjungan', 'registrasi', 'dokumentasi'];
        const scrollToTabs = () => nextTick(() => { const el = document.getElementById('tab-anchor'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
        const goNextTab = () => { const i = tabOrder.indexOf(activeTab.value); if (i >= 0 && i < 3) { activeTab.value = tabOrder[i + 1]; scrollToTabs(); } };
        const goPrevTab = () => { const i = tabOrder.indexOf(activeTab.value); if (i > 0) { activeTab.value = tabOrder[i - 1]; scrollToTabs(); } };

        const applyDraftToForm = (item) => {
            const base = makeEmptyForm(), copy = JSON.parse(JSON.stringify(item));
            Object.assign(form, base, copy, { docType: 'survey' });
            form.data_survey_report = { ...base.data_survey_report, ...(copy.data_survey_report || {}) };
            const kunjSrc = copy.data_kunjungan || {};
            const hasDigK = (kunjSrc.bertemu_dengan || []).some(b => b && b.nama) || !!kunjSrc.permohonan_top_hari;
            form.data_kunjungan = { ...base.data_kunjungan, ...kunjSrc, mode: kunjSrc.mode ? kunjSrc.mode : (kunjSrc.scan_file_b64 ? 'upload' : (hasDigK ? 'form' : 'upload')), scan_file_b64: kunjSrc.scan_file_b64 || '' };
            const regSrc = copy.data_registrasi || {};
            const hasDigR = !!(regSrc.jenis_usaha || regSrc.npwp_sppkp || regSrc.nama_pemilik || regSrc.detail_order_po);
            form.data_registrasi = { ...base.data_registrasi, ...regSrc, mode: regSrc.mode ? regSrc.mode : (regSrc.scan_file_b64 ? 'upload' : (hasDigR ? 'form' : 'upload')), scan_file_b64: regSrc.scan_file_b64 || '', lampiran: Array.isArray(regSrc.lampiran) ? regSrc.lampiran : [], lampiran_files_b64: (regSrc.lampiran_files_b64 && typeof regSrc.lampiran_files_b64 === 'object') ? regSrc.lampiran_files_b64 : {} };
            form.foto_dokumentasi_b64 = Array.isArray(copy.foto_dokumentasi_b64) ? copy.foto_dokumentasi_b64 : [];
        };

        const openNewForm = () => { Object.assign(form, makeEmptyForm()); autoSaveLabel.value = ''; activeTab.value = 'report'; showForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' }); };
        const editDraft = (item) => { applyDraftToForm(item); autoSaveLabel.value = ''; activeTab.value = 'report'; showForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' }); };

        const clearAutosave = async () => { if (autoSaveTimer) clearTimeout(autoSaveTimer); try { await idbDelete(AUTOSAVE_KEY); } catch (e) {} hasAutosave.value = false; autosavePreview.value = ''; };
        const closeFormCancel = async () => { await clearAutosave(); showForm.value = false; };
        const checkAutosave = async () => {
            try {
                const temp = await idbGet(AUTOSAVE_KEY);
                hasAutosave.value = !!(temp && temp.payload);
                autosavePreview.value = temp?.payload?.nama_customer || '';
            } catch (e) {}
        };
        const restoreAutosave = async () => {
            const temp = await idbGet(AUTOSAVE_KEY); if (!temp?.payload) return;
            applyDraftToForm(temp.payload); autoSaveLabel.value = 'Dipulihkan dari Auto-Save';
            activeTab.value = 'report'; showForm.value = true; window.scrollTo({ top: 0, behavior: 'smooth' });
        };
        const discardAutosave = async () => { if (confirm('Buang ketikan sementara?')) await clearAutosave(); };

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
                        await idbPut(snap); await loadDrafts();
                    }
                    const now = new Date();
                    autoSaveLabel.value = `Auto-save ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
                } catch (e) {}
            }, 1500);
        }, { deep: true });

        const loadDrafts = async () => { draftList.value = (await idbGetAll()).filter(x => x.localId !== AUTOSAVE_KEY); };
        const saveDraft = async () => {
            if (!form.nama_customer.trim()) return alert('⚠️ Nama Customer wajib diisi!');
            if (!form.localId) form.localId = 'sr_' + Date.now();
            form.nama_customer = form.nama_customer.toUpperCase().trim();
            form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
            form.updatedAt = Date.now();
            await idbPut(form); await clearAutosave(); await loadDrafts();
            showForm.value = false; alert('✅ Draft Survey tersimpan di HP!');
        };
        const deleteDraft = async (id) => { if (confirm('Hapus draft ini dari perangkat?')) { await idbDelete(id); await loadDrafts(); } };

        const uploadFotoLokal = async (e) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres foto...';
            try { for (const f of files) form.foto_dokumentasi_b64.push(await compressImageToDataUrl(f, 1000, 0.72)); }
            finally { isLoading.value = false; e.target.value = ''; }
        };
        const uploadLampiranLokal = async (e, jenisLamp) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = `Mengompres ${jenisLamp}...`;
            try {
                form.data_registrasi.lampiran_files_b64[jenisLamp] = await mergeFilesToPdfBase64(files);
                if (!form.data_registrasi.lampiran.includes(jenisLamp)) form.data_registrasi.lampiran.push(jenisLamp);
            } catch (err) { alert('❌ Gagal memproses lampiran.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };
        const uploadKunjunganLokal = async (e) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres Form Kunjungan...';
            try { form.data_kunjungan.scan_file_b64 = await mergeFilesToPdfBase64(files); form.data_kunjungan.mode = 'upload'; }
            catch (err) { alert('❌ Gagal memproses file.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };
        const uploadRegistrasiLokal = async (e) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Mengompres Form Registrasi...';
            try { form.data_registrasi.scan_file_b64 = await mergeFilesToPdfBase64(files); form.data_registrasi.mode = 'upload'; }
            catch (err) { alert('❌ Gagal memproses file.'); }
            finally { isLoading.value = false; e.target.value = ''; }
        };

        // Dikte Suara (Semua Modul)
        const activeVoiceTarget = ref('');
        let activeRecognition = null;
        const toggleVoice = (target) => {
            const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!SR) return alert('⚠️ Browser HP ini belum mendukung Dikte Suara. Coba pakai Chrome.');
            if (activeVoiceTarget.value === target && activeRecognition) { try { activeRecognition.stop(); } catch (e) {} activeVoiceTarget.value = ''; return; }
            if (activeRecognition) { try { activeRecognition.stop(); } catch (e) {} }
            try {
                const rec = new SR(); rec.lang = 'id-ID'; rec.interimResults = false; rec.maxAlternatives = 1;
                activeRecognition = rec; activeVoiceTarget.value = target;
                rec.onresult = (event) => {
                    const spoken = (event.results?.[0]?.[0]?.transcript || '').trim(); if (!spoken) return;
                    const app = (c, t) => (c && String(c).trim()) ? `${String(c).trim()} ${t}` : t;
                    if (target === 'alamat_visit') form.alamat_visit = app(form.alamat_visit, spoken);
                    else if (target === 'kunjungan_note') form.data_kunjungan.note = app(form.data_kunjungan.note, spoken);
                    else if (target === 'jadwal_kota') addKotaChipJadwal(spoken);
                    else if (target === 'jadwal_instansi') addCustomerChipJadwal(spoken);
                    else if (target === 'jadwal_keperluan') tempJadwal.keperluan = app(tempJadwal.keperluan, spoken.toUpperCase());
                    else if (target === 'bskk_ket') bskkForm.ket = app(bskkForm.ket, spoken.toUpperCase());
                    else if (target in form.data_survey_report) form.data_survey_report[target] = app(form.data_survey_report[target], spoken);
                };
                rec.onerror = () => { activeVoiceTarget.value = ''; };
                rec.onend = () => { activeVoiceTarget.value = ''; };
                rec.start();
            } catch (err) { activeVoiceTarget.value = ''; }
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
            const start = el.selectionStart, end = el.selectionEnd, lineStart = val.lastIndexOf('\n', start - 1) + 1;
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

        // PDF Survey Helpers
        const fmtTglSurvey = (tglStr, denganHari = false) => {
            if (!tglStr) return '-';
            const p = String(tglStr).split('T')[0].split('-');
            if (p.length !== 3) return tglStr;
            const bln = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
            const hari = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
            const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
            const t = `${p[2]} ${bln[Number(p[1]) - 1] || p[1]} ${p[0]}`;
            return denganHari ? `${hari[dt.getDay()]}, ${t}` : t;
        };
        const chk = (c) => c ? '[X]' : '[  ]';

        const buildHangingIndentHooks = (doc, colWidthMm, targetColIdx = 0) => ({
            didParseCell: (data) => {
                if (data.section !== 'body' || data.column.index !== targetColIdx) return;
                const rawObj = data.cell.raw;
                const raw = (rawObj && typeof rawObj === 'object' && 'content' in rawObj) ? String(rawObj.content || '') : (Array.isArray(rawObj) ? rawObj.join('\n') : String(rawObj || ''));
                if (!/^\s*(?:•|-|\d+\.)\s+/m.test(raw)) return;
                const fontSize = data.cell.styles.fontSize || 8;
                doc.setFont(data.cell.styles.font || 'helvetica', data.cell.styles.fontStyle || 'normal'); doc.setFontSize(fontSize);
                const maxW = Math.max(20, colWidthMm - data.cell.padding('left') - data.cell.padding('right')), indentW = 5.5, parsedLines = [];
                raw.split('\n').forEach((line) => {
                    const m = line.match(/^\s*(•|-|\d+\.)\s+(.*)$/);
                    if (m) {
                        doc.splitTextToSize(m[2].replace(/^['`’]+\s*/, '') || ' ', maxW - indentW).forEach((wl, idx) => parsedLines.push({ marker: idx === 0 ? m[1] : '', text: wl, indented: true }));
                    } else {
                        doc.splitTextToSize(line || ' ', maxW).forEach((wl) => parsedLines.push({ marker: '', text: wl, indented: false }));
                    }
                });
                data.cell._hangingLines = parsedLines; data.cell._indentW = indentW; data.cell.text = parsedLines.map(() => ' ');
            },
            didDrawCell: (data) => {
                if (data.section !== 'body' || !data.cell._hangingLines) return;
                const fontSize = data.cell.styles.fontSize || 8, factor = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15;
                const lineH = (fontSize * factor) / doc.internal.scaleFactor, startX = data.cell.x + data.cell.padding('left');
                let curY = data.cell.y + data.cell.padding('top') + (fontSize / doc.internal.scaleFactor) * 0.85;
                doc.setFont(data.cell.styles.font || 'helvetica', data.cell.styles.fontStyle || 'normal'); doc.setFontSize(fontSize); doc.setTextColor(0, 0, 0);
                data.cell._hangingLines.forEach((ln) => { if (ln.marker) doc.text(ln.marker, startX, curY); doc.text(ln.text, ln.indented ? startX + data.cell._indentW : startX, curY); curY += lineH; });
            }
        });

        const renderSurveyReportPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const rep = src.data_survey_report || {}, v = (x) => (x !== undefined && x !== null && String(x).trim() !== '') ? String(x).trim() : '-';
            doc.setTextColor(0,0,0); doc.setFont('helvetica','bold'); doc.setFontSize(14); doc.text('SURVEY REPORT', 105, 16, { align: 'center' }); doc.setLineWidth(0.5); doc.line(80, 18, 130, 18);
            doc.autoTable({ startY: 22, margin: { left: 14, right: 14 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold', fillColor: [245,245,245] }, 1: { cellWidth: 136 } }, body: [['CUSTOMER', `${v(src.nama_customer).toUpperCase()}${src.kode_customer && src.kode_customer !== '-' ? ' ('+src.kode_customer+')' : ''}`], ['ALAMAT VISIT', v(src.alamat_visit)], ['TANGGAL VISIT', fmtTglSurvey(src.tanggal_visit, true)], ['PIC CUSTOMER', v(src.pic_customer)], ['SURVEYOR', v(src.surveyor_name).toUpperCase()]] });
            const perf = rep.performa_pembayaran_buyer || '', perfText = `${chk(perf==='Baik')} Baik (OD <= 7 hr)   ${chk(perf==='Fair')} Fair (7 < OD < 30 hr)   ${chk(perf==='Buruk')} Buruk (OD >= 30 hr)` + (rep.performa_pembayaran_ket ? `\nCatatan: ${rep.performa_pembayaran_ket}` : '');
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 4, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.8, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0], valign: 'middle' }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 }, columnStyles: { 0: { cellWidth: 74, fontStyle: 'bold' }, 1: { cellWidth: 108 } }, head: [[{ content: 'HASIL INVESTIGASI OPERASIONAL', colSpan: 2 }]], body: [...reportFieldsPart1.map(f => [f.label, v(rep[f.key])]), ['Performa pembayaran buyer', perfText], ['Nilai (klaim) omzet penjualan / bulan', v(rep.omzet_per_bulan)], ...reportFieldsPart2.map(f => [f.label, v(rep[f.key])])], ...buildHangingIndentHooks(doc, 108, 1) });
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 5, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 }, columnStyles: { 0: { cellWidth: 74, fontStyle: 'bold' }, 1: { cellWidth: 108 } }, head: [[{ content: 'TRANSAKSI DENGAN PURA', colSpan: 2 }]], body: [['Alamat pengiriman barang', v(rep.alamat_pengiriman)], ['PIC konfirmasi invoice & pembayaran', v(rep.pic_invoice_bayar)], ['Hari khusus penerimaan invoice', v(rep.hari_khusus_invoice)], ['Dokumen penagihan', v(rep.dokumen_penagihan)], ['Detail TOP', v(rep.detail_top)], ['Metode pembayaran', v(rep.metode_pembayaran)]] });
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 5, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 }, head: [['HASIL OBSERVASI']], body: [[{ content: v(rep.observasi), styles: { minCellHeight: 22 } }]], ...buildHangingIndentHooks(doc, 182, 0) });
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 4, margin: { left: 14, right: 14, top: 14, bottom: 14 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold', halign: 'left', fontSize: 8.5 }, head: [['INFORMASI TAMBAHAN']], body: [[{ content: v(rep.informasi_tambahan), styles: { minCellHeight: 16 } }]], ...buildHangingIndentHooks(doc, 182, 0) });
            let yTtd = doc.lastAutoTable.finalY + 10; if (yTtd + 30 > 285) { doc.addPage(); yTtd = 22; }
            doc.setFontSize(8.5); doc.setFont('helvetica', 'normal'); doc.text('TTD Surveyor,', 162, yTtd, { align: 'center' });
            const sigImg = src.ttd_surveyor || profile.ttd; if (sigImg) { try { doc.addImage(sigImg, 'PNG', 147, yTtd + 3, 30, 15, undefined, 'FAST'); } catch (e) {} }
            doc.setFont('helvetica', 'bold'); doc.text(`( ${v(src.surveyor_name || profile.name).toUpperCase()} )`, 162, yTtd + 23, { align: 'center' });
        };

        const renderKunjunganPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const k = src.data_kunjungan || {}, v = (x) => (x !== undefined && x !== null && String(x).trim() !== '') ? String(x).trim() : '';
            doc.setTextColor(0,0,0); doc.setFont('helvetica','bold'); doc.setFontSize(10);
            doc.text('PURA GROUP', 15, 16);
            doc.setFontSize(14);
            doc.text('FORM KUNJUNGAN KE CUSTOMER', 105, 24, { align: 'center' }); doc.setLineWidth(0.5); doc.line(60, 26, 150, 26);
            doc.autoTable({ startY: 31, margin: { left: 15, right: 15 }, theme: 'plain', styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.5, textColor: [0,0,0] }, columnStyles: { 0: { cellWidth: 34, fontStyle: 'bold' }, 1: { cellWidth: 4 }, 2: { cellWidth: 142 } }, body: [['Hari / Tanggal', ':', fmtTglSurvey(src.tanggal_visit, true)], ['Nama Customer', ':', v(src.nama_customer).toUpperCase()], ['Alamat', ':', v(src.alamat_visit) || '-']] });
            const lb = Array.isArray(k.bertemu_dengan) ? k.bertemu_dengan : [{},{},{}];
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 5, margin: { left: 15, right: 15 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.2, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold' }, head: [[{ content: 'BERTEMU DENGAN (PIHAK CUSTOMER)', colSpan: 4 }], ['No', 'Nama', 'Jabatan', 'No. HP']], body: [0,1,2].map(i => [String(i+1), v(lb[i]?.nama), v(lb[i]?.jabatan), v(lb[i]?.hp)]) });
            const lt = Array.isArray(k.team_kunjungan) ? k.team_kunjungan : [{},{},{}];
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 5, margin: { left: 15, right: 15 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.2, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold' }, head: [[{ content: 'TEAM KUNJUNGAN (PURA GROUP)', colSpan: 4 }], ['No', 'Nama', 'Jabatan', 'No. HP']], body: [0,1,2].map(i => [String(i+1), v(lt[i]?.nama), v(lt[i]?.jabatan), v(lt[i]?.hp)]) });
            const mek = Array.isArray(k.mekanisme_pembayaran) ? k.mekanisme_pembayaran : [];
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 6, margin: { left: 15, right: 15 }, theme: 'grid', styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.5, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] }, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold' }, columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' }, 1: { cellWidth: 128 } }, head: [[{ content: 'PERMOHONAN TOP & PAYMENT STATEMENT', colSpan: 2 }]], body: [[{ content: 'Pernyataan pembayaran yang menyatakan bahwa ini mewakili perusahaan / perorangan dalam Hal Permohonan Tempo Pembayaran (TOP) selaku Customer / pembeli kepada PT. PURA BARUTAMA selaku Supplier / penjual:', colSpan: 2, styles: { fontStyle: 'italic', fontSize: 8 } }], ['Permohonan TOP', `${k.permohonan_top_hari || '....'} Hari setelah terima ${k.permohonan_top_dasar || 'Barang / Invoice'}`], ['Mekanisme Pembayaran', `${chk(mek.includes('Transfer'))} Transfer   ${chk(mek.includes('Cover Giro'))} Cover Giro   ${chk(mek.includes('Bayar Cash Via Bank'))} Cash Via Bank`], ['Jadwal Pick-Up Giro', v(k.jadwal_pickup_giro) || '-'], ['Note', { content: v(k.note) || '-', styles: { minCellHeight: 16 } }]] });
            let ySig = doc.lastAutoTable.finalY + 14; if (ySig + 42 > 285) { doc.addPage(); ySig = 25; }
            doc.setFontSize(9); doc.setFont('helvetica','bold'); doc.text('PT. PURA BARUTAMA', 55, ySig, { align: 'center' }); doc.text('CUSTOMER', 155, ySig, { align: 'center' });
            const sig = src.ttd_surveyor || profile.ttd; if (sig) { try { doc.addImage(sig, 'PNG', 40, ySig + 4, 30, 15, undefined, 'FAST'); } catch (e) {} }
            doc.text(`( ${v(src.surveyor_name || profile.name).toUpperCase() || '...................'} )`, 55, ySig + 25, { align: 'center' });
            doc.text(`( ${v(lb[0]?.nama).toUpperCase() || '...................'} )`, 155, ySig + 25, { align: 'center' });
            doc.setFontSize(7.5); doc.setFont('helvetica','italic');
            doc.text('Keterangan:', 15, ySig + 36);
            doc.text('1. Izin kunjungan setelah Konfirmasi dengan Pihak Customer dan diketahui sales atau admin sales', 15, ySig + 40);
            doc.text('2. Customer menandatangani dan memberikan stempel perusahaan sebagai Bukti Kunjungan', 15, ySig + 44);
        };

        const renderRegistrasiPdf = (doc, src, isFirstPage) => {
            if (!isFirstPage) doc.addPage('a4', 'portrait');
            const r = src.data_registrasi || {}, v = (x) => (x !== undefined && x !== null && String(x).trim() !== '') ? String(x).trim() : '-';
            doc.setTextColor(0,0,0); doc.setFont('helvetica','bold'); doc.setFontSize(13); doc.text('FORM REGISTRASI / UPDATE CUSTOMER', 105, 14, { align: 'center' });
            doc.setFontSize(8); doc.setFont('helvetica','normal'); doc.text(`Tanggal: ${fmtTglSurvey(src.tanggal_visit)}`, 14, 20);
            doc.text(`${chk(r.jenis_pengajuan==='Customer Baru')} Customer Baru   ${chk(r.jenis_pengajuan==='Update data/informasi')} Update Data`, 196, 20, { align: 'right' });
            const tbl = { font: 'helvetica', fontSize: 7.5, cellPadding: 1.6, lineColor: [0,0,0], lineWidth: 0.2, textColor: [0,0,0] };
            doc.autoTable({ startY: 23, margin: { left: 14, right: 14 }, theme: 'grid', styles: tbl, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold' }, columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold' }, 1: { cellWidth: 136 } }, head: [[{ content: 'DATA CUSTOMER & PERUSAHAAN', colSpan: 2 }]], body: [['Nama Customer', v(src.nama_customer).toUpperCase()], ...regFields.map(f => [f.label, v(r[f.key])])] });
            const lp = Array.isArray(r.lampiran) ? r.lampiran : [];
            doc.autoTable({ startY: doc.lastAutoTable.finalY + 3, margin: { left: 14, right: 14 }, theme: 'grid', styles: tbl, headStyles: { fillColor: [226,232,240], textColor: [0,0,0], fontStyle: 'bold' }, head: [[{ content: 'LAMPIRAN KELENGKAPAN DATA', colSpan: 2 }]], body: [[lp.map(x => `[X] ${x}`).join(', ') || '-', `Catatan: ${v(r.catatan)}`]] });
            let yTtd = doc.lastAutoTable.finalY + 8; if (yTtd + 28 > 286) { doc.addPage(); yTtd = 20; }
            doc.setFontSize(8); doc.text('Diajukan oleh,', 162, yTtd, { align: 'center' });
            const sig = src.ttd_surveyor || profile.ttd; if (sig) { try { doc.addImage(sig, 'PNG', 147, yTtd + 2, 30, 14, undefined, 'FAST'); } catch (e) {} }
            doc.setFont('helvetica','bold'); doc.text(`( ${v(r.diajukan_oleh || src.surveyor_name || profile.name).toUpperCase()} )`, 162, yTtd + 20, { align: 'center' });
        };

        const renderDokumentasiPdf = async (doc, src, isFirstPage) => {
            const fotos = Array.isArray(src.foto_dokumentasi_b64) ? src.foto_dokumentasi_b64.filter(Boolean) : [];
            if (fotos.length === 0) return false;
            const v = (x) => (x !== undefined && x !== null && String(x).trim() !== '') ? String(x).trim() : '-';
            const totalPages = Math.ceil(fotos.length / 4);
            for (let pIdx = 0; pIdx < totalPages; pIdx++) {
                if (!isFirstPage || pIdx > 0) doc.addPage('a4', 'portrait');
                doc.setTextColor(0,0,0); doc.setFont('helvetica','bold'); doc.setFontSize(12); doc.text('DOKUMENTASI CUSTOMER', 105, 16, { align: 'center' });
                const frameX = 14, frameY = 21, frameW = 182, frameH = 258, headerH = 38;
                doc.setDrawColor(0,0,0); doc.setLineWidth(0.35); doc.rect(frameX, frameY, frameW, frameH); doc.line(frameX, frameY + headerH, frameX + frameW, frameY + headerH);
                doc.setFontSize(9); doc.setFont('helvetica','normal');
                let curY = frameY + 7.5;
                [['CUSTOMER', v(src.nama_customer).toUpperCase(), 1], ['ALAMAT VISIT', v(src.alamat_visit), 2], ['TANGGAL VISIT', fmtTglSurvey(src.tanggal_visit), 1], ['PIC OF CUSTOMER', v(src.pic_customer), 1]].forEach(([l, val, ml]) => {
                    doc.text(l, frameX + 4, curY); doc.text(':', frameX + 44, curY);
                    const lines = doc.splitTextToSize(val, frameW - 52).slice(0, ml);
                    doc.text(lines, frameX + 48, curY); curY += Math.max(1, lines.length) * 4.8 + 2.2;
                });
                const chunk = fotos.slice(pIdx * 4, pIdx * 4 + 4);
                const cellW = (frameW - 18) / 2, cellH = (frameH - headerH - 20) / 2;
                for (let i = 0; i < chunk.length; i++) {
                    const boxX = frameX + 6 + (i % 2) * (cellW + 6), boxY = frameY + headerH + 6 + Math.floor(i / 2) * (cellH + 8);
                    const imgEl = await loadImgEl(chunk[i]);
                    if (imgEl && imgEl.naturalWidth > 0) {
                        const ratio = Math.min(cellW / imgEl.naturalWidth, cellH / imgEl.naturalHeight);
                        const dw = imgEl.naturalWidth * ratio, dh = imgEl.naturalHeight * ratio;
                        try { doc.addImage(imgEl, 'JPEG', boxX + (cellW - dw) / 2, boxY + (cellH - dh) / 2, dw, dh, undefined, 'FAST'); } catch (e) {}
                    }
                }
            }
            return true;
        };

        const cetakPdfSurvey = async (rowData = null, jenisForm = 'all') => {
            if (!window.jspdf) return alert('Library jsPDF belum termuat!');
            const src = rowData || form;
            if (!src.nama_customer || !String(src.nama_customer).trim()) return alert('⚠️ Nama Customer wajib diisi dulu!');
            if (!rowData) {
                if (!confirm('Download PDF HANYA membuat file baca/WA (belum kirim ke kantor).\nKlik [OK] untuk simpan draft & lanjut Download PDF.')) return;
                if (!form.localId) form.localId = 'sr_' + Date.now();
                form.nama_customer = form.nama_customer.toUpperCase().trim();
                form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
                form.updatedAt = Date.now();
                await idbPut(form); await loadDrafts();
            }
            isLoading.value = true; loadingMessage.value = 'Menyiapkan PDF Survey...';
            try {
                await loadFigtreeLightForPDF();
                const kunjScanB64 = (src.data_kunjungan?.mode === 'upload' && src.data_kunjungan?.scan_file_b64) ? src.data_kunjungan.scan_file_b64 : '';
                const regScanB64 = (src.data_registrasi?.mode === 'upload' && src.data_registrasi?.scan_file_b64) ? src.data_registrasi.scan_file_b64 : '';
                const safeCust = String(src.nama_customer).replace(/[^a-zA-Z0-9]/g, '_').substring(0, 35);
                const tglClean = String(src.tanggal_visit || today).split('T')[0].split('-').reverse().join('_');
                const fileName = `${jenisForm.toUpperCase()}_${safeCust}_${tglClean}.pdf`;

                let finalBlob = null;
                if (jenisForm === 'kunjungan' && kunjScanB64) {
                    finalBlob = new Blob([dataUrlToUint8Array(kunjScanB64)], { type: 'application/pdf' });
                } else if (jenisForm === 'registrasi' && regScanB64) {
                    const lampList = Object.values(src.data_registrasi?.lampiran_files_b64 || {}).filter(b => typeof b === 'string' && b.includes('base64,'));
                    if (lampList.length > 0 && window.PDFLib) {
                        const { PDFDocument } = window.PDFLib, mergedDoc = await PDFDocument.create();
                        for (const b64 of [regScanB64, ...lampList]) {
                            try { const lDoc = await PDFDocument.load(dataUrlToUint8Array(b64)); (await mergedDoc.copyPages(lDoc, lDoc.getPageIndices())).forEach(p => mergedDoc.addPage(p)); } catch (e) {}
                        }
                        finalBlob = new Blob([await mergedDoc.save({ useObjectStreams: false })], { type: 'application/pdf' });
                    } else finalBlob = new Blob([dataUrlToUint8Array(regScanB64)], { type: 'application/pdf' });
                } else {
                    const { jsPDF } = window.jspdf, doc = new jsPDF('portrait', 'mm', 'a4');
                    let first = true;
                    if (jenisForm === 'report' || jenisForm === 'all') { renderSurveyReportPdf(doc, src, first); first = false; }
                    if ((jenisForm === 'kunjungan' || jenisForm === 'all') && !kunjScanB64) { renderKunjunganPdf(doc, src, first); first = false; }
                    if ((jenisForm === 'registrasi' || jenisForm === 'all') && !regScanB64) { renderRegistrasiPdf(doc, src, first); first = false; }
                    if (jenisForm === 'dokumentasi' || jenisForm === 'all') {
                        const ok = await renderDokumentasiPdf(doc, src, first);
                        if (!ok && jenisForm === 'dokumentasi') { isLoading.value = false; return alert('⚠️ Belum ada foto dokumentasi!'); }
                    }
                    finalBlob = doc.output('blob');
                    const extras = [];
                    if (jenisForm === 'all' && kunjScanB64) extras.push(kunjScanB64);
                    if (jenisForm === 'all' && regScanB64) extras.push(regScanB64);
                    if (jenisForm === 'registrasi' || jenisForm === 'all') Object.values(src.data_registrasi?.lampiran_files_b64 || {}).forEach(b => { if (typeof b === 'string' && b.includes('base64,')) extras.push(b); });
                    if (extras.length > 0 && window.PDFLib) {
                        const { PDFDocument } = window.PDFLib, mergedDoc = await PDFDocument.create();
                        const mainDoc = await PDFDocument.load(doc.output('arraybuffer'));
                        (await mergedDoc.copyPages(mainDoc, mainDoc.getPageIndices())).forEach(p => mergedDoc.addPage(p));
                        for (const b64 of extras) {
                            try { const lDoc = await PDFDocument.load(dataUrlToUint8Array(b64)); (await mergedDoc.copyPages(lDoc, lDoc.getPageIndices())).forEach(p => mergedDoc.addPage(p)); } catch (e) {}
                        }
                        finalBlob = new Blob([await mergedDoc.save({ useObjectStreams: false })], { type: 'application/pdf' });
                    }
                }
                isLoading.value = false;
                await shareOrDownloadBlob(finalBlob, fileName, 'application/pdf');
            } catch (err) { isLoading.value = false; alert('❌ Gagal membuat PDF: ' + err.message); }
        };

        const exportPaket = async (item) => {
            const copy = JSON.parse(JSON.stringify(item));
            copy.ttd_surveyor = copy.ttd_surveyor || profile.ttd || null;
            copy.exportedAt = Date.now();
            if (copy.localId) { await idbPut(copy); if (form.localId === copy.localId) form.exportedAt = copy.exportedAt; await loadDrafts(); }
            const safeName = String(copy.nama_customer || 'Customer').replace(/[^a-zA-Z0-9]/g, '_').substring(0, 35);
            const fname = `Survey_${safeName}_${copy.tanggal_visit}.json`;
            const payload = JSON.stringify({ app: 'EFORM_MOBILE', type: 'SURVEY', version: 2, paket: copy });
            const pengirim = (copy.surveyor_name || profile.name || '-').toUpperCase();
            const waText = `Halo, kirim data E-Form (Survey Report):\n• Nama: ${pengirim}\n• Judul File: ${fname}\n\n(Mohon lampirkan file .JSON yang baru terunduh)`;
            openFileShareModal(new Blob([payload], { type: 'application/json' }), fname, 'application/json', waText, 'json', true);
        };

        const saveAndExportKantor = async () => {
            if (!form.nama_customer.trim()) return alert('⚠️ Nama Customer wajib diisi dulu!');
            if (!form.localId) form.localId = 'sr_' + Date.now();
            form.nama_customer = form.nama_customer.toUpperCase().trim();
            form.ttd_surveyor = form.ttd_surveyor || profile.ttd || null;
            form.updatedAt = Date.now();
            await idbPut(form); await clearAutosave(); await loadDrafts();
            await exportPaket(JSON.parse(JSON.stringify(form)));
        };

        // Import Universal .JSON (PPD / BSKK / PPD_BSKK / SURVEY)
        const importPaketHp = async (e) => {
            const files = Array.from(e.target.files || []); if (!files.length) return;
            isLoading.value = true; loadingMessage.value = 'Membuka file .JSON...';
            let sukses = 0;
            try {
                for (const f of files) {
                    try {
                        const parsed = JSON.parse(await f.text());
                        if (parsed.type === 'PPD' || parsed.type === 'PPD_BSKK') {
                            if (parsed.ppd) {
                                const p = parsed.ppd; p.docType = 'ppd'; p.localId = p.localId || ('ppd_' + Date.now()); p.updatedAt = Date.now();
                                await idbPut(p); sukses++;
                            }
                            if (parsed.kasbon) {
                                const k = parsed.kasbon; k.docType = 'bskk'; k.localId = k.localId || ('bskk_' + Date.now()); k.updatedAt = Date.now();
                                await idbPut(k); sukses++;
                            }
                        } else if (parsed.type === 'BSKK' && parsed.kasbon) {
                            const k = parsed.kasbon; k.docType = 'bskk'; k.localId = k.localId || ('bskk_' + Date.now()); k.updatedAt = Date.now();
                            await idbPut(k); sukses++;
                        } else {
                            const pkt = parsed.paket || parsed;
                            if (!pkt || !pkt.nama_customer) continue;
                            pkt.docType = 'survey';
                            if (!pkt.localId || pkt.localId === AUTOSAVE_KEY) pkt.localId = 'sr_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
                            pkt.updatedAt = Date.now();
                            await idbPut(pkt); sukses++;
                        }
                    } catch (errF) {}
                }
                await loadDrafts();
                alert(sukses > 0 ? `✅ Berhasil membuka ${sukses} data dari file .JSON!` : '⚠️ File .JSON tidak dikenali.');
            } finally { isLoading.value = false; e.target.value = ''; }
        };

        onMounted(async () => {
            if (isDark.value) document.documentElement.classList.add('dark');
            applyThemeClass(activeTheme.value);
            if (profile.unit === 'SALES' && activeModule.value === 'survey') activeModule.value = 'ppd';
            await loadDrafts();
            await checkAutosave();
            if (!profile.name) openProfileModal();
        });

        return {
            isDark, toggleDark, isLoading, loadingMessage, activeModule, isAnyFormOpen, canAccessSurvey,
            shareModal, closeShareModal, triggerNativeShare, downloadShareFile,
            pdfPreview, openPdfPreviewModal, closePdfPreviewModal, downloadPreviewPdf,
            themeList, activeTheme, showThemePicker, setTheme, searchDraft, parseNum, formatRp, terbilang, formatShortTime, formatDateID, splitCustomerSmart, previewLocalPdf, importPaketHp, deleteDraft,
            showProfileModal, profile, saveProfile, openProfileModal, hasDrawnSig, startSigDraw, moveSigDraw, endSigDraw, clearTtdCanvas, uploadTtdProfile,
            activeVoiceTarget, toggleVoice,
            showPpdForm, ppdForm, showJadwalModal, isEditJadwal, tempJadwal, infoLiburJadwal, ppdKeperluanHistory, presetTransport, ppdDrafts, filteredPpdDrafts,
            openNewPpd, editPpdDraft, openJadwalModal, saveJadwalModal, cancelJadwalModal, removePpdJadwal,
            addKotaChipJadwal, removeKotaChipJadwal, addCustomerChipJadwal, removeCustomerChipJadwal, formatOmzetJadwal,
            onPpdBiayaInput, uploadPpdLampiran, handlePastePpd, savePpdDraft, saveAndExportPpd, cetakPdfPpd, exportPpdPaket,
            showBskkForm, bskkForm, infoLiburTrans, infoLiburPeny, bskkKetHistory,
            showPullKasbonModal, ppdCandidatesForKasbon, selectedPpdForKasbon, openPullKasbonModal, toggleSelectAllPullKasbon, executePullKasbonFromPpd,
            bskkDrafts, filteredBskkDrafts, openNewBskk, editBskkDraft, onBskkJumlahInput, saveBskkDraft, saveAndExportBskk, cetakPdfBskk, exportBskkPaket,
            showForm, activeTab, surveyDrafts, filteredSurveyDrafts, draftStats, formProgress, goNextTab, goPrevTab,
            hasAutosave, autosavePreview, autoSaveLabel, restoreAutosave, discardAutosave, closeFormCancel,
            reportFieldsPart1, reportFieldsPart2, regFields, daftarLampiran, form, openNewForm, editDraft, saveDraft,
            uploadFotoLokal, uploadLampiranLokal, uploadKunjunganLokal, uploadRegistrasiLokal, applyListFormat, handleListEnter, cetakPdfSurvey, exportPaket, saveAndExportKantor
        };
    }
}).mount('#app');

// Auto-update SW & PWA Install
const EF_VER_KEY = 'eform_mobile_version';
if (navigator.onLine) {
    fetch('./sw.js?t=' + Date.now(), { cache: 'no-store' })
        .then((r) => r.text())
        .then((txt) => {
            const mVer = txt.match(/CACHE_NAME\s*=\s*['"]eform-mobile-(.*?)['"]/);
            const mDate = txt.match(/CACHE_DATE\s*=\s*['"](.*?)['"]/);
            if (!mVer) return;
            const latestVer = mVer[1].trim(), latestDate = mDate ? mDate[1].trim() : '-';
            const tempel = () => {
                document.querySelectorAll('.ef-version-text').forEach((el) => el.textContent = latestVer);
                document.querySelectorAll('.ef-date-text').forEach((el) => el.textContent = latestDate);
            };
            tempel(); setTimeout(tempel, 600);
            const savedVer = localStorage.getItem(EF_VER_KEY);
            if (!savedVer) localStorage.setItem(EF_VER_KEY, latestVer);
            else if (savedVer !== latestVer) {
                localStorage.setItem(EF_VER_KEY, latestVer);
                const reloadFresh = () => { const u = new URL(window.location.href); u.searchParams.set('v', latestVer + '_' + Date.now()); window.location.replace(u.toString()); };
                if ('caches' in window) caches.keys().then((ns) => Promise.all(ns.map((n) => caches.delete(n)))).finally(reloadFresh);
                else reloadFresh();
            }
        }).catch(() => {});
}

if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!refreshing) { refreshing = true; window.location.reload(); } });
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => reg.update()).catch(() => {}); });
}

let deferredEfPrompt = null;
const btnInstallEf = document.getElementById('btn-install-ef');
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredEfPrompt = e; if (btnInstallEf) btnInstallEf.classList.remove('hidden'); });
window.installEformApp = function () { if (!deferredEfPrompt) return; btnInstallEf.classList.add('hidden'); deferredEfPrompt.prompt(); deferredEfPrompt.userChoice.finally(() => { deferredEfPrompt = null; }); };
window.addEventListener('appinstalled', () => { if (btnInstallEf) btnInstallEf.classList.add('hidden'); });