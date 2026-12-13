'use strict';
(function () {
const P = window.PFMS;
const $root = document.getElementById('app');

// ---------- util DOM (teks tak tepercaya hanya lewat textContent) ----------
function h(tag, props) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (k.startsWith('aria-')) { e.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v; else if (v === true) e.setAttribute(k, ''); else e.setAttribute(k, v);
  }
  for (let i = 2; i < arguments.length; i++) add(e, arguments[i]);
  return e;
}
function add(e, c) { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach((x) => add(e, x)); else e.append(c.nodeType ? c : document.createTextNode(String(c))); }
const rp = (n) => (n < 0 ? '− ' : '') + 'Rp ' + Math.abs(n).toLocaleString('id-ID');
const today = () => P.tglWIB(new Date());
const tglPendek = (iso) => { const t = P.tglWIB(iso); return t.slice(8) + '/' + t.slice(5, 7); };
const tglPanjang = (t) => new Date(t + 'T00:00:00Z').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const bulanNama = (ym) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// ---------- penyimpanan (IndexedDB, cadangan localStorage, terakhir memori) ----------
const Store = {
  ok: true, db: null,
  open() { return new Promise((res) => { try { const r = indexedDB.open('pfms', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { Store.db = r.result; res(); }; r.onerror = () => res(); } catch (e) { res(); } }); },
  async load() {
    await Store.open();
    if (Store.db) { try { return await new Promise((res) => { const q = Store.db.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { /* lanjut */ } }
    try { const s = localStorage.getItem('pfms_state'); return s ? JSON.parse(s) : null; } catch (e) { Store.ok = false; return null; }
  },
  async save(state) {
    if (Store.db) { try { await new Promise((res, rej) => { const tx = Store.db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(state, 'state'); tx.oncomplete = res; tx.onerror = rej; }); Store.ok = true; return; } catch (e) { /* lanjut */ } }
    try { localStorage.setItem('pfms_state', JSON.stringify(state)); Store.ok = true; } catch (e) { Store.ok = false; }
  },
  // Kunci tambahan ('sambungan' = URL + token, 'sync' = store sinkron). Hanya di IndexedDB, tidak pernah di localStorage.
  async ambil(key) { if (!Store.db) return null; try { return await new Promise((res) => { const q = Store.db.transaction('kv').objectStore('kv').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } },
  async simpanSemua(state, ekstra) {
    if (Store.db) { try { await new Promise((res, rej) => { const tx = Store.db.transaction('kv', 'readwrite'), os = tx.objectStore('kv'); os.put(state, 'state'); Object.keys(ekstra || {}).forEach((k) => { if (ekstra[k] === null || ekstra[k] === undefined) os.delete(k); else os.put(ekstra[k], k); }); tx.oncomplete = res; tx.onerror = rej; tx.onabort = rej; }); Store.ok = true; return; } catch (e) { /* lanjut */ } }
    await Store.save(state);
  },
};
let saveTimer = null, Sinkron = null;
function simpanPenuh() { const sm = Sinkron ? Sinkron.untukDisimpan() : null; return Store.simpanSemua(A.d, { sambungan: sm ? sm.sambungan : null, sync: sm ? sm.store : null }); }
// Selisih data dicatat ke antrean kirim SEGERA (waktu edit akurat); penulisan ke IndexedDB ditunda 150 ms.
function simpan() { if (Sinkron) Sinkron.setelahUbah(); clearTimeout(saveTimer); saveTimer = setTimeout(async () => { await simpanPenuh(); if (!Store.ok) render(); }, 150); }

// ---------- state ----------
const A = { d: null, tab: 'dashboard', dompetSeg: 'akun', trxSeg: 'riwayat', akunId: null, page: null, q: null, modal: null, toast: null, filt: { jenis: '', tag: '', cari: '', akun: '' }, ym: P.bulanWIB(new Date()), krOpen: false, antEdit: {}, antUrut: 'terbaru', antSumber: '', antSaring: '', adj: '', saldoAwalMode: {} };
const dev = () => (A.d.device_id || '');
const ctx = () => ({ akunList: A.d.akun, now: Date.now(), device_id: dev(), transaksi: A.d.transaksi, antrean: A.d.antrean });
const konteksAnt = () => ({ transaksi: A.d.transaksi, antrean: A.d.antrean });
const akunNama = (id) => { const a = A.d.akun.find((x) => x.id === id); return a ? a.nama : '—'; };
const katNama = (id) => { const k = A.d.kategori.find((x) => x.id === id); return k ? k.nama : ''; };
const ringkas = () => P.ringkasSaldo(A.d.akun, A.d.transaksi);

function toast(msg, undo) {
  A.toast = { msg, undo }; render(); clearTimeout(toast.t);
  toast.t = setTimeout(() => { A.toast = null; render(); }, undo ? 7000 : 2800);
}
function bukaModal(m) { A.modal = m; render(); }
function tutupModal() { A.modal = null; render(); }
function aksiBaru(f) { f(); simpan(); render(); }

// ---------- komponen kecil ----------
const card = (cls, ...k) => h('div', { class: 'card ' + (cls || '') }, ...k);
const chip = (t, cls) => h('span', { class: 'chip ' + (cls || '') }, t);
const btn = (t, cls, on, extra) => h('button', Object.assign({ type: 'button', class: 'btn ' + (cls || ''), onclick: on }, extra || {}), t);
const seg = (opts, val, on) => h('div', { class: 'seg', role: 'group' }, opts.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': val === k, onclick: () => on(k) }, t)));
function barP(persen, status) { return h('div', { class: 'bar ' + (status === 'lewat' ? 'o' : status === 'waspada' ? 'w' : '') }, h('i', { style: 'width:' + Math.min(100, Math.round(persen * 100)) + '%' })); }
const statusChip = (s) => s === 'lewat' ? chip('lewat', 'co') : s === 'waspada' ? chip('waspada', 'am') : s === 'aman' ? chip('aman', 'em') : null;
function field(label, input) { return h('label', { class: 'col', style: 'gap:4px' }, h('span', { class: 'lab' }, label), input); }


// ---------- tampilan 2.0: ikon, sembunyikan saldo ----------
const SVGNS = 'http://www.w3.org/2000/svg';
const IKON = {
  rumah: 'M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
  daftar: 'M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01',
  dompet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5ZM16 13.5h.01',
  kilau: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  plus: 'M12 5v14M5 12h14',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  mata: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  matiMata: 'M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  jam: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  salin: 'M9 9h10v10H9zM5 15V5h10',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  transfer: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4',
  surat: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 7l-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7',
  kamera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  masuk: 'M7 17L17 7M7 7h10v10',
  keluar: 'M7 7l10 10M17 7v10H7',
};
function ikon(nama) {
  const s = document.createElementNS(SVGNS, 'svg'), p = document.createElementNS(SVGNS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ik'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  p.setAttribute('d', IKON[nama] || ''); s.append(p); return s;
}
// Preferensi tampilan saja (bukan data keuangan, bukan token); aman di localStorage.
const Tampil = {
  sembunyi() { try { return localStorage.getItem('pfms_hide_balance') === '1'; } catch (e) { return false; } },
  atur(v) { try { localStorage.setItem('pfms_hide_balance', v ? '1' : '0'); } catch (e) { /* penyimpanan tidak tersedia */ } },
};
const SAMAR = '••••••••';
const rpS = (n) => (Tampil.sembunyi() ? SAMAR : rp(n));
const samarkan = (s) => (Tampil.sembunyi() ? String(s).replace(/Rp\s[\d.]+/g, SAMAR) : s);
function tombolMata() {
  const sb = Tampil.sembunyi();
  return h('button', { id: 'btn-toggle-balance', type: 'button', class: 'icbtn', 'aria-label': sb ? 'Tampilkan saldo' : 'Sembunyikan saldo', 'aria-pressed': sb, onclick: () => { Tampil.atur(!Tampil.sembunyi()); render(); } }, ikon(sb ? 'matiMata' : 'mata'));
}
// ---------- identitas warna akun dan kategori (Luxury 2.0: keputusan d, e, f + prototipe) ----------
const AKUN_WARNA = { akun_bca: '#38BDF8', akun_mandiri: '#FBBF24', akun_gopay: '#10B981', akun_shopeepay: '#FB923C', akun_dana: '#0EA5E9', akun_cash: '#34D399', akun_ccbca: '#818CF8', akun_spaylater: '#F97316', akun_gopaylater: '#2DD4BF', akun_piutang: '#C084FC' };
const AKUN_KODE = { akun_bca: 'BCA', akun_mandiri: 'MDR', akun_gopay: 'GP', akun_shopeepay: 'SP', akun_dana: 'DN', akun_cash: 'CASH', akun_ccbca: 'CC', akun_spaylater: 'SPL', akun_gopaylater: 'GPL', akun_piutang: 'PTG' };
const JENIS_AKUN = { bank: 'Bank', ewallet: 'E-Wallet', tunai: 'Dompet fisik', cc: 'Kartu kredit', paylater: 'PayLater', piutang: 'Piutang' };
const WARNA_NETRAL = '#94A3B8';
const PALET_KAT = ['#9475E8', '#E6B45F', '#E77C89', '#38B8A5', '#69A9E8', '#A78BFA']; // violet, amber, coral, teal, biru, ungu lembut
// Pemetaan tetap dari prototipe; kategori lain dipetakan deterministik dari hash nama (warna konsisten di semua halaman).
const KAT_TETAP = { 'saweran': '#9475E8', 'lain lain': '#E6B45F', 'tagihan': '#E77C89', 'ngopi jajan': '#38B8A5', 'biaya admin': '#69A9E8', 'pindah saldo': '#69A9E8', 'retainer / honor': '#50C994' };
function tint(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
function katWarna(nama) {
  const k = String(nama || '').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(KAT_TETAP, k)) return KAT_TETAP[k];
  let x = 0; for (let i = 0; i < k.length; i++) x = (x * 31 + k.charCodeAt(i)) >>> 0;
  return PALET_KAT[x % PALET_KAT.length];
}
function katInisial(nama) { return String(nama || '?').trim().slice(0, 2).toUpperCase(); }
const akunWarna = (id) => AKUN_WARNA[id] || WARNA_NETRAL;
const kodeAkun = (id) => { const n = akunNama(id); return AKUN_KODE[id] || (n === '—' ? '?' : n.slice(0, 3).toUpperCase()); };
function akunBadge(id) {
  const w = akunWarna(id);
  return h('span', { class: 'account-badge', 'data-akun': id, title: akunNama(id), style: 'color:' + w + ';background:' + tint(w, 0.14) + ';border-color:' + tint(w, 0.35) }, h('i', { class: 'dot dot-sm', style: 'background:' + w }), kodeAkun(id));
}
function ruteBadge(dari, ke) {
  const w = akunWarna(dari);
  return h('span', { class: 'account-badge', 'data-akun': dari, 'data-akun-tujuan': ke, title: akunNama(dari) + ' → ' + akunNama(ke), style: 'color:' + w + ';background:' + tint(w, 0.14) + ';border-color:' + tint(w, 0.35) }, kodeAkun(dari) + ' → ', h('span', { style: 'color:' + akunWarna(ke) }, kodeAkun(ke)));
}
function ikonKat(t, ringkasan) {
  let w, isi;
  if (t.jenis === 'transfer') { w = '#69A9E8'; isi = ikon('transfer'); }
  else if (t.jenis === 'penyesuaian') { w = WARNA_NETRAL; isi = ikon('edit'); }
  else { const nama = katNama(t.kategori_id) || (t.jenis === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran'); w = katWarna(nama); isi = ringkasan ? h('i', { class: 'dot', style: 'background:' + w }) : katInisial(nama); }
  return h('span', { class: 'kat-ico' + (ringkasan ? ' kecil' : ''), 'aria-hidden': true, style: 'color:' + w + ';background:' + tint(w, 0.125) + ';border:1px solid ' + tint(w, 0.27) }, isi);
}
// Badge status sinkron di header Dashboard (#sync-status-badge). Tetap .chip agar teks "Tersinkron" terbaca seperti sebelumnya.
function badgeSinkron() {
  const aktif = !!Sinkron && Sinkron.aktif(), st = aktif ? Sinkron.status() : null;
  const teks = !aktif ? 'Lokal' : st.sedangJalan ? 'Menyinkron…' : st.teks;
  return h('span', { id: 'sync-status-badge', class: 'chip ' + (!aktif ? 'dash' : st.galat ? 'co' : st.menunggu ? 'am' : 'em') }, '● ' + teks);
}
const teksFokus = (el) => !!el && ((el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color|date|month|time|datetime-local)$/.test(el.type)) || el.tagName === 'TEXTAREA');

// ---------- DASHBOARD ----------
function vDashboard() {
  const d = A.d, r = ringkas(), ym = P.bulanWIB(new Date());
  const ang = P.anggaranBulan(ym, d, today()), ak = P.arusKas(d.transaksi, ym);
  const akunUtama = d.akun.filter((a) => a.tipe !== 'piutang' && a.aktif !== false), belum = akunUtama.filter((a) => !a.saldo_diisi).length; // Piutang opsional: tidak diminta saldo awalnya
  const pg = P.pengamanCC(r, d.pengaturan.rasio_pengaman_cc);
  const antBaru = d.antrean.filter((k) => !k.deleted && k.status === 'baru').length;
  const alerts = ang.baris.filter((b) => b.status === 'waspada' || b.status === 'lewat');
  const due = P.pengingatSaldo(d.akun.filter((a) => a.saldo_diisi), Date.now(), d.pengaturan.interval_pengingat_saldo_hari);
  const out = [];
  // Blok 1: header satu baris, badge sinkron di samping judul
  out.push(h('div', { class: 'top' }, h('span', { class: 'row top-kiri' }, h('h1', null, 'Dashboard'), badgeSinkron()), h('button', { class: 'icbtn', 'aria-label': 'Pengaturan', onclick: () => { A.page = 'pengaturan'; render(); } }, ikon('gear'))));
  bannerSinkron().forEach((b) => out.push(b));
  if (belum) out.push(card('am', h('div', { class: 'row stack-mobile' }, h('div', null, h('b', null, 'Saldo awal belum diisi'), h('div', { class: 'note' }, belum + ' dari ' + akunUtama.length + ' akun. Tanpa ini saldo mulai dari Rp 0.')), btn('Isi', 'ghost', () => { A.tab = 'dompet'; A.dompetSeg = 'akun'; render(); }))));
  if (!Store.ok) out.push(card('warn', h('b', null, 'Penyimpanan di perangkat ini tidak tersedia'), h('div', { class: 'note' }, 'Data hilang saat halaman ditutup. Ekspor cadangan di Pengaturan.')));
  const L = [], R = []; // kolom kiri/kanan di desktop; di HP satu kolom menurut urutan .oN
  // Blok 2: Hero saldo likuid + dua kotak arus kas bulan ini (Pemasukan hanya tag H; S tetap di riwayat dan saldo akun)
  const kotakArus = (ik, kls, label, nilai) => h('div', { class: 'flow-tile' }, h('span', { class: 'flow-ico ' + kls, 'aria-hidden': true }, ikon(ik)), h('div', { class: 'flow-teks' }, h('div', { class: 'flow-lab' }, label), h('div', { class: 'amt ' + kls }, nilai)));
  L.push(h('div', { class: 'card fin hero-card hero-saldo o1' },
    h('div', { class: 'row' }, h('span', { class: 'row hero-judul' }, h('span', { class: 'lab' }, 'Total saldo · akun likuid'), chip(d.akun.filter((a) => a.tipe === 'likuid' && a.aktif !== false).length + ' akun')), tombolMata()),
    h('div', { class: 'big hero-amount' }, rpS(r.totalLikuid)),
    antBaru ? h('div', { class: 'note', style: 'margin-top:6px' }, 'Data belum final: ada ' + antBaru + ' kartu Antrean menunggu') : null,
    h('div', { class: 'hero-flow' }, kotakArus('masuk', 'pos', 'Pemasukan H', '+ ' + rpS(ak.masukH)), kotakArus('keluar', 'neg', 'Pengeluaran', '− ' + rpS(ak.keluar))),
    ak.masukS ? h('div', { class: 'note', style: 'margin-top:8px' }, 'Pemasukan S (catatan, tidak ikut arus kas): ' + rpS(ak.masukS)) : null));
  // Blok 3: Action strip dua tombol sejajar (Antrean Email + Scan Struk)
  L.push(h('div', { class: 'grid2 action-strip o2' },
    h('button', { id: 'btn-dash-antrean', type: 'button', class: 'aksi aksi-antrean', onclick: () => { A.tab = 'transaksi'; A.trxSeg = 'antrean'; render(); } }, h('span', { class: 'aksi-kiri' }, ikon('surat'), h('span', null, 'Antrean Email')), h('span', { class: 'pil-amber' }, antBaru ? antBaru + ' pending' : 'Kosong')),
    h('button', { id: 'btn-dash-scan', type: 'button', class: 'aksi aksi-scan', onclick: () => { if (window.PFMS_STRUK) window.PFMS_STRUK.buka(); else { openQuick('pengeluaran'); toast('Scan struk belum termuat. Isi manual dulu.'); } } }, ikon('kamera'), h('span', null, 'Scan Struk'))));
  // Blok 4: Transaksi terakhir (4 baris; pemasukan, pengeluaran, transfer; penyesuaian saldo sistem dilewati)
  const last = P.hidup(d.transaksi).filter((t) => t.jenis !== 'penyesuaian').sort((a, b) => Date.parse(b.tanggal) - Date.parse(a.tanggal)).slice(0, 4);
  L.push(card('o3', h('div', { class: 'row' }, h('b', { class: 'jdl' }, 'Transaksi terakhir'), h('button', { class: 'btn link', onclick: () => { A.tab = 'transaksi'; A.trxSeg = 'riwayat'; render(); } }, 'Lihat semua')), last.length ? last.map((t) => trxRow(t, true, 'dash')) : h('div', { class: 'note' }, 'Belum ada transaksi. Ketuk + untuk mencatat.')));
  // Blok 5: AI Insight dan Alert, satu kartu gabungan (dihitung dari data tercatat, belum memakai Gemini)
  const asumsi = ang.baris.some((b) => b.kelompok === 'ber_pagu' && b.sumber_pagu === 'asumsi');
  const dataFinal = antBaru === 0 && belum === 0 && !asumsi;
  const alasan = [antBaru ? antBaru + ' kartu Antrean belum direview' : null, belum ? belum + ' akun tanpa saldo awal' : null, asumsi ? 'pagu masih asumsi' : null].filter(Boolean);
  const evalS = pg.peringatan || alerts.some((b) => b.status === 'lewat') ? ['Perlu perhatian', 'co'] : alerts.length ? ['Waspada', 'am'] : ['Terkendali', 'em'];
  const top = alerts.slice().sort((a, b) => b.persen - a.persen)[0];
  let tebal = '', kalimat;
  if (top) { tebal = top.nama; kalimat = ' sudah ' + Math.round(top.persen * 100) + '% dari pagu' + (top.status === 'lewat' ? ' dan melewati batas.' : '; sisa ' + rpS(top.sisa) + (top.bolehPerHari !== null ? ', boleh dipakai ' + rpS(top.bolehPerHari) + ' per hari.' : '.')); }
  else if (pg.peringatan) kalimat = 'Saldo likuid di bawah ' + String(pg.ambang).replace('.', ',') + '× tagihan CC BCA.';
  else if (due.length) kalimat = due.length + ' akun perlu dicek saldonya: ' + due.slice(0, 3).map(akunNama).join(', ') + (due.length > 3 ? ' +' + (due.length - 3) : '') + '.';
  else if (antBaru) kalimat = antBaru + ' kartu Antrean menunggu review; saldo belum berubah.';
  else kalimat = (ak.masukH || ak.keluar) ? 'Bulan ini pemasukan H ' + rpS(ak.masukH) + ' dan pengeluaran ' + rpS(ak.keluar) + '.' : 'Belum ada transaksi bulan ini. Insight muncul setelah ada data.';
  R.push(h('div', { class: 'glass-card ai-insight-card o4' },
    h('div', { class: 'row insight-head' }, h('span', { class: 'row', style: 'gap:6px;justify-content:flex-start' }, ikon('kilau'), h('b', { class: 'insight-jdl' }, 'AI Insight')),
      h('span', { class: 'row badges' },
        dataFinal ? h('span', { class: 'badge badge-verified' }, 'Tervalidasi') : h('button', { type: 'button', class: 'badge badge-assumption', 'aria-label': 'Asumsi: lihat alasannya', onclick: () => toast('Data belum final: ' + alasan.join(', ') + '.') }, 'Asumsi'),
        h('span', { class: 'badge badge-' + (evalS[1] === 'co' ? 'expense' : evalS[1] === 'am' ? 'assumption' : 'verified') }, evalS[0]))),
    h('div', { class: 'insight-text', title: tebal + kalimat }, tebal ? h('strong', { class: 'amb' }, tebal) : null, kalimat)));
  // Blok tagihan kredit (kompak): total tagihan berjalan + rincian per akun kredit yang punya tagihan; pengaman CC sebagai catatan
  const kreditAda = d.akun.filter((a) => a.tipe === 'kredit' && a.aktif !== false && -r.perAkun[a.id] > 0);
  R.push(h('button', { class: 'card tagihan-kartu o5', id: 'btn-dash-tagihan', onclick: () => { A.tab = 'dompet'; A.dompetSeg = 'akun'; render(); } },
    h('div', { class: 'row' }, h('span', null, h('b', { class: 'jdl' }, 'Tagihan kredit'), h('div', { class: 'note' }, pg.rasioSekarang !== null ? 'Pengaman CC: likuid ' + pg.rasioSekarang.toFixed(1).replace('.', ',') + '× tagihan · ambang ' + String(pg.ambang).replace('.', ',') + '×' : 'Pengaman CC: tidak ada tagihan CC BCA')), h('b', { class: (r.tagihanKredit ? 'neg ' : '') + 'amt' }, rpS(r.tagihanKredit))),
    kreditAda.length ? h('div', { class: 'tagihan-rinci' }, kreditAda.map((a) => h('span', { class: 'row tagihan-baris' }, akunBadge(a.id), h('span', { class: 'neg amt' }, rpS(-r.perAkun[a.id]))))) : null,
    pg.peringatan ? h('div', { class: 'err', style: 'padding-top:6px' }, 'Peringatan: saldo likuid di bawah ' + String(pg.ambang).replace('.', ',') + '× tagihan CC BCA.') : null));
  // Blok 6: Pengeluaran per kategori, bar multi-warna (warna kategori sama di semua halaman)
  const kat = ang.baris.filter((b) => b.terpakai > 0).sort((a, b) => b.terpakai - a.terpakai);
  const totKat = kat.reduce((s, b) => s + b.terpakai, 0);
  R.push(card('o6', h('div', { class: 'row' }, h('b', { class: 'jdl' }, 'Pengeluaran per kategori'), h('span', { class: 'note' }, 'bulan ini')), kat.length ? h('div', { class: 'kat-daftar' }, kat.slice(0, 6).map((b) => { const w = katWarna(b.nama), pc = Math.round(b.terpakai / totKat * 100); return h('div', null, h('div', { class: 'row kat-baris' }, h('span', { class: 'kat-nama' }, b.nama), h('span', { class: 'mut kat-nilai' }, pc + '% · ', h('strong', { class: 'putih' }, rpS(b.terpakai)))), h('div', { class: 'bar bar-lg' }, h('i', { style: 'width:' + Math.max(2, pc) + '%;background:' + w }))); })) : h('div', { class: 'note', style: 'margin-top:6px' }, 'Belum ada pengeluaran bulan ini.')));
  // Blok 7: dua kartu mini Anggaran dan Target Tabungan
  const tgAktif = d.target.filter((t) => !t.deleted && t.status === 'aktif');
  const tgTot = tgAktif.reduce((s, t) => s + t.nominal_target, 0), tgKum = tgAktif.reduce((s, t) => s + P.ringkasTarget(t, d.transaksi).terkumpul, 0);
  const warnaPagu = ang.persenTotal >= 1 ? 'var(--pfms-expense)' : P.statusPagu(ang.persenTotal) === 'waspada' ? 'var(--pfms-warning)' : 'var(--pfms-teal)';
  R.push(h('div', { class: 'grid2 mini-kartu o7' },
    h('button', { class: 'card', onclick: () => { A.tab = 'dompet'; A.dompetSeg = 'anggaran'; render(); } }, h('div', { class: 'lab' }, 'Anggaran'), h('div', { class: 'mini-nilai' }, Math.round(ang.persenTotal * 100) + '% terpakai'), h('div', { class: 'bar bar-lg' }, h('i', { style: 'width:' + Math.min(100, Math.round(ang.persenTotal * 100)) + '%;background:' + warnaPagu })), h('div', { class: 'note', style: 'margin-top:8px' }, rpS(ang.totalTerpakai) + ' / ' + rpS(ang.totalPagu))),
    h('button', { class: 'card', onclick: () => { A.tab = 'dompet'; A.dompetSeg = 'target'; render(); } }, h('div', { class: 'lab' }, 'Target Tabungan'), h('div', { class: 'mini-nilai' }, tgAktif.length ? Math.round(tgKum / Math.max(1, tgTot) * 100) + '% tercapai' : 'Belum ada target'), h('div', { class: 'bar bar-lg' }, h('i', { class: 'grad', style: 'width:' + Math.min(100, Math.round((tgTot ? tgKum / tgTot : 0) * 100)) + '%' })), h('div', { class: 'note', style: 'margin-top:8px' }, tgAktif.length ? tgAktif[0].nama + (tgAktif.length > 1 ? ' +' + (tgAktif.length - 1) : '') : '0 target aktif'))));
  out.push(h('div', { class: 'grid-dashboard' }, h('div', { class: 'dash-col' }, L), h('div', { class: 'dash-col' }, R)));
  return out;
}
// ---------- TRANSAKSI ----------
function trxRow(t, samar, mode) {
  const trfAdmin = P.hidup(A.d.transaksi).find((x) => x.induk_id === t.id), ringkasan = mode === 'dash';
  let judul, sub, amt, cls = '', badge = null;
  if (t.jenis === 'transfer') { const rute = 'Transfer ' + akunNama(t.akun_id) + ' → ' + akunNama(t.akun_tujuan_id); judul = t.keterangan || rute; sub = (t.keterangan ? rute : 'Tidak memotong pagu') + ' · ' + tglPendek(t.tanggal) + (trfAdmin ? ' · admin ' + rp(trfAdmin.nominal) : ''); amt = rp(t.nominal); cls = 'blu'; badge = ruteBadge(t.akun_id, t.akun_tujuan_id); }
  else if (t.jenis === 'penyesuaian') { judul = 'Penyesuaian saldo · ' + akunNama(t.akun_id); sub = 'Bukan pengeluaran · ' + tglPendek(t.tanggal); amt = (t.nominal > 0 ? '+ ' : '− ') + rp(Math.abs(t.nominal)).replace('Rp', 'Rp'); cls = t.nominal > 0 ? 'pos' : 'neg'; }
  else if (t.jenis === 'pemasukan') { judul = (t.keterangan || katNama(t.kategori_id) || 'Pemasukan') ; sub = katNama(t.kategori_id) + ' · ' + tglPendek(t.tanggal); amt = '+ ' + rp(t.nominal); cls = 'pos'; badge = akunBadge(t.akun_id); }
  else if (t.jenis === 'refund') { judul = 'Refund · ' + (t.keterangan || katNama(t.kategori_id)); sub = akunNama(t.akun_id) + ' · ' + tglPendek(t.tanggal); amt = '+ ' + rp(t.nominal); cls = 'pos'; badge = akunBadge(t.akun_id); }
  else { judul = t.keterangan || katNama(t.kategori_id) || 'Pengeluaran'; sub = katNama(t.kategori_id) + ' · ' + tglPendek(t.tanggal); amt = '− ' + rp(t.nominal); cls = 'neg'; badge = akunBadge(t.akun_id); }
  return h('button', { class: 'item', onclick: () => bukaModal({ type: 'detailTrx', id: t.id }) },
    ikonKat(t, ringkasan),
    h('span', { class: 'grow' }, h('div', { class: 't' }, judul, t.jenis === 'pemasukan' ? h('span', { style: 'margin-left:6px' }, chip(t.tag, t.tag === 'S' ? 'am' : 'em')) : null, t.asal === 'terjadwal' ? h('span', { style: 'margin-left:6px' }, chip('terjadwal')) : null), h('div', { class: 's' }, samar ? samarkan(sub) : sub)),
    h('span', { class: 'trx-kanan' }, h('span', { class: 'amt ' + cls }, samar ? samarkan(amt) : amt), badge));
}
function vTransaksi() {
  const d = A.d, antBaru = d.antrean.filter((k) => !k.deleted && k.status === 'baru').length;
  const out = [h('div', { class: 'top' }, h('h1', null, 'Transaksi'))];
  out.push(seg([['riwayat', 'Riwayat'], ['antrean', 'Antrean' + (antBaru ? ' (' + antBaru + ')' : '')]], A.trxSeg, (k) => { A.trxSeg = k; render(); }));
  if (A.trxSeg === 'antrean') return out.concat(vAntrean());
  const f = A.filt;
  out.push(h('input', { class: 'field', 'data-k': 'cari', type: 'search', placeholder: 'Cari keterangan, kategori, akun, nominal, atau id', value: f.cari, oninput: (e) => { f.cari = e.target.value; render(); } }));
  out.push(h('div', { class: 'chips chips-scroll' }, [['', 'Semua'], ['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Pemasukan'], ['transfer', 'Transfer'], ['penyesuaian', 'Penyesuaian']].map(([k, t]) => h('button', { class: 'pick chip', 'aria-pressed': f.jenis === k, onclick: () => { f.jenis = k; if (k !== 'pemasukan') f.tag = f.tag; render(); } }, t)), ['H', 'S'].map((k) => h('button', { class: 'pick chip' + (k === 'S' ? ' s' : ''), 'aria-pressed': f.tag === k, onclick: () => { f.tag = f.tag === k ? '' : k; if (f.tag) f.jenis = 'pemasukan'; render(); } }, 'Tag ' + k))));
  out.push(h('div', { class: 'chips chips-scroll', role: 'group', 'aria-label': 'Filter akun' }, [['', 'Semua Akun']].concat(d.akun.filter((a) => !a.deleted && a.aktif !== false).map((a) => [a.id, a.nama])).map(([k, t]) => h('button', { type: 'button', class: 'pick chip chip-akun', 'data-filter-akun': k, 'aria-pressed': f.akun === k, style: k ? 'color:' + akunWarna(k) + ';border-color:' + tint(akunWarna(k), 0.3) : '', onclick: () => { f.akun = k; render(); } }, k ? '● ' + t : t))));
  const q = f.cari.trim().toLowerCase();
  let list = P.hidup(d.transaksi).filter((t) => (!f.jenis || t.jenis === f.jenis) && (!f.tag || t.tag === f.tag) && (!f.akun || t.akun_id === f.akun || t.akun_tujuan_id === f.akun));
  if (q) list = list.filter((t) => [t.keterangan, katNama(t.kategori_id), akunNama(t.akun_id), akunNama(t.akun_tujuan_id), String(t.nominal), t.id, t.catatan].join(' ').toLowerCase().includes(q));
  list.sort((a, b) => Date.parse(b.tanggal) - Date.parse(a.tanggal));
  out[0] = h('div', { class: 'top' }, h('div', null, h('h1', null, 'Transaksi'), h('div', { class: 'note' }, 'Riwayat arus kas & identitas warna per akun')), h('span', { class: 'pil-jml', id: 'tx-count-badge' }, list.length + ' transaksi'));
  const masuk = list.filter((t) => t.jenis === 'pemasukan').reduce((s, t) => s + t.nominal, 0);
  const keluar = list.reduce((s, t) => s + (t.jenis === 'pengeluaran' ? t.nominal : t.jenis === 'refund' ? -t.nominal : 0), 0);
  out.push(card('fin', h('div', { class: 'note' }, 'Ringkasan hasil filter · ' + list.length + ' transaksi'), h('div', { class: 'row', style: 'margin-top:4px;font:600 14px \"Plus Jakarta Sans\",Inter,system-ui,sans-serif' }, h('span', { class: 'pos' }, '+ ' + rp(masuk)), h('span', { class: 'neg' }, '− ' + rp(keluar)))));
  if (!list.length) out.push(card('', h('div', { class: 'note' }, 'Tidak ada transaksi yang cocok.')));
  let tglAktif = '';
  list.slice(0, 200).forEach((t) => { const tg = P.tglWIB(t.tanggal); if (tg !== tglAktif) { tglAktif = tg; out.push(h('div', { class: 'hd' }, tglPanjang(tg))); } out.push(card('', trxRow(t))); });
  if (list.length > 200) out.push(h('div', { class: 'note' }, 'Menampilkan 200 terbaru. Persempit dengan pencarian.'));
  return out;
}

// ---------- ANTREAN ----------
function vAntrean() {
  const d = A.d, out = [], kon = konteksAnt();
  const semuaBaru = d.antrean.filter((k) => !k.deleted && k.status === 'baru');
  const daftar = P.daftarAntrean(d.antrean, { urut: A.antUrut, sumber: A.antSumber, saring: A.antSaring }, kon);
  const abaikan = d.antrean.filter((k) => !k.deleted && k.status === 'diabaikan');
  const lama = P.kartuAutodebetMenunggu(d.antrean);
  out.push(card('', h('div', { class: 'note' }, 'Kartu Antrean tidak mengubah saldo sampai kamu menyetujuinya. Email transaksi dibaca otomatis tiap 30 menit; tarik layar ke bawah untuk mengambil kartu terbaru.'), h('div', { class: 'row', style: 'margin-top:8px' }, btn('Catat tagihan CC BCA', 'ghost', () => bukaModal({ type: 'tagihanCC' })))));
  // [pfms-v6 butir 1] Kartu Autodebet lama TIDAK dihapus diam-diam: dilaporkan di sini, lalu kamu yang memutuskan.
  if (lama.length) out.push(card('am', h('b', null, lama.length + ' kartu Autodebet CC BCA lama masih menunggu'), h('div', { class: 'note' }, 'Tagihan CC BCA kini dibayar manual lewat myBCA dan kartu Autodebet tidak dibuat lagi. Kartu lama ini ' + lama.map((k) => rp(k.nominal || 0) + ' (jatuh tempo ' + tglPendek(k.tanggal_transaksi) + ')').join(', ') + ' tidak dihapus otomatis. Bila memang tidak ada autodebet, abaikan.'),
    h('div', { class: 'row', style: 'margin-top:8px' }, btn('Abaikan semua kartu Autodebet', '', () => bukaModal({ type: 'confirm', title: 'Abaikan ' + lama.length + ' kartu Autodebet?', body: 'Tidak mengubah saldo. Kartu pindah ke daftar Diabaikan dan bisa dipulihkan.', label: 'Abaikan', ok: () => aksiBaru(() => { lama.forEach((k) => P.abaikanKartu(k, true, ctx())); toast('Kartu Autodebet diabaikan'); }) })))));
  if (semuaBaru.length) {
    const sumber = P.ringkasSumber(d.antrean), nBelum = semuaBaru.filter((k) => P.kurangKartu(k, kon).length).length, nDup = semuaBaru.filter((k) => k.tanda_duplikat).length;
    const chipPilih = (lab, aktif, on) => h('button', { class: 'pick', 'aria-pressed': aktif, onclick: on }, lab);
    out.push(card('', seg([['terbaru', 'Terbaru'], ['terbesar', 'Nominal terbesar']], A.antUrut, (v) => { A.antUrut = v; render(); }),
      h('div', { class: 'lab', style: 'margin-top:8px' }, 'Sumber'),
      h('div', { class: 'chips', style: 'margin-top:4px' }, [chipPilih('Semua · ' + semuaBaru.length, !A.antSumber, () => { A.antSumber = ''; render(); })].concat(sumber.map((x) => chipPilih(x.sumber + ' · ' + x.jumlah, A.antSumber === x.sumber, () => { A.antSumber = A.antSumber === x.sumber ? '' : x.sumber; render(); })))),
      h('div', { class: 'lab', style: 'margin-top:8px' }, 'Saring'),
      h('div', { class: 'chips', style: 'margin-top:4px' }, [chipPilih('Semua', !A.antSaring, () => { A.antSaring = ''; render(); }), chipPilih('Belum lengkap · ' + nBelum, A.antSaring === 'belum_lengkap', () => { A.antSaring = A.antSaring === 'belum_lengkap' ? '' : 'belum_lengkap'; render(); }), chipPilih('Mungkin duplikat · ' + nDup, A.antSaring === 'duplikat', () => { A.antSaring = A.antSaring === 'duplikat' ? '' : 'duplikat'; render(); })])));
  }
  const ring = P.ringkasSetujuiSemua(daftar, kon);
  if (!semuaBaru.length) out.push(card('', h('b', null, 'Antrean kosong'), h('div', { class: 'note' }, 'Kartu dari email akan muncul di sini.')));
  else if (!daftar.length) out.push(card('', h('b', null, 'Tidak ada kartu yang cocok'), h('div', { class: 'note' }, 'Ubah sumber atau saringan di atas.'), h('div', { style: 'margin-top:6px' }, btn('Tampilkan semua', '', () => { A.antSumber = ''; A.antSaring = ''; render(); }))));
  daftar.forEach((k) => out.push(kartuAntrean(k)));
  if (ring.jumlah) out.push(card('', h('button', { class: 'btn pri full', onclick: () => bukaModal({ type: 'setujuiSemua', ids: daftar.map((k) => k.id) }) }, 'Setujui semua · ' + ring.jumlah + ' kartu · ' + rp(ring.total)), h('div', { class: 'note', style: 'margin-top:6px' }, 'Hanya kartu lengkap di daftar yang sedang tampil, tanpa tanda duplikat, tanpa kartu terjadwal. Ada konfirmasi sebelum disimpan.')));
  if (abaikan.length) { out.push(h('div', { class: 'hd' }, 'Diabaikan')); abaikan.forEach((k) => out.push(card('', h('div', { class: 'row' }, h('span', null, h('div', { class: 't' }, k.keterangan || k.nama_penerima || 'Tanpa keterangan'), h('div', { class: 's' }, rp(k.nominal || 0))), btn('Pulihkan', '', () => aksiBaru(() => P.abaikanKartu(k, false, ctx()))))))); }
  return out;
}
/** Status kartu: ikon + teks (bukan warna saja). Duplikat = Coral, perlu dilengkapi = Amber, siap = Pending Biru. */
function statusKartu(k, kurang) {
  const s = [];
  if (k.tanda_duplikat) s.push(h('span', { class: 'chip co st' }, ikon('salin'), 'Kemungkinan Duplikat'));
  if (kurang.length) s.push(h('span', { class: 'chip am st' }, ikon('edit'), 'Perlu Review'));
  if (!s.length) s.push(h('span', { class: 'chip bl st' }, ikon('jam'), 'Pending'));
  return s;
}
// Nama sumber email untuk chip kartu (id template dari pembaca email, spek 4.1).
const NAMA_TEMPLATE = { mybca_itj: 'myBCA', bca_tarik_tunai: 'Tarik tunai BCA', bca_setor_tunai: 'Setor tunai BCA', cc_bca_trx: 'CC BCA', cc_bca_reversal: 'Reversal CC BCA',
  livin_bayar: 'Livin', livin_transfer: 'Livin', livin_topup: 'Livin', livin_topup_emoney: 'Livin', livin_pembelian: 'Livin',
  shopee_digital: 'Shopee digital', google_play: 'Google Play', gojek_langganan: 'Gojek', gopaylater_bayar: 'GoPay Later' };
/** Akun yang terakhir dipilih untuk kartu dari sumber yang sama (spek 4.4: chip saran, bukan nilai tersimpan). */
function saranAkunKartu(k) {
  if (k.akun_id || !k.template) return '';
  const lalu = A.d.antrean.filter((x) => x.id !== k.id && !x.deleted && x.template === k.template && x.status === 'disetujui' && x.akun_id).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0];
  return lalu && A.d.akun.some((a) => a.id === lalu.akun_id) ? lalu.akun_id : '';
}
function kartuAntrean(k) {
  const d = A.d, kon = konteksAnt(), kurang = P.kurangKartu(k, kon), auto = k.template === 'terjadwal_autodebet', edit = A.antEdit[k.id], saranAkun = saranAkunKartu(k);
  const asalRefund = k.jenis === 'refund' ? P.cariBelanjaAsal(k, d.transaksi, d.antrean) : null;
  const merchant = P.merchantKartu(k);
  const serupa = k.kategori_id ? P.kartuSerupa(k, d.antrean) : [];
  const sel = (val, opts, on) => h('select', { class: 'field', onchange: (e) => on(e.target.value) }, h('option', { value: '' }, 'Pilih…'), opts.map(([v, t]) => h('option', Object.assign({ value: v }, v === val ? { selected: true } : {}), t)));
  const mut = (f) => { f(); k.updated_at = P.isoWIB(); k.rev = (k.rev || 1) + 1; k.kurang = P.kurangKartu(k, kon); simpan(); render(); };
  const galat = (r) => { if (!r.ok) toast(r.galat[0]); else { simpan(); } return r.ok; };
  const body = [
    h('div', { class: 'row stack-mobile' }, h('div', { class: 'chips' }, auto ? [chip('Terjadwal', 'dash'), chip('Tanpa email')] : [chip(k.jenis), k.template ? chip(NAMA_TEMPLATE[k.template] || k.template) : null].concat(statusKartu(k, kurang))), h('b', { class: 'amt' }, rp(k.nominal || 0))),
    h('div', { class: 't', style: 'margin-top:6px;font-weight:600' }, k.keterangan || merchant || 'Tanpa keterangan'),
    // Judul = keterangan buatanmu; nama merchant dari email tetap tampil kecil di bawahnya.
    merchant && P.catatanMerchant(k) ? h('div', { class: 's' }, 'Merchant: ' + merchant) : null,
    asalRefund ? h('div', { class: 'note' }, 'Refund dari belanja ' + tglPendek(asalRefund.tanggal) + ' · ' + (asalRefund.keterangan || merchant) + ' · kategori ' + katNama(asalRefund.kategori_id) + ' diwarisi') : null,
    h('div', { class: 'note' }, (k.jenis === 'transfer' ? akunNama(k.akun_id) + ' → ' + akunNama(k.akun_tujuan_id) : (k.kategori_id ? katNama(k.kategori_id) : 'Kategori belum dipilih') + ' · ' + akunNama(k.akun_id)) + (Number(k.biaya_admin) > 0 ? ' · admin ' + rp(Number(k.biaya_admin)) : '')),
    saranAkun ? h('div', { class: 'row', style: 'justify-content:flex-start;gap:8px;margin-top:6px' }, h('span', { class: 'note' }, 'Terakhir dipakai:'), h('button', { class: 'pick', onclick: () => mut(() => { k.akun_id = saranAkun; }) }, akunNama(saranAkun))) : null,
    serupa.length ? h('button', { class: 'pick', style: 'margin-top:6px', onclick: () => aksiBaru(() => { const n = P.terapkanKategoriSerupa(k, d.antrean, ctx()); toast('Kategori ' + katNama(k.kategori_id) + ' diterapkan ke ' + n + ' kartu'); }) },
      'Terapkan ' + katNama(k.kategori_id) + ' ke ' + serupa.length + ' kartu lain dari ' + (merchant || 'penerima ini') + ' ›') : null,
    k.tanggal_transaksi ? h('div', { class: 'note' }, (auto ? 'Jatuh tempo ' : '') + tglPendek(k.tanggal_transaksi)) : null,
    k.catatan ? h('div', { class: 'note' }, k.catatan) : null,
  ];
  if (auto) body.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Tanpa email bukti. Nominal = tagihan − pembayaran manual yang sudah tercatat. Setujui hanya setelah saldo BCA terlihat berkurang.'), h('label', { class: 'row', style: 'justify-content:flex-start;gap:10px;min-height:44px' }, h('input', { type: 'checkbox', checked: !!A.antEdit['ok_' + k.id], onchange: (e) => { A.antEdit['ok_' + k.id] = e.target.checked; render(); }, style: 'width:22px;height:22px' }), h('span', { style: 'font-size:13px' }, 'Saldo BCA sudah berkurang')));
  if (edit && !auto) {
    body.push(h('div', { class: 'col', style: 'margin-top:8px' },
      field('Keterangan', h('input', { class: 'field', 'data-k': 'ketk_' + k.id, value: k.keterangan || '', placeholder: merchant || 'Mis. Celana jogging', oninput: (e) => { P.ubahKartu(k, { keterangan: e.target.value }, ctx()); simpan(); } })),
      field('Nominal', h('input', { class: 'field', 'data-k': 'nomk_' + k.id, inputmode: 'numeric', placeholder: 'Rp 0', value: k.nominal ? Number(k.nominal).toLocaleString('id-ID') : '', oninput: (e) => { const n = parseInt(e.target.value.replace(/\D/g, '').slice(0, 12) || '0', 10); if (n > 0) { P.ubahKartu(k, { nominal: n }, ctx()); simpan(); } render(); } })),
      field('Tanggal', h('input', { class: 'field', type: 'date', 'data-k': 'tglk_' + k.id, value: P.tglWIB(k.tanggal_transaksi || new Date()), max: today(), onchange: (e) => { if (e.target.value) galat(P.ubahKartu(k, { tanggal: e.target.value }, ctx())); render(); } }))));
  }
  if (edit || kurang.length) {
    body.push(h('div', { class: 'col', style: 'margin-top:8px' },
      // Transfer myBCA/Flip ke rekening sendiri tercatat Pengeluaran oleh pembaca email; di sini bisa dipindah ke Transfer.
      P.bisaUbahJenisKartu(k, d.akun) ? field('Jenis', seg([['pengeluaran', 'Pengeluaran'], ['transfer', 'Transfer']], k.jenis, (v) => mut(() => { P.ubahJenisKartu(k, v, ctx()); }))) : null,
      k.jenis !== 'transfer' && !(asalRefund && !edit) ? field(asalRefund ? 'Kategori (diwarisi; ubah bila perlu)' : 'Kategori / sumber', sel(k.kategori_id || (asalRefund ? asalRefund.kategori_id : ''), d.kategori.filter((x) => !x.deleted && !x.sistem && x.jenis === (k.jenis === 'pemasukan' ? 'pemasukan' : 'pengeluaran') && (x.aktif !== false || x.id === k.kategori_id)).map((x) => [x.id, x.nama + (x.aktif === false ? ' (nonaktif)' : '')]), (v) => mut(() => { k.kategori_id = v; }))) : null,
      field(k.jenis === 'transfer' ? 'Dari' : 'Akun', sel(k.akun_id, P.akunUntuk(d.akun, k.jenis === 'transfer' ? 'asal' : k.jenis === 'pemasukan' ? 'masuk' : 'bayar').map((a) => [a.id, a.nama]), (v) => mut(() => { k.akun_id = v; }))),
      k.jenis === 'transfer' ? field('Ke', sel(k.akun_tujuan_id, P.akunUntuk(d.akun, 'tujuan', k.akun_id).map((a) => [a.id, a.nama]), (v) => mut(() => { k.akun_tujuan_id = v; }))) : null,
      k.jenis === 'pemasukan' ? field('Tag', seg([['H', 'H'], ['S', 'S']], k.tag || '', (v) => mut(() => { k.tag = v; }))) : null));
  }
  const aksi = [];
  if (k.tanda_duplikat) {
    aksi.push(btn('Gabung', 'ghost', () => aksiBaru(() => {
      // Pasangan bisa transaksi atau kartu Antrean lain (pembaca email); kartu yang sudah disetujui diwakili transaksinya.
      let t = d.transaksi.find((x) => x.id === k.duplikat_dengan_id);
      if (!t) { const q = d.antrean.find((x) => x.id === k.duplikat_dengan_id); if (q && q.transaksi_id) t = d.transaksi.find((x) => x.id === q.transaksi_id); }
      // Struk dipecah per kategori: bukti dicatat di baris pertama struk; satu struk hanya bisa digabung sekali.
      if (t && t.struk_id) {
        const baris = d.transaksi.filter((x) => !x.deleted && x.struk_id === t.struk_id);
        if (baris.some((x) => x.bukti_email_ids)) { toast('Struk ini sudah punya bukti email. Pilih Tetap catat atau Abaikan.'); return; }
        t = baris[0] || t;
      }
      k.status = 'digabung'; k.updated_at = P.isoWIB(); k.rev = (k.rev || 1) + 1;
      if (t) { t.bukti_email_ids = [t.bukti_email_ids, k.gmail_message_id || k.id].filter(Boolean).join(','); t.updated_at = P.isoWIB(); t.rev = (t.rev || 1) + 1; toast('Digabung sebagai bukti, tidak menambah transaksi'); }
      else toast('Digabung. Bukti emailnya ikut tercatat saat kartu pasangannya disetujui.');
    })));
    aksi.push(btn('Tetap catat', 'pri', () => setujui(k, { tetapCatat: true })));
  } else {
    aksi.push(btn(auto ? 'Setujui saat terdebet' : kurang.length ? 'Lengkapi dulu' : 'Setujui', kurang.length || (auto && !A.antEdit['ok_' + k.id]) ? '' : 'pri', () => setujui(k, { konfirmasiTerdebet: !!A.antEdit['ok_' + k.id] }), { disabled: kurang.length > 0 || (auto && !A.antEdit['ok_' + k.id]) }));
  }
  aksi.push(btn(edit ? 'Selesai' : 'Edit', '', () => { A.antEdit[k.id] = !A.antEdit[k.id]; render(); }));
  aksi.push(btn('Abaikan', '', () => aksiBaru(() => { P.abaikanKartu(k, true, ctx()); toast('Kartu diabaikan'); })));
  body.push(h('div', { class: 'grid2 aksi-row', style: 'margin-top:10px' }, aksi));
  return card(auto ? '' : k.tanda_duplikat ? 'warn' : kurang.length ? 'am' : '', body);
}
function setujui(k, opsi) {
  const r = P.setujuiKartu(k, ctx(), opsi);
  if (!r.ok) { toast(r.galat[0]); return; }
  r.baris.forEach((b) => { b.device_id = dev(); });
  A.d.transaksi.push(...r.baris); P.sebagianSetuju(k, r.transaksiId, ctx()); delete A.antEdit['ok_' + k.id];
  simpan();
  toast('Disetujui · saldo diperbarui', () => { aksiBaru(() => { P.tandaiHapus(A.d.transaksi, r.transaksiId, true, ctx()); k.status = 'baru'; k.transaksi_id = ''; }); });
}

// ---------- DOMPET ----------
function vDompet() {
  const out = [h('div', { class: 'top' }, h('h1', null, 'Dompet'), tombolMata())];
  out.push(seg([['akun', 'Akun'], ['anggaran', 'Anggaran'], ['target', 'Target']], A.dompetSeg, (k) => { A.dompetSeg = k; A.akunId = null; render(); }));
  if (A.dompetSeg === 'anggaran') return out.concat(vAnggaran());
  if (A.dompetSeg === 'target') return out.concat(vTarget());
  if (A.akunId) return out.concat(vAkunDetail());
  return out.concat(vAkun());
}
function vAkun() {
  const d = A.d, r = ringkas(), due = new Set(P.pengingatSaldo(d.akun.filter((a) => a.saldo_diisi), Date.now(), d.pengaturan.interval_pengingat_saldo_hari));
  const baris = (a) => h('button', { class: 'item akun-card', style: '--ak:' + akunWarna(a.id), onclick: () => { A.akunId = a.id; A.adj = ''; render(); } },
    h('span', { class: 'kat-ico akun-ico', 'aria-hidden': true, style: 'color:' + akunWarna(a.id) + ';background:' + tint(akunWarna(a.id), 0.15) + ';border:1px solid ' + tint(akunWarna(a.id), 0.35) }, kodeAkun(a.id)),
    h('span', { class: 'grow' }, h('div', { class: 't' }, a.nama, !a.punya_email && a.tipe !== 'piutang' ? h('span', { style: 'margin-left:6px' }, chip('tanpa email', 'dash')) : null, !a.saldo_diisi && a.tipe !== 'piutang' ? h('span', { style: 'margin-left:6px' }, chip('saldo awal belum diisi', 'am')) : due.has(a.id) ? h('span', { style: 'margin-left:6px' }, chip('perlu dicek', 'am')) : null),
      h('div', { class: 's' }, (JENIS_AKUN[a.jenis] || '') + (a.tipe === 'kredit' ? ' · pemakaian berjalan' : '') + ' · ' + (a.terakhir_dicek ? 'dicek ' + tglPendek(a.terakhir_dicek) : 'belum pernah dicek'))),
    h('span', { class: 'amt ' + (a.tipe === 'kredit' && r.perAkun[a.id] < 0 ? 'neg' : '') }, a.tipe === 'kredit' ? rpS(Math.max(0, -r.perAkun[a.id])) : rpS(r.perAkun[a.id])));
  return [
    h('div', { class: 'grid2' }, btn('Transfer', '', () => openQuick('transfer')), btn('Bayar tagihan', 'ghost', () => openQuick('transfer', { akunTujuan: 'akun_ccbca' }))),
    card('', h('div', { class: 'row' }, h('div', null, h('div', { class: 'lab' }, 'Total kas likuid · ' + d.akun.filter((a) => a.tipe === 'likuid' && a.aktif !== false).length + ' akun'), h('div', { class: 'amt dompet-total' }, rpS(r.totalLikuid))), chip('Likuid', 'em'))),
    h('div', { class: 'akun-grid' }, d.akun.filter((a) => a.tipe === 'likuid' && a.aktif !== false).map(baris)),
    card('', h('div', { class: 'row' }, h('b', null, 'Kredit · tagihan'), h('span', { class: 'amt neg' }, rpS(r.tagihanKredit)))),
    h('div', { class: 'akun-grid' }, d.akun.filter((a) => a.tipe === 'kredit').map(baris)),
    // [pfms-v6 butir 9] Piutang = uang yang kamu pinjamkan. Terpisah: tidak ikut Total saldo maupun tagihan kredit.
    d.akun.some((a) => !a.deleted && a.tipe === 'piutang' && a.aktif !== false) ? card('', h('div', { class: 'row' }, h('b', null, 'Piutang'), h('span', { class: 'amt' }, rpS(r.totalPiutang))), d.akun.filter((a) => !a.deleted && a.tipe === 'piutang' && a.aktif !== false).map(baris),
      h('div', { class: 'note' }, 'Uang yang kamu pinjamkan. Tidak ikut Total saldo. Pinjam = Transfer ke Piutang; dikembalikan = Transfer dari Piutang.'),
      h('div', { class: 'grid2', style: 'margin-top:8px' }, btn('Catat pinjaman', 'ghost', () => openQuick('transfer', { akunTujuan: 'akun_piutang' })), btn('Dikembalikan', 'ghost', () => openQuick('transfer', { akun: 'akun_piutang', akunTujuan: A.d.pengaturan.akun_default })))) : null,
  ];
}
function vAkunDetail() {
  const d = A.d, a = d.akun.find((x) => x.id === A.akunId), saldo = P.saldoAkun(a, d.transaksi), kredit = a.tipe === 'kredit';
  const tampil = kredit ? Math.max(0, -saldo) : saldo;
  const out = [h('button', { class: 'btn', style: 'align-self:flex-start', onclick: () => { A.akunId = null; render(); } }, '‹ Akun')];
  out.push(card('fin', h('div', { class: 'row' }, h('b', null, akunBadge(a.id), ' ', a.nama), h('span', null, a.tipe === 'piutang' ? chip('piutang', 'dash') : !a.punya_email ? chip('tanpa email', 'dash') : chip('email terhubung'))), h('div', { class: 'lab', style: 'margin-top:6px' }, kredit ? 'Tagihan berjalan' : a.tipe === 'piutang' ? 'Masih dipinjam orang' : 'Saldo tercatat'), h('div', { class: 'big' }, rpS(tampil)), h('div', { class: 'note' }, a.terakhir_dicek ? 'Terakhir dicek ' + tglPendek(a.terakhir_dicek) : 'Belum pernah dicek')));
  const piutang = a.tipe === 'piutang';
  const aksiRow = piutang ? [btn('Catat pinjaman', 'ghost', () => openQuick('transfer', { akunTujuan: a.id })), btn('Dikembalikan', 'ghost', () => openQuick('transfer', { akun: a.id, akunTujuan: A.d.pengaturan.akun_default }))]
    : [btn(kredit ? 'Bayar tagihan' : 'Transfer / Top-up', 'ghost', () => openQuick('transfer', kredit ? { akunTujuan: a.id } : { akunTujuan: a.id === 'akun_bca' ? '' : a.id, akun: a.id === 'akun_bca' ? a.id : undefined }))];
  if (piutang) out.push(h('div', { class: 'grid2' }, aksiRow));
  out.push(h('div', { class: 'grid2' }, piutang ? [] : aksiRow, btn(a.saldo_diisi ? 'Ubah saldo awal' : 'Isi saldo awal', a.saldo_diisi ? '' : 'pri', () => bukaModal({ type: 'saldoAwal', id: a.id }))));
  const sebenarnya = A.adj === '' ? null : parseInt(A.adj, 10);
  const selisih = sebenarnya === null || isNaN(sebenarnya) ? null : (kredit ? -sebenarnya : sebenarnya) - saldo;
  out.push(card('', h('b', null, 'Sesuaikan saldo'), h('div', { class: 'note' }, kredit ? 'Masukkan tagihan sebenarnya saat ini.' : piutang ? 'Masukkan jumlah yang saat ini masih dipinjam orang.' : 'Masukkan saldo sebenarnya dari aplikasi bank/e-wallet.'),
    h('input', { class: 'field', 'data-k': 'adj', inputmode: 'numeric', placeholder: kredit ? 'Tagihan sebenarnya' : 'Saldo sebenarnya', value: A.adj, style: 'margin-top:8px', oninput: (e) => { A.adj = e.target.value.replace(/\D/g, '').slice(0, 12); render(); } }),
    selisih !== null ? h('div', { class: selisih === 0 ? 'note' : 'wrn', style: 'margin-top:6px' }, selisih === 0 ? 'Cocok. Hanya waktu cek yang diperbarui.' : 'Selisih ' + (selisih > 0 ? '+ ' : '− ') + rp(Math.abs(selisih)) + ' akan dicatat sebagai Penyesuaian saldo (tidak memotong pagu).') : null,
    h('div', { class: 'grid2', style: 'margin-top:8px' }, btn('Cocok', 'ghost', () => aksiBaru(() => { P.sesuaikanSaldo(a, d.transaksi, saldo, ctx()); toast(a.nama + ' dicek, saldo cocok'); }), { style: 'flex:1' }),
      btn('Simpan penyesuaian', 'pri', () => { const r = P.sesuaikanSaldo(a, d.transaksi, kredit ? -sebenarnya : sebenarnya, ctx()); if (r.baris) { r.baris.device_id = dev(); d.transaksi.push(r.baris); } A.adj = ''; simpan(); toast(r.selisih === 0 ? 'Cocok, tidak ada selisih' : 'Penyesuaian ' + rp(Math.abs(r.selisih)) + ' dicatat', r.baris ? () => aksiBaru(() => P.tandaiHapus(d.transaksi, r.baris.id, true, ctx())) : null); }, { disabled: selisih === null || selisih === 0, style: 'flex:2' }))));
  const mut = P.hidup(d.transaksi).filter((t) => t.akun_id === a.id || t.akun_tujuan_id === a.id).sort((x, y) => Date.parse(y.tanggal) - Date.parse(x.tanggal)).slice(0, 30);
  out.push(card('', h('b', null, 'Mutasi terakhir'), mut.length ? mut.map(trxRow) : h('div', { class: 'note', style: 'margin-top:6px' }, 'Belum ada mutasi.')));
  return out;
}
function vAnggaran() {
  const d = A.d, ym = A.ym, a = P.anggaranBulan(ym, d, today()), r = ringkas(), pg = P.pengamanCC(r, d.pengaturan.rasio_pengaman_cc), skrg = P.bulanWIB(new Date());
  const out = [h('div', { class: 'row' }, btn('‹', '', () => { A.ym = P.tambahBulan(ym, -1); render(); }, { 'aria-label': 'Bulan sebelumnya' }), h('b', null, bulanNama(ym)), btn('›', '', () => { A.ym = P.tambahBulan(ym, 1); render(); }, { 'aria-label': 'Bulan berikutnya', disabled: ym >= skrg }))];
  out.push(card('fin', h('div', { class: 'row' }, h('span', { class: 'lab' }, 'Total ber-pagu'), a.belumFinal ? chip('data belum final', 'am') : null), h('div', { class: 'big big-sm' }, rp(a.totalTerpakai) + ' / ' + rp(a.totalPagu)), h('div', { style: 'margin-top:8px' }, barP(a.persenTotal, P.statusPagu(a.persenTotal))), h('div', { class: 'note', style: 'margin-top:6px' }, 'Hanya pengeluaran. Transfer, bayar tagihan, dan penyesuaian saldo tidak dihitung.')));
  out.push(card(pg.peringatan ? 'warn' : '', h('div', { class: 'row' }, h('b', null, 'Pengaman CC'), pg.tagihan ? (pg.peringatan ? chip('waspada', 'co') : chip('aman', 'em')) : chip('tidak ada tagihan')), h('div', { class: 'note' }, pg.tagihan ? 'Saldo likuid ' + pg.rasioSekarang.toFixed(1).replace('.', ',') + '× tagihan CC BCA (ambang ' + String(pg.ambang).replace('.', ',') + '×)' : 'Tagihan CC BCA Rp 0')));
  out.push(h('div', { class: 'legend', 'aria-label': 'Arti warna progres' }, h('span', null, h('i', { class: 'l-ok' }), 'Aman (< 70%)'), h('span', null, h('i', { class: 'l-w' }), 'Mendekati batas (≥ 70%)'), h('span', null, h('i', { class: 'l-o' }), 'Melewati batas (≥ 100%)')));
  const grid = [];
  a.baris.forEach((b) => {
    if (b.kelompok === 'ber_pagu' && b.pagu > 0) {
      grid.push(card('', h('div', { class: 'row stack-mobile' }, h('b', null, b.nama), h('span', { class: 'row', style: 'gap:6px' }, b.sumber_pagu === 'asumsi' ? chip('asumsi', 'dash') : null, statusChip(b.status))),
        h('div', { style: 'margin:8px 0' }, barP(b.persen, b.status)),
        h('div', { class: 'row', style: 'font-size:12px' }, h('span', null, rp(b.terpakai) + ' / ' + rp(b.pagu)), h('span', { class: 'mut' }, 'sisa ' + rp(b.sisa))),
        b.bolehPerHari !== null ? h('div', { class: 'note', style: 'margin-top:4px' }, 'Boleh dipakai/hari ' + rp(b.bolehPerHari)) : null,
        h('div', { style: 'margin-top:6px' }, btn('Atur pagu', '', () => bukaModal({ type: 'pagu', id: b.kategori_id }), { style: 'min-height:40px' }))));
    } else if (b.kelompok === 'investasi') {
      grid.push(card('', h('div', { class: 'row' }, h('b', null, 'Investasi'), chip('setoran ke Target')), h('div', { style: 'margin:8px 0' }, barP(b.persen)), h('div', { class: 'row', style: 'font-size:12px' }, h('span', null, rp(b.realisasi) + ' / ' + rp(b.pagu || 0)), h('span', { class: 'mut' }, 'target setoran')), h('div', { style: 'margin-top:6px' }, btn('Atur target setoran', '', () => bukaModal({ type: 'pagu', id: b.kategori_id }), { style: 'min-height:40px' }))));
    } else if (b.terpakai > 0 || b.kelompok === 'ber_pagu') {
      // Kategori ber-pagu yang belum punya pagu (mis. Saweran): tampil apa adanya, bukan "Rp NaN"
      grid.push(card('', h('div', { class: 'row stack-mobile' }, h('b', null, b.nama), chip('tanpa pagu')), h('div', { class: 'note' }, rp(b.terpakai || 0) + ' bulan ini'), b.kelompok === 'ber_pagu' ? h('div', { style: 'margin-top:6px' }, btn('Atur pagu', '', () => bukaModal({ type: 'pagu', id: b.kategori_id }), { style: 'min-height:40px' })) : null));
    }
  });
  out.push(h('div', { class: 'cards-grid' }, grid));
  if (window.PFMS_AI && ym === skrg) out.push(window.PFMS_AI.kartuSaranPagu());
  out.push(h('div', { class: 'note' }, 'Pagu awal adalah asumsi sampai diganti manual atau lewat Saran pagu (aktif setelah ≥ 28 hari data).'));
  return out;
}
function vTarget() {
  const d = A.d, list = d.target.filter((t) => !t.deleted);
  const out = [btn('+ Buat target', 'pri', () => bukaModal({ type: 'targetBaru' }))];
  if (!list.length) out.push(card('', h('b', null, 'Belum ada target'), h('div', { class: 'note' }, 'Setoran kategori Investasi yang ditautkan ke target menambah progres otomatis.')));
  list.forEach((t) => { const r = P.ringkasTarget(t, d.transaksi, today());
    out.push(card('', h('div', { class: 'row' }, h('b', null, t.nama), chip(t.status)), h('div', { style: 'margin:8px 0' }, barP(r.persen)), h('div', { class: 'row', style: 'font-size:12px' }, h('span', null, rp(r.terkumpul) + ' / ' + rp(t.nominal_target)), h('span', { class: 'mut' }, 'sisa ' + rp(r.sisa))), r.perBulan !== null && t.status === 'aktif' ? h('div', { class: 'note', style: 'margin-top:4px' }, 'Setoran per bulan ' + rp(r.perBulan) + ' (' + r.bulanSisa + ' bulan sampai tenggat)') : null,
      h('div', { style: 'margin-top:6px' }, btn(t.status === 'aktif' ? 'Arsipkan' : 'Aktifkan', '', () => aksiBaru(() => { t.status = t.status === 'aktif' ? 'arsip' : 'aktif'; t.updated_at = P.isoWIB(); t.rev = (t.rev || 1) + 1; }), { style: 'min-height:40px' })))); });
  return out;
}

// ---------- QUICK INPUT ----------
const MODE = { pengeluaran: 'Pengeluaran', pemasukan: 'Pemasukan', transfer: 'Transfer' };
const KELAS_MODE = { pengeluaran: 'expense', pemasukan: 'income', transfer: 'transfer' };
function qBaru(mode, pre) {
  const q = { mode, teks: '', nominal: '', kategori: '', sumber: '', tag: 'H', akun: A.d.pengaturan.akun_default, akunTujuan: '', tanggal: today(), admin: '', saluran: '', keterangan: '', catatan: '', targetId: '', detail: false, manual: {}, auto: {}, saran: {}, catParser: [], editId: null, pick: null, cobaSimpan: false, metode: 'manual' };
  if (pre) for (const k in pre) if (pre[k] !== undefined) q[k] = pre[k];
  return q;
}
function openQuick(mode, pre) { A.q = qBaru(mode, pre); if (mode === 'transfer') qRute(); render(); }
/** Catatan transaksi dari kartu email diawali baris "Merchant: …" (nama dari email). Dipisah supaya tidak hilang saat Ubah. */
function bagiCatatan(c) {
  const baris = String(c || '').split('\n');
  if (baris[0] && baris[0].indexOf(AWAL_MERCHANT) === 0) return { merchant: baris[0], catatan: baris.slice(1).join('\n').replace(/^\n+/, '') };
  return { merchant: '', catatan: String(c || '') };
}
function qDariTrx(t) {
  const d = A.d, adm = P.hidup(d.transaksi).find((x) => x.induk_id === t.id);
  return qBaru(t.jenis, { editId: t.id, nominal: String(t.nominal), kategori: t.jenis === 'pengeluaran' ? t.kategori_id : '', sumber: t.jenis === 'pemasukan' ? t.kategori_id : '', tag: t.tag || 'H', akun: t.akun_id, akunTujuan: t.akun_tujuan_id || '', tanggal: P.tglWIB(t.tanggal), admin: adm ? String(adm.nominal) : '', saluran: t.saluran || '', keterangan: t.keterangan || '', catatan: bagiCatatan(t.catatan).catatan, merchantBaris: bagiCatatan(t.catatan).merchant, targetId: t.target_id || '', detail: !!(t.keterangan || t.catatan) });
}
const AWAL_MERCHANT = 'Merchant: ';
const QF = { nominal: 'nominal', akun_id: 'akun', akun_tujuan_id: 'akunTujuan', tanggal: 'tanggal', biaya_admin: 'admin', saluran: 'saluran', keterangan: 'keterangan' };
function qParser() {
  const q = A.q; if (q.editId) return;
  const hasil = P.parseKetikCepat(q.teks, q.mode, { akunList: A.d.akun, kategori: A.d.kategori, hariIni: today() });
  const reset = { nominal: '', akun: A.d.pengaturan.akun_default, akunTujuan: '', tanggal: today(), admin: '', saluran: '', keterangan: '', kategori: '', sumber: '' };
  for (const f of Object.keys(q.auto)) if (!q.manual[f]) q[f] = reset[f];
  q.auto = {};
  for (const f of hasil.terisi) {
    let key = QF[f]; if (f === 'kategori_id') key = q.mode === 'pemasukan' ? 'sumber' : 'kategori';
    if (!key || q.manual[key]) continue;
    const v = hasil.field[f]; q[key] = typeof v === 'number' ? String(v) : v; q.auto[key] = true;
  }
  q.saran = hasil.saran; q.catParser = hasil.catatan;
  if (q.mode === 'transfer') qRute();
}
function qRute() { const q = A.q; if (!q.akun || !q.akunTujuan) return; const b = P.biayaRute(A.d.transaksi, q.akun, q.akunTujuan); if (!q.manual.admin && b.biaya_admin !== '' && !q.auto.admin) q.admin = String(b.biaya_admin); if (!q.manual.saluran && b.saluran && !q.auto.saluran) q.saluran = b.saluran; }
function qSet(k, v) { const q = A.q; q[k] = v; q.manual[k] = true; delete q.auto[k]; if ((k === 'akun' || k === 'akunTujuan') && q.mode === 'transfer') { q.manual.admin = false; q.manual.saluran = false; q.admin = ''; q.saluran = ''; qRute(); } render(); }
function qIsi() {
  const q = A.q, nominal = parseInt(q.nominal || '0', 10), t = A.d.transaksi;
  const base = { jenis: q.mode, nominal, akun_id: q.akun, akun_tujuan_id: q.akunTujuan, kategori_id: q.mode === 'pemasukan' ? q.sumber : q.kategori, tag: q.mode === 'pemasukan' ? q.tag : '', biaya_admin: q.admin ? parseInt(q.admin, 10) : 0 };
  const v = P.validasiTransaksi(base, A.d.akun);
  if (q.mode === 'pemasukan' && base.akun_id) { const a = A.d.akun.find((x) => x.id === base.akun_id); if (a && a.tipe === 'kredit') { v.ok = false; v.galat.push('Pemasukan masuk ke akun likuid.'); } }
  const warn = P.peringatanSaldo(base, A.d.akun, t);
  const tglISO = q.tanggal === today() ? P.isoWIB() : q.tanggal + 'T12:00:00+07:00';
  if (base.akun_id && P.bergeserPenyesuaian(t, base.akun_id, tglISO)) warn.push('Tanggal ini sebelum penyesuaian saldo terakhir: saldo sekarang akan bergeser, pertimbangkan Sesuaikan ulang.');
  return { base, v, warn, tglISO, nominal };
}
function qSimpan() {
  const q = A.q, d = A.d, { base, v, tglISO, nominal } = qIsi();
  q.cobaSimpan = true; if (!v.ok) { render(); return; }
  const asal = q.teks.trim() ? 'ketik_cepat' : 'manual';
  if (q.editId) {
    const t = d.transaksi.find((x) => x.id === q.editId); const ket = q.keterangan.trim();
    const tglBaru = q.tanggal === P.tglWIB(t.tanggal) ? t.tanggal : tglISO;
    // Baris "Merchant: …" dari kartu email dijaga; hanya catatan buatanmu yang diedit. Biaya Admin, bukti email, asal, dan antrean_id ikut aturan terapkanUbah (core.js).
    const catatan = [q.merchantBaris, String(q.catatan || '').replace(/^\n+/, '')].filter((x) => x && x.trim()).join('\n');
    const hasil = P.terapkanUbah(d.transaksi, t.id, { nominal, tanggal: tglBaru, akun_id: q.akun, keterangan: ket, catatan, kategori_id: q.mode === 'pengeluaran' ? q.kategori : q.mode === 'pemasukan' ? q.sumber : undefined, tag: q.mode === 'pemasukan' ? q.tag : undefined, akun_tujuan_id: q.akunTujuan, saluran: q.saluran, biaya_admin: q.admin ? parseInt(q.admin, 10) : 0 }, ctx());
    if (!hasil.ok) { toast(hasil.galat[0]); return; }
    A.q = null; simpan(); toast('Perubahan disimpan'); return;
  }
  let baris;
  if (q.mode === 'transfer') {
    const r = P.buatTransfer({ tanggal: tglISO, nominal, akun_id: q.akun, akun_tujuan_id: q.akunTujuan, biaya_admin: base.biaya_admin, saluran: q.saluran, keterangan: q.keterangan.trim(), catatan: q.catatan, asal }, ctx());
    if (!r.ok) { toast(r.galat[0]); return; } baris = r.baris;
  } else {
    let targetId = q.targetId;
    if (q.mode === 'pengeluaran' && q.kategori === 'kat_investasi' && !targetId) { const ak = d.target.filter((x) => !x.deleted && x.status === 'aktif'); if (ak.length === 1) targetId = ak[0].id; }
    baris = [P.barisTransaksi({ jenis: q.mode, tanggal: tglISO, nominal, akun_id: q.akun, kategori_id: base.kategori_id, tag: base.tag, keterangan: q.keterangan.trim(), catatan: q.catatan, target_id: q.mode === 'pengeluaran' && q.kategori === 'kat_investasi' ? targetId : '', asal }, ctx())];
  }
  baris.forEach((b) => { b.device_id = dev(); }); d.transaksi.push(...baris);
  const id = baris[0].id; A.q = null; simpan();
  toast('Tersimpan · ' + MODE[base.jenis], () => aksiBaru(() => P.tandaiHapus(d.transaksi, id, true, ctx())));
}
function vQuick() {
  const q = A.q, d = A.d, edit = !!q.editId;
  const mark = (k) => (q.auto[k] ? h('i', { class: 'm', title: 'diisi dari ketik cepat' }) : null);
  if (q.pick) {
    const asal = q.pick === 'asal';
    return h('div', { class: 'sheet' }, h('div', { class: 'row' }, h('h2', { style: 'font-size:18px' }, asal ? 'Akun asal' : 'Akun tujuan'), btn('Batal', '', () => { q.pick = null; render(); })),
      d.akun.filter((a) => a.aktif !== false && !a.deleted).map((a) => { const mati = asal ? !(a.tipe === 'likuid' || a.tipe === 'piutang') : a.id === q.akun; const alasan = asal ? (a.tipe === 'kredit' ? 'Hanya bisa jadi tujuan' : '') : (a.id === q.akun ? 'Sudah jadi akun asal' : a.tipe === 'kredit' ? 'Tagihan' : a.tipe === 'piutang' ? 'Piutang' : '');
        return h('button', { class: 'item', disabled: mati, style: mati ? 'opacity:.45' : '', onclick: () => { qSet(asal ? 'akun' : 'akunTujuan', a.id); q.pick = null; render(); } }, h('span', null, h('div', { class: 't' }, a.nama), h('div', { class: 's' }, alasan || (a.tipe === 'kredit' ? 'kredit' : a.tipe === 'piutang' ? 'piutang' : 'likuid'))), (asal ? q.akun : q.akunTujuan) === a.id ? h('span', { class: 'pos' }, '✓') : null); }));
  }
  const { v, warn, nominal } = qIsi();
  const els = [];
  els.push(h('div', { class: 'row' }, h('h2', { style: 'font-size:18px' }, edit ? 'Ubah transaksi' : 'Quick Input'), btn('Tutup', '', () => { A.q = null; render(); })));
  if (!edit) els.push(h('div', { class: 'seg seg-mode', role: 'group' }, Object.entries(MODE).map(([k, t]) => h('button', { type: 'button', class: q.mode === k ? 'is-' + KELAS_MODE[k] : '', 'aria-pressed': q.mode === k, onclick: () => { const keep = { teks: q.teks, tanggal: q.tanggal, metode: q.metode }; A.q = qBaru(k, keep); qParser(); render(); } }, t))));
  if (!edit) els.push(h('div', { class: 'seg qtabs', role: 'group', 'aria-label': 'Metode input' },
    h('button', { type: 'button', 'aria-pressed': q.metode !== 'teks', onclick: () => { q.metode = 'manual'; render(); } }, 'Form Manual'),
    h('button', { type: 'button', 'aria-pressed': q.metode === 'teks', onclick: () => { q.metode = 'teks'; render(); const el = $root.querySelector('[data-k="teks"]'); if (el) el.focus(); } }, 'Teks Singkat'),
    q.mode === 'pengeluaran' && window.PFMS_STRUK ? h('button', { type: 'button', 'aria-label': 'Scan struk / bukti bayar ›', onclick: () => window.PFMS_STRUK.buka() }, 'Scan Struk') : null));
  if (!edit && q.metode === 'teks') {
    els.push(h('input', { class: 'field', 'data-k': 'teks', placeholder: 'Ketik cepat: makan 25rb pakai gopay', autocomplete: 'off', value: q.teks, oninput: (e) => { q.teks = e.target.value; qParser(); render(); } }));
    if (q.saran.pindahMode && q.saran.pindahMode !== q.mode) els.push(h('div', null, h('button', { class: 'pick', onclick: () => { const keep = { teks: q.teks, tanggal: q.tanggal, metode: q.metode }; A.q = qBaru(q.saran.pindahMode, keep); qParser(); render(); } }, 'Pindah ke ' + MODE[q.saran.pindahMode] + ' ›')));
    if (q.mode === 'pemasukan' && q.saran.tagS && q.tag !== 'S') els.push(h('div', null, h('button', { class: 'pick s', onclick: () => qSet('tag', 'S') }, 'Tandai sebagai S?')));
    q.catParser.forEach((c) => els.push(h('div', { class: 'wrn' }, c)));
  }
  const fmt = nominal ? nominal.toLocaleString('id-ID') : '0';
  els.push(h('div', { class: 'nom-wrap' }, h('div', { class: 'row' }, h('span', { class: 'lab' }, 'Nominal'), q.auto.nominal ? chip('dari ketik cepat', 'dash') : null), h('div', { class: 'nom' }, 'Rp ' + fmt), h('input', { class: 'nomin field', 'data-k': 'nomin', inputmode: 'numeric', placeholder: 'Rp 0', value: nominal ? fmt : '', style: 'height:56px', oninput: (e) => qSet('nominal', e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12)) })));
  if (q.mode === 'pengeluaran') els.push(field('Kategori', h('div', { class: 'chips' }, d.kategori.filter((k) => !k.deleted && k.jenis === 'pengeluaran' && !k.sistem && (k.aktif !== false || k.id === q.kategori)).map((k) => h('button', { class: 'pick', 'aria-pressed': q.kategori === k.id, onclick: () => qSet('kategori', k.id) }, k.nama, q.auto.kategori && q.kategori === k.id ? h('i', { class: 'm' }) : null)))));
  if (q.mode === 'pemasukan') {
    els.push(field('Sumber', h('div', { class: 'chips' }, d.kategori.filter((k) => !k.deleted && k.jenis === 'pemasukan' && (k.aktif !== false || k.id === q.sumber)).map((k) => h('button', { class: 'pick', 'aria-pressed': q.sumber === k.id, onclick: () => qSet('sumber', k.id) }, k.nama, q.auto.sumber && q.sumber === k.id ? h('i', { class: 'm' }) : null)))));
    els.push(field('Tag (default H)', h('div', { class: 'chips' }, h('button', { class: 'pick', 'aria-pressed': q.tag === 'H', onclick: () => qSet('tag', 'H') }, 'H'), h('button', { class: 'pick s', 'aria-pressed': q.tag === 'S', onclick: () => qSet('tag', 'S') }, 'S'))));
    if (q.tag === 'S') els.push(h('div', { class: 'note' }, 'Tag S hanya catatan; saldo akun bertambah penuh dan tidak dihitung di arus kas.'));
  }
  if (q.mode === 'transfer') {
    const rowAkun = (lab, key, which) => h('button', { class: 'item', style: 'border:1px solid var(--bd);border-radius:10px;padding:0 12px', onclick: () => { q.pick = which; render(); } }, h('span', null, h('div', { class: 's' }, lab), h('div', { class: 't' }, q[key] ? akunNama(q[key]) : 'Pilih akun', mark(key))), h('span', { class: 'mut' }, '›'));
    els.push(rowAkun('Dari', 'akun', 'asal'), rowAkun('Ke', 'akunTujuan', 'tujuan'));
    const tg = d.akun.find((a) => a.id === q.akunTujuan);
    if (tg && tg.tipe === 'kredit') { const tagihan = Math.max(0, -P.saldoAkun(tg, d.transaksi)); els.push(h('div', null, h('button', { class: 'pick', onclick: () => qSet('nominal', String(tagihan)) }, 'Lunasi tagihan ' + tg.nama + ' · ' + rp(tagihan)))); }
    els.push(field('Biaya admin (opsional)', h('input', { class: 'field', 'data-k': 'admin', inputmode: 'numeric', placeholder: 'Rp 0', value: q.admin ? Number(q.admin).toLocaleString('id-ID') : '', oninput: (e) => { q.admin = e.target.value.replace(/\D/g, '').slice(0, 9); q.manual.admin = true; delete q.auto.admin; render(); } })));
    els.push(field('Saluran (opsional)', h('div', { class: 'chips' }, [['', 'Tanpa'], ['Flip', 'Flip'], ['BI FAST', 'BI FAST']].map(([k, t]) => h('button', { class: 'pick', 'aria-pressed': q.saluran === k, onclick: () => qSet('saluran', k) }, t)))));
    els.push(h('div', { class: 'note' }, 'Transfer tidak memotong pagu dan tidak masuk arus kas. Biaya admin dicatat sebagai pengeluaran terpisah.'));
  } else {
    els.push(field(q.mode === 'pemasukan' ? 'Masuk ke akun' : 'Akun bayar', h('div', { class: 'chips' }, P.akunUntuk(d.akun, q.mode === 'pengeluaran' ? 'bayar' : 'masuk').map((a) => h('button', { class: 'pick', 'aria-pressed': q.akun === a.id, onclick: () => qSet('akun', a.id) }, a.nama, q.auto.akun && q.akun === a.id ? h('i', { class: 'm' }) : null)))));
  }
  els.push(field('Tanggal', h('input', { class: 'field', type: 'date', value: q.tanggal, max: today(), onchange: (e) => qSet('tanggal', e.target.value || today()) })));
  els.push(h('button', { class: 'btn', style: 'align-self:flex-start;min-height:40px', onclick: () => { q.detail = !q.detail; render(); } }, q.detail ? '− Sembunyikan detail' : '+ Tambah detail'));
  if (q.detail) {
    els.push(field('Keterangan', h('input', { class: 'field', 'data-k': 'ket', value: q.keterangan, oninput: (e) => { q.keterangan = e.target.value; q.manual.keterangan = true; delete q.auto.keterangan; } })));
    els.push(field('Catatan', h('textarea', { class: 'field', 'data-k': 'cat', oninput: (e) => { q.catatan = e.target.value; } }, q.catatan)));
    const tAk = d.target.filter((x) => !x.deleted && x.status === 'aktif');
    if (q.mode === 'pengeluaran' && q.kategori === 'kat_investasi' && tAk.length) els.push(field('Tautkan ke target', h('div', { class: 'chips' }, tAk.map((x) => h('button', { class: 'pick', 'aria-pressed': q.targetId === x.id || (!q.targetId && tAk.length === 1), onclick: () => qSet('targetId', x.id) }, x.nama)))));
  } else if (q.keterangan) els.push(h('div', { class: 'note' }, 'Keterangan: ' + q.keterangan));
  els.push(h('div', { class: 'np' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map((k) => h('button', { type: 'button', 'aria-label': k === '⌫' ? 'Hapus digit' : k, onclick: () => { let n = q.nominal; if (k === '⌫') n = n.slice(0, -1); else n = (n + k).replace(/^0+/, ''); qSet('nominal', n.slice(0, 12)); } }, k))));
  warn.forEach((w) => els.push(h('div', { class: 'wrn' }, w)));
  if (q.cobaSimpan && !v.ok) v.galat.forEach((g) => els.push(h('div', { class: 'err' }, g)));
  els.push(btn(edit ? 'Simpan perubahan' : 'Simpan', 'pri full', qSimpan, { style: 'position:sticky;bottom:0' }));
  return h('div', { class: 'sheet q-' + KELAS_MODE[q.mode] }, els);
}

// ---------- MODAL ----------
function dlg(...k) { return h('div', { class: 'scrim c', onclick: (e) => { if (e.target.classList.contains('scrim')) tutupModal(); } }, h('div', { class: 'dlg', role: 'dialog' }, ...k)); }
function vModal() {
  const m = A.modal, d = A.d; if (!m) return null;
  if (m.type === 'pilihArah') return vPilihArah(m);
  if (m.type === 'confirm') return dlg(h('b', null, m.title), h('div', { class: 'note', style: 'font-size:13px' }, m.body), h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn(m.label || 'Ya', m.danger ? 'dng' : 'pri', () => { A.modal = null; m.ok(); render(); })));
  if (m.type === 'setujuiSemua') {
    const kon = konteksAnt(), tampil = d.antrean.filter((k) => !k.deleted && (m.ids || []).includes(k.id)), ring = P.ringkasSetujuiSemua(tampil, kon);
    return dlg(h('b', null, 'Setujui semua kartu lengkap?'), h('div', { style: 'font-size:13px' }, ring.jumlah + ' kartu · total ' + rp(ring.total) + '. Saldo akan berubah setelah disetujui.'), h('div', { class: 'note' }, 'Hanya kartu di daftar yang sedang tampil. Kartu tidak lengkap, bertanda duplikat, dan Autodebet tidak ikut.'),
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Setujui semua', 'pri', () => {
        const list = P.layakSetujuiSemua(d.antrean.filter((k) => !k.deleted && (m.ids || []).includes(k.id)), konteksAnt()), dibuat = [];
        list.forEach((k) => { const r = P.setujuiKartu(k, ctx()); if (r.ok) { r.baris.forEach((b) => { b.device_id = dev(); }); d.transaksi.push(...r.baris); P.sebagianSetuju(k, r.transaksiId, ctx()); dibuat.push([k, r.transaksiId]); } });
        A.modal = null; simpan(); toast(dibuat.length + ' kartu disetujui', () => aksiBaru(() => dibuat.forEach(([k, id]) => { P.tandaiHapus(d.transaksi, id, true, ctx()); k.status = 'baru'; })));
      })));
  }
  if (m.type === 'detailTrx') {
    const t = d.transaksi.find((x) => x.id === m.id); if (!t || t.deleted) { A.modal = null; return null; }
    const adm = d.transaksi.find((x) => !x.deleted && x.induk_id === t.id);
    const baris = [['Jenis', t.jenis], ['Nominal', rp(t.nominal)], ['Tanggal', tglPanjang(P.tglWIB(t.tanggal)) + ' ' + t.tanggal.slice(11, 16)], ['Akun', t.jenis === 'transfer' ? akunNama(t.akun_id) + ' → ' + akunNama(t.akun_tujuan_id) : akunNama(t.akun_id)], t.kategori_id ? ['Kategori', katNama(t.kategori_id)] : null, t.tag ? ['Tag', t.tag] : null, t.keterangan ? ['Keterangan', t.keterangan] : null, P.merchantTransaksi(t, d.antrean) && P.merchantTransaksi(t, d.antrean) !== t.keterangan ? ['Merchant', P.merchantTransaksi(t, d.antrean)] : null, bagiCatatan(t.catatan).catatan ? ['Catatan', bagiCatatan(t.catatan).catatan] : null, adm ? ['Biaya admin', rp(adm.nominal)] : null, t.saluran ? ['Saluran', t.saluran] : null, ['Asal', t.asal], ['ID', t.id]].filter(Boolean);
    const bisaEdit = ['pengeluaran', 'pemasukan', 'transfer'].includes(t.jenis) && !t.induk_id;
    return dlg(h('div', { class: 'row' }, h('span', { class: 'row', style: 'gap:8px;justify-content:flex-start' }, h('b', null, 'Detail transaksi'), t.jenis === 'transfer' ? ruteBadge(t.akun_id, t.akun_tujuan_id) : akunBadge(t.akun_id)), btn('Tutup', '', tutupModal, { style: 'min-height:36px' })), baris.map(([k, v2]) => h('div', { class: 'row', style: 'font-size:12px;align-items:flex-start' }, h('span', { class: 'mut' }, k), h('span', { style: 'text-align:right;word-break:break-word' }, v2))),
      bisaEdit ? btn(t.struk_id && window.PFMS_STRUK ? 'Ubah struk' : 'Ubah', '', () => { if (t.struk_id && window.PFMS_STRUK) { window.PFMS_STRUK.bukaUbah(t.struk_id); return; } A.modal = null; A.q = qDariTrx(t); render(); }) : null, h('div', { class: 'danger-zone' }, btn('Hapus', 'dng', () => bukaModal({ type: 'confirm', title: 'Hapus transaksi?', body: adm ? (t.jenis === 'transfer' ? 'Transfer' : 'Transaksi') + ' dan biaya adminnya ikut dihapus. Bisa diurungkan setelah ini.' : t.struk_id ? 'Semua baris dari struk ini ikut dihapus. Bisa diurungkan setelah ini.' : 'Saldo akan dihitung ulang. Bisa diurungkan setelah ini.', label: 'Hapus', danger: true, ok: () => { P.tandaiHapus(d.transaksi, t.id, true, ctx()); simpan(); toast('Transaksi dihapus', () => aksiBaru(() => P.tandaiHapus(d.transaksi, t.id, false, ctx()))); } }))));
  }
  if (m.type === 'pagu') {
    const k = d.kategori.find((x) => x.id === m.id), cur = P.paguBerlaku(d.anggaran, m.id, A.ym);
    return dlg(h('b', null, (k.kelompok === 'investasi' ? 'Target setoran ' : 'Pagu ') + k.nama), h('div', { class: 'note' }, 'Berlaku mulai ' + bulanNama(A.ym) + '. Bulan sebelumnya tidak berubah.'),
      h('input', { class: 'field', 'data-k': 'pagu', inputmode: 'numeric', placeholder: 'Rp 0', value: m.val !== undefined ? m.val : (cur ? Number(cur.pagu).toLocaleString('id-ID') : ''), oninput: (e) => { m.val = e.target.value.replace(/\D/g, '').slice(0, 11); m.val = m.val ? Number(m.val).toLocaleString('id-ID') : ''; render(); } }),
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Simpan', 'pri', () => { const n = parseInt(String(m.val !== undefined ? m.val : cur ? cur.pagu : '0').replace(/\D/g, ''), 10); if (!(n >= 0)) return; P.ubahPagu(d.anggaran, m.id, A.ym, n, ctx()); A.modal = null; simpan(); toast('Pagu ' + k.nama + ' disimpan'); })));
  }
  if (m.type === 'saldoAwal') {
    const a = d.akun.find((x) => x.id === m.id), kredit = a.tipe === 'kredit';
    const cur = a.saldo_diisi ? Math.abs(a.saldo_awal) : '';
    return dlg(h('b', null, 'Saldo awal · ' + a.nama), h('div', { class: 'note' }, kredit ? 'Isi tagihan saat ini (utang berjalan).' : 'Isi saldo saat ini dari aplikasi bank/e-wallet.'),
      h('input', { class: 'field', 'data-k': 'sa', inputmode: 'numeric', placeholder: 'Rp 0', value: m.val !== undefined ? m.val : (cur !== '' ? Number(cur).toLocaleString('id-ID') : ''), oninput: (e) => { const n = e.target.value.replace(/\D/g, '').slice(0, 12); m.val = n ? Number(n).toLocaleString('id-ID') : ''; render(); } }),
      field('Berlaku sejak', h('input', { class: 'field', type: 'date', value: m.tgl || today(), max: today(), onchange: (e) => { m.tgl = e.target.value; } })),
      h('div', { class: 'note' }, 'Transaksi bertanggal sebelum titik ini tidak ikut menghitung saldo. Hari ini: transaksi sesudah saat disimpan yang dihitung.'),
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Simpan', 'pri', () => { const n = parseInt(String(m.val !== undefined ? m.val : cur || '0').replace(/\D/g, '') || '0', 10); const tgl = m.tgl || today(); P.aturSaldoAwal(a, n, tgl === today() ? P.isoWIB() : tgl + 'T00:00:00+07:00', ctx()); A.modal = null; simpan(); toast('Saldo awal ' + a.nama + ' disimpan'); })));
  }
  if (m.type === 'targetBaru') {
    m.f = m.f || { nama: '', nominal: '', tenggat: '', awal: '' };
    const f = m.f, num = (k, lab) => field(lab, h('input', { class: 'field', 'data-k': 'tg' + k, inputmode: 'numeric', placeholder: 'Rp 0', value: f[k] ? Number(f[k]).toLocaleString('id-ID') : '', oninput: (e) => { f[k] = e.target.value.replace(/\D/g, '').slice(0, 12); render(); } }));
    const ok = f.nama.trim() && parseInt(f.nominal || '0', 10) > 0;
    return dlg(h('b', null, 'Buat target'), field('Nama', h('input', { class: 'field', 'data-k': 'tgnama', value: f.nama, oninput: (e) => { f.nama = e.target.value; render(); } })), num('nominal', 'Nominal target'), field('Tenggat (opsional)', h('input', { class: 'field', type: 'month', value: f.tenggat, onchange: (e) => { f.tenggat = e.target.value; } })), num('awal', 'Terkumpul awal (opsional)'),
      h('div', { class: 'note' }, 'Progres dihitung otomatis dari pengeluaran kategori Investasi yang ditautkan ke target ini.'),
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Simpan', 'pri', () => { const ts = P.isoWIB(); d.target.push({ id: P.buatId('tg'), created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: dev(), nama: f.nama.trim(), nominal_target: parseInt(f.nominal, 10), tenggat: f.tenggat ? f.tenggat + '-01' : '', kategori_id: 'kat_investasi', terkumpul_awal: parseInt(f.awal || '0', 10), status: 'aktif' }); A.modal = null; simpan(); toast('Target dibuat'); }, { disabled: !ok })));
  }
  if (m.type === 'tagihanCC') {
    const t0 = today(); const ym = t0.slice(0, 7), cetakDefault = t0.slice(8) >= '18' ? ym + '-18' : P.tambahBulan(ym, -1) + '-18';
    m.f = m.f || { cetak: cetakDefault, tempo: P.tambahBulan(cetakDefault.slice(0, 7), 1) + '-04', nominal: '' };
    const f = m.f, nominal = parseInt(f.nominal || '0', 10), r = nominal ? P.buatTagihanManual({ cetak: f.cetak, tempo: f.tempo, nominal }, d.transaksi, ctx()) : null;
    return dlg(h('b', null, 'Tagihan CC BCA'), h('div', { class: 'note' }, 'Dari email pengingat jatuh tempo. Hanya mencatat tagihannya (pengaman CC dan pengingat). Bayarnya manual lewat myBCA: transfernya muncul sebagai kartu dari email, jadi tidak ada kartu Autodebet.'),
      field('Tanggal cetak', h('input', { class: 'field', type: 'date', value: f.cetak, onchange: (e) => { f.cetak = e.target.value; render(); } })), field('Jatuh tempo', h('input', { class: 'field', type: 'date', value: f.tempo, onchange: (e) => { f.tempo = e.target.value; render(); } })),
      field('Nominal tagihan', h('input', { class: 'field', 'data-k': 'tagnom', inputmode: 'numeric', placeholder: 'Rp 0', value: f.nominal ? Number(f.nominal).toLocaleString('id-ID') : '', oninput: (e) => { f.nominal = e.target.value.replace(/\D/g, '').slice(0, 12); render(); } })),
      r ? h('div', { class: r.sisa ? 'note' : 'wrn' }, r.sisa ? 'Belum dibayar: ' + rp(r.sisa) + ' (tagihan − pembayaran ke CC BCA setelah tanggal cetak)' : 'Sudah terbayar penuh oleh pembayaran ke CC BCA; tagihan dicatat lunas.') : null,
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Simpan', 'pri', () => {
        if (d.tagihan_kredit.some((x) => !x.deleted && x.akun_id === 'akun_ccbca' && String(x.tanggal_cetak).slice(0, 10) === f.cetak)) { toast('Tagihan untuk tanggal cetak ini sudah dicatat'); return; }
        const hasil = P.buatTagihanManual({ cetak: f.cetak, tempo: f.tempo, nominal }, d.transaksi, ctx()); hasil.tagihan.device_id = dev(); d.tagihan_kredit.push(hasil.tagihan);
        A.modal = null; simpan(); toast(hasil.sisa ? 'Tagihan dicatat. Bayar lewat myBCA.' : 'Tagihan dicatat, sudah lunas.');
      }, { disabled: !(nominal > 0 && f.cetak && f.tempo && f.tempo > f.cetak) })));
  }
  // [pfms-v6 butir 7] tambah / ganti nama kategori
  if (m.type === 'kategoriForm') {
    const tambah = m.mode === 'tambah', k = tambah ? null : d.kategori.find((x) => x.id === m.id);
    if (!tambah && !k) { A.modal = null; return null; }
    if (m.val === undefined) m.val = tambah ? '' : k.nama;
    if (tambah && !m.jenis) m.jenis = 'pengeluaran';
    const galatNama = m.val.trim() ? P.galatNamaKategori(m.val, d.kategori, tambah ? m.jenis : k.jenis, tambah ? undefined : k.id) : '';
    const simpanKat = () => {
      const r = tambah ? P.tambahKategori(d.kategori, { nama: m.val, jenis: m.jenis }, ctx()) : P.gantiNamaKategori(d.kategori, k.id, m.val, ctx());
      if (!r.ok) { m.galat = r.galat; render(); return; }
      r.kategori.device_id = dev(); A.modal = null; simpan(); toast(tambah ? 'Kategori ' + r.kategori.nama + ' ditambahkan' : 'Nama kategori diganti');
    };
    return dlg(h('b', null, tambah ? 'Kategori baru' : 'Ganti nama · ' + k.nama),
      tambah ? seg([['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Pemasukan']], m.jenis, (v) => { m.jenis = v; m.galat = ''; render(); }) : null,
      h('input', { class: 'field', 'data-k': 'katnama', maxlength: 30, placeholder: 'Nama kategori', value: m.val, oninput: (e) => { m.val = e.target.value; m.galat = ''; render(); } }),
      galatNama || m.galat ? h('div', { class: 'err' }, galatNama || m.galat) : null,
      tambah && m.jenis === 'pengeluaran' ? h('div', { class: 'note' }, 'Kategori baru tanpa pagu; atur pagunya di Dompet › Anggaran bila perlu.') : null,
      h('div', { class: 'grid2' }, btn('Batal', '', tutupModal), btn('Simpan', 'pri', simpanKat, { disabled: !m.val.trim() || !!galatNama })));
  }
  return null;
}

// ---------- PENGATURAN & AI ----------
function vKategori() {
  const d = A.d, out = [h('div', { class: 'top' }, h('h1', null, 'Kategori'), btn('‹ Pengaturan', '', () => { A.page = 'pengaturan'; render(); }))];
  out.push(card('', h('div', { class: 'note' }, 'Tambah, ganti nama, atau nonaktifkan kategori. Kategori nonaktif tidak muncul lagi di pilihan baru, tetapi transaksi dan anggaran lamanya tetap utuh. Kategori sistem (Biaya Admin, Aset…) terkunci.'), h('div', { class: 'grid2', style: 'margin-top:8px' }, btn('+ Pengeluaran', 'pri', () => bukaModal({ type: 'kategoriForm', mode: 'tambah', jenis: 'pengeluaran' })), btn('+ Pemasukan', 'ghost', () => bukaModal({ type: 'kategoriForm', mode: 'tambah', jenis: 'pemasukan' })))));
  [['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Sumber pemasukan']].forEach(([jenis, judul]) => {
    const list = d.kategori.filter((k) => !k.deleted && k.jenis === jenis).sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0));
    out.push(h('div', { class: 'hd' }, judul));
    list.forEach((k) => {
      const ubah = P.bisaUbahKategori(k), bisaMati = P.bisaNonaktifKategori(k), mati = k.aktif === false;
      out.push(card('', h('div', { class: 'row' }, h('span', { style: mati ? 'opacity:.6' : '' }, h('div', { class: 't' }, k.nama), h('div', { class: 's' }, k.sistem ? 'kategori sistem · terkunci' : mati ? 'nonaktif · riwayat tetap' : k.kelompok === 'investasi' ? 'dipakai Target' : 'aktif')),
        ubah ? h('span', { class: 'row', style: 'gap:6px' }, btn('Ganti nama', '', () => bukaModal({ type: 'kategoriForm', mode: 'nama', id: k.id }), { style: 'min-height:40px' }),
          mati || bisaMati ? btn(mati ? 'Aktifkan' : 'Nonaktifkan', '', () => aksiBaru(() => { const r = P.setAktifKategori(d.kategori, k.id, mati, ctx()); if (!r.ok) toast(r.galat); else { r.kategori.device_id = dev(); toast(k.nama + (mati ? ' diaktifkan' : ' dinonaktifkan')); } }), { style: 'min-height:40px' }) : null) : chip('terkunci', 'dash'))));
    });
  });
  return out;
}
function vPengaturan() {
  const d = A.d, out = [h('div', { class: 'top' }, h('h1', null, 'Pengaturan'), btn('Tutup', '', () => { A.page = null; render(); }))];
  const sb = Tampil.sembunyi();
  out.push(h('div', { class: 'hd' }, 'Tampilan'));
  out.push(card('', h('div', { class: 'row' }, h('span', null, h('b', null, 'Sembunyikan saldo'), h('div', { class: 'note' }, 'Menyamarkan nominal utama di Dashboard dan Dompet. Bisa juga lewat ikon mata.')), h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': sb, 'aria-label': 'Sembunyikan saldo', onclick: () => { Tampil.atur(!Tampil.sembunyi()); render(); } }, h('span', { class: 'trk' })))));
  out.push(h('div', { class: 'hd' }, 'Umum'));
  out.push(card('', h('b', null, 'Pengingat Sesuaikan saldo'), h('div', { class: 'note' }, 'Satu pengingat untuk semua akun. Akun disebut bila terakhir dicek lebih lama dari interval.'), h('div', { class: 'chips', style: 'margin-top:8px' }, [1, 3, 7, 14, 30].map((n) => h('button', { class: 'pick', 'aria-pressed': d.pengaturan.interval_pengingat_saldo_hari === n, onclick: () => aksiBaru(() => { d.pengaturan.interval_pengingat_saldo_hari = n; }) }, n + ' hari')))));
  out.push(card('', h('div', { class: 'row stack-mobile' }, h('span', null, h('b', null, 'Kategori'), h('div', { class: 'note' }, 'Tambah, ganti nama, atau nonaktifkan kategori.')), btn('Atur', 'ghost', () => { A.page = 'kategori'; render(); }))));
  out.push(h('div', { class: 'hd' }, 'Koneksi PFMS_Data'));
  out.push(vSambungan());
  if (window.PFMS_STRUK) out.push(window.PFMS_STRUK.kartuGemini());
  out.push(h('div', { class: 'hd' }, 'Email transaksi'));
  out.push(card('', h('b', null, 'Aturan parser email'), h('div', { class: 'note' }, 'Email transaksi dibaca lewat Apps Script (Gmail hanya-baca) dan hasilnya masuk ke Antrean. Daftar pengirim dan aturan parser ada di kode Apps Script (email.gs, pfms-email.js); belum bisa diubah dari aplikasi. Status pembacaan terlihat di hasil uji sambungan.')));
  out.push(h('div', { class: 'hd' }, 'Data'));
  out.push(card('', h('b', null, 'Cadangan data'), h('div', { class: 'note' }, sambunganAktif() ? 'Data juga ada di Google Sheets. Ekspor JSON tetap berguna sebagai cadangan terpisah. Memulihkan cadangan hanya bisa saat perangkat diputuskan dari Sheets.' : 'Data tersimpan di perangkat ini saja. Ekspor berkala, atau sambungkan ke Google Sheets di atas.'), h('div', { class: 'grid2', style: 'margin-top:8px' }, btn('Ekspor JSON', 'ghost', ekspor), btn('Impor JSON', '', () => { if (sambunganAktif()) { toast('Putuskan perangkat dulu (Sambungan) sebelum memulihkan cadangan.'); return; } document.getElementById('impor').click(); }))));
  out.push(card('', h('b', null, 'Belum tersambung di versi ini'), h('div', { class: 'note' }, (window.PFMS_STRUK ? '' : 'Scan struk, ') + (window.PFMS_AI ? '' : 'Chat AI, Saran pagu, Insight AI, ') + 'Financial Health Score (ditunda sampai ≥ 28 hari data).')));
  out.push(card('warn', h('b', null, 'Hapus data di perangkat ini'), h('div', { class: 'note' }, 'Menghapus semua transaksi, saldo awal, dan pengaturan lokal. Ekspor dulu bila perlu.'), h('div', { class: 'danger-zone', style: 'margin-top:8px' }, btn('Hapus semua data lokal', 'dng', () => sambunganAktif() ? toast('Perangkat masih tersambung ke Sheets. Pakai "Putuskan perangkat ini" di Sambungan.') : bukaModal({ type: 'confirm', title: 'Hapus semua data lokal?', body: 'Tidak bisa diurungkan. Pastikan sudah ekspor cadangan.', label: 'Hapus semua', danger: true, ok: () => { const dv = A.d.device_id; A.d = P.dataAwal(Date.now()); A.d.device_id = dv; A.page = null; simpan(); toast('Data lokal dihapus'); } })))));
  return out;
}
// ---------- SINKRON GOOGLE SHEETS (UI) ----------
const GALAT_SYNC = {
  url_salah: 'URL harus berbentuk https://script.google.com/macros/s/…/exec (hasil Deploy › Web App).',
  token_salah: 'Token tidak dikenal. Salin utuh: "pfms_" diikuti 64 karakter.',
  tidak_sah: 'Token tidak berlaku. Cek APP_TOKEN di Script Properties, atau pastikan Web App dideploy untuk akses "Siapa saja".',
  jaringan: 'Tidak bisa menghubungi server. Perubahan tetap tersimpan di perangkat dan dikirim nanti.',
  bukan_json: 'Jawaban bukan dari Web App. Pastikan Deploy › Web App: akses "Siapa saja" dan URL berakhiran /exec.',
  sheet_kurang: 'Sheet belum lengkap. Jalankan setupSinkron() di Apps Script lalu coba lagi.',
  sibuk: 'Server sedang dipakai, dicoba lagi sebentar.',
  galat_server: 'Server Apps Script mengalami galat. Lihat menu Eksekusi di Apps Script.',
  belum_tersedia: 'Server belum mendukung aksi ini. Perbarui kode Apps Script.',
  penyimpanan: 'Peramban ini tidak menyediakan penyimpanan IndexedDB, jadi token tidak bisa disimpan aman. Pakai peramban lain.',
};
const galatSync = (k) => GALAT_SYNC[k] || (/^http_/.test(k || '') ? 'Server menjawab ' + k.slice(5) + '. Periksa URL dan deploy Web App.' : 'Gagal: ' + k);
const sambunganAktif = () => !!(Sinkron && Sinkron.aktif());

function vSambungan() {
  const st = Sinkron ? Sinkron.status() : { tersambung: false };
  if (!Sinkron) return card('', h('b', null, 'Sambungan Google Sheets'), h('div', { class: 'note' }, 'Modul sinkron tidak termuat. Muat ulang halaman.'));
  if (!st.tersambung) {
    const f = A.sbF = A.sbF || { url: '', token: '', sibuk: false, pesan: '' };
    return card('', h('b', null, 'Sambungan Google Sheets'),
      h('div', { class: 'note' }, 'Data tersimpan di perangkat ini saja sampai disambungkan. URL ada di Apps Script › Deploy › Kelola deployment. Token ada di Project Settings › Script Properties › APP_TOKEN.'),
      field('URL Web App', h('input', { class: 'field', 'data-k': 'sburl', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: f.url, oninput: (e) => { f.url = e.target.value; } })),
      field('Token aplikasi', h('input', { class: 'field', 'data-k': 'sbtok', type: 'password', placeholder: 'pfms_…', autocomplete: 'off', value: f.token, oninput: (e) => { f.token = e.target.value; } })),
      f.pesan ? h('div', { class: 'err' }, f.pesan) : null,
      h('div', { class: 'note' }, 'Token disimpan hanya di perangkat ini dan dikirim hanya ke URL di atas. Jangan dibagikan.'),
      btn(f.sibuk ? 'Menghubungkan…' : 'Hubungkan', 'pri full', () => hubungkanUI(), { disabled: f.sibuk }));
  }
  const hasil = A.ujiHasil, ditolak = Sinkron.aksiDitolak();
  const cls = st.galat ? 'co' : st.menunggu ? 'am' : 'em';
  return card('', h('div', { class: 'row' }, h('b', null, 'Sambungan Google Sheets'), chip(st.sedangJalan ? 'Menyinkron…' : st.teks, cls)),
    st.galat ? h('div', { class: 'err' }, galatSync(st.galatKode)) : null,
    ditolak.length ? h('div', { class: 'wrn' }, ditolak.length + ' perubahan ditolak server' + (ditolak[0].pesan ? ': ' + ditolak[0].pesan : '') + '.', ' ', h('button', { class: 'pick', onclick: () => { const n = Sinkron.buangDitolak(); toast(n + ' perubahan dibuang'); } }, 'Buang yang ditolak')) : null,
    h('div', { class: 'note' }, st.menunggu ? st.menunggu + ' perubahan menunggu dikirim.' : 'Semua perubahan sudah di Sheets.', ' URL …' + st.url.slice(-14)),
    h('div', { class: 'grid2', style: 'margin-top:8px' },
      btn('Sinkron sekarang', 'pri', async () => { toast('Menyinkron…'); const r = await Sinkron.sinkronSekarang(); toast(r.ok ? 'Tersinkron' : galatSync(r.galat)); }),
      btn('Uji sambungan', 'ghost', async () => { A.ujiHasil = { menunggu: true }; render(); A.ujiHasil = await Sinkron.uji(); render(); })),
    hasil ? card('', hasil.menunggu ? h('div', { class: 'note' }, 'Menguji…') : hasil.ok ? [
      h('div', { class: 'note' }, 'Server menjawab dan token berlaku.'),
      h('div', { class: hasil.sheets === false ? 'wrn' : 'note' }, hasil.sheets === false ? 'Sheet hilang: ' + (hasil.sheet_hilang || []).join(', ') + '. Jalankan setupSinkron() lagi.' : 'Semua sheet lengkap.'),
      h('div', { class: hasil.gmail === 'aktif' ? 'note' : 'wrn' }, teksStatusGmail(hasil)),
      h('div', { class: hasil.ditolak_7_hari ? 'wrn' : 'note' }, (hasil.ditolak_7_hari || 0) + ' percobaan ditolak dalam 7 hari terakhir.' + (hasil.ditolak_7_hari ? ' Bila bukan kamu, jalankan rotasiToken() di Apps Script.' : '')),
      window.PFMS_STRUK ? window.PFMS_STRUK.barisUji(hasil) : null
    ] : h('div', { class: 'err' }, galatSync(hasil.galat))) : null,
    h('div', { style: 'margin-top:8px' }, btn('Putuskan perangkat ini', 'dng', () => bukaModal({ type: 'confirm', title: 'Putuskan perangkat ini?', body: 'Token dan data di perangkat ini dihapus. Data di Google Sheets tidak terhapus. Perubahan yang belum terkirim ikut hilang.' + (st.menunggu ? ' Saat ini ada ' + st.menunggu + ' perubahan belum terkirim.' : ''), label: 'Putuskan', danger: true, ok: async () => { await putuskanUI(); } }))));
}
function teksStatusGmail(u) {
  const t = u.gmail_terakhir ? ' Terakhir dibaca ' + String(u.gmail_terakhir).slice(0, 16).replace('T', ' ') + '.' : '';
  if (u.gmail === 'aktif') return 'Pembaca email aktif (tiap 30 menit).' + t;
  if (u.gmail === 'belum_dijadwalkan') return 'Pembaca email belum dijadwalkan. Jalankan pasangJadwalEmail() di Apps Script.' + t;
  if (u.gmail === 'galat') return 'Pembacaan email terakhir gagal: ' + (u.gmail_galat || 'galat') + '.' + t;
  return 'Pembaca email belum dipasang di Apps Script.';
}
async function hubungkanUI() {
  const f = A.sbF = A.sbF || { url: '', token: '', sibuk: false, pesan: '' };
  if (!Store.db) { f.pesan = galatSync('penyimpanan'); render(); return; }
  f.sibuk = true; f.pesan = ''; render();
  const r = await Sinkron.hubungkan(f.url, f.token);
  f.sibuk = false;
  if (!r.ok) { f.pesan = r.galat === 'sheet_kurang' ? 'Sheet belum lengkap' + ((r.hilang || []).length ? ': ' + r.hilang.join(', ') : '') + '. Jalankan setupSinkron() di Apps Script.' : galatSync(r.galat); render(); return; }
  if (r.perluPilih) { A.modal = { type: 'pilihArah', ringkas: r.ringkas }; render(); return; }
  f.token = ''; f.url = ''; A.sbF = null; toast('Tersambung ke Google Sheets'); render();
}
async function putuskanUI() {
  await Sinkron.putuskan(true);
  A.ujiHasil = null; A.sbF = null; A.page = null; A.tab = 'dashboard'; toast('Perangkat diputuskan, data lokal dihapus'); render();
}
function vPilihArah(m) {
  const s = m.ringkas.server, l = m.ringkas.lokal;
  const baris = (t, x) => h('div', { class: 'note' }, t + ': ' + x.transaksi + ' transaksi, ' + x.antrean + ' kartu Antrean, ' + x.target + ' target, ' + x.akunTerisi + ' akun dengan saldo awal/pengecekan.');
  const pilih = async (arah) => { A.modal = null; const f = A.sbF; if (f) f.sibuk = true; render(); const r = await Sinkron.lanjutkanPilihan(arah); if (f) { f.sibuk = false; } if (!r.ok) { if (f) f.pesan = galatSync(r.galat); render(); return; } A.sbF = null; toast('Tersambung ke Google Sheets'); render(); };
  return dlg(h('b', null, 'Dua sisi sudah berisi data'),
    baris('Google Sheets', s), baris('Perangkat ini', l),
    h('div', { class: 'note', style: 'font-size:12px' }, 'Pakai data Sheets: data di perangkat ini diganti isi Sheets. Pakai data perangkat ini: yang sama ditimpa oleh data perangkat ini, data lain di Sheets tetap dan ikut masuk ke sini. Tidak ada yang dihapus dari Sheets.'),
    h('div', { class: 'col' }, btn('Pakai data Sheets', 'pri', () => pilih('sheets')), btn('Pakai data perangkat ini', 'ghost', () => pilih('perangkat')), btn('Batal', '', () => { Sinkron.batalkanHubung(); A.modal = null; if (A.sbF) A.sbF.sibuk = false; render(); })));
}
function bannerSinkron() {
  if (!Sinkron || !Sinkron.aktif()) return [];
  const st = Sinkron.status(), out = [];
  if (st.galat) out.push(card('warn', h('div', { class: 'err' }, galatSync(st.galatKode)), h('div', { style: 'margin-top:6px' }, btn('Coba lagi', 'ghost', () => Sinkron.sinkronSekarang()))));
  if (st.konflik) out.push(card('am', h('div', { class: 'row' }, h('div', null, h('b', null, st.konflik + ' perubahan ditimpa'), h('div', { class: 'note' }, 'Versi yang kalah tersimpan dan bisa dipulihkan.')), btn('Lihat', 'ghost', () => { A.page = 'konflik'; render(); }))));
  return out;
}
const LABEL_KONFLIK = { kolom: 'Satu kolom diubah di dua perangkat', hapus: 'Dihapus di satu perangkat, diedit di perangkat lain', grup: 'Transfer atau struk diubah di dua perangkat', sudah_diproses: 'Kartu sudah disetujui di perangkat lain' };
function ringkasBaris(sheet, id) {
  const r = Sinkron.lokalBaris(sheet, id); if (!r) return sheet + ' · ' + id;
  if (sheet === 'Transaksi') return 'Transaksi · ' + (r.keterangan || r.jenis) + ' · ' + rp(Number(r.nominal) || 0);
  if (sheet === 'Antrean') return 'Kartu Antrean · ' + (r.keterangan || r.template) + ' · ' + rp(Number(r.nominal) || 0);
  return sheet + ' · ' + (r.nama || r.kunci || id);
}
function kartuKonflik(k) {
  let kalah = '';
  try {
    const v = JSON.parse(k.versi_kalah || 'null');
    if (k.jenis === 'kolom' && v && typeof v === 'object') kalah = Object.keys(v).map((c) => c + ': ' + (v[c] === '' ? '(kosong)' : v[c])).join(' · ');
    else if (k.jenis === 'hapus') kalah = 'Baris ini dihapus; Pulihkan menampilkannya lagi.';
    else if (k.jenis === 'grup' && Array.isArray(v)) kalah = v.length + ' baris: ' + v.map((r) => (r.keterangan || r.jenis || r.id) + ' ' + (r.nominal ? rp(Number(r.nominal)) : '')).join(' · ');
    else if (k.jenis === 'sudah_diproses') kalah = 'Tidak ada yang perlu dipulihkan: kartu ini sudah menjadi transaksi di perangkat lain.';
  } catch (e) { kalah = ''; }
  const bisaPulih = k.jenis !== 'sudah_diproses';
  return card('', h('div', { class: 'row' }, h('b', null, LABEL_KONFLIK[k.jenis] || 'Konflik'), chip(k.sheet)),
    h('div', { class: 'note' }, k.baris_id ? ringkasBaris(k.sheet, k.baris_id) : (k.grup ? 'Kelompok ' + k.grup : '')),
    k.pesan ? h('div', { class: 'note' }, k.pesan) : null,
    kalah ? h('div', { style: 'margin-top:6px;font-size:12px' }, h('span', { class: 'mut' }, 'Versi yang kalah: '), kalah) : null,
    h('div', { class: 'grid2', style: 'margin-top:8px' }, bisaPulih ? btn('Pulihkan', 'ghost', () => { try { Sinkron.pulihkanKonflik(k.id); toast('Versi dipulihkan'); } catch (e) { toast('Tidak bisa dipulihkan: ' + e.message); } }) : null, btn('Tutup', '', () => { Sinkron.tutupKonflik(k.id); toast('Konflik ditutup'); })));
}
function vKonflik() {
  const daftar = Sinkron ? Sinkron.konflik() : [];
  const out = [h('div', { class: 'top' }, h('h1', null, 'Konflik'), btn('Tutup', '', () => { A.page = null; render(); }))];
  out.push(h('div', { class: 'note' }, 'Kalau dua perangkat mengubah hal yang sama, yang terbaru dipakai. Versi yang kalah disimpan di sini sampai kamu pulihkan atau tutup.'));
  if (!daftar.length) out.push(card('', h('b', null, 'Tidak ada konflik'), h('div', { class: 'note' }, 'Semua perubahan sudah selaras.')));
  daftar.forEach((k) => out.push(kartuKonflik(k)));
  return out;
}

function ekspor() {
  const blob = new Blob([JSON.stringify(A.d, null, 2)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'pfms-cadangan-' + today() + '.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Cadangan diunduh');
}
function impor(file) {
  const fr = new FileReader();
  fr.onload = () => { try { const j = JSON.parse(fr.result); if (!j || j.versi !== 1 || !Array.isArray(j.akun) || !Array.isArray(j.transaksi) || !Array.isArray(j.kategori)) throw new Error('format'); bukaModal({ type: 'confirm', title: 'Ganti data dengan cadangan ini?', body: j.transaksi.length + ' transaksi, ' + j.akun.length + ' akun. Data di perangkat ini akan ditimpa.', label: 'Ganti', ok: () => { j.device_id = j.device_id || A.d.device_id; A.d = j; P.lengkapiDataAwal(A.d, Date.now()); simpan(); toast('Cadangan dipulihkan'); } }); } catch (e) { toast('File bukan cadangan PFMS yang valid'); } };
  fr.readAsText(file);
}
function vAI() {
  const d = A.d, r = ringkas(), ym = P.bulanWIB(new Date());
  const ang = P.anggaranBulan(ym, d, today()), ak = P.arusKas(d.transaksi, ym), pg = P.pengamanCC(r, d.pengaturan.rasio_pengaman_cc);
  const antBaru = d.antrean.filter((k) => !k.deleted && k.status === 'baru').length;
  const akunUtama = d.akun.filter((a) => a.tipe !== 'piutang' && a.aktif !== false), belum = akunUtama.filter((a) => !a.saldo_diisi).length;
  const due = P.pengingatSaldo(d.akun.filter((a) => a.saldo_diisi), Date.now(), d.pengaturan.interval_pengingat_saldo_hari);
  const asumsi = ang.baris.some((b) => b.kelompok === 'ber_pagu' && b.sumber_pagu === 'asumsi');
  const dataFinal = antBaru === 0 && belum === 0 && !asumsi;
  const lewat = ang.baris.filter((b) => b.status === 'lewat'), waspada = ang.baris.filter((b) => b.status === 'waspada');
  const evalS = pg.peringatan || lewat.length ? ['Perlu perhatian', 'co'] : waspada.length ? ['Waspada', 'am'] : ['Terkendali', 'em'];
  const rek = []; // [tingkat, judul, rincian, aksi]
  lewat.forEach((b) => rek.push(['co', b.nama + ' melewati pagu', Math.round(b.persen * 100) + '% pagu · terpakai ' + rpS(b.terpakai) + ' dari ' + rpS(b.pagu), ['Buka Anggaran', () => { A.tab = 'dompet'; A.dompetSeg = 'anggaran'; render(); }]]));
  waspada.forEach((b) => rek.push(['am', b.nama + ' mendekati batas pagu', Math.round(b.persen * 100) + '% pagu · sisa ' + rpS(b.sisa) + (b.bolehPerHari !== null ? ' · boleh ' + rpS(b.bolehPerHari) + ' per hari' : ''), ['Buka Anggaran', () => { A.tab = 'dompet'; A.dompetSeg = 'anggaran'; render(); }]]));
  if (pg.peringatan) rek.push(['co', 'Saldo likuid di bawah ' + String(pg.ambang).replace('.', ',') + '× tagihan CC BCA', 'Rasio sekarang ' + pg.rasioSekarang.toFixed(1).replace('.', ',') + '× · tagihan kredit ' + rpS(r.tagihanKredit), ['Lihat akun', () => { A.tab = 'dompet'; A.dompetSeg = 'akun'; render(); }]]);
  if (antBaru) rek.push(['bl', antBaru + ' kartu Antrean menunggu review', 'Saldo, arus kas, dan anggaran belum memuat kartu ini.', ['Buka Antrean', () => { A.tab = 'transaksi'; A.trxSeg = 'antrean'; render(); }]]);
  if (belum) rek.push(['am', belum + ' akun belum punya saldo awal', 'Tanpa saldo awal, saldo akun mulai dari Rp 0.', ['Isi saldo awal', () => { A.tab = 'dompet'; A.dompetSeg = 'akun'; render(); }]]);
  if (due.length) rek.push(['am', 'Saatnya Sesuaikan saldo', due.slice(0, 3).map(akunNama).join(', ') + (due.length > 3 ? ' +' + (due.length - 3) : ''), ['Buka Dompet', () => { A.tab = 'dompet'; A.dompetSeg = 'akun'; render(); }]]);
  if (!rek.length) rek.push(['em', 'Tidak ada yang perlu ditindak', 'Kategori ber-pagu masih aman, Antrean kosong, dan saldo sudah dicek.']);
  const stat = (lab, val, cls) => h('div', { class: 'stat' }, h('div', { class: 'lab' }, lab), h('div', { class: 'v ' + (cls || '') }, val));
  const bersih = ak.masukH - ak.keluar;
  return [
    h('div', { class: 'top' }, h('h1', null, 'AI & Evaluasi'), tombolMata()),
    h('div', { class: 'glass-card' },
      h('div', { class: 'row stack-mobile' }, h('b', null, 'Kesehatan keuangan · bulan ini'), chip(evalS[0], evalS[1])),
      h('div', { class: 'row stack-mobile', style: 'margin-top:8px' }, h('span', { class: 'lab' }, 'Kualitas data'), dataFinal ? h('span', { class: 'badge badge-verified' }, 'Tervalidasi') : h('span', { class: 'badge badge-assumption' }, 'Asumsi')),
      h('div', { class: 'note' }, dataFinal ? 'Antrean kosong, saldo awal lengkap, pagu sudah diatur.' : 'Data belum final: ' + [antBaru ? antBaru + ' kartu Antrean belum direview' : null, belum ? belum + ' akun tanpa saldo awal' : null, asumsi ? 'pagu masih asumsi' : null].filter(Boolean).join(', ') + '.'),
      h('div', { class: 'stat-grid' },
        stat('Pemasukan H', '+ ' + rpS(ak.masukH), 'pos'), stat('Pengeluaran', '− ' + rpS(ak.keluar), 'neg'),
        stat('Selisih arus kas', (bersih < 0 ? '− ' : '+ ') + rpS(Math.abs(bersih)), bersih < 0 ? 'neg' : 'pos'), stat('Pagu terpakai', Math.round(ang.persenTotal * 100) + '%', ''),
        stat('Likuid ÷ tagihan CC', pg.rasioSekarang !== null ? pg.rasioSekarang.toFixed(1).replace('.', ',') + '×' : '—', pg.peringatan ? 'neg' : ''), stat('Antrean menunggu', String(antBaru), antBaru ? 'wrn' : ''))),
    h('div', { class: 'glass-card' },
      h('b', null, 'Rekomendasi dari data aktual'),
      h('div', { class: 'rek-list' }, rek.map(([tk, judul, rinci, aksi]) => h('div', { class: 'rek' },
        h('span', { class: 'chip ' + tk + ' st' }, ikon(tk === 'em' ? 'jam' : 'edit'), tk === 'co' ? 'Prioritas' : tk === 'am' ? 'Perhatikan' : tk === 'bl' ? 'Info' : 'Aman'),
        h('div', { class: 't' }, judul), h('div', { class: 'note' }, rinci),
        aksi ? h('div', { style: 'margin-top:6px' }, btn(aksi[0], 'ghost', aksi[1], { style: 'min-height:40px' })) : null))),
      h('div', { class: 'note', style: 'margin-top:8px' }, 'Dihitung dengan aturan dari transaksi, pagu, dan saldo yang tercatat. AI tidak mengubah transaksi atau saldo.')),
    window.PFMS_AI ? window.PFMS_AI.kartuInsight() : null,
    window.PFMS_AI ? window.PFMS_AI.kartuChat() : null,
  ];
}
// ---------- kerangka ----------
const TABS = [['dashboard', 'Dashboard'], ['transaksi', 'Transaksi'], ['dompet', 'Dompet'], ['ai', 'AI & Evaluasi']];
const NAV_IKON = { dashboard: 'rumah', transaksi: 'daftar', dompet: 'dompet', ai: 'kilau' };
function vApp() {
  let isi;
  if (A.page === 'pengaturan') isi = vPengaturan(); else if (A.page === 'kategori') isi = vKategori(); else if (A.page === 'konflik') isi = vKonflik(); else isi = A.tab === 'dashboard' ? vDashboard() : A.tab === 'transaksi' ? vTransaksi() : A.tab === 'dompet' ? vDompet() : vAI();
  const go = (t) => { A.tab = t; A.page = null; A.akunId = null; render(); window.scrollTo(0, 0); };
  const itemNav = (i) => h('button', { class: 'nav-item', 'aria-label': TABS[i][1], 'aria-current': A.tab === TABS[i][0] && !A.page ? 'page' : null, onclick: () => go(TABS[i][0]) }, ikon(NAV_IKON[TABS[i][0]]), h('span', { class: 'nav-lab' }, TABS[i][0] === 'ai' ? 'Evaluasi' : TABS[i][1]));
  const nav = h('nav', { class: 'nav pfms-bottom-nav', 'aria-label': 'Navigasi utama' }, [0, 1].map(itemNav), h('button', { class: 'plus', 'aria-label': 'Quick Input', onclick: () => openQuick('pengeluaran') }, ikon('plus')), [2, 3].map(itemNav));
  const side = h('aside', { class: 'side pfms-sidebar' }, h('h2', null, 'PFMS'), h('button', { class: 'btn pri', onclick: () => openQuick('pengeluaran') }, ikon('plus'), 'Quick Input'), TABS.map(([k, t]) => h('button', { 'aria-current': A.tab === k && !A.page ? 'page' : null, onclick: () => go(k) }, ikon(NAV_IKON[k]), t)), h('button', { onclick: () => { A.page = 'pengaturan'; render(); } }, ikon('gear'), 'Pengaturan'));
  const kids = [side, h('main', { class: 'main main-content' }, isi), nav];
  if (A.q) kids.push(h('div', { class: 'scrim', onclick: (e) => { if (e.target.classList.contains('scrim')) { A.q = null; render(); } } }, vQuick()));
  if (A.struk && window.PFMS_STRUK) kids.push(window.PFMS_STRUK.view());
  const mod = vModal(); if (mod) kids.push(mod);
  if (A.toast) kids.push(h('div', { class: 'toast', role: 'status' }, A.toast.msg, A.toast.undo ? h('button', { class: 'btn', style: 'min-height:36px;color:var(--pfms-violet);border:0;background:transparent', onclick: () => { const u = A.toast.undo; A.toast = null; u(); } }, 'Urungkan') : null));
  return h('div', { class: 'app' }, kids);
}
function render() {
  const act = document.activeElement, key = act && act.dataset ? act.dataset.k : null, pos = act && act.selectionStart;
  const sc = window.scrollY;
  const scrollDalam = Array.from($root.querySelectorAll('.sheet, .dlg')).map((e) => e.scrollTop); // sheet/dialog dibangun ulang tiap render; tanpa ini scroll-nya kembali ke atas
  $root.replaceChildren(vApp());
  $root.querySelectorAll('.sheet, .dlg').forEach((e, i) => { if (scrollDalam[i]) e.scrollTop = scrollDalam[i]; });
  if (key) { const el = $root.querySelector('[data-k="' + key + '"]'); if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) { /* tipe tanpa seleksi */ } } }
  window.scrollTo(0, sc);
  document.body.classList.toggle('keyboard-open', teksFokus(document.activeElement));
}
function pasangSinkron() {
  const M = window.PFMS_SINKRON;
  if (!M || !window.SYNC) return;
  Sinkron = M.buat({
    P, SYNC: window.SYNC, ambilData: () => A.d, gantiData: (d) => { A.d = d; },
    kirim: M.kirimHttp, simpan: simpanPenuh, tampil: () => { if (teksFokus(document.activeElement)) A.tundaRender = true; else render(); }, // jangan bangun ulang kolom yang sedang diketik (spasi akhir hilang, keyboard HP terputus)
    migrasi: (d) => P.lengkapiDataAwal(d, Date.now()), // akun Piutang & kategori Saweran: ditambah SETELAH tarik agar tidak dobel/menimpa
    peringatkan: (ids) => toast('Transaksi dari perangkat lain bertanggal sebelum penyesuaian saldo di ' + ids.map(akunNama).join(', ') + '. Pertimbangkan Sesuaikan ulang.'),
  });
  window.__Sinkron = Sinkron;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Sinkron.sinkronSekarang(); });
  window.addEventListener('online', () => Sinkron.sinkronSekarang());
  setInterval(() => { if (document.visibilityState === 'visible') Sinkron.sinkronSekarang(); }, 5 * 60 * 1000);
  // tarik layar ke bawah dari paling atas = sinkron
  let y0 = null;
  document.addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  document.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 110 && Sinkron.aktif()) { toast('Menyinkron…'); Sinkron.sinkronSekarang(); } y0 = null; }, { passive: true });
}
// Scan struk (struk.js). Server dipanggil lewat URL + token sambungan yang sama; tanpa sambungan, layar struk menyarankan isi manual.
function pasangStruk() {
  const S = window.PFMS_STRUK; if (!S) return;
  S.pasang({ A, P, h, btn, card, chip, field, rp, today, simpan, render, toast, aksiBaru, bukaModal, ctx, dev, akunNama, katNama,
    terhubung: () => sambunganAktif(),
    panggil: async (aksi, isi) => { const sm = Sinkron && Sinkron.aktif() ? Sinkron.untukDisimpan() : null; if (!sm || !sm.sambungan) return { ok: false, galat: 'belum_tersambung' }; return window.PFMS_SINKRON.kirimHttp(sm.sambungan.url, sm.sambungan.token, aksi, isi); },
    isiManual: () => openQuick('pengeluaran') });
}
// AI & Evaluasi (ai.js): Insight, Chat, penjelasan Saran pagu. Server dipanggil lewat URL + token sambungan yang sama dengan scan struk.
function pasangAI() {
  const M = window.PFMS_AI; if (!M) return;
  M.pasang({ A, P, h, btn, card, chip, seg, rp, today, bulanNama, render, toast, aksiBaru, ctx, katNama, bukaModal,
    pergi: (tab, sg) => { A.page = null; A.tab = tab; if (tab === 'dompet' && sg) A.dompetSeg = sg; if (tab === 'transaksi' && sg) A.trxSeg = sg; render(); window.scrollTo(0, 0); },
    terhubung: () => sambunganAktif(),
    panggil: async (aksi, isi) => { const sm = Sinkron && Sinkron.aktif() ? Sinkron.untukDisimpan() : null; if (!sm || !sm.sambungan) return { ok: false, galat: 'belum_tersambung' }; return window.PFMS_SINKRON.kirimHttp(sm.sambungan.url, sm.sambungan.token, aksi, isi); } });
}
async function init() {
  let s = await Store.load();
  if (!s || s.versi !== 1 || !Array.isArray(s.akun)) { s = P.dataAwal(Date.now()); s.device_id = P.buatId('dev'); Store.save(s); }
  s.target = s.target || []; s.tagihan_kredit = s.tagihan_kredit || []; s.antrean = s.antrean || [];
  A.d = s; window.__A = A;
  pasangSinkron();
  pasangStruk();
  pasangAI();
  document.addEventListener('focusin', (e) => { if (teksFokus(e.target)) document.body.classList.add('keyboard-open'); });
  document.addEventListener('focusout', () => { setTimeout(() => { document.body.classList.toggle('keyboard-open', teksFokus(document.activeElement)); if (A.tundaRender && !teksFokus(document.activeElement)) { A.tundaRender = false; render(); } }, 60); });
  document.getElementById('impor').addEventListener('change', (e) => { if (e.target.files[0]) impor(e.target.files[0]); e.target.value = ''; });
  render();
  if (Sinkron) { const sm = await Store.ambil('sambungan'), sy = await Store.ambil('sync'); if (Sinkron.pulihkan({ sambungan: sm, store: sy })) { Sinkron.setelahUbah(); Sinkron.sinkronSekarang(); render(); } }
  // [pfms-v6] Data lama belum punya akun Piutang / kategori Saweran. Tanpa sambungan: tambah sekarang (idempotent, ID tetap).
  // Tersambung: ditambah setelah tarik berikutnya (hook migrasi di sinkron.js), supaya tidak menimpa edit dari perangkat lain.
  if (!sambunganAktif() && P.lengkapiDataAwal(A.d, Date.now())) { simpan(); render(); }
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.__NOSW) navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();
})();
