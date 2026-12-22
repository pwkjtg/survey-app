// =========================================================
// FILE: sw.js (Service Worker Auto-Update GitHub Pages)
// Ubah versi di bawah ini setiap kali push update ke GitHub
// =========================================================
const CACHE_NAME = 'survey-lapangan-v1.0.0';
const CACHE_DATE = '22 Des 2026';

const CORE_ASSETS = [
    './',
    './survey-lapangan.html',
    './manifest.json',
    './icon-192.png',
    './icon-512.png',
    'https://unpkg.com/vue@3/dist/vue.global.js',
    'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js',
    'https://cdn.tailwindcss.com',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

// 1. INSTALL: Langsung aktif tanpa menunggu tab lama ditutup
self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            // Gunakan allSettled agar jika 1 aset CDN gagal/lambat, instalasi SW tetap sukses
            return Promise.allSettled(
                CORE_ASSETS.map((url) => cache.add(url).catch(() => null))
            );
        })
    );
});

// 2. ACTIVATE: Hapus semua cache versi lama & langsung ambil alih halaman
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : null))
            )
        ).then(() => self.clients.claim())
    );
});

// 3. FETCH: Network-First (Selalu cek GitHub dulu saat online, fallback cache saat offline)
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    event.respondWith(
        fetch(event.request, { cache: 'no-cache' })
            .then((networkRes) => {
                if (networkRes && (networkRes.status === 200 || networkRes.type === 'opaque')) {
                    const resClone = networkRes.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, resClone));
                }
                return networkRes;
            })
            .catch(() => caches.match(event.request))
    );
});
