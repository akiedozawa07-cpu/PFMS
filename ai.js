/**
 * PFMS — AI & Evaluasi di aplikasi: Insight AI, Chat AI, penjelasan Saran pagu (spek 5.3.3–5.3.5, 7.3).
 * Angka dihitung di core.js (ringkasanAI, saranPagu, bahanChat); Gemini hanya menjelaskan lewat Apps Script.
 * AI tidak pernah mengubah transaksi, saldo, atau pagu: pagu dan tanda "tidak rutin" berubah hanya lewat ketukan pengguna.
 * Teks dari server hanya lewat textContent (h() membuat node teks).
 * Dipasang app.js: PFMS_AI.pasang({ A, P, h, btn, card, chip, seg, rp, today, bulanNama, render, toast, aksiBaru, ctx, katNama,
 *   bukaModal, pergi(tab, seg), terhubung(), panggil(aksi, isi) → Promise<jawaban server> })
 */
(function (root) {
  'use strict';
  var X = null;

  // ───────── penyimpanan ringan di perangkat (hasil AI, riwayat chat, poin diabaikan) ─────────
  var LS = {
    get: function (k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* penyimpanan penuh/dimatikan: tidak fatal */ } },
    hapus: function (k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } }
  };
  var K_INSIGHT = 'pfms_ai_insight', K_CHAT = 'pfms_ai_chat', K_ABAIKAN = 'pfms_ai_abaikan', K_PAGU = 'pfms_ai_pagu';
  var MAKS_PESAN_TERSIMPAN = 12;

  var S = {
    ins: { memuat: false, galat: '', hasil: LS.get(K_INSIGHT) },
    chat: { periode: 'bulan_ini', memuat: false, input: '', galat: '', pesan: Array.isArray(LS.get(K_CHAT)) ? LS.get(K_CHAT) : [] },
    pagu: { memuat: false, galat: '', hasil: LS.get(K_PAGU) },
    abaikan: LS.get(K_ABAIKAN) || []
  };

  var PESAN = {
    belum_tersambung: 'Hubungkan aplikasi ke Google Sheets dulu (Pengaturan › Sambungan).',
    jaringan: 'Tidak bisa menghubungi server. Periksa koneksi lalu coba lagi.',
    tidak_sah: 'Token tidak berlaku. Periksa Pengaturan › Sambungan.',
    belum_tersedia: 'Fitur ini belum terpasang di Apps Script. Tempel ai.gs, gemini.gs, dan Kode.gs terbaru, lalu Deploy versi baru.',
    data_rusak: 'Data yang dikirim tidak lengkap. Muat ulang aplikasi lalu coba lagi.',
    galat_server: 'Server Apps Script mengalami galat. Coba lagi sebentar lagi.'
  };
  function pesanGalat(r) { if (!r) return PESAN.jaringan; return r.pesan || PESAN[r.galat] || ('Gagal (' + (r.galat || 'tidak dikenal') + ').'); }
  function panggil(aksi, isi) {
    if (!X.terhubung()) return Promise.resolve({ ok: false, galat: 'belum_tersambung' });
    return X.panggil(aksi, isi).catch(function (e) { return { ok: false, galat: (e && e.galat) || 'jaringan' }; });
  }
  function pasang(api) { X = api; }
  function waktuTampil(ms) { try { return new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function hash(teks) { var h = 5381; for (var i = 0; i < teks.length; i++) h = ((h * 33) ^ teks.charCodeAt(i)) >>> 0; return h.toString(16); }
  function rpTeks(n) { return X.rp(n); }

  // ───────── Insight AI ─────────

  function ringkasanSekarang() { var ym = X.P.bulanWIB(new Date()); return X.P.ringkasanAI(X.A.d, ym, X.today()); }

  function buatInsight() {
    var I = S.ins; if (I.memuat) return;
    var ring = ringkasanSekarang(), kunci = X.P.kunciRingkasan(ring);
    if (I.hasil && I.hasil.kunci === kunci) { X.toast('Data tidak berubah sejak insight terakhir.'); return; }
    I.memuat = true; I.galat = ''; X.render();
    panggil('ai_insight', { ringkasan: ring }).then(function (r) {
      I.memuat = false;
      if (r && r.ok === true && r.insight) {
        I.hasil = { kunci: kunci, bulan: ring.periode.bulan, hari: ring.periode.hari_berjalan, dari: ring.periode.hari_dalam_bulan, belumFinal: !!ring.data_belum_final, waktu: Date.now(), model: r.model || '', insight: r.insight };
        S.abaikan = []; LS.set(K_ABAIKAN, S.abaikan); LS.set(K_INSIGHT, I.hasil);
      } else I.galat = pesanGalat(r);
      X.render();
    });
  }

  function idPoin(p) { return hash(String(p.teks)); }
  function abaikanPoin(id) {
    S.abaikan.push(id); LS.set(K_ABAIKAN, S.abaikan);
    X.toast('Rekomendasi diabaikan', function () { S.abaikan = S.abaikan.filter(function (x) { return x !== id; }); LS.set(K_ABAIKAN, S.abaikan); X.render(); });
  }
  function tindakan(p) {
    var aksi = p.aksi;
    if (aksi === 'atur_pagu') return p.kategori_id && X.A.d.kategori.some(function (k) { return k.id === p.kategori_id; })
      ? ['Atur pagu', function () { X.bukaModal({ type: 'pagu', id: p.kategori_id }); }] : ['Buka Anggaran', function () { X.pergi('dompet', 'anggaran'); }];
    if (aksi === 'buat_target') return ['Buka Target', function () { X.pergi('dompet', 'target'); }];
    if (aksi === 'tinjau_kategori') return ['Lihat transaksi', function () { X.pergi('transaksi', 'riwayat'); }];
    if (aksi === 'sesuaikan_saldo') return ['Buka Akun', function () { X.pergi('dompet', 'akun'); }];
    return null;
  }
  function poin(teks, kategoriId) { return X.h('div', { class: 'ai-poin' }, X.h('div', { class: 't' }, teks), kategoriId && X.katNama(kategoriId) ? X.chip(X.katNama(kategoriId)) : null); }

  function kartuInsight() {
    var h = X.h, I = S.ins, ada = I.hasil, ring = ringkasanSekarang(), kunci = X.P.kunciRingkasan(ring);
    var sama = ada && ada.kunci === kunci, terhubung = X.terhubung();
    var isi = [h('div', { class: 'row stack-mobile' }, h('b', null, 'Insight AI'), X.chip('Gemini · hanya menjelaskan', ''))];
    if (ada) {
      isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Periode data: ' + X.bulanNama(ada.bulan) + ' (hari ke-' + ada.hari + ' dari ' + ada.dari + ') · dibuat ' + waktuTampil(ada.waktu)));
      if (ada.belumFinal) isi.push(h('div', { style: 'margin-top:4px' }, h('span', { class: 'badge badge-assumption' }, 'Data belum final')));
      if (!sama) isi.push(h('div', { class: 'note', style: 'margin-top:4px' }, 'Data berubah sejak insight ini dibuat.'));
      var d = ada.insight || {};
      var bagian = function (judul, daftar, rek) {
        var tampil = (daftar || []).filter(function (p) { return !rek || S.abaikan.indexOf(idPoin(p)) < 0; });
        if (!tampil.length) return null;
        return h('div', { class: 'ai-bagian' }, h('div', { class: 'lab' }, judul), tampil.map(function (p) {
          var t = rek ? tindakan(p) : null;
          return h('div', { class: 'ai-item' }, poin(p.teks, p.kategori_id),
            rek ? h('div', { class: 'row', style: 'justify-content:flex-start;gap:8px;margin-top:6px' }, t ? X.btn(t[0], 'ghost', t[1], { style: 'min-height:40px' }) : null, X.btn('Abaikan', '', function () { abaikanPoin(idPoin(p)); }, { style: 'min-height:40px' })) : null);
        }));
      };
      isi.push(bagian('Fakta (dari data tercatat)', d.fakta, false), bagian('Perkiraan', d.estimasi, false), bagian('Rekomendasi', d.rekomendasi, true));
      if (!(d.fakta || []).length && !(d.estimasi || []).length && !(d.rekomendasi || []).length) isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Gemini tidak memberi poin yang lolos pemeriksaan angka.'));
      if ((d.dibuang || []).length) isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, d.dibuang.length + ' poin disembunyikan karena angkanya tidak cocok dengan data.'));
      isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Angka dihitung aplikasi; AI hanya menjelaskan dan tidak mengubah transaksi, saldo, atau pagu.'));
    } else {
      isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Belum ada insight. Insight dibuat dari ringkasan angka bulan ini (bukan daftar transaksi) dan baru dibuat saat Anda menekan tombol.'));
    }
    if (I.galat) isi.push(h('div', { class: 'note neg', role: 'alert', style: 'margin-top:6px' }, I.galat));
    if (!terhubung) isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, PESAN.belum_tersambung));
    isi.push(h('div', { style: 'margin-top:8px' }, X.btn(I.memuat ? 'Membuat insight…' : ada ? 'Perbarui insight' : 'Buat insight', '', buatInsight, { disabled: I.memuat || !terhubung || sama ? true : null, style: 'min-height:44px' })));
    if (sama && !I.memuat) isi.push(h('div', { class: 'note', style: 'margin-top:4px' }, 'Data sama dengan saat insight dibuat, jadi tidak memanggil Gemini lagi.'));
    return X.card('glass-card', isi);
  }

  // ───────── Chat AI ─────────

  var PERIODE_CHAT = [['bulan_ini', 'Bulan ini'], ['bulan_lalu', 'Bulan lalu'], ['tiga_bulan', '3 bulan']];
  function simpanChat() { LS.set(K_CHAT, S.chat.pesan.slice(-MAKS_PESAN_TERSIMPAN)); }
  function kirimChat() {
    var C = S.chat, tanya = String(C.input || '').replace(/\s+/g, ' ').trim();
    if (!tanya || C.memuat) return;
    var bahan = X.P.bahanChat(X.A.d, C.periode, X.today());
    var riwayat = C.pesan.slice(-6).map(function (m) { return { role: m.role, text: m.text }; });
    C.pesan.push({ role: 'user', text: tanya.slice(0, 500) }); C.input = ''; C.memuat = true; C.galat = ''; simpanChat(); X.render();
    panggil('ai_chat', { pertanyaan: tanya, ringkasan: bahan.ringkasan, transaksi: bahan.transaksi, total_transaksi: bahan.total_transaksi, riwayat: riwayat }).then(function (r) {
      C.memuat = false;
      if (r && r.ok === true && typeof r.jawaban === 'string') C.pesan.push({ role: 'model', text: r.jawaban, liar: Array.isArray(r.angka_tak_terlacak) ? r.angka_tak_terlacak : [], terpotong: !!r.terpotong, periode: C.periode });
      else { C.galat = pesanGalat(r); C.pesan.pop(); C.input = tanya; }
      simpanChat(); X.render();
    });
  }
  function kartuChat() {
    var h = X.h, C = S.chat, terhubung = X.terhubung();
    var daftar = C.pesan.map(function (m) {
      return h('div', { class: 'ai-msg ' + (m.role === 'user' ? 'user' : 'model') },
        h('div', { class: 'ai-teks' }, m.text),
        m.liar && m.liar.length ? h('div', { class: 'note neg' }, 'Angka ini tidak ditemukan di data: ' + m.liar.map(function (n) { return rpTeks(n); }).join(', ') + '. Periksa sebelum dipakai.') : null,
        m.terpotong ? h('div', { class: 'note' }, 'Daftar transaksi dipotong (maks 300 terbaru); jawaban bisa kurang lengkap.') : null);
    });
    if (C.memuat) daftar.push(h('div', { class: 'ai-msg model' }, h('div', { class: 'ai-teks mut' }, 'Menjawab…')));
    var input = h('input', { class: 'field', 'data-k': 'aichat', type: 'text', maxlength: 500, placeholder: 'Tanya soal keuanganmu…', value: C.input, enterkeyhint: 'send', autocomplete: 'off',
      oninput: function (e) { C.input = e.target.value; },
      onkeydown: function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); C.input = e.target.value; kirimChat(); } } });
    return X.card('glass-card',
      h('div', { class: 'row stack-mobile' }, h('b', null, 'Chat AI'), X.chip('hanya membaca', '')),
      h('div', { class: 'note', style: 'margin-top:4px' }, 'Menjawab dari ringkasan dan maks 300 transaksi periode terpilih. Tidak bisa membuat atau mengubah data. Keterangan transaksi ikut terkirim (nomor panjang disamarkan; nama orang tidak).'),
      h('div', { style: 'margin:8px 0' }, X.seg(PERIODE_CHAT, C.periode, function (k) { C.periode = k; X.render(); })),
      daftar.length ? h('div', { class: 'ai-chat' }, daftar) : h('div', { class: 'note' }, 'Contoh: "Berapa pengeluaran rokok bulan ini?" atau "Kategori mana yang paling boros dibanding bulan lalu?"'),
      C.galat ? h('div', { class: 'note neg', role: 'alert', style: 'margin-top:6px' }, C.galat) : null,
      !terhubung ? h('div', { class: 'note', style: 'margin-top:6px' }, PESAN.belum_tersambung) : null,
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, input, X.btn('Kirim', '', kirimChat, { disabled: C.memuat || !terhubung ? true : null, style: 'min-height:44px' })),
      C.pesan.length ? h('div', { style: 'margin-top:6px' }, X.btn('Hapus riwayat chat', 'ghost', function () { C.pesan = []; C.galat = ''; LS.hapus(K_CHAT); X.render(); }, { style: 'min-height:40px' })) : null);
  }

  // ───────── Saran pagu ─────────

  function jelaskanPagu(sar) {
    var G = S.pagu; if (G.memuat) return;
    var baris = sar.baris.filter(function (b) { return b.saran !== null; }), ids = baris.map(function (b) { return b.kategori_id; });
    var besar = sar.transaksi_besar.filter(function (t) { return ids.indexOf(t.kategori_id) >= 0; });
    var kunci = X.P.kunciRingkasan({ baris: baris, besar: besar });
    G.memuat = true; G.galat = ''; X.render();
    panggil('ai_saran_pagu', { saran: baris, transaksi_besar: besar, data_belum_final: sar.belumFinal, mode: sar.mode, jendela: sar.jendela }).then(function (r) {
      G.memuat = false;
      if (r && r.ok === true && r.penjelasan) { G.hasil = { kunci: kunci, waktu: Date.now(), model: r.model || '', penjelasan: r.penjelasan }; LS.set(K_PAGU, G.hasil); }
      else G.galat = pesanGalat(r);
      X.render();
    });
  }
  function terimaSaran(b, ym) {
    X.aksiBaru(function () { X.P.terimaSaranPagu(X.A.d.anggaran, b.kategori_id, ym, b.saran, X.ctx()); });
    X.toast('Pagu ' + b.nama + ' bulan ini jadi ' + rpTeks(b.saran));
  }
  function tandaiTidakRutin(id) {
    X.aksiBaru(function () { X.P.setTidakRutin(X.A.d.transaksi, id, true, X.ctx()); });
    X.toast('Ditandai tidak rutin; saran dihitung ulang.', function () { X.aksiBaru(function () { X.P.setTidakRutin(X.A.d.transaksi, id, false, X.ctx()); }); });
  }
  function kartuSaranPagu() {
    var h = X.h, G = S.pagu, sar = X.P.saranPagu(X.A.d, X.today()), ym = X.P.bulanWIB(new Date());
    if (!sar.aktif) {
      return X.card('', h('div', { class: 'row stack-mobile' }, h('b', null, 'Saran pagu'), X.chip(sar.alasan === 'belum_ada_data' ? 'belum ada data' : sar.sisaHari + ' hari lagi')),
        h('div', { class: 'note', style: 'margin-top:4px' }, sar.alasan === 'belum_ada_data'
          ? 'Saran pagu aktif setelah ' + sar.minHari + ' hari pencatatan. Belum ada transaksi.'
          : 'Saran pagu aktif setelah ' + sar.minHari + ' hari pencatatan. Terkumpul ' + sar.hariTerkumpul + ' hari; ' + sar.sisaHari + ' hari lagi. Pagu awal masih asumsi.'));
    }
    var baris = sar.baris.filter(function (b) { return b.saran !== null; }), ids = baris.map(function (b) { return b.kategori_id; });
    var besar = sar.transaksi_besar.filter(function (t) { return ids.indexOf(t.kategori_id) >= 0; });
    var kunci = X.P.kunciRingkasan({ baris: baris, besar: besar });
    var pj = G.hasil, sama = pj && pj.kunci === kunci, peta = {};
    if (sama) ((pj.penjelasan && pj.penjelasan.kategori) || []).forEach(function (k) { peta[k.kategori_id] = k; });
    var terhubung = X.terhubung();
    var isi = [h('div', { class: 'row stack-mobile' }, h('b', null, 'Saran pagu'), sar.belumFinal ? h('span', { class: 'badge badge-assumption' }, 'Data belum final') : h('span', { class: 'badge badge-verified' }, 'Tervalidasi')),
      h('div', { class: 'note', style: 'margin-top:4px' }, 'Rumus: median pengeluaran bulanan per kategori (' + sar.jendela + '), dibulatkan ke atas ke kelipatan Rp50.000. Transaksi "tidak rutin" tidak dihitung.')];
    if (!baris.length) isi.push(h('div', { class: 'note', style: 'margin-top:6px' }, 'Belum ada pengeluaran ber-kategori di jendela ini.'));
    baris.forEach(function (b) {
      var pen = peta[b.kategori_id], sudah = b.pagu_sekarang === b.saran;
      isi.push(h('div', { class: 'ai-item' },
        h('div', { class: 'row' }, h('b', null, b.nama), h('span', null, rpTeks(b.saran))),
        h('div', { class: 'note' }, 'Pagu sekarang ' + (b.pagu_sekarang === null ? '—' : rpTeks(b.pagu_sekarang)) + (b.sumber_pagu === 'asumsi' ? ' (asumsi)' : '') + ' · median ' + rpTeks(b.median) + ' · rata-rata ' + rpTeks(b.rata_rata)),
        pen && pen.penjelasan ? h('div', { class: 't', style: 'margin-top:4px' }, pen.penjelasan) : null,
        pen && pen.rekomendasi ? h('div', { class: 'note' }, 'Saran: ' + pen.rekomendasi) : null,
        pen && (pen.usulan_tidak_rutin || []).length ? h('div', { class: 'chips', style: 'margin-top:6px' }, pen.usulan_tidak_rutin.map(function (id) {
          var t = sar.transaksi_besar.filter(function (x) { return x.id === id; })[0]; if (!t) return null;
          return X.btn('Tandai tidak rutin? ' + t.tanggal.slice(8) + '/' + t.tanggal.slice(5, 7) + ' ' + rpTeks(t.nominal) + (t.keterangan ? ' · ' + t.keterangan : ''), 'ghost', function () { tandaiTidakRutin(id); }, { style: 'min-height:40px' });
        })) : null,
        h('div', { class: 'row', style: 'justify-content:flex-start;gap:8px;margin-top:6px' },
          sudah ? X.chip('sudah dipakai', 'em') : X.btn('Terima ' + rpTeks(b.saran), '', function () { terimaSaran(b, ym); }, { style: 'min-height:40px' }),
          X.btn('Ubah', 'ghost', function () { X.bukaModal({ type: 'pagu', id: b.kategori_id }); }, { style: 'min-height:40px' }))));
    });
    if (G.galat) isi.push(h('div', { class: 'note neg', role: 'alert', style: 'margin-top:6px' }, G.galat));
    if (baris.length) {
      isi.push(h('div', { style: 'margin-top:8px' }, X.btn(G.memuat ? 'Menjelaskan…' : sama ? 'Penjelasan sudah terbaru' : pj ? 'Jelaskan ulang dengan AI' : 'Jelaskan dengan AI', '', function () { jelaskanPagu(sar); }, { disabled: G.memuat || sama || !terhubung ? true : null, style: 'min-height:44px' })));
      if (!terhubung) isi.push(h('div', { class: 'note', style: 'margin-top:4px' }, PESAN.belum_tersambung));
      if (pj && !sama) isi.push(h('div', { class: 'note', style: 'margin-top:4px' }, 'Saran berubah sejak penjelasan dibuat; penjelasan lama disembunyikan.'));
      if (sama && ((pj.penjelasan || {}).dibuang || []).length) isi.push(h('div', { class: 'note' }, pj.penjelasan.dibuang.length + ' penjelasan disembunyikan karena angkanya tidak cocok dengan rumus.'));
    }
    return X.card('glass-card', isi);
  }

  var api = { pasang: pasang, kartuInsight: kartuInsight, kartuChat: kartuChat, kartuSaranPagu: kartuSaranPagu };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PFMS_AI = api;
})(typeof self !== 'undefined' ? self : this);
