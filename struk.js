/**
 * PFMS — Scan struk (Journey 1B; spek 5.3.1). 7 Des 2026.
 *
 * Alur: foto/pilih gambar → dikompres di perangkat (sisi terpanjang 1600 px, JPEG) → Apps Script `ai_struk` → Gemini
 * → layar review (dikelompokkan per kategori, "Lihat item" untuk rincian) → Simpan. Tidak ada yang tersimpan sebelum Simpan.
 *
 * Aturan (keputusan desain yang disepakati):
 *  - Akun bayar default = akun_default (BCA), bisa diganti; akun kredit boleh.
 *  - Kategori yang diragukan AI kosong ("Pilih kategori"), tidak ditebak.
 *  - Cek total: Simpan aktif hanya bila jumlah semua baris = total struk (selisih Rp0).
 *  - Pajak, biaya layanan, diskon, pembulatan dibagi ke kategori sebanding nilai itemnya [ASUMSI], supaya
 *    jumlah baris = total yang benar-benar dibayar.
 *  - Semua baris satu struk berbagi struk_id; hapus/ubah per struk.
 *
 * Bagian atas = logika murni (diuji di Node). Bagian bawah = tampilan; dipasang oleh app.js lewat pasang(api).
 */
(function (root) {
  'use strict';

  var BATAS_BASE64 = 850000;                // < AI_STRUK_MAKS_BASE64 (ai.gs) dan batas body router
  var LANGKAH_KOMPRES = [[1600, 0.8], [1600, 0.65], [1280, 0.6], [1024, 0.55]];
  var PENYESUAIAN = [['pajak', 'Pajak'], ['biaya_layanan', 'Biaya layanan'], ['diskon', 'Diskon'], ['pembulatan', 'Pembulatan']];

  // ───────── logika murni ─────────

  /** Bilangan bulat dari isian; '' / null / bukan angka → null. Boleh minus bila izinkanMinus. */
  function angka(v, izinkanMinus) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? Math.round(v) : null;
    var s = String(v).trim();
    var minus = izinkanMinus && /^[-−]/.test(s);
    s = s.replace(/\D/g, '');
    if (!s) return null;
    var n = parseInt(s, 10);
    return minus ? -n : n;
  }

  function jumlahkan(arr) { return arr.reduce(function (a, b) { return a + b; }, 0); }

  /**
   * Bagi `tambahan` (boleh minus) ke daftar nilai sebanding nilainya. Hasil bulat, jumlahnya persis `tambahan`
   * (sisa pembulatan ke pecahan terbesar). Bila total nilai ≤ 0, semua ke indeks 0.
   */
  function alokasi(nilai, tambahan) {
    var n = nilai.length, out = nilai.map(function () { return 0; });
    if (!n || !tambahan) return out;
    var dasar = jumlahkan(nilai.map(function (x) { return Math.max(0, x); }));
    if (dasar <= 0) { out[0] = tambahan; return out; }
    var tanda = tambahan < 0 ? -1 : 1, T = Math.abs(tambahan);
    var mentah = nilai.map(function (x) { return T * Math.max(0, x) / dasar; });
    var lantai = mentah.map(Math.floor);
    var sisa = T - jumlahkan(lantai);
    var urut = mentah.map(function (m, i) { return i; }).sort(function (a, b) {
      return (mentah[b] - lantai[b]) - (mentah[a] - lantai[a]) || nilai[b] - nilai[a] || a - b;
    });
    for (var k = 0; k < sisa; k++) lantai[urut[k % n]]++;
    return lantai.map(function (x) { return x * tanda; });
  }

  function penyesuaianBersih(d) {
    return (angka(d.pajak) || 0) + (angka(d.biaya_layanan) || 0) + (angka(d.pembulatan, true) || 0) - Math.abs(angka(d.diskon) || 0);
  }

  /**
   * Hitung ringkasan draft: kelompok per kategori (dengan bagian penyesuaian), selisih, dan alasan belum bisa disimpan.
   * draft: { item:[{nama,jumlah,harga_total,kategori_id}], total, pajak, biaya_layanan, diskon, pembulatan, akun, tanggal }
   */
  function hitung(draft) {
    var item = draft.item || [];
    var harga = item.map(function (it) { return angka(it.harga_total); });
    var hargaKosong = harga.some(function (x) { return x === null; });
    var tanpaKategori = item.some(function (it) { return !it.kategori_id; });
    var jumlahItem = jumlahkan(harga.map(function (x) { return x || 0; }));
    var penyesuaian = penyesuaianBersih(draft);
    var total = angka(draft.total);
    var jumlahBaris = jumlahItem + penyesuaian;
    var selisih = total === null || hargaKosong || !item.length ? null : total - jumlahBaris;

    var kelompok = [], idx = {};
    item.forEach(function (it, i) {
      var k = it.kategori_id || '';
      if (!(k in idx)) { idx[k] = kelompok.length; kelompok.push({ kategori_id: k, item: [], nilai_item: 0 }); }
      var g = kelompok[idx[k]];
      g.item.push(i); g.nilai_item += harga[i] || 0;
    });
    var bagian = alokasi(kelompok.map(function (g) { return g.nilai_item; }), penyesuaian);
    kelompok.forEach(function (g, i) { g.penyesuaian = bagian[i]; g.nominal = g.nilai_item + bagian[i]; });

    var alasan = [];
    if (!item.length) alasan.push('Belum ada item.');
    if (hargaKosong) alasan.push('Ada harga item yang kosong.');
    if (tanpaKategori) alasan.push('Ada item tanpa kategori.');
    if (total === null) alasan.push('Total struk belum diisi.');
    if (selisih !== null && selisih !== 0) alasan.push('Jumlah baris belum sama dengan total struk (selisih ' + (selisih < 0 ? '−' : '') + 'Rp ' + Math.abs(selisih).toLocaleString('id-ID') + ').');
    if (!hargaKosong && item.length && kelompok.some(function (g) { return g.nominal <= 0; })) alasan.push('Ada kategori bernilai Rp0 atau minus. Periksa harga item atau diskon.');
    if (!draft.akun) alasan.push('Pilih akun bayar.');
    if (!draft.tanggal) alasan.push('Isi tanggal.');
    return { jumlah_item: jumlahItem, penyesuaian: penyesuaian, jumlah_baris: jumlahBaris, total: total, selisih: selisih, kelompok: kelompok, alasan: alasan, bisa_simpan: alasan.length === 0 };
  }

  /** Draft review dari hasil server (struk tervalidasi gemini.gs). */
  function draftDariHasil(s, opsi) {
    var catatan = (s.catatan || []).filter(function (c) { return !/^Jumlah baris berbeda|^Ada harga item/.test(c); });
    var tanggal = s.tanggal || '';
    if (!tanggal) { tanggal = opsi.hariIni; catatan.push('Tanggal tidak terbaca; diisi hari ini.'); }
    else if (tanggal > opsi.hariIni) { tanggal = opsi.hariIni; catatan.push('Tanggal di struk setelah hari ini; diganti hari ini.'); }
    var d = {
      mode: 'baru', merchant: s.merchant || '', tanggal: tanggal, jam: tanggal === s.tanggal && s.jam ? String(s.jam).slice(0, 5) : '',
      total: s.total, pajak: s.pajak || 0, biaya_layanan: s.biaya_layanan || 0, diskon: Math.abs(s.diskon || 0), pembulatan: s.pembulatan || 0,
      metode_bayar: s.metode_bayar || '', akun: opsi.akunDefault || '', catatanAI: catatan,
      item: (s.item || []).map(function (it) { return { nama: it.nama || '', jumlah: it.jumlah == null ? null : it.jumlah, harga_total: it.harga_total, kategori_id: it.kategori_id || '' }; })
    };
    if (!d.item.length && d.total) {
      // Bukti bayar tanpa rincian (screenshot QRIS/e-wallet): satu baris senilai total.
      d.item = [{ nama: d.merchant || 'Pembayaran', jumlah: null, harga_total: d.total, kategori_id: '' }];
      d.pajak = 0; d.biaya_layanan = 0; d.diskon = 0; d.pembulatan = 0;
      d.catatanAI.push('Tanpa rincian item: dicatat satu baris. Pilih kategorinya.');
    }
    return d;
  }

  /** Draft untuk mengubah struk yang sudah tersimpan: tiap baris kategori menjadi satu item. */
  function draftDariBaris(baris, opsi) {
    var b0 = baris[0];
    var tgl = opsi.tglWIB(b0.tanggal);
    return {
      mode: 'ubah', struk_id: b0.struk_id, tanggalAsli: b0.tanggal, tanggal: tgl, jam: '',
      merchant: b0.keterangan || '', metode_bayar: '', akun: b0.akun_id, catatanAI: [],
      total: jumlahkan(baris.map(function (b) { return b.nominal; })), pajak: 0, biaya_layanan: 0, diskon: 0, pembulatan: 0,
      item: baris.map(function (b) { return { nama: opsi.katNama(b.kategori_id) || 'Baris', jumlah: null, harga_total: b.nominal, kategori_id: b.kategori_id, catatan: b.catatan || '', target_id: b.target_id || '' }; })
    };
  }

  function namaItem(it) {
    var n = String(it.nama || '').trim() || 'item';
    return it.jumlah && it.jumlah > 1 ? n + ' x' + it.jumlah : n;
  }

  function tanggalIso(draft, hariIni, nowIso, tglWIB) {
    if (draft.mode === 'ubah' && draft.tanggalAsli && tglWIB(draft.tanggalAsli) === draft.tanggal) return draft.tanggalAsli;
    if (draft.jam && /^\d{2}:\d{2}$/.test(draft.jam)) return draft.tanggal + 'T' + draft.jam + ':00+07:00';
    if (draft.tanggal === hariIni) return nowIso;
    return draft.tanggal + 'T12:00:00+07:00';
  }

  /**
   * Isi baris transaksi (belum ber-id) dari draft yang lolos hitung(). Satu baris per kategori.
   * opsi: { hariIni, nowIso, tglWIB, strukId, targetAktif:[id] }
   */
  function isiBaris(draft, opsi) {
    var r = hitung(draft);
    var tgl = tanggalIso(draft, opsi.hariIni, opsi.nowIso, opsi.tglWIB);
    var ket = String(draft.merchant || '').trim().slice(0, 80) || 'Struk';
    return r.kelompok.map(function (g) {
      var catatan;
      if (draft.mode === 'ubah' && g.item.length === 1 && draft.item[g.item[0]].catatan !== undefined && draft.item[g.item[0]].nama === opsi.katNama(g.kategori_id)) {
        // baris lama yang namanya tidak diubah: daftar item aslinya dipertahankan walau nominalnya diubah
        catatan = draft.item[g.item[0]].catatan;
      } else {
        var nama = g.item.map(function (i) { return namaItem(draft.item[i]); }).join(', ');
        catatan = ('Struk: ' + nama);
        if (catatan.length > 200) catatan = catatan.slice(0, 198) + ' …';
      }
      var target = '';
      if (g.kategori_id === 'kat_investasi') {
        var lama = g.item.map(function (i) { return draft.item[i].target_id; }).filter(Boolean)[0];
        target = lama || ((opsi.targetAktif || []).length === 1 ? opsi.targetAktif[0] : '');
      }
      return { jenis: 'pengeluaran', tanggal: tgl, nominal: g.nominal, akun_id: draft.akun, kategori_id: g.kategori_id, keterangan: ket, catatan: catatan, target_id: target, struk_id: opsi.strukId, asal: 'struk' };
    });
  }

  /**
   * Simpan draft ke daftar transaksi (mutasi). Baru: baris baru ber-struk_id sama. Ubah: baris per kategori dicocokkan,
   * yang berubah dinaikkan rev, yang tidak ada lagi ditandai deleted, kategori baru ditambah.
   * opsi: { P, ctx, hariIni, targetAktif }
   * Hasil: { ok, galat:[], struk_id, ids:[], ditambah, diubah, dihapus }
   */
  function terapkan(transaksi, akunList, draft, opsi) {
    var P = opsi.P, ctx = opsi.ctx, now = ctx.now || Date.now();
    var r = hitung(draft);
    if (!r.bisa_simpan) return { ok: false, galat: r.alasan };
    var strukId = draft.mode === 'ubah' ? draft.struk_id : P.buatId('stk', now);
    var isi = isiBaris(draft, { hariIni: opsi.hariIni, nowIso: P.isoWIB(now), tglWIB: P.tglWIB, strukId: strukId, targetAktif: opsi.targetAktif, katNama: opsi.katNama || function () { return ''; } });
    var galat = [];
    isi.forEach(function (x) { var v = P.validasiTransaksi(x, akunList); if (!v.ok) galat = galat.concat(v.galat); });
    if (galat.length) return { ok: false, galat: galat };

    var hasil = { ok: true, galat: [], struk_id: strukId, ids: [], ditambah: 0, diubah: 0, dihapus: 0 };
    var ts = P.isoWIB(now);
    var lama = draft.mode === 'ubah' ? transaksi.filter(function (t) { return t.struk_id === strukId && !t.deleted; }) : [];
    var terpakai = {};
    isi.forEach(function (x, i) {
      var cocok = null;
      for (var k = 0; k < lama.length; k++) if (!terpakai[lama[k].id] && lama[k].kategori_id === x.kategori_id) { cocok = lama[k]; break; }
      if (cocok) {
        terpakai[cocok.id] = true; hasil.ids.push(cocok.id);
        var beda = ['tanggal', 'nominal', 'akun_id', 'keterangan', 'catatan', 'target_id'].some(function (f) { return String(cocok[f] == null ? '' : cocok[f]) !== String(x[f] == null ? '' : x[f]); });
        if (beda) {
          ['tanggal', 'nominal', 'akun_id', 'keterangan', 'catatan', 'target_id'].forEach(function (f) { cocok[f] = x[f]; });
          cocok.updated_at = ts; cocok.rev = (cocok.rev || 1) + 1; cocok.device_id = ctx.device_id || cocok.device_id; hasil.diubah++;
        }
      } else {
        var b = P.barisTransaksi(x, Object.assign({}, ctx, { id: P.buatId('trx', now + i) }));
        transaksi.push(b); hasil.ids.push(b.id); hasil.ditambah++;
      }
    });
    var buktiPindah = [];
    lama.forEach(function (t) {
      if (terpakai[t.id]) return;
      if (t.bukti_email_ids) buktiPindah.push(t.bukti_email_ids);
      t.deleted = true; t.updated_at = ts; t.rev = (t.rev || 1) + 1; t.device_id = ctx.device_id || t.device_id; hasil.dihapus++;
    });
    // Bukti email (hasil Gabung di Antrean) dari baris yang dihapus pindah ke baris pertama struk, supaya struk tetap dikenali sudah berbukti.
    if (buktiPindah.length) {
      var tujuan = transaksi.filter(function (t) { return t.id === hasil.ids[0]; })[0];
      tujuan.bukti_email_ids = [tujuan.bukti_email_ids].concat(buktiPindah).filter(Boolean).join(',');
      if (tujuan.updated_at !== ts) { tujuan.updated_at = ts; tujuan.rev = (tujuan.rev || 1) + 1; tujuan.device_id = ctx.device_id || tujuan.device_id; }
    }
    return hasil;
  }

  /** Kategori yang dikirim ke server untuk Gemini: pengeluaran, bukan sistem, aktif. */
  function kategoriUntukAI(kategori) {
    return (kategori || []).filter(function (k) { return !k.deleted && k.jenis === 'pengeluaran' && !k.sistem && k.aktif !== false; })
      .map(function (k) { return { id: k.id, nama: k.nama, kata_kunci: k.kata_kunci || '' }; });
  }

  var PESAN = {
    belum_tersambung: 'Scan struk dibaca lewat Apps Script. Sambungkan Google Sheets dulu (Pengaturan › Sambungan).',
    belum_tersedia: 'Apps Script belum punya fitur scan struk. Tempel ai.gs dan gemini.gs, lalu deploy versi baru.',
    tidak_sah: 'Token ditolak server. Periksa Sambungan di Pengaturan.',
    jaringan: 'Tidak ada koneksi. Scan struk butuh internet; coba lagi atau isi manual.',
    bukan_json: 'Jawaban server tidak terbaca. Periksa deploy Web App.',
    gambar: 'Gambar tidak bisa dibuka di perangkat ini. Coba foto lain atau screenshot.',
    gambar_terlalu_besar: 'Gambar terlalu besar walau sudah dikompres. Foto lebih dekat ke struk.',
    tidak_terbaca: 'Gambar tidak terbaca sebagai struk. Ulang foto atau isi manual.'
  };
  function pesanGalat(r) {
    if (!r) return PESAN.jaringan;
    if (r.pesan) return r.pesan;
    if (PESAN[r.galat]) return PESAN[r.galat];
    if (/^http_/.test(r.galat || '')) return 'Server menjawab ' + r.galat.slice(5) + '. Periksa URL dan deploy Web App.';
    return 'Gagal membaca struk (' + (r.galat || 'tidak diketahui') + '). Coba lagi atau isi manual.';
  }

  // ───────── kompres gambar (peramban) ─────────

  function muatGambar(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return muatLewatImg(file); });
    }
    return muatLewatImg(file);
  }
  function muatLewatImg(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { res(img); setTimeout(function () { URL.revokeObjectURL(url); }, 0); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('gambar')); };
      img.src = url;
    });
  }
  /** → { b64, url (data: untuk pratinjau), lebar, tinggi } JPEG; kualitas/ukuran diturunkan sampai muat. */
  function kompres(file) {
    return muatGambar(file).then(function (bmp) {
      var w = bmp.width, h = bmp.height;
      if (!w || !h) throw new Error('gambar');
      for (var i = 0; i < LANGKAH_KOMPRES.length; i++) {
        var sisi = LANGKAH_KOMPRES[i][0], q = LANGKAH_KOMPRES[i][1];
        var skala = Math.min(1, sisi / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * skala)), ch = Math.max(1, Math.round(h * skala));
        var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        var c2 = cv.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, cw, ch); c2.drawImage(bmp, 0, 0, cw, ch);
        var url = cv.toDataURL('image/jpeg', q), b64 = url.slice(url.indexOf(',') + 1);
        if (b64.length <= BATAS_BASE64) { if (bmp.close) bmp.close(); return { b64: b64, url: url, lebar: cw, tinggi: ch }; }
      }
      throw new Error('gambar_terlalu_besar');
    });
  }

  // ───────── tampilan (dipasang app.js) ─────────

  var X = null;     // api dari app.js
  var urutan = 0;   // penanda permintaan; jawaban lama diabaikan bila layar sudah ditutup/diulang

  /**
   * api: { A, P, h, btn, card, chip, field, rp, today, simpan, render, toast, aksiBaru, bukaModal, ctx, dev,
   *        akunNama, katNama, terhubung(), panggil(aksi, isi) → Promise<jawaban server>, isiManual() }
   */
  function pasang(api) { X = api; }

  function buka() { X.A.q = null; X.A.struk = { tahap: X.terhubung() ? 'pilih' : 'tanpa_sambungan' }; X.render(); }
  function tutup() { urutan++; X.A.struk = null; X.render(); }

  function bukaUbah(strukId) {
    var d = X.A.d, baris = d.transaksi.filter(function (t) { return t.struk_id === strukId && !t.deleted; });
    if (!baris.length) return;
    X.A.modal = null;
    X.A.struk = { tahap: 'review', draft: draftDariBaris(baris, { tglWIB: X.P.tglWIB, katNama: X.katNama }), lihatItem: true };
    X.render();
  }

  function pilihBerkas(file) {
    if (!file) return;
    var S = X.A.struk; if (!S) return;
    if (file.type && !/^image\//.test(file.type)) { S.tahap = 'galat'; S.pesan = PESAN.gambar; X.render(); return; }
    var no = ++urutan;
    S.tahap = 'baca'; S.pesan = 'Menyiapkan foto…'; X.render();
    kompres(file).then(function (g) {
      if (no !== urutan || !X.A.struk) return;
      X.A.struk.gambar = g; kirim();
    }, function (e) {
      if (no !== urutan || !X.A.struk) return;
      X.A.struk.tahap = 'galat'; X.A.struk.pesan = PESAN[e && e.message] || PESAN.gambar; X.render();
    });
  }

  function kirim() {
    var S = X.A.struk; if (!S || !S.gambar) return;
    var no = ++urutan;
    S.tahap = 'baca'; S.pesan = 'Membaca struk…'; X.render();
    X.panggil('ai_struk', { gambar_base64: S.gambar.b64, mime: 'image/jpeg', kategori: kategoriUntukAI(X.A.d.kategori) })
      .catch(function (e) { return { ok: false, galat: (e && e.galat) || 'jaringan' }; })
      .then(function (r) {
        if (no !== urutan || !X.A.struk) return;
        var S2 = X.A.struk;
        if (!r || r.ok !== true) { S2.tahap = 'galat'; S2.pesan = pesanGalat(r); X.render(); return; }
        if (!r.struk || !r.struk.terbaca) { S2.tahap = 'galat'; S2.pesan = PESAN.tidak_terbaca; X.render(); return; }
        S2.draft = draftDariHasil(r.struk, { hariIni: X.today(), akunDefault: X.A.d.pengaturan.akun_default });
        // rincian item langsung dibuka bila sebagian item belum berkategori (kelompok "Pilih kategori" campur)
        S2.tahap = 'review'; S2.lihatItem = S2.draft.item.some(function (it) { return !it.kategori_id; }) && S2.draft.item.some(function (it) { return !!it.kategori_id; });
        X.render();
      });
  }

  function simpanDraft() {
    var S = X.A.struk, d = X.A.d;
    S.cobaSimpan = true;
    var targetAktif = d.target.filter(function (t) { return !t.deleted && t.status === 'aktif'; }).map(function (t) { return t.id; });
    var r = terapkan(d.transaksi, d.akun, S.draft, { P: X.P, ctx: X.ctx(), hariIni: X.today(), targetAktif: targetAktif, katNama: X.katNama });
    if (!r.ok) { S.galatSimpan = r.galat; X.render(); return; }
    var ubah = S.draft.mode === 'ubah';
    X.A.struk = null; urutan++;
    X.simpan();
    if (ubah) X.toast('Struk diperbarui');
    else X.toast('Struk tersimpan · ' + r.ids.length + ' baris', function () { X.aksiBaru(function () { X.P.tandaiHapus(d.transaksi, r.ids[0], true, X.ctx()); }); });
  }

  // ─── komponen ───
  function inputAngka(kunci, nilai, onUbah, opsi) {
    opsi = opsi || {};
    var n = angka(nilai, opsi.minus);
    return X.h('input', { class: 'field', 'data-k': kunci, inputmode: opsi.minus ? 'text' : 'numeric', placeholder: opsi.placeholder || 'Rp 0',
      value: n === null ? '' : (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('id-ID'),
      oninput: function (e) { var v = angka(String(e.target.value).slice(0, 14), opsi.minus); onUbah(v); X.render(); } });
  }

  function vPicker(S) {
    var h = X.h, d = X.A.d, p = S.pick;
    var daftar = d.kategori.filter(function (k) { return !k.deleted && k.jenis === 'pengeluaran' && !k.sistem && k.aktif !== false; });
    var sekarang = p.grup !== undefined ? p.grup : (S.draft.item[p.item] || {}).kategori_id;
    return h('div', { class: 'sheet' },
      h('div', { class: 'row' }, h('h2', { style: 'font-size:18px' }, 'Pilih kategori'), X.btn('Batal', '', function () { S.pick = null; X.render(); })),
      p.item !== undefined ? h('div', { class: 'note' }, 'Item: ' + (S.draft.item[p.item] || {}).nama) : h('div', { class: 'note' }, 'Berlaku untuk semua item di kelompok ini.'),
      h('div', { class: 'chips' }, daftar.map(function (k) {
        return h('button', { class: 'pick', 'aria-pressed': sekarang === k.id, onclick: function () {
          if (p.item !== undefined) S.draft.item[p.item].kategori_id = k.id;
          else S.draft.item.forEach(function (it) { if ((it.kategori_id || '') === p.grup) it.kategori_id = k.id; });
          S.pick = null; X.render();
        } }, k.nama);
      })));
  }

  function vPilih(S) {
    var h = X.h;
    var masukan = function (dgnKamera) {
      var props = { type: 'file', accept: 'image/*', hidden: true, onchange: function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; pilihBerkas(f); } };
      if (dgnKamera) props.capture = 'environment';
      return h('input', props);
    };
    var kamera = masukan(true), galeri = masukan(false);
    return [
      h('div', { class: 'note' }, 'Foto struk belanja atau screenshot bukti bayar (QRIS/e-wallet). Hasil baca ditampilkan dulu untuk dicek; tidak ada yang tersimpan sebelum Simpan.'),
      kamera, galeri,
      h('div', { class: 'grid2' }, X.btn('Ambil foto', 'pri', function () { kamera.click(); }), X.btn('Pilih gambar', 'ghost', function () { galeri.click(); })),
      h('div', { class: 'note', style: 'font-size:11px' }, 'Foto dikirim ke Gemini untuk dibaca.'),
      X.btn('Isi manual', '', function () { tutup(); X.isiManual(); })
    ];
  }

  function vReview(S) {
    var h = X.h, d = X.A.d, dr = S.draft, r = hitung(dr), els = [];
    if (S.gambar && S.gambar.url) els.push(h('img', { src: S.gambar.url, alt: 'Foto struk', style: 'max-height:140px;max-width:100%;object-fit:contain;border-radius:8px;align-self:flex-start' }));
    dr.catatanAI.forEach(function (c) { els.push(h('div', { class: 'wrn' }, c)); });
    els.push(X.field('Merchant', h('input', { class: 'field', 'data-k': 'stkmer', value: dr.merchant, maxlength: 80, oninput: function (e) { dr.merchant = e.target.value; } })));
    els.push(X.field('Tanggal', h('input', { class: 'field', type: 'date', value: dr.tanggal, max: X.today(), onchange: function (e) { dr.tanggal = e.target.value; dr.jam = ''; X.render(); } })));
    els.push(X.field('Akun bayar', h('div', { class: 'chips' }, d.akun.filter(function (a) { return a.aktif !== false && !a.deleted && a.tipe !== 'piutang'; }).map(function (a) {
      return h('button', { class: 'pick', 'aria-pressed': dr.akun === a.id, onclick: function () { dr.akun = a.id; X.render(); } }, a.nama);
    }))));
    if (dr.metode_bayar) els.push(h('div', { class: 'note' }, 'Tertulis di struk: ' + dr.metode_bayar + '. Pastikan akun bayar sesuai.'));

    // kelompok per kategori
    var kartuKel = r.kelompok.map(function (g) {
      var nama = g.kategori_id ? X.katNama(g.kategori_id) : 'Pilih kategori';
      return h('button', { class: 'item', onclick: function () { S.pick = { grup: g.kategori_id }; X.render(); } },
        h('span', null, h('div', { class: 't' }, g.kategori_id ? nama : X.chip(nama, 'co')), h('div', { class: 's' }, g.item.length + ' item' + (g.penyesuaian ? ' · termasuk ' + (g.penyesuaian < 0 ? '−' : '+') + X.rp(Math.abs(g.penyesuaian)).replace('Rp ', 'Rp') + ' pajak/diskon' : ''))),
        h('span', { class: 'amt' }, X.rp(g.nominal)));
    });
    els.push(X.card('', h('div', { class: 'row' }, h('b', null, 'Per kategori'), h('button', { class: 'pick', onclick: function () { S.lihatItem = !S.lihatItem; X.render(); } }, S.lihatItem ? 'Sembunyikan item' : 'Lihat item (' + dr.item.length + ')')), kartuKel));
    if (r.penyesuaian && r.kelompok.length > 1) els.push(h('div', { class: 'note' }, 'Pajak, biaya layanan, diskon, dan pembulatan dibagi ke kategori sebanding nilai itemnya.'));

    if (S.lihatItem) {
      var baris = dr.item.map(function (it, i) {
        return h('div', { class: 'col', style: 'gap:6px;padding:8px 0;border-bottom:1px solid var(--bd)' },
          h('div', { class: 'row', style: 'gap:8px' },
            h('input', { class: 'field', 'data-k': 'stki' + i + 'n', value: it.nama, maxlength: 80, 'aria-label': 'Nama item', oninput: function (e) { it.nama = e.target.value; } }),
            X.btn('×', '', function () { dr.item.splice(i, 1); X.render(); }, { 'aria-label': 'Hapus item', style: 'min-width:44px' })),
          h('div', { class: 'row', style: 'gap:8px' },
            inputAngka('stki' + i + 'h', it.harga_total, function (v) { it.harga_total = v; }),
            h('button', { class: 'pick', style: it.kategori_id ? '' : 'border-color:var(--co)', onclick: function () { S.pick = { item: i }; X.render(); } }, it.kategori_id ? X.katNama(it.kategori_id) : 'Pilih kategori')));
      });
      els.push(X.card('', h('b', null, 'Item'), baris,
        h('div', { style: 'margin-top:8px' }, X.btn('+ Tambah item', '', function () { dr.item.push({ nama: '', jumlah: null, harga_total: null, kategori_id: '' }); X.render(); }))));
    }
    if (S.lihatItem || r.penyesuaian) {
      els.push(X.card('', h('b', null, 'Pajak, biaya, diskon'), h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' }, PENYESUAIAN.map(function (p) {
        return X.field(p[1] + (p[0] === 'pembulatan' ? ' (±)' : ''), inputAngka('stkp_' + p[0], dr[p[0]], function (v) { dr[p[0]] = p[0] === 'diskon' && v !== null ? Math.abs(v) : (v || 0); }, { minus: p[0] === 'pembulatan' }));
      }))));
    }
    els.push(X.field('Total struk (yang dibayar)', inputAngka('stktot', dr.total, function (v) { dr.total = v; })));

    // cek total
    var cocok = r.selisih === 0;
    els.push(X.card(cocok ? '' : 'warn',
      h('div', { class: 'row' }, h('span', { class: 'mut' }, 'Jumlah baris'), h('span', null, X.rp(r.jumlah_baris))),
      h('div', { class: 'row' }, h('span', { class: 'mut' }, 'Total struk'), h('span', null, r.total === null ? '—' : X.rp(r.total))),
      h('div', { class: 'row' }, h('b', null, 'Selisih'), r.selisih === null ? h('span', { class: 'mut' }, '—') : h('b', { class: cocok ? 'pos' : 'neg' }, cocok ? 'Rp 0 ✓' : (r.selisih < 0 ? '−' : '') + X.rp(Math.abs(r.selisih)))),
      r.selisih > 0 ? h('div', { style: 'margin-top:6px' }, h('button', { class: 'pick', onclick: function () { dr.item.push({ nama: 'Selisih struk', jumlah: null, harga_total: r.selisih, kategori_id: '' }); S.lihatItem = true; X.render(); } }, 'Tambah item selisih ' + X.rp(r.selisih))) : null,
      r.selisih < 0 ? h('div', { class: 'note' }, 'Jumlah baris lebih besar dari total. Periksa harga item, diskon, atau total.') : null));

    // peringatan saldo (sama seperti Quick Input)
    if (r.bisa_simpan) {
      var dasar = { jenis: 'pengeluaran', nominal: r.total, akun_id: dr.akun, kategori_id: 'x' };
      var warn = X.P.peringatanSaldo(dasar, d.akun, d.transaksi.filter(function (t) { return !(dr.mode === 'ubah' && t.struk_id === dr.struk_id); }));
      var isoT = tanggalIso(dr, X.today(), X.P.isoWIB(), X.P.tglWIB);
      if (X.P.bergeserPenyesuaian(d.transaksi, dr.akun, isoT)) warn.push('Tanggal ini sebelum penyesuaian saldo terakhir: saldo sekarang akan bergeser, pertimbangkan Sesuaikan ulang.');
      warn.forEach(function (w) { els.push(h('div', { class: 'wrn' }, w)); });
    }
    if (S.cobaSimpan && !r.bisa_simpan) r.alasan.forEach(function (a) { els.push(h('div', { class: 'err' }, a)); });
    (S.galatSimpan || []).forEach(function (a) { els.push(h('div', { class: 'err' }, a)); });
    var tombol = [X.btn(dr.mode === 'ubah' ? 'Simpan perubahan' : 'Simpan', 'pri', simpanDraft, { disabled: !r.bisa_simpan })];
    if (dr.mode === 'baru' && S.gambar) tombol.unshift(X.btn('Baca ulang', 'ghost', function () { kirim(); }));
    else if (dr.mode === 'ubah') tombol.unshift(X.btn('Hapus struk', 'dng', function () {
      X.bukaModal({ type: 'confirm', title: 'Hapus struk ini?', body: 'Semua ' + d.transaksi.filter(function (t) { return t.struk_id === dr.struk_id && !t.deleted; }).length + ' baris dari struk ini dihapus. Bisa diurungkan setelah ini.', label: 'Hapus', danger: true, ok: function () {
        var id0 = d.transaksi.find(function (t) { return t.struk_id === dr.struk_id && !t.deleted; }).id;
        X.P.tandaiHapus(d.transaksi, id0, true, X.ctx()); X.A.struk = null; X.simpan();
        X.toast('Struk dihapus', function () { X.aksiBaru(function () { X.P.tandaiHapus(d.transaksi, id0, false, X.ctx()); }); });
      } });
    }));
    if (!r.bisa_simpan && !S.cobaSimpan) els.push(h('div', { class: 'note' }, r.alasan[0] || ''));
    els.push(h('div', { class: tombol.length > 1 ? 'grid2' : '', style: 'position:sticky;bottom:-24px;margin-bottom:-24px;padding:8px 0 24px;background:var(--bg)' }, tombol));
    return els;
  }

  function view() {
    var S = X.A.struk; if (!S) return null;
    var h = X.h;
    var isi;
    if (S.pick && S.draft) isi = vPicker(S);
    else {
      var judul = S.draft && S.draft.mode === 'ubah' ? 'Ubah struk' : 'Scan struk';
      var badan;
      if (S.tahap === 'tanpa_sambungan') badan = [h('div', { class: 'wrn' }, PESAN.belum_tersambung), X.btn('Isi manual', '', function () { tutup(); X.isiManual(); })];
      else if (S.tahap === 'pilih') badan = vPilih(S);
      else if (S.tahap === 'baca') badan = [S.gambar && S.gambar.url ? h('img', { src: S.gambar.url, alt: 'Foto struk', style: 'max-height:140px;max-width:100%;object-fit:contain;border-radius:8px;align-self:flex-start' }) : null, h('div', { class: 'note', role: 'status' }, S.pesan || 'Membaca struk…')];
      else if (S.tahap === 'galat') badan = [h('div', { class: 'err' }, S.pesan), h('div', { class: 'grid2' }, X.btn('Ulang foto', 'pri', function () { S.tahap = 'pilih'; S.gambar = null; X.render(); }), S.gambar ? X.btn('Coba lagi', 'ghost', function () { kirim(); }) : X.btn('Isi manual', '', function () { tutup(); X.isiManual(); })), S.gambar ? X.btn('Isi manual', '', function () { tutup(); X.isiManual(); }) : null];
      else badan = vReview(S);
      isi = h('div', { class: 'sheet' }, h('div', { class: 'row' }, h('h2', { style: 'font-size:18px' }, judul), X.btn('Tutup', '', tutup)), badan);
    }
    return h('div', { class: 'scrim', onclick: function (e) { if (e.target.classList.contains('scrim') && S.tahap !== 'baca' && !S.draft) tutup(); } }, isi);
  }

  // ───────── kunci Gemini di Pengaturan › Sambungan ─────────

  function muatStatusGemini() {
    var G = X.A.gem = X.A.gem || {};
    G.memuat = true; G.galat = ''; X.render();
    X.panggil('ai_uji', { panggil: false }).catch(function (e) { return { ok: false, galat: (e && e.galat) || 'jaringan' }; }).then(function (r) {
      var G2 = X.A.gem; if (!G2) return;
      G2.memuat = false;
      if (!r || !r.ok) { G2.galat = r && r.galat === 'belum_tersedia' ? 'Apps Script belum punya ai.gs. Tempel ai.gs dan gemini.gs, lalu deploy versi baru.' : pesanGalat(r); }
      else G2.status = r;
      X.render();
    });
  }

  function kartuGemini() {
    if (!X || !X.terhubung()) return null;
    var h = X.h, G = X.A.gem = X.A.gem || {};
    if (!G.status && !G.memuat && !G.galat) setTimeout(muatStatusGemini, 0);
    var isi = [h('b', null, 'Kunci Gemini (scan struk & AI)')];
    if (G.memuat) isi.push(h('div', { class: 'note' }, 'Memeriksa…'));
    else if (G.galat) isi.push(h('div', { class: 'err' }, G.galat), h('div', { style: 'margin-top:6px' }, X.btn('Coba lagi', 'ghost', muatStatusGemini)));
    else if (G.status && G.status.tersimpan && !G.ganti) {
      isi.push(h('div', { class: 'row' }, h('span', { class: 'note' }, 'Tersimpan di Apps Script'), X.chip('Tersimpan · ••••' + G.status.akhir, 'em')),
        h('div', { class: 'grid2', style: 'margin-top:8px' },
          X.btn('Ganti', 'ghost', function () { G.ganti = true; G.input = ''; G.pesan = ''; X.render(); }),
          X.btn('Hapus', 'dng', function () { X.bukaModal({ type: 'confirm', title: 'Hapus kunci Gemini?', body: 'Scan struk dan fitur AI berhenti sampai kunci diisi lagi. Data tidak berubah.', label: 'Hapus', danger: true, ok: function () {
            G.memuat = true; X.render();
            X.panggil('kunci_gemini_hapus', {}).catch(function () { return { ok: false, galat: 'jaringan' }; }).then(function (r) { G.memuat = false; if (r && r.ok) { G.status = { tersimpan: false, akhir: '' }; G.pesan = ''; X.toast('Kunci Gemini dihapus'); } else G.galat = pesanGalat(r); X.render(); });
          } }); })));
    } else if (G.status) {
      isi.push(h('div', { class: 'note' }, 'Buat kunci di aistudio.google.com › API keys, lalu tempel di sini. Kunci dikirim sekali ke Apps Script (Script Properties) dan tidak disimpan di perangkat ini.'),
        h('input', { class: 'field', 'data-k': 'gemkey', type: 'password', placeholder: 'Kunci API Gemini', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: G.input || '', oninput: function (e) { G.input = e.target.value; } }),
        h('div', { class: 'note', style: 'font-size:11px' }, 'Langganan Gemini Plus tidak termasuk kuota API. Kunci tanpa penagihan = tier gratis: Google boleh memakai foto dan teks yang dikirim untuk meningkatkan produknya. Tier berbayar: tautkan penagihan di AI Studio.'),
        h('div', { class: G.status.tersimpan ? 'grid2' : '', style: 'margin-top:8px' },
          G.status.tersimpan ? X.btn('Batal', '', function () { G.ganti = false; G.input = ''; X.render(); }) : null,
          X.btn(G.sibuk ? 'Menyimpan…' : 'Simpan kunci', 'pri', function () {
            var k = String(G.input || '').trim(); if (!k) return;
            G.sibuk = true; G.pesan = ''; X.render();
            X.panggil('kunci_gemini_simpan', { kunci: k }).catch(function (e) { return { ok: false, galat: (e && e.galat) || 'jaringan' }; }).then(function (r) {
              G.sibuk = false;
              if (r && r.ok) { G.input = ''; G.ganti = false; G.status = { tersimpan: true, akhir: r.akhir }; G.pesan = r.uji && !r.uji.ok ? 'Kunci tersimpan, tetapi uji belum berhasil: ' + r.uji.pesan : ''; X.toast(r.uji && r.uji.ok ? 'Kunci tersimpan · ' + r.uji.pesan : 'Kunci tersimpan'); }
              else G.pesan = pesanGalat(r);
              X.render();
            });
          }, { disabled: !!G.sibuk })));
    }
    if (G.pesan) isi.push(h('div', { class: 'wrn' }, G.pesan));
    return X.card('', isi);
  }

  /** Satu baris hasil Uji sambungan untuk Gemini (jawaban uji_sambungan). */
  function barisUji(hasil) {
    if (!X || !hasil || !hasil.ok) return null;
    var h = X.h, g = hasil.gemini;
    if (!g || g === 'belum_dibangun') return h('div', { class: 'note' }, 'Gemini: ai.gs belum terpasang di Apps Script.');
    if (g === 'kunci_kosong') return h('div', { class: 'note' }, 'Gemini: kunci belum diisi (lihat Kunci Gemini di bawah).');
    if (g === 'ok') return h('div', { class: 'note' }, 'Gemini tersambung' + (hasil.gemini_model ? ' (' + hasil.gemini_model + ')' : '') + '.');
    return h('div', { class: 'wrn' }, 'Gemini: ' + (hasil.gemini_pesan || g));
  }

  var api = {
    // logika
    angka: angka, alokasi: alokasi, hitung: hitung, draftDariHasil: draftDariHasil, draftDariBaris: draftDariBaris,
    isiBaris: isiBaris, terapkan: terapkan, kategoriUntukAI: kategoriUntukAI, pesanGalat: pesanGalat, tanggalIso: tanggalIso,
    BATAS_BASE64: BATAS_BASE64,
    // tampilan
    pasang: pasang, buka: buka, bukaUbah: bukaUbah, tutup: tutup, view: view, kartuGemini: kartuGemini, barisUji: barisUji, kompres: kompres
  };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PFMS_STRUK = api;
})(typeof self !== 'undefined' ? self : this);
