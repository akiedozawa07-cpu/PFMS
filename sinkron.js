/**
 * PFMS — klien sinkron PWA <-> Google Sheets (spek 6, 7).
 * Memakai SYNC dari pfms-sync.js (kode yang sama dengan server). Tanpa DOM: semua akses luar lewat `deps`
 * supaya bisa diuji di Node terhadap server tiruan.
 *
 * Cara kerja:
 *  - Aplikasi tetap menyimpan data utuh di A.d. Setelah tiap simpan(), selisih A.d terhadap salinan terakhir
 *    di store (baris "lokal") dicatat sebagai satu aksi di antrean kiriman (outbox).
 *  - Kirim: antrean dikirim berurutan; server menggabung; jawaban dipakai menghitung ulang baris lokal.
 *  - Tarik: baris dengan srv_seq > kursor dari perangkat lain masuk ke store, lalu ke A.d.
 *  - Token dan URL hanya di IndexedDB (kunci 'sambungan'), tidak pernah di A.d, ekspor, atau log.
 */
(function (root) {
  'use strict';

  var URL_SAH = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.\-]+\/|macros\/)s\/[A-Za-z0-9_\-]+\/exec$/;
  var TOKEN_SAH = /^pfms_[0-9a-f]{64}$/;

  // sheet -> nama larik di A.d (Pengaturan = objek; Konflik dan sheet server-only hanya ada di store)
  var SHEET_APP = {
    Akun: 'akun', Kategori: 'kategori', Anggaran: 'anggaran', Target: 'target',
    Tagihan_Kredit: 'tagihan_kredit', Transaksi: 'transaksi', Antrean: 'antrean'
  };
  var URUTAN_KIRIM = ['Akun', 'Kategori', 'Anggaran', 'Target', 'Tagihan_Kredit', 'Transaksi', 'Antrean', 'Pengaturan'];

  // Kolom data per sheet (spek 6; sama dengan CekHeader.gs).
  var KOLOM = {
    Akun: 'nama,tipe,jenis,punya_email,saldo_awal,tanggal_saldo_awal,saldo_diisi,hari_cetak,autodebet_dari,terakhir_dicek,urutan,aktif,catatan',
    Kategori: 'nama,jenis,kelompok,sistem,kata_kunci,urutan,aktif,ikon',
    Transaksi: 'tanggal,jenis,nominal,akun_id,akun_tujuan_id,kategori_id,tag,keterangan,catatan,target_id,tidak_rutin,induk_id,struk_id,saluran,asal,antrean_id,ref_no,ref_kunci,refund_dari_id,saldo_sebenarnya,bukti_email_ids',
    Antrean: 'tanggal_transaksi,jenis,nominal,biaya_admin,akun_id,akun_tujuan_id,kategori_id,keterangan,nama_penerima,tag,ref_no,gmail_message_id,pengirim,template,diterima_at,status,kurang,catatan,tanda_duplikat,duplikat_dengan_id,transaksi_id,metode_baca,cuplikan',
    Anggaran: 'kategori_id,berlaku_mulai,pagu,sumber_pagu,saran_id',
    Target: 'nama,nominal_target,tenggat,kategori_id,terkumpul_awal,status',
    Tagihan_Kredit: 'akun_id,tanggal_cetak,tanggal_jatuh_tempo,nominal_tagihan,sumber,gmail_message_id,status',
    Pengaturan: 'kunci,nilai'
  };
  Object.keys(KOLOM).forEach(function (k) { KOLOM[k] = KOLOM[k].split(','); });

  var ANGKA = {
    Akun: ['saldo_awal', 'hari_cetak', 'urutan'], Kategori: ['urutan'], Transaksi: ['nominal', 'saldo_sebenarnya'],
    Antrean: ['nominal', 'biaya_admin'], Anggaran: ['pagu'], Target: ['nominal_target', 'terkumpul_awal'],
    Tagihan_Kredit: ['nominal_tagihan']
  };
  var BOOL = { Akun: ['punya_email', 'saldo_diisi', 'aktif'], Kategori: ['sistem', 'aktif'], Transaksi: ['tidak_rutin'] };
  var DAFTAR = { Antrean: ['kurang'] };
  var KUNCI_PENGATURAN = ['akun_default', 'ambang_waspada', 'rasio_pengaman_cc', 'interval_pengingat_saldo_hari', 'kelipatan_saran', 'min_hari_saran'];
  var MAKS_MUTASI_PER_AKSI = 100;
  var MAKS_AKSI_PER_KIRIM = 20;

  function dalam(daftar, x) { return daftar && daftar.indexOf(x) >= 0; }

  /** Larik pengaturan -> baris sheet. */
  function barisPengaturan(p) {
    return KUNCI_PENGATURAN.filter(function (k) { return p && p[k] !== undefined; }).map(function (k) {
      return { id: 'set_' + k, kunci: k, nilai: String(p[k]), deleted: 'FALSE' };
    });
  }

  /** Baris aplikasi -> baris sheet (semua nilai teks). Kolom yang tidak ada di baris dilewati. */
  function encode(sheet, row, norm) {
    var o = { id: row.id, deleted: row.deleted ? 'TRUE' : 'FALSE' };
    KOLOM[sheet].forEach(function (c) {
      var v = row[c];
      if (v === undefined) return;
      o[c] = Array.isArray(v) ? v.join(',') : norm(v);
    });
    return o;
  }

  /** Baris sheet (teks) -> baris aplikasi (angka, boolean, larik). */
  function decode(sheet, s, SYNC) {
    var o = {
      id: s.id, created_at: s.created_at || '', updated_at: s.updated_at || '',
      deleted: SYNC.terhapus(s), rev: Number(s.rev) || 1, device_id: s.device_id || ''
    };
    KOLOM[sheet].forEach(function (c) {
      var v = s[c];
      if (v === undefined) return;
      if (dalam(ANGKA[sheet], c)) { var t = SYNC.norm(v); o[c] = t === '' ? '' : (isNaN(Number(t)) ? t : Number(t)); }
      else if (dalam(BOOL[sheet], c)) o[c] = SYNC.norm(v).toUpperCase() === 'TRUE';
      else if (dalam(DAFTAR[sheet], c)) { var u = SYNC.norm(v); o[c] = u === '' ? [] : u.split(','); }
      else o[c] = SYNC.norm(v);
    });
    return o;
  }

  function buat(deps) {
    var P = deps.P, SYNC = deps.SYNC;
    var norm = SYNC.norm;
    var sekarang = deps.sekarang || function () { return Date.now(); };
    var jadwalAktif = deps.jadwal !== false;

    var sambungan = null;      // { url, token }
    var store = null;          // SYNC.buatStore
    var tertunda = null;       // sambungan yang menunggu pilihan arah
    var sedangJalan = false, tandaUlang = false, gagalBerturut = 0, galatKode = '', timer = null, terakhirOk = '';
    var peringatanAkun = [];

    function data() { return deps.ambilData(); }
    function waktu() { return SYNC.isoWib(sekarang()); }
    function tampil() { if (deps.tampil) deps.tampil(); }
    function simpanLokal() { if (deps.simpan) return deps.simpan(); }
    function aktif() { return !!(sambungan && store); }

    // ---------- baris aplikasi <-> sheet ----------
    function barisSheet(sheet) {
      var d = data();
      if (sheet === 'Pengaturan') return barisPengaturan(d.pengaturan);
      return (d[SHEET_APP[sheet]] || []).map(function (r) { return encode(sheet, r, norm); });
    }

    /** Catat selisih A.d terhadap baris lokal di store sebagai aksi. Mengembalikan jumlah aksi baru. */
    function catatPerubahan() {
      if (!store) return 0;
      var perubahan = [];
      URUTAN_KIRIM.forEach(function (sheet) {
        var tabel = store.tabel[sheet] || {};
        barisSheet(sheet).forEach(function (e) {
          var rec = tabel[e.id], lok = rec && rec.lokal;
          if (!lok) { perubahan.push({ sheet: sheet, nilai: e }); return; }
          var beda = { id: e.id }, ada = false;
          Object.keys(e).forEach(function (c) {
            if (c === 'id') return;
            if (norm(e[c]) !== norm(lok[c])) { beda[c] = e[c]; ada = true; }
          });
          if (ada) perubahan.push({ sheet: sheet, nilai: beda });
        });
      });
      var n = 0;
      for (var i = 0; i < perubahan.length; i += MAKS_MUTASI_PER_AKSI) {
        SYNC.catatAksi(store, perubahan.slice(i, i + MAKS_MUTASI_PER_AKSI), waktu(), P.buatId('aks', sekarang()));
        n++;
      }
      return n;
    }

    /** Terapkan baris lokal (server + antrean menunggu) ke A.d. Mengembalikan jumlah baris yang berubah. */
    function terapkanKeAplikasi(lewatiSeedServer) {
      var d = data(), berubah = 0;
      Object.keys(SHEET_APP).forEach(function (sheet) {
        var arr = d[SHEET_APP[sheet]]; if (!arr) return;
        var idx = {}; arr.forEach(function (r) { idx[r.id] = r; });
        var tabel = store.tabel[sheet] || {};
        Object.keys(tabel).forEach(function (id) {
          var lok = tabel[id].lokal; if (!lok) return;
          var ada = idx[id];
          // Baris data awal buatan setupSinkron (device_id 'server', belum pernah disentuh aplikasi): pada sambungan pertama nilai di perangkat dipakai.
          if (lewatiSeedServer && ada && norm(lok.device_id) === 'server') return;
          if (ada) {
            var e = encode(sheet, ada, norm), sama = SYNC.dataSama(e, lok);
            if (sama) return;
          }
          var baru = decode(sheet, lok, SYNC);
          if (sheet === 'Antrean' && !(ada && ada.jatuh_tempo) && baru.template === 'terjadwal_autodebet' && baru.tanggal_transaksi) baru.jatuh_tempo = String(baru.tanggal_transaksi).slice(0, 10);
          if (ada) Object.assign(ada, baru); else { arr.push(baru); idx[id] = baru; }
          berubah++;
        });
      });
      // Baris yang oleh Sheets tidak diakui lagi (mis. aksi ditolak: kartu sudah disetujui di perangkat lain) dibuang dari A.d.
      Object.keys(SHEET_APP).forEach(function (sheet) {
        var arr = d[SHEET_APP[sheet]]; if (!arr) return;
        var tabel = store.tabel[sheet] || {};
        for (var i = arr.length - 1; i >= 0; i--) { var rec = tabel[arr[i].id]; if (rec && rec.lokal === null) { arr.splice(i, 1); berubah++; } }
      });
      var pt = store.tabel.Pengaturan || {};
      Object.keys(pt).forEach(function (id) {
        var lok = pt[id].lokal; if (!lok || SYNC.terhapus(lok)) return;
        var k = norm(lok.kunci);
        if (KUNCI_PENGATURAN.indexOf(k) < 0) return;
        var nilai = k === 'akun_default' ? norm(lok.nilai) : Number(norm(lok.nilai));
        if (typeof nilai === 'number' && isNaN(nilai)) return;
        if (d.pengaturan[k] !== nilai) { d.pengaturan[k] = nilai; berubah++; }
      });
      return berubah;
    }

    // ---------- jaringan ----------
    async function panggil(aksi, isi) {
      var r;
      try { r = await deps.kirim(sambungan.url, sambungan.token, aksi, isi); }
      catch (e) { var err = new Error((e && e.galat) || 'jaringan'); err.kode = (e && e.galat) || 'jaringan'; throw err; }
      if (!r || r.ok !== true) { var e2 = new Error((r && r.galat) || 'galat_server'); e2.kode = (r && r.galat) || 'galat_server'; throw e2; }
      return r;
    }

    async function kirimAntrean() {
      var tanpaKemajuan = 0;
      for (;;) {
        var batch = store.outbox.filter(function (a) { return !a.galat; }).slice(0, MAKS_AKSI_PER_KIRIM);
        if (!batch.length) return;
        var r = await panggil('sync_kirim', { aksi: batch });
        catatPerubahan(); // edit yang terjadi selama menunggu jawaban ikut masuk antrean sebelum baris lokal dihitung ulang
        (r.hasil || []).forEach(function (h) {
          if (h.status !== 'galat') return;
          var a = store.outbox.filter(function (x) { return x.aksi_id === h.aksi_id; })[0];
          if (a) a.galat = h.pesan || 'ditolak server';
        });
        var sebelum = store.outbox.length;
        SYNC.terapkanHasilKirim(store, r);
        terapkanKeAplikasi();
        simpanLokal(); tampil();
        if (store.outbox.length >= sebelum) { if (++tanpaKemajuan >= 2) return; } else tanpaKemajuan = 0;
      }
    }

    async function tarikSemua() {
      var dariLain = [];
      for (var i = 0; i < 200; i++) {
        var r = await panggil('sync_tarik', { kursor: store.kursor, batas: SYNC.BATAS_TARIK });
        catatPerubahan();
        dariLain = dariLain.concat(SYNC.terapkanTarik(store, r));
        terapkanKeAplikasi();
        simpanLokal();
        if (!r.ada_lagi) break;
      }
      return dariLain;
    }

    /** Satu putaran: kirim lalu tarik. Aman dipanggil berulang; panggilan saat sedang jalan hanya menandai ulang. */
    async function sinkronSekarang() {
      if (!aktif()) return { ok: false, galat: 'belum_tersambung' };
      if (sedangJalan) { tandaUlang = true; return { ok: true, tertunda: true }; }
      sedangJalan = true; tampil();
      var hasil = { ok: true };
      try {
        do {
          tandaUlang = false;
          catatPerubahan();
          await kirimAntrean();
          var dariLain = await tarikSemua();
          // [pfms-v6] Data bawaan baru (akun Piutang, kategori Saweran) ditambahkan di perangkat SETELAH tarik, supaya tidak
          // menimpa/menggandakan baris yang sudah dibuat perangkat lain (ID tetap, jadi tetap satu baris). Lalu putaran ulang untuk mengirimnya.
          if (deps.migrasi && deps.migrasi(data()) > 0) { tandaUlang = true; simpanLokal(); }
          var akun = SYNC.akunPerluSesuaikanUlang(store, dariLain);
          if (akun.length) { peringatanAkun = akun; if (deps.peringatkan) deps.peringatkan(akun); }
        } while (tandaUlang);
        galatKode = ''; gagalBerturut = 0; terakhirOk = waktu();
      } catch (e) {
        galatKode = e.kode || 'jaringan'; gagalBerturut++;
        hasil = { ok: false, galat: galatKode };
        if (galatKode !== 'tidak_sah') jadwalkan(SYNC.jedaCobaUlang(gagalBerturut, galatKode));
      } finally { sedangJalan = false; simpanLokal(); tampil(); }
      return hasil;
    }

    function jadwalkan(ms) {
      if (!jadwalAktif || !aktif()) return;
      clearTimeout(timer);
      timer = setTimeout(function () { timer = null; sinkronSekarang(); }, ms);
    }

    /** Dipanggil aplikasi tepat setelah data berubah (di simpan()). */
    function setelahUbah() {
      if (!aktif()) return;
      var n = catatPerubahan();
      if (n || store.outbox.length) { jadwalkan(galatKode === 'tidak_sah' ? 60000 : 1200); }
      tampil();
    }

    // ---------- menghubungkan ----------
    function ringkasIsi(ambilBaris) {
      var n = 0;
      ['Transaksi', 'Antrean', 'Target', 'Tagihan_Kredit'].forEach(function (s) { n += ambilBaris(s).length; });
      var akun = ambilBaris('Akun').filter(function (a) { return norm(a.saldo_diisi).toUpperCase() === 'TRUE' || norm(a.terakhir_dicek) !== ''; }).length;
      var ang = ambilBaris('Anggaran').filter(function (a) { return norm(a.sumber_pagu) !== 'asumsi'; }).length;
      return { transaksi: ambilBaris('Transaksi').length, antrean: ambilBaris('Antrean').length, target: ambilBaris('Target').length, akunTerisi: akun, jumlah: n + akun + ang };
    }
    function barisServer(st, sheet) {
      var t = st.tabel[sheet] || {};
      return Object.keys(t).map(function (id) { return t[id].server; }).filter(function (r) { return r && !SYNC.terhapus(r); });
    }
    function semuaServer(st) {
      var n = 0; Object.keys(SHEET_APP).concat(['Pengaturan']).forEach(function (s) { n += Object.keys(st.tabel[s] || {}).length; });
      return n;
    }

    function validasiSambungan(url, token) {
      if (!URL_SAH.test(String(url || '').trim())) return 'url_salah';
      if (!TOKEN_SAH.test(String(token || '').trim())) return 'token_salah';
      return '';
    }

    /**
     * Langkah 1: uji, tarik semua, bandingkan. Hasil: {ok} | {ok:false,galat} | {ok:true, perluPilih, ringkas}.
     * Belum ada yang diubah di A.d sampai ada keputusan.
     */
    async function hubungkan(url, token) {
      var s = validasiSambungan(url, token);
      if (s) return { ok: false, galat: s };
      var calon = { url: url.trim(), token: token.trim() };
      var sebelumS = sambungan, sebelumSt = store;
      var st = SYNC.buatStore(data().device_id);
      sambungan = calon; store = st;
      try {
        var u = await panggil('uji_sambungan', {});
        if (u.sheets === false || u.sheet_lengkap === false) {
          var e = new Error('sheet_kurang'); e.kode = 'sheet_kurang'; e.hilang = u.sheet_hilang || []; throw e;
        }
        // Tarik semua tanpa menyentuh A.d.
        for (var i = 0; i < 200; i++) {
          var r = await panggil('sync_tarik', { kursor: st.kursor, batas: SYNC.BATAS_TARIK });
          SYNC.terapkanTarik(st, r);
          if (!r.ada_lagi) break;
        }
      } catch (e3) {
        sambungan = sebelumS; store = sebelumSt;
        return { ok: false, galat: e3.kode || 'jaringan', hilang: e3.hilang };
      }
      sambungan = sebelumS; store = sebelumSt;
      var punyaServer = semuaServer(st) > 0;
      var lokalIsi = ringkasIsi(barisSheet).jumlah;
      var serverIsi = ringkasIsi(function (sh) { return barisServer(st, sh); });
      var info = { server: serverIsi, lokal: ringkasIsi(barisSheet) };
      var arah;
      if (!punyaServer) arah = 'perangkat';        // Sheets kosong: data awal/data perangkat naik
      else if (!lokalIsi) arah = 'sheets';          // perangkat masih kosong: pakai Sheets
      else if (!serverIsi.jumlah) arah = 'perangkat'; // Sheets hanya berisi data awal
      else {
        tertunda = { calon: calon, st: st };
        return { ok: true, perluPilih: true, ringkas: info };
      }
      return selesaikan(calon, st, arah);
    }

    async function lanjutkanPilihan(arah) {
      if (!tertunda) return { ok: false, galat: 'tidak_ada_yang_tertunda' };
      var t = tertunda; tertunda = null;
      return selesaikan(t.calon, t.st, arah);
    }
    function batalkanHubung() { tertunda = null; }

    async function selesaikan(calon, st, arah) {
      sambungan = calon; store = st; galatKode = ''; gagalBerturut = 0;
      if (arah === 'sheets') {
        var dv = data().device_id;
        var baru = P.dataAwal(sekarang()); baru.device_id = dv;
        deps.gantiData(baru);
      }
      if (arah === 'sheets') {
        terapkanKeAplikasi(true); // isi Sheets dipakai (kecuali baris data awal yang belum pernah disentuh)
        catatPerubahan();         // sisanya (mis. Anggaran, Pengaturan, nilai data awal) naik ke Sheets
      } else {
        catatPerubahan();         // data perangkat menang atas baris yang sama
        terapkanKeAplikasi();     // baris yang hanya ada di Sheets ikut masuk ke perangkat
      }
      await simpanLokal();
      var r = await sinkronSekarang();
      if (!r.ok && r.galat === 'tidak_sah') { await putuskan(false); return { ok: false, galat: 'tidak_sah' }; }
      tampil();
      return { ok: true, arah: arah, kirimOk: r.ok, galatKirim: r.ok ? '' : r.galat };
    }

    /** Putuskan: lupakan URL, token, dan store. Data aplikasi dibiarkan atau dikosongkan sesuai `hapusData`. */
    async function putuskan(hapusData) {
      clearTimeout(timer); timer = null;
      sambungan = null; store = null; tertunda = null; galatKode = ''; gagalBerturut = 0; peringatanAkun = [];
      if (hapusData) { var dv = data().device_id; var b = P.dataAwal(sekarang()); b.device_id = dv; deps.gantiData(b); }
      await simpanLokal(); tampil();
    }

    /** Pulihkan dari penyimpanan saat aplikasi dibuka. */
    function pulihkan(simpanan) {
      if (!simpanan || !simpanan.sambungan || !simpanan.store) return false;
      if (!URL_SAH.test(simpanan.sambungan.url || '') || !TOKEN_SAH.test(simpanan.sambungan.token || '')) return false;
      sambungan = simpanan.sambungan; store = simpanan.store;
      if (!store.outbox) store.outbox = [];
      return true;
    }

    // ---------- konflik & antrean ditolak ----------
    function konflik() { return store ? SYNC.konflikBaru(store) : []; }
    function lokalBaris(sheet, id) { return store ? SYNC.lokal(store, sheet, id) : null; }
    function selesaiKonflik(f) { f(); terapkanKeAplikasi(); simpanLokal(); tampil(); jadwalkan(300); }
    function pulihkanKonflik(id) { selesaiKonflik(function () { SYNC.pulihkanKonflik(store, id, waktu(), P.buatId('aks', sekarang())); }); }
    function tutupKonflik(id) { selesaiKonflik(function () { SYNC.tutupKonflik(store, id, waktu(), P.buatId('aks', sekarang())); }); }
    function aksiDitolak() { return store ? store.outbox.filter(function (a) { return a.galat; }).map(function (a) { return { aksi_id: a.aksi_id, pesan: a.galat }; }) : []; }
    function buangDitolak() {
      if (!store) return 0;
      var buang = store.outbox.filter(function (a) { return a.galat; });
      store.outbox = store.outbox.filter(function (a) { return !a.galat; });
      buang.forEach(function (a) { a.mutasi.forEach(function (m) {
        var rec = store.tabel[m.sheet] && store.tabel[m.sheet][m.id];
        if (!rec) return;
        // hitung ulang lokal dari server + antrean tersisa
        var hasil = rec.server ? Object.assign({}, rec.server) : null;
        store.outbox.forEach(function (b) { b.mutasi.forEach(function (mm) {
          if (mm.sheet !== m.sheet || mm.id !== m.id) return;
          if (!hasil) { hasil = Object.assign({}, mm.nilai); return; }
          Object.keys(mm.nilai).forEach(function (k) { if (SYNC.META.indexOf(k) >= 0 && k !== 'deleted') return; if (norm(mm.nilai[k]) !== norm(mm.basis && mm.basis[k])) hasil[k] = mm.nilai[k]; });
        }); });
        rec.lokal = hasil;
      }); });
      terapkanKeAplikasi(); simpanLokal(); tampil();
      return buang.length;
    }

    async function uji() {
      if (!aktif()) return { ok: false, galat: 'belum_tersambung' };
      try { var r = await panggil('uji_sambungan', {}); return r; }
      catch (e) { return { ok: false, galat: e.kode || 'jaringan' }; }
    }

    function status() {
      var st = store ? SYNC.statusSinkron(store, galatKode) : { teks: 'Belum tersambung', menunggu: 0 };
      return {
        tersambung: aktif(), teks: st.teks, menunggu: st.menunggu, galatKode: galatKode, galat: !!galatKode,
        sedangJalan: sedangJalan, terakhirOk: terakhirOk, ditolak: aksiDitolak().length, konflik: konflik().length,
        peringatanAkun: peringatanAkun.slice(), url: sambungan ? sambungan.url : ''
      };
    }

    return {
      aktif: aktif, status: status, hubungkan: hubungkan, lanjutkanPilihan: lanjutkanPilihan, batalkanHubung: batalkanHubung,
      putuskan: putuskan, pulihkan: pulihkan, sinkronSekarang: sinkronSekarang, setelahUbah: setelahUbah, jadwalkan: jadwalkan,
      konflik: konflik, lokalBaris: lokalBaris, pulihkanKonflik: pulihkanKonflik, tutupKonflik: tutupKonflik,
      aksiDitolak: aksiDitolak, buangDitolak: buangDitolak, uji: uji,
      untukDisimpan: function () { return aktif() ? { sambungan: sambungan, store: store } : null; },
      bersihkanPeringatan: function () { peringatanAkun = []; },
      _dalam: { catatPerubahan: catatPerubahan, terapkanKeAplikasi: terapkanKeAplikasi, store: function () { return store; } }
    };
  }

  /** Kirim HTTP sebenarnya (peramban). Token di body, text/plain supaya tanpa preflight CORS. */
  async function kirimHttp(url, token, aksi, isi) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tmo = ctl ? setTimeout(function () { ctl.abort(); }, 90000) : null;
    var res;
    try {
      res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token: token, aksi: aksi, data: isi }),
        redirect: 'follow', credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined
      });
    } catch (e) { throw { galat: 'jaringan' }; } finally { if (tmo) clearTimeout(tmo); }
    if (!res.ok) throw { galat: 'http_' + res.status };
    try { return await res.json(); } catch (e) { throw { galat: 'bukan_json' }; }
  }

  var api = { buat: buat, kirimHttp: kirimHttp, URL_SAH: URL_SAH, TOKEN_SAH: TOKEN_SAH, KOLOM: KOLOM, encode: encode, decode: decode, SHEET_APP: SHEET_APP };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PFMS_SINKRON = api;
})(typeof self !== 'undefined' ? self : this);
