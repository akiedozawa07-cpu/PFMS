/**
 * PFMS — inti sinkron dua arah aplikasi <-> Google Sheets (spek bagian 6).
 * Fungsi murni tanpa DOM/jaringan. Dipakai di PWA (sisi klien) dan di Apps Script
 * (sisi server; tempel sebagai file pfms-sync.gs, semua fungsi jadi global).
 *
 * Keputusan yang dijalankan (disetujui Akiedo, 3 Des 2026):
 *  - Sheet = arsip. Semua tulis lewat aplikasi atau Apps Script. Edit manual di sheet tidak disinkron.
 *  - Kolom berbeda digabung; kolom sama → edit terakhir menang (waktu edit, bukan waktu tiba).
 *  - Hapus menang atas edit; baris hanya ditandai, bisa dipulihkan.
 *  - Transfer + biaya admin, dan semua baris satu struk = satu kelompok (ikut versi terakhir utuh).
 *  - Versi yang kalah disimpan di sheet Konflik dan bisa dipulihkan.
 */

var SYNC = (function () {
  var META = ['id', 'created_at', 'updated_at', 'deleted', 'rev', 'device_id', 'srv_seq'];
  var SHEET_SINKRON = ['Akun', 'Kategori', 'Transaksi', 'Antrean', 'Anggaran', 'Saran_Pagu',
    'Target', 'Tagihan_Kredit', 'Aturan_Penerima', 'Aturan_Email', 'Pengaturan', 'Konflik'];
  // Kolom "siapa cepat dia dapat": perubahan ditolak bila nilai di server sudah bukan nilai yang dilihat klien.
  var KOLOM_CAS = { Antrean: ['status'] };
  var TOLERANSI_JAM_DEPAN_MS = 5 * 60 * 1000;
  var MAKS_AKSI_PER_KIRIM = 50;
  var BATAS_TARIK = 500;

  function norm(v) {
    if (v === null || v === undefined) return '';
    if (v === true) return 'TRUE';
    if (v === false) return 'FALSE';
    return String(v);
  }
  function isMeta(k) { return META.indexOf(k) >= 0; }
  function terhapus(row) { return !!row && norm(row.deleted).toUpperCase() === 'TRUE'; }
  function salin(o) { var r = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }
  function kolomData(a, b) {
    var s = {}, out = [];
    [a || {}, b || {}].forEach(function (o) { for (var k in o) if (!isMeta(k) && !s[k]) { s[k] = 1; out.push(k); } });
    return out;
  }
  function dataSama(a, b) {
    var ks = kolomData(a, b);
    for (var i = 0; i < ks.length; i++) if (norm(a && a[ks[i]]) !== norm(b && b[ks[i]])) return false;
    return terhapus(a) === terhapus(b);
  }
  function ms(iso) { var t = Date.parse(iso); return isNaN(t) ? 0 : t; }
  function isoWib(t) {
    var d = new Date(t + 7 * 3600 * 1000);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + 'T' +
      p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + '+07:00';
  }

  /** Kunci kelompok: baris yang harus selalu ikut versi yang sama. */
  function grupKunci(sheet, row) {
    if (!row || sheet !== 'Transaksi') return null;
    if (norm(row.struk_id)) return 'struk:' + norm(row.struk_id);
    if (norm(row.induk_id)) return 'trf:' + norm(row.induk_id);
    if (norm(row.jenis) === 'transfer') return 'trf:' + norm(row.id);
    return null;
  }

  // ======================= SISI SERVER =======================
  // db = { tabel: { <sheet>: { <id>: row } }, seq: number, aksiDiterima: { <aksi_id>: true } }

  function barisServer(db, sheet, id) { return (db.tabel[sheet] || {})[id] || null; }

  function tulis(db, ctx, sheet, nilai, deviceId, waktuIso) {
    if (!db.tabel[sheet]) db.tabel[sheet] = {};
    var lama = db.tabel[sheet][nilai.id] || null;
    var baru = salin(nilai);
    baru.deleted = terhapus(nilai) ? 'TRUE' : 'FALSE';
    baru.created_at = (lama && lama.created_at) || nilai.created_at || waktuIso;
    baru.updated_at = lama && ms(lama.updated_at) > ms(waktuIso) ? lama.updated_at : waktuIso;
    baru.rev = (lama ? Number(lama.rev) || 0 : 0) + 1;
    baru.device_id = deviceId;
    db.seq += 1;
    baru.srv_seq = db.seq;
    db.tabel[sheet][nilai.id] = baru;
    ctx.ditulis.push({ sheet: sheet, id: nilai.id });
    return baru;
  }

  function buatKonflik(db, ctx, aksi, n, isi) {
    var row = {
      id: 'kfl_' + aksi.aksi_id + '_' + n,
      jenis: isi.jenis, sheet: isi.sheet, baris_id: isi.baris_id || '', grup: isi.grup || '',
      kolom: (isi.kolom || []).join(','), versi_kalah: JSON.stringify(isi.versi_kalah),
      pihak_kalah: isi.pihak_kalah, aksi_id: aksi.aksi_id, status: 'baru', pesan: isi.pesan,
      deleted: 'FALSE'
    };
    return tulis(db, ctx, 'Konflik', row, 'server', ctx.sekarang);
  }

  function tolakAksi(db, aksi, alasan) {
    return { aksi_id: aksi.aksi_id, status: 'galat', pesan: alasan, baris: [], konflik: [] };
  }

  function validasi(aksi) {
    if (!aksi || !aksi.aksi_id || !aksi.device_id || !aksi.waktu || !Array.isArray(aksi.mutasi) || !aksi.mutasi.length)
      return 'aksi tidak lengkap';
    if (aksi.device_id === 'server') return 'device_id "server" khusus Apps Script';
    for (var i = 0; i < aksi.mutasi.length; i++) {
      var m = aksi.mutasi[i];
      if (SHEET_SINKRON.indexOf(m.sheet) < 0) return 'sheet tidak disinkron: ' + m.sheet;
      if (!m.id || !m.nilai || m.nilai.id !== m.id) return 'mutasi tanpa id yang cocok';
    }
    return null;
  }

  /** Gabung per kolom untuk satu baris di luar kelompok. */
  function gabungBaris(db, ctx, aksi, tAksi, m, konflik) {
    var srv = barisServer(db, m.sheet, m.id);
    var basis = m.basis || null;
    if (!srv) return tulis(db, ctx, m.sheet, m.nilai, aksi.device_id, aksi.waktuEfektif);

    var hasil = salin(srv), berubah = false, kalahSrv = {}, kalahKlien = {};
    var tSrv = ms(srv.updated_at);
    var klienUbahData = false, srvUbahData = false;
    kolomData(m.nilai, basis).forEach(function (f) {
      var c = norm(m.nilai[f]), b = norm(basis && basis[f]), s = norm(srv[f]);
      if (s !== b) srvUbahData = true;
      if (c === b) return;
      klienUbahData = true;
      if (s === c) return;
      if (s === b || tAksi > tSrv) {
        if (s !== b) kalahSrv[f] = srv[f];
        hasil[f] = m.nilai[f]; berubah = true;
      } else {
        kalahKlien[f] = m.nilai[f];
      }
    });

    var cd = terhapus(m.nilai), bd = terhapus(basis), sd = terhapus(srv);
    if (cd !== bd && cd !== sd) { hasil.deleted = cd ? 'TRUE' : 'FALSE'; berubah = true; }

    var pihakLain = srv.device_id;
    if (Object.keys(kalahSrv).length) konflik.push({ jenis: 'kolom', sheet: m.sheet, baris_id: m.id,
      kolom: Object.keys(kalahSrv), versi_kalah: kalahSrv, pihak_kalah: pihakLain,
      pesan: 'Perubahan dari perangkat lain ditimpa oleh edit yang lebih baru' });
    if (Object.keys(kalahKlien).length) konflik.push({ jenis: 'kolom', sheet: m.sheet, baris_id: m.id,
      kolom: Object.keys(kalahKlien), versi_kalah: kalahKlien, pihak_kalah: aksi.device_id,
      pesan: 'Perubahan ini kalah dari edit yang lebih baru di perangkat lain' });
    // Hapus menang: catat agar bisa dipulihkan.
    if (cd && !bd && !sd && srvUbahData) konflik.push({ jenis: 'hapus', sheet: m.sheet, baris_id: m.id,
      versi_kalah: { deleted: 'FALSE' }, pihak_kalah: pihakLain,
      pesan: 'Dihapus, padahal baru diedit di perangkat lain' });
    if (sd && !cd && !bd && klienUbahData) konflik.push({ jenis: 'hapus', sheet: m.sheet, baris_id: m.id,
      versi_kalah: { deleted: 'FALSE' }, pihak_kalah: aksi.device_id,
      pesan: 'Diedit, padahal sudah dihapus di perangkat lain' });

    return berubah ? tulis(db, ctx, m.sheet, hasil, aksi.device_id, aksi.waktuEfektif) : srv;
  }

  /** Proses satu aksi (satu tindakan pengguna) secara berurutan. */
  function prosesAksi(db, ctx, aksi) {
    var galat = validasi(aksi);
    if (galat) return tolakAksi(db, aksi, galat);
    if (db.aksiDiterima[aksi.aksi_id]) {
      return { aksi_id: aksi.aksi_id, status: 'duplikat', konflik: [],
        baris: aksi.mutasi.map(function (m) { return { sheet: m.sheet, row: barisServer(db, m.sheet, m.id) }; })
          .filter(function (x) { return x.row; }) };
    }

    var tSekarang = ms(ctx.sekarang);
    var tAksi = ms(aksi.waktu);
    aksi.waktuEfektif = aksi.waktu;
    if (!tAksi || tAksi > tSekarang + TOLERANSI_JAM_DEPAN_MS) { tAksi = tSekarang; aksi.waktuEfektif = ctx.sekarang; }

    var konflik = [], tersentuh = [];
    var catatSelesai = function (status) {
      db.aksiDiterima[aksi.aksi_id] = true;
      var kRows = konflik.map(function (k, i) { return buatKonflik(db, ctx, aksi, i + 1, k); });
      var unik = {};
      var baris = [];
      tersentuh.forEach(function (t) {
        var key = t.sheet + '|' + t.id; if (unik[key]) return; unik[key] = 1;
        var r = barisServer(db, t.sheet, t.id); if (r) baris.push({ sheet: t.sheet, row: r });
      });
      return { aksi_id: aksi.aksi_id, status: status, baris: baris,
        konflik: kRows.map(function (r) { return { sheet: 'Konflik', row: r }; }) };
    };

    // 1) Kolom CAS (Antrean.status): sudah diproses di perangkat lain → seluruh aksi ditolak.
    for (var i = 0; i < aksi.mutasi.length; i++) {
      var m = aksi.mutasi[i];
      var cas = KOLOM_CAS[m.sheet] || [];
      for (var j = 0; j < cas.length; j++) {
        var f = cas[j];
        if (!m.basis || norm(m.nilai[f]) === norm(m.basis[f])) continue;
        var srv = barisServer(db, m.sheet, m.id);
        if (!srv || norm(srv[f]) !== norm(m.basis[f])) {
          aksi.mutasi.forEach(function (mm) { tersentuh.push({ sheet: mm.sheet, id: mm.id }); });
          konflik.push({ jenis: 'sudah_diproses', sheet: m.sheet, baris_id: m.id, kolom: [f],
            versi_kalah: aksi.mutasi.map(function (mm) { return { sheet: mm.sheet, nilai: mm.nilai }; }),
            pihak_kalah: aksi.device_id,
            pesan: 'Kartu sudah diproses di perangkat lain (' + norm(srv && srv[f]) + ')' });
          return catatSelesai('ditolak');
        }
      }
    }

    // 2) Kelompok (struk, transfer + admin): dibandingkan utuh.
    var grup = {};
    aksi.mutasi.forEach(function (mm) {
      [grupKunci(mm.sheet, mm.basis), grupKunci(mm.sheet, mm.nilai)].forEach(function (g) { if (g) grup[g] = 1; });
    });
    var daftarGrup = Object.keys(grup);
    var idMutasi = {};
    aksi.mutasi.forEach(function (mm) { idMutasi[mm.sheet + '|' + mm.id] = mm; });

    if (daftarGrup.length) {
      var trx = db.tabel.Transaksi || {};
      var anggotaSrv = {}; // id -> row server dalam kelompok mana pun yang disentuh
      Object.keys(trx).forEach(function (id) {
        var g = grupKunci('Transaksi', trx[id]); if (g && grup[g]) anggotaSrv[id] = trx[id];
      });
      var basisKlien = {};
      aksi.mutasi.forEach(function (mm) { if (mm.sheet === 'Transaksi') basisKlien[mm.id] = mm.basis || null; });

      var bentrok = false, tSrvMaks = 0;
      var semuaId = {};
      Object.keys(anggotaSrv).forEach(function (id) { semuaId[id] = 1; });
      Object.keys(basisKlien).forEach(function (id) { semuaId[id] = 1; });
      Object.keys(semuaId).forEach(function (id) {
        var s = barisServer(db, 'Transaksi', id);
        if (s) tSrvMaks = Math.max(tSrvMaks, ms(s.updated_at));
        var kenal = Object.prototype.hasOwnProperty.call(basisKlien, id);
        var b = kenal ? basisKlien[id] : null;
        if (!s && !b) return;
        if (s && !kenal) { if (!terhapus(s)) bentrok = true; return; }
        if (s && !b) { bentrok = true; return; }
        if (!s && b) { bentrok = true; return; }
        if (!dataSama(s, b)) bentrok = true;
      });

      if (bentrok) {
        var versiSrv = Object.keys(anggotaSrv).map(function (id) { return anggotaSrv[id]; })
          .filter(function (r) { return !terhapus(r); });
        if (tAksi > tSrvMaks) {
          konflik.push({ jenis: 'grup', sheet: 'Transaksi', grup: daftarGrup.join(','),
            versi_kalah: versiSrv, pihak_kalah: versiSrv.length ? versiSrv[0].device_id : '',
            pesan: 'Versi kelompok dari perangkat lain ditimpa oleh edit yang lebih baru' });
          aksi.mutasi.forEach(function (mm) {
            var s = barisServer(db, mm.sheet, mm.id);
            if (!s || !dataSama(s, mm.nilai)) tulis(db, ctx, mm.sheet, mm.nilai, aksi.device_id, aksi.waktuEfektif);
            tersentuh.push({ sheet: mm.sheet, id: mm.id });
          });
          Object.keys(anggotaSrv).forEach(function (id) {
            if (idMutasi['Transaksi|' + id] || terhapus(anggotaSrv[id])) return;
            var hapus = salin(anggotaSrv[id]); hapus.deleted = 'TRUE';
            tulis(db, ctx, 'Transaksi', hapus, aksi.device_id, aksi.waktuEfektif);
            tersentuh.push({ sheet: 'Transaksi', id: id });
          });
          return catatSelesai('diterima');
        }
        konflik.push({ jenis: 'grup', sheet: 'Transaksi', grup: daftarGrup.join(','),
          versi_kalah: aksi.mutasi.filter(function (mm) { return mm.sheet === 'Transaksi'; })
            .map(function (mm) { return mm.nilai; }),
          pihak_kalah: aksi.device_id,
          pesan: 'Edit kelompok ini kalah dari edit yang lebih baru di perangkat lain' });
        aksi.mutasi.forEach(function (mm) { tersentuh.push({ sheet: mm.sheet, id: mm.id }); });
        Object.keys(anggotaSrv).forEach(function (id) { tersentuh.push({ sheet: 'Transaksi', id: id }); });
        return catatSelesai('ditolak');
      }
    }

    // 3) Tanpa bentrok kelompok: gabung per kolom.
    aksi.mutasi.forEach(function (mm) {
      gabungBaris(db, ctx, aksi, tAksi, mm, konflik);
      tersentuh.push({ sheet: mm.sheet, id: mm.id });
    });
    var adaKalahKlien = konflik.some(function (k) { return k.pihak_kalah === aksi.device_id; });
    return catatSelesai(adaKalahKlien ? 'diterima_sebagian' : 'diterima');
  }

  /**
   * Terima kiriman dari satu perangkat.
   * @param db  keadaan server (lihat di atas); diubah langsung
   * @param daftarAksi  maks. MAKS_AKSI_PER_KIRIM aksi, urut seperti dibuat
   * @param sekarangIso waktu server (ISO WIB)
   * @return { hasil: [...per aksi], ditulis: [{sheet,id}], seq }
   */
  function prosesKiriman(db, daftarAksi, sekarangIso) {
    var ctx = { sekarang: sekarangIso, ditulis: [] };
    if (!Array.isArray(daftarAksi)) daftarAksi = [];
    var hasil = daftarAksi.slice(0, MAKS_AKSI_PER_KIRIM).map(function (a) { return prosesAksi(db, ctx, a); });
    return { hasil: hasil, ditulis: ctx.ditulis, seq: db.seq };
  }

  /** Tulisan dari Apps Script sendiri (pembaca email, setup). Server selalu menang atas dirinya sendiri. */
  function tulisDariServer(db, perubahan, sekarangIso) {
    var ctx = { sekarang: sekarangIso, ditulis: [] };
    perubahan.forEach(function (p) {
      var lama = barisServer(db, p.sheet, p.nilai.id);
      var gabung = lama ? salin(lama) : {};
      for (var k in p.nilai) if (!isMeta(k) || k === 'deleted' || k === 'id') gabung[k] = p.nilai[k];
      if (!lama || !dataSama(lama, gabung)) tulis(db, ctx, p.sheet, gabung, 'server', sekarangIso);
    });
    return { ditulis: ctx.ditulis, seq: db.seq };
  }

  /** Ambil perubahan sejak kursor (srv_seq terakhir yang sudah diterima perangkat). */
  function ambilPerubahan(db, kursor, batas) {
    kursor = Number(kursor) || 0;
    batas = Math.min(Number(batas) || BATAS_TARIK, BATAS_TARIK);
    var semua = [];
    SHEET_SINKRON.forEach(function (sheet) {
      var t = db.tabel[sheet] || {};
      Object.keys(t).forEach(function (id) {
        var s = Number(t[id].srv_seq) || 0;
        if (s > kursor) semua.push({ sheet: sheet, row: t[id], seq: s });
      });
    });
    semua.sort(function (a, b) { return a.seq - b.seq; });
    var ambil = semua.slice(0, batas);
    return {
      baris: ambil.map(function (x) { return { sheet: x.sheet, row: x.row }; }),
      kursor: ambil.length ? ambil[ambil.length - 1].seq : kursor,
      ada_lagi: semua.length > batas
    };
  }

  // ======================= SISI KLIEN (PWA) =======================
  // store = { device_id, kursor, tabel: { <sheet>: { <id>: { server: row|null, lokal: row|null } } }, outbox: [aksi] }

  function buatStore(deviceId) { return { device_id: deviceId, kursor: 0, tabel: {}, outbox: [] }; }

  function rec(store, sheet, id, buat) {
    if (!store.tabel[sheet]) store.tabel[sheet] = {};
    if (!store.tabel[sheet][id] && buat) store.tabel[sheet][id] = { server: null, lokal: null };
    return store.tabel[sheet][id] || null;
  }

  function lokal(store, sheet, id) { var r = rec(store, sheet, id, false); return r ? r.lokal : null; }

  function semuaLokal(store, sheet) {
    var t = store.tabel[sheet] || {};
    return Object.keys(t).map(function (id) { return t[id].lokal; }).filter(function (r) { return r; });
  }

  /**
   * Catat satu tindakan pengguna. Tampilan langsung berubah (lokal), kiriman masuk antrean.
   * perubahan: [{ sheet, nilai }] — nilai = baris utuh atau sebagian (minimal id); digabung dengan baris lokal.
   * Untuk Transaksi berkelompok, semua anggota kelompok yang diketahui ikut dikirim sebagai potret utuh.
   */
  function catatAksi(store, perubahan, waktuIso, aksiId) {
    var mutasi = [], sudah = {};
    function tambah(sheet, nilaiBaru) {
      var key = sheet + '|' + nilaiBaru.id;
      var r = rec(store, sheet, nilaiBaru.id, true);
      var basis = r.lokal ? salin(r.lokal) : null;
      var nilai = basis ? salin(basis) : {};
      for (var k in nilaiBaru) if (!isMeta(k) || k === 'id' || k === 'deleted') nilai[k] = nilaiBaru[k];
      if (!norm(nilai.deleted)) nilai.deleted = 'FALSE';
      if (!nilai.created_at) nilai.created_at = waktuIso;
      if (sudah[key] !== undefined) { mutasi[sudah[key]].nilai = nilai; }
      else { sudah[key] = mutasi.length; mutasi.push({ sheet: sheet, id: nilaiBaru.id, basis: basis, nilai: nilai }); }
      r.lokal = salin(nilai);
    }
    perubahan.forEach(function (p) { tambah(p.sheet, p.nilai); });

    // Lengkapi potret kelompok.
    var grup = {};
    mutasi.forEach(function (m) {
      [grupKunci(m.sheet, m.basis), grupKunci(m.sheet, m.nilai)].forEach(function (g) { if (g) grup[g] = 1; });
    });
    if (Object.keys(grup).length) {
      var t = store.tabel.Transaksi || {};
      Object.keys(t).forEach(function (id) {
        var row = t[id].lokal;
        if (!row || sudah['Transaksi|' + id] !== undefined) return;
        var g = grupKunci('Transaksi', row);
        if (g && grup[g]) { sudah['Transaksi|' + id] = mutasi.length;
          mutasi.push({ sheet: 'Transaksi', id: id, basis: salin(row), nilai: salin(row) }); }
      });
    }

    var aksi = { aksi_id: aksiId, device_id: store.device_id, waktu: waktuIso, mutasi: mutasi };
    store.outbox.push(aksi);
    return aksi;
  }

  function ambilKiriman(store, maks) { return store.outbox.slice(0, Math.min(maks || MAKS_AKSI_PER_KIRIM, MAKS_AKSI_PER_KIRIM)); }

  /** Baris lokal = versi server + perubahan yang masih menunggu (diputar ulang berurutan). */
  function hitungUlangLokal(store, sheet, id) {
    var r = rec(store, sheet, id, true);
    var hasil = r.server ? salin(r.server) : null;
    store.outbox.forEach(function (a) {
      a.mutasi.forEach(function (m) {
        if (m.sheet !== sheet || m.id !== id) return;
        if (!hasil) { hasil = salin(m.nilai); return; }
        for (var k in m.nilai) {
          if (isMeta(k) && k !== 'deleted') continue;
          if (norm(m.nilai[k]) !== norm(m.basis && m.basis[k])) hasil[k] = m.nilai[k];
        }
      });
    });
    r.lokal = hasil;
  }

  function terimaBaris(store, daftar) {
    var tersentuh = {};
    daftar.forEach(function (x) {
      if (!x || !x.row) return;
      var r = rec(store, x.sheet, x.row.id, true);
      if (r.server && Number(r.server.srv_seq) > Number(x.row.srv_seq)) return; // jangan mundur
      r.server = salin(x.row);
      tersentuh[x.sheet + '|' + x.row.id] = [x.sheet, x.row.id];
    });
    Object.keys(tersentuh).forEach(function (k) { hitungUlangLokal(store, tersentuh[k][0], tersentuh[k][1]); });
  }

  /** Terapkan jawaban kiriman: aksi yang sudah diproses dikeluarkan dari antrean. */
  function terapkanHasilKirim(store, jawaban) {
    var selesai = {}, baris = [];
    (jawaban.hasil || []).forEach(function (h) {
      if (h.status === 'galat') return; // tetap di antrean, tampil sebagai galat
      selesai[h.aksi_id] = 1;
      baris = baris.concat(h.baris || [], h.konflik || []);
    });
    var dikeluarkan = store.outbox.filter(function (a) { return selesai[a.aksi_id]; });
    store.outbox = store.outbox.filter(function (a) { return !selesai[a.aksi_id]; });
    // Lokal dihitung ulang dari versi server + antrean tersisa (yang ditolak/kalah ikut kembali ke versi server).
    terimaBaris(store, baris);
    dikeluarkan.forEach(function (a) { a.mutasi.forEach(function (m) { hitungUlangLokal(store, m.sheet, m.id); }); });
  }

  /** Terapkan hasil tarik. Mengembalikan baris yang datang dari perangkat lain (untuk peringatan). */
  function terapkanTarik(store, jawaban) {
    var dariLain = (jawaban.baris || []).filter(function (x) { return x.row && x.row.device_id !== store.device_id; });
    terimaBaris(store, jawaban.baris || []);
    store.kursor = Math.max(store.kursor, Number(jawaban.kursor) || 0);
    return dariLain;
  }

  function konflikBaru(store) {
    return semuaLokal(store, 'Konflik').filter(function (k) { return norm(k.status) === 'baru' && !terhapus(k); });
  }

  /** Pulihkan versi yang kalah. Menghasilkan aksi baru (masuk antrean). */
  function pulihkanKonflik(store, konflikId, waktuIso, aksiId) {
    var k = lokal(store, 'Konflik', konflikId);
    if (!k) throw new Error('konflik tidak ditemukan');
    if (k.jenis === 'sudah_diproses') throw new Error('kartu yang sudah diproses tidak bisa dipulihkan');
    var versi = JSON.parse(k.versi_kalah);
    var perubahan = [];
    if (k.jenis === 'kolom' || k.jenis === 'hapus') {
      var nilai = { id: k.baris_id };
      for (var f in versi) nilai[f] = versi[f];
      perubahan.push({ sheet: k.sheet, nilai: nilai });
    } else if (k.jenis === 'grup') {
      var idVersi = {};
      versi.forEach(function (row) {
        idVersi[row.id] = 1;
        var n = {}; for (var c in row) if (!isMeta(c) || c === 'id') n[c] = row[c];
        n.deleted = 'FALSE';
        perubahan.push({ sheet: 'Transaksi', nilai: n });
      });
      var gs = {}; norm(k.grup).split(',').forEach(function (g) { if (g) gs[g] = 1; });
      semuaLokal(store, 'Transaksi').forEach(function (row) {
        var g = grupKunci('Transaksi', row);
        if (g && gs[g] && !idVersi[row.id] && !terhapus(row)) perubahan.push({ sheet: 'Transaksi', nilai: { id: row.id, deleted: 'TRUE' } });
      });
    }
    perubahan.push({ sheet: 'Konflik', nilai: { id: k.id, status: 'dipulihkan' } });
    return catatAksi(store, perubahan, waktuIso, aksiId);
  }

  function tutupKonflik(store, konflikId, waktuIso, aksiId) {
    return catatAksi(store, [{ sheet: 'Konflik', nilai: { id: konflikId, status: 'ditutup' } }], waktuIso, aksiId);
  }

  /**
   * Peringatan "Sesuaikan ulang": transaksi dari perangkat lain yang bertanggal sebelum
   * penyesuaian saldo terakhir di akunnya. Mengembalikan daftar akun_id.
   */
  function akunPerluSesuaikanUlang(store, barisDariLain) {
    var akhir = {};
    semuaLokal(store, 'Transaksi').forEach(function (r) {
      if (terhapus(r) || norm(r.jenis) !== 'penyesuaian') return;
      var t = ms(r.tanggal); if (!akhir[r.akun_id] || t > akhir[r.akun_id]) akhir[r.akun_id] = t;
    });
    var out = {};
    barisDariLain.forEach(function (x) {
      if (x.sheet !== 'Transaksi' || norm(x.row.jenis) === 'penyesuaian') return;
      var t = ms(x.row.tanggal);
      [x.row.akun_id, x.row.akun_tujuan_id].forEach(function (a) { if (a && akhir[a] && t < akhir[a]) out[a] = 1; });
    });
    return Object.keys(out);
  }

  function statusSinkron(store, galatTerakhir) {
    if (galatTerakhir) return { teks: 'Gagal sinkron', menunggu: store.outbox.length, galat: galatTerakhir };
    if (store.outbox.length) return { teks: store.outbox.length + ' menunggu', menunggu: store.outbox.length };
    return { teks: 'Tersinkron', menunggu: 0 };
  }

  /** Jeda coba ulang (ms) setelah gagal ke-n (1, 2, 3, ...). "sibuk" = kunci server dipakai. */
  function jedaCobaUlang(n, galat) {
    if (galat === 'sibuk') return 5000;
    var j = [30000, 120000, 300000, 900000];
    return j[Math.min(Math.max(n, 1), j.length) - 1];
  }

  return {
    META: META, SHEET_SINKRON: SHEET_SINKRON, KOLOM_CAS: KOLOM_CAS,
    MAKS_AKSI_PER_KIRIM: MAKS_AKSI_PER_KIRIM, BATAS_TARIK: BATAS_TARIK, TOLERANSI_JAM_DEPAN_MS: TOLERANSI_JAM_DEPAN_MS,
    norm: norm, terhapus: terhapus, dataSama: dataSama, grupKunci: grupKunci, isoWib: isoWib,
    prosesKiriman: prosesKiriman, tulisDariServer: tulisDariServer, ambilPerubahan: ambilPerubahan,
    buatStore: buatStore, catatAksi: catatAksi, ambilKiriman: ambilKiriman, lokal: lokal, semuaLokal: semuaLokal,
    terapkanHasilKirim: terapkanHasilKirim, terapkanTarik: terapkanTarik, konflikBaru: konflikBaru,
    pulihkanKonflik: pulihkanKonflik, tutupKonflik: tutupKonflik, akunPerluSesuaikanUlang: akunPerluSesuaikanUlang,
    statusSinkron: statusSinkron, jedaCobaUlang: jedaCobaUlang
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SYNC;
