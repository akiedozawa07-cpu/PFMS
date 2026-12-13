/**
 * PFMS — logika inti (Tahap 3 butir 1-3). Fungsi murni tanpa DOM/jaringan.
 * Mengikuti pfms-spek-teknis-1-3.md. Uang = bilangan bulat Rupiah; waktu WIB (+07:00).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PFMS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Tanggal (WIB) ----------
  const WIB = 7 * 3600 * 1000;
  const tglWIB = (x) => new Date(new Date(x).getTime() + WIB).toISOString().slice(0, 10);
  const bulanWIB = (x) => tglWIB(x).slice(0, 7);
  const hariDalamBulan = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  const tambahBulan = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + (m - 1) + n; return Math.floor(t / 12) + '-' + String((t % 12) + 1).padStart(2, '0'); };
  const selisihHari = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const tambahHari = (tgl, n) => new Date(Date.parse(tgl) + n * 86400000).toISOString().slice(0, 10);
  /** ISO dengan zona WIB, mis. 2026-12-03T09:04:00+07:00 */
  function isoWIB(date) {
    const d = new Date((date ? new Date(date) : new Date()).getTime() + WIB);
    return d.toISOString().slice(0, 19) + '+07:00';
  }
  /** Gabung tanggal 'YYYY-MM-DD' + jam sekarang WIB -> ISO WIB */
  function isoDariTanggal(tgl, jamDari) {
    const jam = (jamDari ? isoWIB(jamDari) : isoWIB()).slice(11, 19);
    return tgl + 'T' + jam + '+07:00';
  }
  const hidup = (rows) => rows.filter((r) => !r.deleted);

  function buatId(awalan, now, rnd) {
    const t = (now || Date.now()).toString(36);
    const r = (rnd !== undefined ? rnd : Math.floor(Math.random() * 65536)).toString(16).padStart(4, '0').slice(-4);
    return awalan + '_' + t + '_' + r;
  }

  // ---------- Data awal ----------
  const AKUN_AWAL = [
    ['akun_bca', 'BCA', 'likuid', 'bank', true], ['akun_mandiri', 'Mandiri', 'likuid', 'bank', true],
    ['akun_gopay', 'GoPay', 'likuid', 'ewallet', false], ['akun_shopeepay', 'ShopeePay', 'likuid', 'ewallet', false],
    ['akun_dana', 'DANA', 'likuid', 'ewallet', false], ['akun_cash', 'Cash', 'likuid', 'tunai', false],
    ['akun_ccbca', 'CC BCA', 'kredit', 'cc', true], ['akun_spaylater', 'Shopee PayLater', 'kredit', 'paylater', false],
    ['akun_gopaylater', 'GoPay Later', 'kredit', 'paylater', false],
    // Piutang (uang yang dipinjamkan): bukan likuid, bukan kredit. Tidak ikut Total saldo / tagihan kredit; hanya jadi asal/tujuan Transfer.
    ['akun_piutang', 'Piutang', 'piutang', 'piutang', false],
  ];
  const KATEGORI_AWAL = [
    ['kat_konsumsi', 'Konsumsi', 'pengeluaran', 'ber_pagu', false, 'makan,makanan,nasi,warteg,lauk,sembako,belanja,groceries,indomaret,alfamart,sarapan,bakso,soto'],
    ['kat_rokok', 'Rokok', 'pengeluaran', 'ber_pagu', false, 'rokok,vape'],
    ['kat_ngopi', 'Ngopi Jajan', 'pengeluaran', 'ber_pagu', false, 'kopi,ngopi,jajan,snack,camilan,boba'],
    ['kat_transportasi', 'Transportasi', 'pengeluaran', 'ber_pagu', false, 'bensin,parkir,tol,ojek,gojek,grab,kereta,bus,pertalite,pertamax,ongkos'],
    ['kat_tagihan', 'Tagihan', 'pengeluaran', 'ber_pagu', false, 'listrik,pln,pulsa,kuota,internet,wifi,pdam,bpjs,indihome,langganan,tagihan'],
    ['kat_lainlain', 'Lain Lain', 'pengeluaran', 'ber_pagu', false, ''],
    ['kat_investasi', 'Investasi', 'pengeluaran', 'investasi', false, 'investasi,reksadana,saham,emas,obligasi'],
    ['kat_aset', 'Aset', 'pengeluaran', 'aset', false, 'laptop,motor,elektronik,furnitur'],
    ['kat_biayaadmin', 'Biaya Admin', 'pengeluaran', 'sistem', true, ''],
    ['sum_gaji', 'Gaji', 'pemasukan', 'sumber', false, 'gaji'],
    ['sum_klien', 'Klien/Proyek', 'pemasukan', 'sumber', false, 'klien,proyek,fee,honor,termin'],
    ['sum_bunga', 'Bunga', 'pemasukan', 'sumber', false, 'bunga'],
    ['sum_lainnya', 'Lainnya', 'pemasukan', 'sumber', false, ''],
    // Saweran = transfer ke teman/pengurus. Tanpa pagu awal (sengaja tidak ada di PAGU_ASUMSI).
    ['kat_saweran', 'Saweran', 'pengeluaran', 'ber_pagu', false, 'saweran,sumbangan'],
  ];
  const PAGU_ASUMSI = { kat_konsumsi: 2000000, kat_rokok: 600000, kat_ngopi: 500000, kat_transportasi: 750000, kat_tagihan: 500000, kat_lainlain: 500000, kat_investasi: 500000 };

  function dataAwal(now) {
    const ts = isoWIB(now);
    const base = (id) => ({ id, created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: '' });
    const bulan = bulanWIB(now || new Date());
    return {
      versi: 1,
      akun: AKUN_AWAL.map((a, i) => Object.assign(base(a[0]), { nama: a[1], tipe: a[2], jenis: a[3], punya_email: a[4], saldo_awal: 0, tanggal_saldo_awal: '', hari_cetak: a[0] === 'akun_ccbca' ? 18 : '', autodebet_dari: a[0] === 'akun_ccbca' ? 'akun_bca' : '', terakhir_dicek: '', urutan: i + 1, aktif: true, catatan: '', saldo_diisi: false })),
      kategori: KATEGORI_AWAL.map((k, i) => Object.assign(base(k[0]), { nama: k[1], jenis: k[2], kelompok: k[3], sistem: k[4], kata_kunci: k[5], urutan: i + 1, aktif: true })),
      transaksi: [], antrean: [], target: [], tagihan_kredit: [],
      anggaran: Object.keys(PAGU_ASUMSI).map((k) => Object.assign(base('ang_' + k), { kategori_id: k, berlaku_mulai: bulan, pagu: PAGU_ASUMSI[k], sumber_pagu: 'asumsi', saran_id: '' })),
      pengaturan: { akun_default: 'akun_bca', ambang_waspada: 0.7, rasio_pengaman_cc: 1.5, interval_pengingat_saldo_hari: 7, kelipatan_saran: 50000, min_hari_saran: 28 },
    };
  }

  /**
   * Migrasi ringan (pfms-v6): tambahkan akun/kategori bawaan yang baru (ID tetap, jadi aman dibuat di tiap perangkat dan
   * tidak dobel di Sheets). Idempotent. Perangkat yang tersambung memanggilnya SETELAH menarik data dari Sheets, supaya
   * baris yang sudah diubah di perangkat lain (mis. Saweran diganti nama) tidak tertimpa. Hasil: jumlah baris ditambahkan.
   */
  const ID_BAWAAN_BARU = ['akun_piutang', 'kat_saweran'];
  function lengkapiDataAwal(d, now) {
    const awal = dataAwal(now); let n = 0;
    for (const sheet of ['akun', 'kategori']) {
      if (!Array.isArray(d[sheet])) d[sheet] = [];
      for (const r of awal[sheet]) {
        if (!ID_BAWAAN_BARU.includes(r.id) || d[sheet].some((x) => x.id === r.id)) continue;
        r.device_id = d.device_id || ''; d[sheet].push(r); n++;
      }
    }
    return n;
  }

  // ---------- Saldo ----------
  function saldoAkun(akun, transaksi, sampai) {
    const awal = akun.tanggal_saldo_awal ? Date.parse(akun.tanggal_saldo_awal) : -Infinity;
    const akhir = sampai ? Date.parse(sampai) : Infinity;
    let s = Number(akun.saldo_awal || 0);
    for (const t of hidup(transaksi)) {
      const w = Date.parse(t.tanggal);
      if (w < awal || w > akhir) continue;
      if (t.jenis === 'pengeluaran' && t.akun_id === akun.id) s -= t.nominal;
      else if ((t.jenis === 'pemasukan' || t.jenis === 'refund') && t.akun_id === akun.id) s += t.nominal;
      else if (t.jenis === 'transfer') { if (t.akun_id === akun.id) s -= t.nominal; if (t.akun_tujuan_id === akun.id) s += t.nominal; }
      else if (t.jenis === 'penyesuaian' && t.akun_id === akun.id) s += t.nominal;
    }
    return s;
  }
  function ringkasSaldo(akunList, transaksi, sampai) {
    let totalLikuid = 0, tagihanKredit = 0, totalPiutang = 0; const perAkun = {};
    for (const a of hidup(akunList).filter((x) => x.aktif !== false)) {
      const s = saldoAkun(a, transaksi, sampai); perAkun[a.id] = s;
      // Piutang sengaja tidak masuk Total saldo maupun tagihan kredit; dilaporkan terpisah.
      if (a.tipe === 'likuid') totalLikuid += s; else if (a.tipe === 'kredit') tagihanKredit += Math.max(0, -s); else if (a.tipe === 'piutang') totalPiutang += s;
    }
    return { totalLikuid, tagihanKredit, totalPiutang, perAkun };
  }
  /** Pengaman CC: peringatan bila total likuid < rasio × tagihan berjalan CC BCA. */
  function pengamanCC(ringkas, rasio) {
    const tagihan = Math.max(0, -(ringkas.perAkun.akun_ccbca || 0));
    const r = rasio || 1.5;
    return { tagihan, rasioSekarang: tagihan > 0 ? ringkas.totalLikuid / tagihan : null, peringatan: tagihan > 0 && ringkas.totalLikuid < r * tagihan, ambang: r };
  }

  // ---------- Validasi & pembuatan transaksi ----------
  function validasiTransaksi(t, akunList) {
    const galat = [], peringatan = [];
    const akun = (id) => akunList.find((a) => a.id === id);
    if (!(Number.isInteger(t.nominal))) galat.push('Nominal harus bilangan bulat Rupiah.');
    if (t.jenis === 'penyesuaian') { if (t.nominal === 0) galat.push('Selisih 0 tidak membuat baris.'); }
    else if (!(t.nominal > 0)) galat.push('Nominal harus lebih dari 0.');
    if (!t.akun_id || !akun(t.akun_id)) galat.push('Pilih akun.');
    else if (akun(t.akun_id).tipe === 'piutang' && t.jenis !== 'transfer' && t.jenis !== 'penyesuaian') galat.push('Akun Piutang hanya untuk Transfer.');
    if (t.jenis === 'pengeluaran' && !t.kategori_id) galat.push('Pilih kategori.');
    if (t.jenis === 'pemasukan') { if (!t.kategori_id) galat.push('Pilih sumber.'); if (t.tag !== 'H' && t.tag !== 'S') galat.push('Tag harus H atau S.'); }
    if (t.jenis === 'transfer') {
      if (!t.akun_tujuan_id || !akun(t.akun_tujuan_id)) galat.push('Pilih akun tujuan.');
      else if (t.akun_tujuan_id === t.akun_id) galat.push('Akun asal dan tujuan tidak boleh sama.');
      const asal = akun(t.akun_id);
      if (asal && asal.tipe === 'kredit') galat.push('Akun kredit hanya bisa jadi tujuan.');
      if (t.biaya_admin !== undefined && t.biaya_admin !== '' && !(Number.isInteger(t.biaya_admin) && t.biaya_admin >= 0)) galat.push('Biaya admin tidak valid.');
    }
    return { ok: galat.length === 0, galat, peringatan };
  }
  /** Peringatan (bukan penolakan): nominal transfer > saldo akun asal likuid. */
  function peringatanSaldo(t, akunList, transaksi) {
    const a = akunList.find((x) => x.id === t.akun_id);
    if (!a || a.tipe !== 'likuid' || !a.saldo_diisi) return []; // saldo awal belum diisi: saldo belum bisa dipercaya
    if (t.jenis !== 'transfer') return []; // spek 2.7: peringatan hanya untuk Transfer
    const butuh = t.nominal + (t.biaya_admin || 0);
    return butuh > saldoAkun(a, transaksi) ? ['Nominal melebihi saldo ' + a.nama + ' saat ini.'] : [];
  }
  const POLA_BARIS = { akun_id: '', akun_tujuan_id: '', kategori_id: '', tag: '', keterangan: '', catatan: '', target_id: '', tidak_rutin: false, induk_id: '', struk_id: '', saluran: '', asal: 'manual', antrean_id: '', ref_no: '', ref_kunci: '', refund_dari_id: '', saldo_sebenarnya: '', bukti_email_ids: '' };
  function barisTransaksi(input, ctx) {
    const ts = isoWIB(ctx && ctx.now), id = (ctx && ctx.id) || buatId('trx', ctx && ctx.now);
    return Object.assign({}, POLA_BARIS, input, { id, created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: (ctx && ctx.device_id) || '' });
  }
  /** Transfer + biaya admin (baris pengeluaran terhubung lewat induk_id). Mengembalikan array baris. */
  function buatTransfer(input, ctx) {
    const v = validasiTransaksi(Object.assign({ jenis: 'transfer' }, input), ctx.akunList);
    if (!v.ok) return { ok: false, galat: v.galat };
    const trf = barisTransaksi({ jenis: 'transfer', tanggal: input.tanggal, nominal: input.nominal, akun_id: input.akun_id, akun_tujuan_id: input.akun_tujuan_id, keterangan: input.keterangan || '', saluran: input.saluran || '', asal: input.asal || 'manual', catatan: input.catatan || '' }, ctx);
    const baris = [trf];
    if (input.biaya_admin > 0) {
      baris.push(barisTransaksi({ jenis: 'pengeluaran', tanggal: input.tanggal, nominal: input.biaya_admin, akun_id: input.akun_id, kategori_id: 'kat_biayaadmin', keterangan: 'Biaya admin', induk_id: trf.id, asal: input.asal || 'manual' }, Object.assign({}, ctx, { id: buatId('trx', (ctx.now || Date.now()) + 1) })));
    }
    return { ok: true, baris };
  }
  /** Ingat biaya admin & saluran per rute dari transfer hidup terakhir. */
  function biayaRute(transaksi, asal, tujuan) {
    const trfs = hidup(transaksi).filter((t) => t.jenis === 'transfer' && t.akun_id === asal && t.akun_tujuan_id === tujuan).sort((a, b) => Date.parse(b.tanggal) - Date.parse(a.tanggal));
    if (!trfs.length) return { biaya_admin: '', saluran: '' };
    const t = trfs[0]; const adm = hidup(transaksi).find((x) => x.induk_id === t.id);
    return { biaya_admin: adm ? adm.nominal : 0, saluran: t.saluran || '' };
  }
  /** Kelompok = transfer + admin (induk_id) atau semua baris satu struk. */
  function kelompokIds(transaksi, id) {
    const t = transaksi.find((x) => x.id === id); if (!t) return [];
    const ids = new Set([t.id]);
    const induk = t.induk_id || t.id;
    ids.add(induk);
    for (const x of transaksi) { if (x.induk_id === induk) ids.add(x.id); if (t.struk_id && x.struk_id === t.struk_id) ids.add(x.id); }
    return [...ids];
  }
  function tandaiHapus(transaksi, id, hapus, ctx) {
    const ids = new Set(kelompokIds(transaksi, id)); const ts = isoWIB(ctx && ctx.now);
    for (const x of transaksi) if (ids.has(x.id) && x.deleted !== hapus) { x.deleted = hapus; x.updated_at = ts; x.rev = (x.rev || 1) + 1; }
    return [...ids];
  }

  // ---------- Anggaran ----------
  function paguBerlaku(anggaran, kategoriId, ym) {
    let best = null;
    for (const r of hidup(anggaran)) if (r.kategori_id === kategoriId && r.berlaku_mulai <= ym && (!best || r.berlaku_mulai >= best.berlaku_mulai)) best = r;
    return best;
  }
  function statusPagu(persen, ambang) { return persen >= 1 ? 'lewat' : persen >= (ambang || 0.7) ? 'waspada' : 'aman'; }
  /** Pengeluaran bersih (− refund) per kategori di bulan `ym`. Hanya baris hidup. */
  function terpakaiPerKategori(transaksi, ym) {
    const m = {};
    for (const t of hidup(transaksi)) {
      if (bulanWIB(t.tanggal) !== ym) continue;
      if (t.jenis === 'pengeluaran') m[t.kategori_id] = (m[t.kategori_id] || 0) + t.nominal;
      else if (t.jenis === 'refund') m[t.kategori_id] = (m[t.kategori_id] || 0) - t.nominal;
    }
    return m;
  }
  function anggaranBulan(ym, st, hariIni) {
    const terpakai = terpakaiPerKategori(st.transaksi, ym);
    const hari = hariIni || tglWIB(new Date());
    const berjalan = hari.slice(0, 7) === ym;
    const sisaHari = berjalan ? hariDalamBulan(ym) - Number(hari.slice(8, 10)) + 1 : 0;
    const belumFinal = hidup(st.antrean).some((k) => k.status === 'baru' && bulanWIB(k.tanggal_transaksi || k.diterima_at || hari) === ym);
    const ambang = (st.pengaturan && st.pengaturan.ambang_waspada) || 0.7;
    const baris = [];
    for (const k of hidup(st.kategori).filter((x) => x.jenis === 'pengeluaran' && (x.aktif !== false || (terpakai[x.id] || 0) !== 0))) { // nonaktif tetap tampil bila ada pemakaian di bulan itu (riwayat tetap)
      const p = paguBerlaku(st.anggaran, k.id, ym); const t = Math.max(0, terpakai[k.id] || 0);
      const r = { kategori_id: k.id, nama: k.nama, kelompok: k.kelompok, terpakai: t, pagu: p ? p.pagu : null, sumber_pagu: p ? p.sumber_pagu : '' };
      if (k.kelompok === 'ber_pagu' && p) {
        r.sisa = p.pagu - t; r.persen = p.pagu > 0 ? t / p.pagu : (t > 0 ? 1 : 0); r.status = statusPagu(r.persen, ambang);
        r.bolehPerHari = berjalan && sisaHari > 0 ? Math.floor(Math.max(0, r.sisa) / sisaHari) : null;
      } else if (k.kelompok === 'investasi') { r.realisasi = t; r.persen = p && p.pagu > 0 ? t / p.pagu : 0; r.status = null; }
      baris.push(r);
    }
    const bp = baris.filter((b) => b.kelompok === 'ber_pagu' && b.pagu !== null);
    const totalPagu = bp.reduce((s, b) => s + b.pagu, 0), totalTerpakai = bp.reduce((s, b) => s + b.terpakai, 0);
    return { ym, baris, totalPagu, totalTerpakai, persenTotal: totalPagu > 0 ? totalTerpakai / totalPagu : 0, belumFinal, sisaHari };
  }
  function ubahPagu(anggaran, kategoriId, ym, pagu, ctx) {
    const ts = isoWIB(ctx && ctx.now);
    const ada = anggaran.find((r) => !r.deleted && r.kategori_id === kategoriId && r.berlaku_mulai === ym);
    if (ada) { ada.pagu = pagu; ada.sumber_pagu = 'manual'; ada.updated_at = ts; ada.rev = (ada.rev || 1) + 1; return ada; }
    const r = { id: buatId('ang', ctx && ctx.now), created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: '', kategori_id: kategoriId, berlaku_mulai: ym, pagu, sumber_pagu: 'manual', saran_id: '' };
    anggaran.push(r); return r;
  }
  /** Arus kas: masuk = pemasukan H; keluar = pengeluaran − refund (termasuk kredit). S terpisah. */
  function arusKas(transaksi, ym) {
    let masukH = 0, masukS = 0, keluar = 0;
    for (const t of hidup(transaksi)) {
      if (bulanWIB(t.tanggal) !== ym) continue;
      if (t.jenis === 'pemasukan') { if (t.tag === 'S') masukS += t.nominal; else masukH += t.nominal; }
      else if (t.jenis === 'pengeluaran') keluar += t.nominal; else if (t.jenis === 'refund') keluar -= t.nominal;
    }
    return { masukH, masukS, keluar };
  }

  // ---------- Sesuaikan saldo ----------
  function sesuaikanSaldo(akun, transaksi, saldoSebenarnya, ctx) {
    const tercatat = saldoAkun(akun, transaksi, ctx && ctx.now ? isoWIB(ctx.now) : undefined);
    const selisih = saldoSebenarnya - tercatat; const ts = isoWIB(ctx && ctx.now);
    akun.terakhir_dicek = ts; akun.updated_at = ts; akun.rev = (akun.rev || 1) + 1;
    if (selisih === 0) return { selisih: 0, baris: null };
    const baris = barisTransaksi({ jenis: 'penyesuaian', tanggal: ts, nominal: selisih, akun_id: akun.id, keterangan: 'Penyesuaian saldo', asal: 'penyesuaian', saldo_sebenarnya: saldoSebenarnya }, ctx || {});
    return { selisih, baris };
  }
  /** Set saldo awal: akun kredit disimpan negatif (UI menanyakan tagihan saat ini). */
  function aturSaldoAwal(akun, nilaiTampil, tanggalISO, ctx) {
    akun.saldo_awal = akun.tipe === 'kredit' ? -Math.abs(nilaiTampil) : nilaiTampil;
    akun.tanggal_saldo_awal = tanggalISO; akun.saldo_diisi = true;
    akun.updated_at = isoWIB(ctx && ctx.now); akun.rev = (akun.rev || 1) + 1;
    return akun;
  }
  function pengingatSaldo(akunList, now, intervalHari) {
    const batas = (intervalHari || 7) * 86400000, n = new Date(now || Date.now()).getTime();
    return hidup(akunList).filter((a) => a.aktif !== false && (!a.terakhir_dicek || n - Date.parse(a.terakhir_dicek) > batas)).map((a) => a.id);
  }
  /** Peringatan: transaksi bertanggal sebelum penyesuaian terakhir pada akun itu. */
  function bergeserPenyesuaian(transaksi, akunId, tanggalBaru) {
    const adj = hidup(transaksi).filter((t) => t.jenis === 'penyesuaian' && t.akun_id === akunId).map((t) => Date.parse(t.tanggal));
    if (!adj.length) return false;
    return Date.parse(tanggalBaru) < Math.max.apply(null, adj);
  }

  // ---------- Target ----------
  function ringkasTarget(tg, transaksi, hariIni) {
    const kumpul = Number(tg.terkumpul_awal || 0) + hidup(transaksi).filter((t) => t.jenis === 'pengeluaran' && t.target_id === tg.id).reduce((s, t) => s + t.nominal, 0);
    const sisa = Math.max(0, tg.nominal_target - kumpul);
    let perBulan = null, bulanSisa = null;
    if (tg.tenggat) { const ym = bulanWIB(hariIni || new Date()); const [y1, m1] = ym.split('-').map(Number), [y2, m2] = tg.tenggat.slice(0, 7).split('-').map(Number); bulanSisa = Math.max(1, (y2 * 12 + m2) - (y1 * 12 + m1) + 1); perBulan = Math.ceil(sisa / bulanSisa); }
    return { terkumpul: kumpul, sisa, persen: tg.nominal_target > 0 ? Math.min(1, kumpul / tg.nominal_target) : 0, perBulan, bulanSisa, tercapai: kumpul >= tg.nominal_target };
  }

  // ---------- Siklus CC & kartu Autodebet ----------
  function siklusCC(tgl, hc) {
    hc = hc || 18; const ym = tgl.slice(0, 7), d = Number(tgl.slice(8, 10));
    const cetakYm = d <= hc ? ym : tambahBulan(ym, 1);
    const cetak = cetakYm + '-' + String(Math.min(hc, hariDalamBulan(cetakYm))).padStart(2, '0');
    const prev = tambahBulan(cetakYm, -1);
    const mulai = prev + '-' + String(Math.min(hc, hariDalamBulan(prev)) + 1).padStart(2, '0');
    return { mulai, cetak };
  }
  /** Nominal usulan Autodebet = tagihan tercetak − Σ transfer manual ke CC BCA setelah tanggal cetak s/d jatuh tempo. */
  function nominalAutodebet(tagihan, transaksi, akunKreditId, tanggalCetak, jatuhTempo) {
    const bayar = hidup(transaksi).filter((t) => t.jenis === 'transfer' && t.akun_tujuan_id === akunKreditId && t.asal !== 'terjadwal' && tglWIB(t.tanggal) > tanggalCetak && tglWIB(t.tanggal) <= jatuhTempo).reduce((s, t) => s + t.nominal, 0);
    return Math.max(0, tagihan - bayar);
  }
  function buatKartuAutodebet(tg, transaksi, ctx) {
    const nominal = nominalAutodebet(tg.nominal_tagihan, transaksi, tg.akun_id, tg.tanggal_cetak, tg.tanggal_jatuh_tempo);
    if (nominal <= 0) return null;
    const ts = isoWIB(ctx && ctx.now);
    return { id: buatId('ant', ctx && ctx.now), created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: '', template: 'terjadwal_autodebet', status: 'baru', jenis: 'transfer', nominal, biaya_admin: 0, akun_id: 'akun_bca', akun_tujuan_id: tg.akun_id, kategori_id: '', keterangan: 'Autodebet CC BCA', tanggal_transaksi: tg.tanggal_jatuh_tempo + 'T12:00:00+07:00', jatuh_tempo: tg.tanggal_jatuh_tempo, kurang: [], tanda_duplikat: '', duplikat_dengan_id: '', transaksi_id: '', metode_baca: 'terjadwal', catatan: tg.sumber === 'perkiraan' ? 'Perkiraan' : '', tagihan_id: tg.id };
  }

  // ---------- Ubah transaksi (induk + baris terhubung) ----------
  /**
   * Terapkan hasil "Ubah" ke transaksi `id` dan baris terhubungnya (induk_id = id).
   * Transfer: baris Biaya Admin mengikuti nominal biaya yang diisi (dibuat/diubah/dihapus).
   * Pengeluaran ber-Biaya Admin (dari kartu email): baris admin mengikuti AKUN dan TANGGAL induknya; nominalnya tetap.
   * Kolom yang tidak ada di `in` (merchant di catatan, bukti_email_ids, asal, antrean_id, ref_*) tidak disentuh.
   * in: { nominal, tanggal (ISO), akun_id, keterangan, catatan, kategori_id?, tag?, akun_tujuan_id?, saluran?, biaya_admin? }
   */
  function terapkanUbah(transaksi, id, inp, ctx) {
    const t = transaksi.find((x) => x.id === id); if (!t) return { ok: false, galat: ['Transaksi tidak ditemukan.'] };
    const ts = isoWIB(ctx && ctx.now), dv = (ctx && ctx.device_id) || t.device_id || '';
    Object.assign(t, { nominal: inp.nominal, tanggal: inp.tanggal, akun_id: inp.akun_id, keterangan: inp.keterangan, catatan: inp.catatan, updated_at: ts, rev: (t.rev || 1) + 1, device_id: dv });
    if (t.jenis === 'pengeluaran' && inp.kategori_id !== undefined) t.kategori_id = inp.kategori_id;
    if (t.jenis === 'pemasukan') { if (inp.kategori_id !== undefined) t.kategori_id = inp.kategori_id; if (inp.tag !== undefined) t.tag = inp.tag; }
    const anak = transaksi.filter((x) => x.induk_id === t.id);
    const sentuh = (x, ubah) => Object.assign(x, ubah, { updated_at: ts, rev: (x.rev || 1) + 1, device_id: dv });
    if (t.jenis === 'transfer') {
      t.akun_tujuan_id = inp.akun_tujuan_id; t.saluran = inp.saluran || '';
      const adm = anak[0], na = Number(inp.biaya_admin) || 0;
      if (adm && na > 0) sentuh(adm, { nominal: na, akun_id: t.akun_id, tanggal: t.tanggal, deleted: false });
      else if (adm) sentuh(adm, { deleted: true });
      else if (na > 0) transaksi.push(barisTransaksi({ jenis: 'pengeluaran', tanggal: t.tanggal, nominal: na, akun_id: t.akun_id, kategori_id: 'kat_biayaadmin', keterangan: 'Biaya admin', induk_id: t.id, asal: t.asal, device_id: dv }, ctx || {}));
    } else {
      // Baris admin (juga yang sudah terhapus, supaya Urungkan hapus tidak menghidupkan baris lama dengan akun/tanggal usang).
      anak.forEach((adm) => sentuh(adm, { akun_id: t.akun_id, tanggal: t.tanggal }));
    }
    return { ok: true, ids: [t.id].concat(anak.map((x) => x.id)) };
  }

  /**
   * [pfms-v6 butir 1] Tagihan CC BCA dibayar sendiri lewat myBCA, bukan autodebet: mencatat tagihan HANYA menulis baris
   * Tagihan_Kredit (tanpa kartu Autodebet). `sisa` = tagihan − transfer manual ke CC BCA setelah tanggal cetak s/d jatuh tempo.
   */
  function buatTagihanManual(f, transaksi, ctx) {
    const sisa = nominalAutodebet(f.nominal, transaksi, 'akun_ccbca', f.cetak, f.tempo), ts = isoWIB(ctx && ctx.now);
    return { sisa, tagihan: { id: buatId('tag', ctx && ctx.now), created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: (ctx && ctx.device_id) || '', akun_id: 'akun_ccbca', tanggal_cetak: f.cetak, tanggal_jatuh_tempo: f.tempo, nominal_tagihan: f.nominal, sumber: 'manual', gmail_message_id: '', status: sisa > 0 ? 'terbuka' : 'lunas' } };
  }
  /** Kartu Autodebet lama yang masih menunggu (dibuat sebelum pfms-v6). Tidak dihapus otomatis; hanya dilaporkan. */
  const kartuAutodebetMenunggu = (antrean) => (antrean || []).filter((k) => !k.deleted && k.status === 'baru' && jenisKartu(k));

  // ---------- Antrean ----------
  const jenisKartu = (k) => k.template === 'terjadwal_autodebet';
  const normKet = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  /** Nama merchant/penerima dari email (tetap, walau judul kartu diganti keterangan buatan pengguna). */
  const merchantKartu = (k) => (k && (k.nama_penerima || k.keterangan)) || '';
  const AWAL_CATATAN_MERCHANT = 'Merchant: ';
  /**
   * Merchant sebuah transaksi: dari kartu Antrean asalnya (antrean_id → nama_penerima); bila tidak ada, dari catatan
   * "Merchant: …"; bila tidak ada juga, keterangannya (transaksi manual / dari sebelum pfms-v6).
   */
  function merchantTransaksi(t, antrean) {
    if (t.antrean_id) { const q = (antrean || []).find((x) => x.id === t.antrean_id); if (q && q.nama_penerima) return q.nama_penerima; }
    const m = /^Merchant: (.+)$/m.exec(String(t.catatan || '')); if (m) return m[1].trim();
    return t.keterangan || '';
  }
  /** Catatan Transaksi dari kartu: nama merchant disimpan bila berbeda dari keterangan (judul) yang dipilih pengguna. */
  function catatanMerchant(k) {
    const m = String(k.nama_penerima || '').trim();
    return m && String(k.keterangan || '').trim() && normKet(m) !== normKet(k.keterangan) ? AWAL_CATATAN_MERCHANT + m : '';
  }
  /**
   * `konteks` (opsional) = { transaksi, antrean }: refund yang belanja asalnya ketemu tidak perlu dipilihkan kategorinya.
   */
  function kurangKartu(k, konteks) {
    const m = [];
    if (!(k.nominal > 0)) m.push('nominal'); if (!k.akun_id || (k.jenis !== 'transfer' && k.akun_id === 'akun_piutang')) m.push('akun'); // Piutang hanya untuk Transfer
    // Refund: kategori diwarisi dari belanja asal (spek 4.5); bila tidak ketemu, dipilih di kartu.
    if (k.jenis === 'pengeluaran' && !k.kategori_id) m.push('kategori');
    if (k.jenis === 'refund' && !k.kategori_id && !(konteks && cariBelanjaAsal(k, konteks.transaksi, konteks.antrean))) m.push('kategori');
    if (k.jenis === 'transfer' && !k.akun_tujuan_id) m.push('akun_tujuan');
    if (k.jenis === 'pemasukan' && (!k.kategori_id || !k.tag)) m.push(!k.kategori_id ? 'sumber' : 'tag');
    return m;
  }
  const JENDELA_REFUND_HARI = 60; // [ASUMSI spek 4.5]
  /**
   * Belanja asal sebuah kartu Refund: Pengeluaran hidup, akun sama, nominal sama, ≤ 60 hari sebelum refund,
   * merchant sama (nama merchant email, bukan keterangan buatan), belum punya refund lain. Yang paling baru menang.
   */
  function cariBelanjaAsal(k, transaksi, antrean) {
    const n = normKet(merchantKartu(k)), w = Date.parse(k.tanggal_transaksi);
    if (!n || !(k.nominal > 0) || isNaN(w)) return null;
    const sudah = new Set((transaksi || []).filter((r) => !r.deleted && r.jenis === 'refund' && r.refund_dari_id).map((r) => r.refund_dari_id));
    return (transaksi || []).filter((t) => !t.deleted && t.jenis === 'pengeluaran' && t.kategori_id && t.akun_id === k.akun_id && t.nominal === k.nominal && !sudah.has(t.id)
      && Date.parse(t.tanggal) <= w && w - Date.parse(t.tanggal) <= JENDELA_REFUND_HARI * 86400000 && normKet(merchantTransaksi(t, antrean)) === n)
      .sort((a, b) => Date.parse(b.tanggal) - Date.parse(a.tanggal))[0] || null;
  }
  /**
   * Kartu email boleh dipindah antara Pengeluaran dan Transfer (mis. transfer myBCA/Flip ke rekening sendiri).
   * Tidak untuk kartu Autodebet, Refund, Pemasukan, atau kartu dari akun kredit (transfer hanya dari akun likuid).
   */
  function bisaUbahJenisKartu(k, akunList) {
    if (!k || k.status !== 'baru' || jenisKartu(k) || (k.jenis !== 'pengeluaran' && k.jenis !== 'transfer')) return false;
    const a = (akunList || []).find((x) => x.id === k.akun_id);
    return !a || a.tipe === 'likuid' || a.tipe === 'piutang'; // kartu yang salah terbaca akun Piutang tetap bisa dipindah ke Transfer
  }
  /** Pengeluaran ↔ Transfer. Kategori dikosongkan untuk Transfer; akun tujuan dikosongkan untuk Pengeluaran. */
  function ubahJenisKartu(k, jenis, ctx) {
    if (jenis !== 'pengeluaran' && jenis !== 'transfer') return false;
    if (k.jenis === jenis) return true;
    k.jenis = jenis;
    if (jenis === 'transfer') { k.kategori_id = ''; if (k.akun_id === 'akun_piutang') { k.akun_tujuan_id = 'akun_piutang'; k.akun_id = ''; } } // akun Piutang = tujuan; "Dari" dipilih sendiri
    else k.akun_tujuan_id = '';
    k.kurang = kurangKartu(k); k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1;
    return true;
  }
  /**
   * Ubah keterangan, nominal, dan/atau tanggal kartu. `in` = { keterangan?, nominal?, tanggal? ('YYYY-MM-DD') }.
   * Nama merchant dari email diamankan di nama_penerima sebelum keterangan diganti. Jam kartu dipertahankan.
   */
  function ubahKartu(k, inp, ctx) {
    const galat = [], hari = tglWIB((ctx && ctx.now) || Date.now());
    if (k.status !== 'baru') return { ok: false, galat: ['Kartu sudah diputuskan.'] };
    if (inp.nominal !== undefined && !(Number.isInteger(inp.nominal) && inp.nominal > 0)) galat.push('Nominal harus bilangan bulat lebih dari 0.');
    if (inp.tanggal !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(inp.tanggal) || isNaN(Date.parse(inp.tanggal)))) galat.push('Tanggal tidak valid.');
    else if (inp.tanggal !== undefined && inp.tanggal > hari) galat.push('Tanggal tidak boleh di masa depan.');
    if (galat.length) return { ok: false, galat };
    if (inp.keterangan !== undefined) {
      const baru = String(inp.keterangan).trim().slice(0, 120);
      if (!k.nama_penerima && k.keterangan) k.nama_penerima = k.keterangan; // simpan merchant dari email sebelum judul diganti
      k.keterangan = baru;
    }
    if (inp.nominal !== undefined) k.nominal = inp.nominal;
    if (inp.tanggal !== undefined && inp.tanggal !== tglWIB(k.tanggal_transaksi || inp.tanggal)) {
      const jam = /T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(String(k.tanggal_transaksi || '')) ? String(k.tanggal_transaksi).slice(10) : 'T12:00:00+07:00';
      k.tanggal_transaksi = inp.tanggal + jam;
    }
    k.kurang = kurangKartu(k); k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1;
    return { ok: true };
  }
  /** Kartu Pengeluaran lain yang masih menunggu, bermerchant (nama dari email) sama, dan belum berkategori. */
  function kartuSerupa(k, antrean) {
    const n = normKet(merchantKartu(k));
    if (!n || k.jenis !== 'pengeluaran') return [];
    return (antrean || []).filter((x) => x !== k && x.id !== k.id && !x.deleted && x.status === 'baru' && !jenisKartu(x)
      && x.jenis === 'pengeluaran' && !x.kategori_id && normKet(merchantKartu(x)) === n);
  }
  /** Terapkan kategori kartu k ke kartu serupa. Hasil: jumlah kartu yang diubah. */
  function terapkanKategoriSerupa(k, antrean, ctx) {
    if (!k.kategori_id) return 0;
    const daftar = kartuSerupa(k, antrean);
    daftar.forEach((x) => { x.kategori_id = k.kategori_id; x.kurang = kurangKartu(x); x.updated_at = isoWIB(ctx && ctx.now); x.rev = (x.rev || 1) + 1; });
    return daftar.length;
  }
  /** Satu ketuk: hanya kartu lengkap, tanpa tanda duplikat, bukan terjadwal. */
  function bisaSetujuSatuKetuk(k, konteks) { return k.status === 'baru' && kurangKartu(k, konteks).length === 0 && !k.tanda_duplikat && !jenisKartu(k) && k.template !== 'terjadwal'; }
  function layakSetujuiSemua(kartu, konteks) { return kartu.filter((k) => !k.deleted && bisaSetujuSatuKetuk(k, konteks)); }
  function ringkasSetujuiSemua(kartu, konteks) { const l = layakSetujuiSemua(kartu, konteks); return { jumlah: l.length, total: l.reduce((s, k) => s + k.nominal, 0) }; }
  /** Bukti email kartu lain yang digabung ke kartu ini (status "digabung", duplikat_dengan_id = id kartu ini). */
  function buktiGabungan(k, antrean) {
    const ids = [];
    (antrean || []).forEach((x) => { if (!x.deleted && x.status === 'digabung' && x.duplikat_dengan_id === k.id) { const b = x.gmail_message_id || x.id; if (!ids.includes(b)) ids.push(b); } });
    return ids;
  }
  /**
   * Kartu -> baris transaksi (transfer dapat admin). Autodebet wajib opsi.konfirmasiTerdebet === true.
   * ctx.antrean (daftar kartu) → bukti kartu yang sudah digabung ikut masuk; ctx.transaksi → refund ditautkan ke belanja asal.
   */
  function setujuiKartu(k, ctx, opsi) {
    opsi = opsi || {};
    if (k.status !== 'baru') return { ok: false, galat: ['Kartu sudah diputuskan.'] };
    const konteks = { transaksi: ctx && ctx.transaksi, antrean: ctx && ctx.antrean };
    const kurang = kurangKartu(k, konteks); if (kurang.length) return { ok: false, galat: ['Lengkapi dulu: ' + kurang.join(', ')] };
    if (jenisKartu(k) && opsi.konfirmasiTerdebet !== true) return { ok: false, galat: ['Konfirmasi dulu bahwa saldo BCA sudah berkurang.'], perluKonfirmasi: true };
    if (k.tanda_duplikat && !opsi.tetapCatat) return { ok: false, galat: ['Kartu bertanda mungkin duplikat: pilih Gabung atau Tetap catat.'] };
    const asal = jenisKartu(k) ? 'terjadwal' : 'email';
    // Judul transaksi = keterangan pengguna (bila kosong: merchant); merchant dari email disimpan di catatan bila berbeda.
    const ket = k.keterangan || k.nama_penerima || '', catatan = catatanMerchant(k);
    let baris;
    if (k.jenis === 'transfer') {
      const r = buatTransfer({ tanggal: k.tanggal_transaksi, nominal: k.nominal, akun_id: k.akun_id, akun_tujuan_id: k.akun_tujuan_id, biaya_admin: k.biaya_admin || 0, keterangan: ket, catatan, asal }, ctx);
      if (!r.ok) return r; baris = r.baris;
    } else {
      const v = validasiTransaksi({ jenis: k.jenis, nominal: k.nominal, akun_id: k.akun_id, kategori_id: k.kategori_id, tag: k.tag }, ctx.akunList); if (!v.ok) return { ok: false, galat: v.galat };
      const asalBelanja = k.jenis === 'refund' ? cariBelanjaAsal(k, konteks.transaksi, konteks.antrean) : null;
      baris = [barisTransaksi({ jenis: k.jenis, tanggal: k.tanggal_transaksi, nominal: k.nominal, akun_id: k.akun_id, kategori_id: asalBelanja ? asalBelanja.kategori_id : k.kategori_id, tag: k.jenis === 'pemasukan' ? k.tag : '', keterangan: ket, catatan, asal, ref_no: k.ref_no || '', ref_kunci: k.ref_kunci || '',
        refund_dari_id: asalBelanja ? asalBelanja.id : '', tidak_rutin: asalBelanja ? !!asalBelanja.tidak_rutin : false }, ctx)];
      // Biaya admin di email Pengeluaran (mis. BI FAST ke orang lain, Shopee digital) → baris Biaya Admin terhubung, seperti transfer.
      const adm = Number(k.biaya_admin) || 0;
      if (k.jenis === 'pengeluaran' && adm > 0) {
        if (!Number.isInteger(adm)) return { ok: false, galat: ['Biaya admin tidak valid.'] };
        baris.push(barisTransaksi({ jenis: 'pengeluaran', tanggal: k.tanggal_transaksi, nominal: adm, akun_id: k.akun_id, kategori_id: 'kat_biayaadmin', keterangan: 'Biaya admin', induk_id: baris[0].id, asal }, Object.assign({}, ctx, { id: buatId('trx', ((ctx && ctx.now) || Date.now()) + 1) })));
      }
    }
    baris.forEach((b) => { b.antrean_id = k.id; });
    // Kartu yang digabung ke kartu ini sebelum disetujui: buktinya ikut masuk ke transaksinya.
    const bukti = buktiGabungan(k, ctx && ctx.antrean); if (bukti.length) baris[0].bukti_email_ids = bukti.join(',');
    return { ok: true, baris, statusKartu: 'disetujui', transaksiId: baris[0].id };
  }
  function sebagianSetuju(k, transaksiId, ctx) { k.status = 'disetujui'; k.transaksi_id = transaksiId; k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; }
  function abaikanKartu(k, abaikan, ctx) { k.status = abaikan ? 'diabaikan' : 'baru'; k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; }

  // ---------- Urut & saring Antrean ----------
  const SUMBER_TEMPLATE = { mybca_itj: 'myBCA', bca_tarik_tunai: 'myBCA', bca_setor_tunai: 'myBCA', cc_bca_trx: 'CC BCA', cc_bca_reversal: 'CC BCA',
    livin_bayar: 'Livin', livin_transfer: 'Livin', livin_topup: 'Livin', livin_topup_emoney: 'Livin', livin_pembelian: 'Livin',
    shopee_digital: 'Shopee digital', google_play: 'Google Play', gojek_langganan: 'Gojek', gopaylater_bayar: 'GoPay Later', terjadwal_autodebet: 'Terjadwal' };
  const sumberKartu = (k) => SUMBER_TEMPLATE[k.template] || 'Lainnya';
  /** Daftar sumber yang ada di antrean menunggu + jumlah kartunya (untuk chip saringan). */
  function ringkasSumber(antrean) {
    const m = {};
    (antrean || []).filter((k) => !k.deleted && k.status === 'baru').forEach((k) => { const s = sumberKartu(k); m[s] = (m[s] || 0) + 1; });
    return Object.keys(m).sort((a, b) => m[b] - m[a] || a.localeCompare(b)).map((s) => ({ sumber: s, jumlah: m[s] }));
  }
  const waktuKartu = (k) => { const w = Date.parse(k.tanggal_transaksi || k.diterima_at || ''); return isNaN(w) ? 0 : w; };
  /**
   * Kartu menunggu, diurut dan disaring. opsi: { urut: 'terbaru' | 'terbesar', sumber: '' | nama sumber,
   * saring: '' | 'belum_lengkap' | 'duplikat' }. Kartu Autodebet (terjadwal) selalu di bawah.
   */
  function daftarAntrean(antrean, opsi, konteks) {
    opsi = opsi || {};
    let l = (antrean || []).filter((k) => !k.deleted && k.status === 'baru');
    if (opsi.sumber) l = l.filter((k) => sumberKartu(k) === opsi.sumber);
    if (opsi.saring === 'belum_lengkap') l = l.filter((k) => kurangKartu(k, konteks).length > 0);
    else if (opsi.saring === 'duplikat') l = l.filter((k) => !!k.tanda_duplikat);
    const kunci = opsi.urut === 'terbesar' ? (a, b) => (Number(b.nominal) || 0) - (Number(a.nominal) || 0) || waktuKartu(b) - waktuKartu(a) : (a, b) => waktuKartu(b) - waktuKartu(a);
    return l.slice().sort((a, b) => (jenisKartu(a) - jenisKartu(b)) || kunci(a, b));
  }

  // ---------- Akun yang boleh dipilih per peran ----------
  /** peran: 'bayar' (Pengeluaran) | 'masuk' (Pemasukan) | 'asal' (Transfer dari) | 'tujuan' (Transfer ke). Akun nonaktif tidak ditawarkan. */
  function akunUntuk(akunList, peran, kecualiId) {
    return hidup(akunList).filter((a) => a.aktif !== false && a.id !== kecualiId && (
      peran === 'bayar' ? a.tipe !== 'piutang' : peran === 'masuk' ? a.tipe === 'likuid' : peran === 'asal' ? a.tipe === 'likuid' || a.tipe === 'piutang' : true));
  }

  // ---------- Kategori (Pengaturan › Kategori) ----------
  /** Kategori sistem terkunci; kategori Investasi tidak bisa dinonaktifkan (dipakai Target). */
  const bisaUbahKategori = (k) => !!k && !k.deleted && !k.sistem;
  const bisaNonaktifKategori = (k) => bisaUbahKategori(k) && k.kelompok !== 'investasi';
  function galatNamaKategori(nama, kategori, jenis, kecualiId) {
    const n = String(nama || '').trim();
    if (!n) return 'Isi nama kategori.';
    if (n.length > 30) return 'Nama maksimal 30 karakter.';
    const dobel = (kategori || []).find((k) => !k.deleted && k.id !== kecualiId && k.jenis === jenis && normKet(k.nama) === normKet(n));
    return dobel ? 'Sudah ada kategori "' + dobel.nama + '"' + (dobel.aktif === false ? ' (nonaktif: aktifkan lagi saja).' : '.') : '';
  }
  function tambahKategori(kategori, inp, ctx) {
    const jenis = inp.jenis === 'pemasukan' ? 'pemasukan' : 'pengeluaran', g = galatNamaKategori(inp.nama, kategori, jenis);
    if (g) return { ok: false, galat: g };
    const ts = isoWIB(ctx && ctx.now), urutan = Math.max(0, ...kategori.map((k) => Number(k.urutan) || 0)) + 1;
    const k = { id: buatId('kat', ctx && ctx.now, ctx && ctx.rnd), created_at: ts, updated_at: ts, deleted: false, rev: 1, device_id: (ctx && ctx.device_id) || '', nama: String(inp.nama).trim(), jenis, kelompok: jenis === 'pemasukan' ? 'sumber' : 'ber_pagu', sistem: false, kata_kunci: '', urutan, aktif: true };
    kategori.push(k); return { ok: true, kategori: k };
  }
  function gantiNamaKategori(kategori, id, nama, ctx) {
    const k = kategori.find((x) => x.id === id); if (!bisaUbahKategori(k)) return { ok: false, galat: 'Kategori sistem tidak bisa diubah.' };
    const g = galatNamaKategori(nama, kategori, k.jenis, id); if (g) return { ok: false, galat: g };
    k.nama = String(nama).trim(); k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; return { ok: true, kategori: k };
  }
  /** Nonaktif = hilang dari pilihan baru; transaksi lama, anggaran bulan lalu, dan riwayat tetap. */
  function setAktifKategori(kategori, id, aktif, ctx) {
    const k = kategori.find((x) => x.id === id); if (!bisaUbahKategori(k)) return { ok: false, galat: 'Kategori sistem tidak bisa diubah.' };
    if (!aktif && !bisaNonaktifKategori(k)) return { ok: false, galat: 'Kategori ' + k.nama + ' dipakai Target dan tidak bisa dinonaktifkan.' };
    k.aktif = !!aktif; k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; return { ok: true, kategori: k };
  }

  // ---------- Parser ketik cepat ----------
  const ALIAS = [
    ['akun_gopaylater', ['gopay later', 'gopaylater', 'gpl']],
    ['akun_spaylater', ['shopee paylater', 'shopeepaylater', 'spaylater', 'spay later', 'spl']],
    ['akun_shopeepay', ['shopeepay', 'shopee pay', 'spay']],
    ['akun_gopay', ['gopay']],
    ['akun_ccbca', ['cc bca', 'ccbca', 'kartu kredit', 'cc']],
    ['akun_bca', ['bca']], ['akun_mandiri', ['mandiri', 'livin']], ['akun_cash', ['cash', 'tunai']],
    ['akun_dana', ['dana']],
  ];
  const PENUNJUK_ASAL = ['pakai', 'pake', 'via', 'dari', 'lewat', 'dengan'];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const KALI = { rb: 1000, ribu: 1000, k: 1000, jt: 1000000, juta: 1000000 };
  const angkaDesimal = (s) => Number(s.replace(',', '.'));
  const angkaRibuan = (s) => Number(s.replace(/[.,]/g, ''));

  function parseKetikCepat(teks, mode, ctx) {
    const hasil = { field: {}, terisi: [], saran: {}, catatan: [] };
    let s = ' ' + String(teks || '') + ' ';
    const set = (k, v) => { hasil.field[k] = v; hasil.terisi.push(k); };
    const hapus = (re) => { s = s.replace(re, ' '); };

    // biaya admin
    const mAdm = /\b(?:biaya\s+admin|biaya|admin)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta)?\b/i.exec(s);
    if (mAdm) {
      const v = mAdm[2] ? Math.round(angkaDesimal(mAdm[1]) * KALI[mAdm[2].toLowerCase()]) : angkaRibuan(mAdm[1]);
      if (mode === 'transfer') set('biaya_admin', v);
      hapus(new RegExp(esc(mAdm[0]), 'i'));
    }
    // saluran
    const mSal = /\b(flip|bi\s*fast)\b/i.exec(s);
    if (mSal) { if (mode === 'transfer') set('saluran', /flip/i.test(mSal[1]) ? 'Flip' : 'BI FAST'); hapus(/\b(?:lewat|via|pakai|pake)?\s*(?:flip|bi\s*fast)\b/i); }

    // tanggal
    const hariIni = (ctx && ctx.hariIni) || tglWIB(new Date());
    if (/\b(kemarin|kmrn)\b/i.test(s)) { set('tanggal', tambahHari(hariIni, -1)); hapus(/\b(kemarin|kmrn)\b/i); }
    else {
      const mN = /\b(\d{1,2})\s*hari\s*lalu\b/i.exec(s);
      if (mN) { set('tanggal', tambahHari(hariIni, -Number(mN[1]))); hapus(/\b\d{1,2}\s*hari\s*lalu\b/i); }
      else {
        const mT = /\btgl\.?\s*(\d{1,2})\b/i.exec(s);
        if (mT) {
          const n = Number(mT[1]), hd = Number(hariIni.slice(8, 10));
          if (n >= 1 && n <= hd) set('tanggal', hariIni.slice(0, 8) + String(n).padStart(2, '0'));
          else hasil.catatan.push('Tanggal ' + n + ' belum lewat bulan ini, tanggal tidak diisi.');
          hapus(/\btgl\.?\s*\d{1,2}\b/i);
        }
      }
    }

    // nominal
    const kandidat = [];
    s = s.replace(/\brp\.?\s*(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\s*(rb|ribu|k|jt|juta)\b)?/gi, (m, a, u) => { kandidat.push(u ? Math.round(angkaDesimal(a) * KALI[u.toLowerCase()]) : angkaRibuan(a)); return ' '; });
    // imbuhan (gabungan berdampingan: 1jt 250rb)
    const reImb = /(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/gi; const potong = []; let mm;
    while ((mm = reImb.exec(s))) potong.push({ i: mm.index, j: mm.index + mm[0].length, v: Math.round(angkaDesimal(mm[1]) * KALI[mm[2].toLowerCase()]), u: KALI[mm[2].toLowerCase()] });
    const grup = [];
    for (const p of potong) {
      const g = grup[grup.length - 1];
      if (g && /^\s*$/.test(s.slice(g.j, p.i)) && g.u > p.u) { g.v += p.v; g.j = p.j; g.u = p.u; } else grup.push(Object.assign({}, p));
    }
    for (const g of grup) kandidat.push(g.v);
    for (const g of grup.slice().reverse()) s = s.slice(0, g.i) + ' ' + s.slice(g.j);
    const mP = /(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*$/.exec(s.trimEnd());
    if (mP && !kandidat.length) { const v = angkaRibuan(mP[1]); if (v >= 1000) { kandidat.push(v); s = s.trimEnd().slice(0, mP.index) + ' '; } }
    const unik = [...new Set(kandidat)];
    if (unik.length === 1) set('nominal', unik[0]);
    else if (unik.length > 1) hasil.catatan.push('Ada lebih dari satu nominal. Gunakan Scan/split struk atau isi manual.');

    // saran pindah mode
    const adaVerbTransfer = /\b(topup|top\s*up|isi\s*saldo|lunasi|bayar\s*cc|bayar\s*paylater|bayar\s*spaylater|bayar\s*gopay\s*later|pindah)\b/i.test(s);
    const adaVerbMasuk = /\b(gaji|terima|dapat|dibayar|fee|honor|bunga|cair|termin)\b/i.test(s);

    // akun: cocokkan alias terpanjang dulu
    const ketemu = [];
    let w = s.toLowerCase();
    const daftar = []; ALIAS.forEach(([id, al]) => al.forEach((a) => daftar.push([id, a]))); daftar.sort((a, b) => b[1].length - a[1].length);
    for (const [id, a] of daftar) {
      const re = new RegExp('(^|[^a-z0-9])(' + esc(a) + ')(?![a-z0-9])', 'g'); let m;
      while ((m = re.exec(w))) {
        const mulai = m.index + m[1].length, akhir = mulai + a.length;
        const sebelum = w.slice(0, mulai).trimEnd().split(/\s+/).pop() || '';
        const jenisP = PENUNJUK_ASAL.includes(sebelum) ? 'asal' : sebelum === 'ke' ? 'tujuan' : '';
        if (id === 'akun_dana' && !jenisP) { re.lastIndex = akhir; continue; }
        ketemu.push({ id, mulai, akhir, jenisP, kata: sebelum });
        w = w.slice(0, mulai) + ' '.repeat(a.length) + w.slice(akhir); re.lastIndex = akhir;
      }
    }
    ketemu.sort((a, b) => a.mulai - b.mulai);
    const idsUnik = [...new Set(ketemu.map((k) => k.id))];
    const asalK = ketemu.filter((k) => k.jenisP === 'asal'), tujuK = ketemu.filter((k) => k.jenisP === 'tujuan');
    if (mode === 'transfer') {
      if (asalK.length === 1) set('akun_id', asalK[0].id);
      if (tujuK.length === 1) set('akun_tujuan_id', tujuK[0].id);
      const polos = ketemu.filter((k) => !k.jenisP);
      if (polos.length === 1 && !hasil.field.akun_tujuan_id && (!hasil.field.akun_id || hasil.field.akun_id !== polos[0].id)) set('akun_tujuan_id', polos[0].id);
      else if (polos.length === 2 && !hasil.field.akun_id && !hasil.field.akun_tujuan_id) hasil.catatan.push('Dua akun tanpa penunjuk "dari/ke": isi Dari dan Ke manual.');
      if (hasil.field.akun_id && hasil.field.akun_id === hasil.field.akun_tujuan_id) { delete hasil.field.akun_tujuan_id; hasil.terisi = hasil.terisi.filter((x) => x !== 'akun_tujuan_id'); }
    } else {
      if (adaVerbTransfer || (asalK.length && tujuK.length && idsUnik.length > 1)) hasil.saran.pindahMode = 'transfer';
      else if (idsUnik.length === 1) set('akun_id', idsUnik[0]);
      else if (asalK.length === 1 && [...new Set(asalK.map((k) => k.id))].length === 1) set('akun_id', asalK[0].id);
      else if (idsUnik.length > 1) hasil.catatan.push('Lebih dari satu akun disebut: pilih akun manual.');
    }
    if (mode !== 'transfer' && adaVerbTransfer) hasil.saran.pindahMode = 'transfer';
    if (mode === 'pengeluaran' && adaVerbMasuk && !hasil.saran.pindahMode) hasil.saran.pindahMode = 'pemasukan';
    if (mode === 'pemasukan' && /\bbunga\b/i.test(s)) hasil.saran.tagS = true;

    // kategori / sumber
    const kats = (ctx && ctx.kategori) || [];
    const jenisKat = mode === 'pemasukan' ? 'pemasukan' : 'pengeluaran';
    if (mode !== 'transfer') {
      const cocok = new Set();
      for (const k of kats) {
        if (k.deleted || k.sistem || k.aktif === false || k.jenis !== jenisKat) continue;
        for (const kw of String(k.kata_kunci || '').split(',').map((x) => x.trim()).filter(Boolean)) if (new RegExp('(^|[^a-z0-9])' + esc(kw), 'i').test(s)) { cocok.add(k.id); break; }
      }
      if (cocok.size === 1) set('kategori_id', [...cocok][0]);
      else if (cocok.size > 1) hasil.catatan.push('Cocok ke lebih dari satu kategori: pilih manual.');
    }

    // keterangan: buang akun + penunjuknya
    let ket = s;
    const potongAkun = ketemu.map((k) => ({ i: k.mulai, j: k.akhir, kata: k.kata }));
    // rekonstruksi dari s asli (indeks sama dengan w karena panjang tetap)
    let out = '', pos = 0;
    for (const p of potongAkun.sort((a, b) => a.i - b.i)) {
      let i = p.i; const sebelum = s.slice(pos, i); const m = new RegExp('\\b' + esc(p.kata) + '\\s*$', 'i').exec(sebelum);
      if (p.kata && m && (PENUNJUK_ASAL.includes(p.kata) || p.kata === 'ke')) i = pos + m.index;
      out += s.slice(pos, i) + ' '; pos = p.j;
    }
    out += s.slice(pos); ket = out;
    ket = ket.replace(/\b(topup|top\s*up|isi\s*saldo|lunasi|pindah)\b/ig, ' ').replace(/\s+/g, ' ').replace(/\b(pakai|pake|via|dari|lewat|dengan|ke|rp)\s*$/i, '').trim();
    if (ket) set('keterangan', ket);
    return hasil;
  }


  // ---------- AI & Evaluasi: bahan untuk Gemini (angka dihitung di sini, Gemini hanya menjelaskan) ----------
  const bulatNaik = (n, k) => (n > 0 ? Math.ceil(n / k) * k : 0);
  const median = (arr) => { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  /** Hash stabil (kunci cache insight): urutan kunci objek tidak berpengaruh. */
  function kunciRingkasan(obj) {
    const rapi = (v) => Array.isArray(v) ? v.map(rapi) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = rapi(v[k]); return o; }, {}) : v;
    const s = JSON.stringify(rapi(obj)); let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(16) + '_' + s.length;
  }
  /**
   * Ringkasan angka bulan `ym` untuk Insight/Chat. Hanya angka dan nama kategori; tanpa transaksi mentah, saldo awal, atau nama akun.
   * opsi.ringkas = true → hanya periode, arus kas, dan per kategori (untuk Chat beberapa bulan).
   */
  function ringkasanAI(st, ym, hariIni, opsi) {
    hariIni = hariIni || tglWIB(new Date());
    const ang = anggaranBulan(ym, st, hariIni), ak = arusKas(st.transaksi, ym);
    const prev = tambahBulan(ym, -1), akPrev = arusKas(st.transaksi, prev), terpPrev = terpakaiPerKategori(st.transaksi, prev);
    const berjalan = hariIni.slice(0, 7) === ym, hariBulan = hariDalamBulan(ym);
    const hariBerjalan = berjalan ? Number(hariIni.slice(8, 10)) : hariBulan;
    const perKat = ang.baris.filter((b) => b.kelompok === 'ber_pagu' && (b.pagu !== null || b.terpakai > 0)).map((b) => {
      const o = { kategori_id: b.kategori_id, nama: b.nama, terpakai: b.terpakai, pagu: b.pagu, bulan_lalu: Math.max(0, terpPrev[b.kategori_id] || 0) };
      if (b.pagu !== null) { o.persen_pagu = Math.round(b.persen * 100); o.status = b.status; o.sisa = b.sisa; }
      return o;
    });
    const out = {
      periode: { bulan: ym, hari_berjalan: hariBerjalan, hari_dalam_bulan: hariBulan, sisa_hari: berjalan ? ang.sisaHari : 0, berjalan },
      arus_kas: { masuk_h: ak.masukH, masuk_s: ak.masukS, keluar: ak.keluar, selisih: ak.masukH - ak.keluar, masuk_h_bulan_lalu: akPrev.masukH, keluar_bulan_lalu: akPrev.keluar },
      per_kategori: perKat,
    };
    if (opsi && opsi.ringkas) return out;
    const r = ringkasSaldo(st.akun, st.transaksi), pg = pengamanCC(r, st.pengaturan && st.pengaturan.rasio_pengaman_cc);
    const katNama = {}; for (const k of st.kategori) katNama[k.id] = k.nama;
    const sumber = {};
    for (const t of hidup(st.transaksi)) if (t.jenis === 'pemasukan' && bulanWIB(t.tanggal) === ym) { const n = (katNama[t.kategori_id] || 'Lainnya') + (t.tag === 'S' ? ' (S)' : ' (H)'); sumber[n] = (sumber[n] || 0) + t.nominal; }
    const invest = ang.baris.find((b) => b.kelompok === 'investasi');
    const belumSaldo = hidup(st.akun).filter((a) => a.aktif !== false && a.tipe !== 'piutang' && !a.saldo_diisi).length;
    const asumsi = ang.baris.some((b) => b.kelompok === 'ber_pagu' && b.sumber_pagu === 'asumsi');
    const antBaru = hidup(st.antrean).filter((k) => k.status === 'baru').length;
    out.sumber_pemasukan = Object.keys(sumber).map((n) => ({ nama: n, nominal: sumber[n] }));
    out.total_pagu = { pagu: ang.totalPagu, terpakai: ang.totalTerpakai, persen: Math.round(ang.persenTotal * 100) };
    if (invest) out.investasi = { setoran: invest.realisasi || 0, target_setoran: invest.pagu || 0 };
    out.tagihan_kredit = r.tagihanKredit;
    out.pengaman_cc = { tagihan_cc_bca: pg.tagihan, rasio_likuid_per_tagihan: pg.rasioSekarang === null ? null : Math.round(pg.rasioSekarang * 10) / 10, ambang: pg.ambang, peringatan: pg.peringatan };
    out.proyeksi = berjalan && hariBerjalan > 0 ? { pengeluaran_akhir_bulan_perkiraan: Math.round(ak.keluar / hariBerjalan * hariBulan), dasar: 'rata-rata harian bulan ini × jumlah hari bulan' } : null;
    out.antrean_menunggu = antBaru;
    out.akun_tanpa_saldo_awal = belumSaldo;
    out.pagu_masih_asumsi = asumsi;
    out.data_belum_final = ang.belumFinal || antBaru > 0 || belumSaldo > 0 || asumsi;
    return out;
  }

  /**
   * Saran pagu (spek 2.4). Dihitung kode; AI hanya menjelaskan. Tidak ditulis ke Sheets (tidak ada sheet Saran_Pagu):
   * hasil dihitung saat kartu dibuka, pagu baru dibuat hanya saat pengguna menerima.
   */
  function saranPagu(st, hariIni) {
    hariIni = hariIni || tglWIB(new Date());
    const peng = st.pengaturan || {}, minHari = peng.min_hari_saran || 28, kelipatan = peng.kelipatan_saran || 50000, nBulan = peng.jendela_saran_bulan || 3;
    const semua = hidup(st.transaksi).filter((t) => t.jenis !== 'penyesuaian');
    if (!semua.length) return { aktif: false, alasan: 'belum_ada_data', hariTerkumpul: 0, minHari, sisaHari: minHari };
    const pertama = tglWIB(semua.reduce((m, t) => (Date.parse(t.tanggal) < Date.parse(m) ? t.tanggal : m), semua[0].tanggal));
    const hari = selisihHari(pertama, hariIni);
    if (hari < minHari) return { aktif: false, alasan: 'data_kurang', hariTerkumpul: hari, minHari, sisaHari: minHari - hari, pertama };
    const berjalan = hariIni.slice(0, 7), bulan = [];
    for (let i = nBulan; i >= 1; i--) { const ym = tambahBulan(berjalan, -i); if (pertama <= ym + '-01') bulan.push(ym); }
    const mode = bulan.length ? 'bulan_penuh' : 'skala_28_hari';
    const dari = mode === 'bulan_penuh' ? bulan[0] + '-01' : tambahHari(hariIni, -27);
    const sampai = mode === 'bulan_penuh' ? tambahHari(bulan[bulan.length - 1] + '-01', hariDalamBulan(bulan[bulan.length - 1]) - 1) : hariIni;
    const katList = hidup(st.kategori).filter((k) => k.jenis === 'pengeluaran' && k.kelompok === 'ber_pagu');
    const dalam = (t) => { const w = tglWIB(t.tanggal); return w >= dari && w <= sampai; };
    const baris = [], besar = [];
    for (const k of katList) {
      const trx = semua.filter((t) => t.kategori_id === k.id && (t.jenis === 'pengeluaran' || t.jenis === 'refund') && !t.tidak_rutin && dalam(t));
      const net = (arr) => Math.max(0, arr.reduce((s, t) => s + (t.jenis === 'refund' ? -t.nominal : t.nominal), 0));
      let perBulan;
      if (mode === 'bulan_penuh') perBulan = bulan.map((ym) => net(trx.filter((t) => bulanWIB(t.tanggal) === ym)));
      else perBulan = [Math.round(net(trx) * (30.4375 / 28))];
      const med = median(perBulan), rata = perBulan.length ? Math.round(perBulan.reduce((a, b) => a + b, 0) / perBulan.length) : 0;
      const p = paguBerlaku(st.anggaran, k.id, berjalan);
      const saran = med > 0 ? bulatNaik(Math.round(med), kelipatan) : null;
      baris.push({ kategori_id: k.id, nama: k.nama, pagu_sekarang: p ? p.pagu : null, sumber_pagu: p ? p.sumber_pagu : '', saran, median: Math.round(med), rata_rata: rata, per_bulan: perBulan });
      trx.filter((t) => t.jenis === 'pengeluaran').sort((a, b) => b.nominal - a.nominal).slice(0, 10)
        .forEach((t) => besar.push({ id: t.id, kategori_id: k.id, tanggal: tglWIB(t.tanggal), nominal: t.nominal, keterangan: String(t.keterangan || '').slice(0, 40) }));
    }
    const belumFinal = hidup(st.antrean).some((k) => { if (k.status !== 'baru') return false; const w = String(k.tanggal_transaksi || k.diterima_at || '').slice(0, 10); return w >= dari && w <= sampai; });
    return { aktif: true, mode, jendela: mode === 'bulan_penuh' ? bulan[0] + '..' + bulan[bulan.length - 1] : '28 hari terakhir (diskalakan ke 30,4 hari)', dari, sampai, bulan, hariTerkumpul: hari, minHari, baris, transaksi_besar: besar, belumFinal };
  }
  /** Terima saran pagu: baris Anggaran baru untuk bulan berjalan (pagu berversi), sumber 'saran_ai'. */
  function terimaSaranPagu(anggaran, kategoriId, ym, saran, ctx) {
    const r = ubahPagu(anggaran, kategoriId, ym, saran, ctx); r.sumber_pagu = 'saran_ai'; return r;
  }
  /** Tandai/lepas transaksi sebagai tidak rutin (mengecualikan dari Saran pagu; tetap memotong pagu bulan berjalan). */
  function setTidakRutin(transaksi, id, nilai, ctx) {
    const t = transaksi.find((x) => x.id === id && !x.deleted); if (!t) return null;
    t.tidak_rutin = !!nilai; t.updated_at = isoWIB(ctx && ctx.now); t.rev = (t.rev || 1) + 1; return t;
  }
  /** Bahan Chat: ringkasan bulan terpilih + maks 300 transaksi (terbaru dulu), keterangan ≤ 40 huruf. Tanpa nomor rekening, saldo awal, atau log. */
  function bahanChat(st, periode, hariIni, maks) {
    hariIni = hariIni || tglWIB(new Date()); maks = maks || 300;
    const ini = hariIni.slice(0, 7), bulan = periode === 'bulan_lalu' ? [tambahBulan(ini, -1)] : periode === 'tiga_bulan' ? [tambahBulan(ini, -2), tambahBulan(ini, -1), ini] : [ini];
    const dari = bulan[0] + '-01', sampai = tambahHari(bulan[bulan.length - 1] + '-01', hariDalamBulan(bulan[bulan.length - 1]) - 1);
    const akunNama = {}, katNama = {};
    for (const a of st.akun) akunNama[a.id] = a.nama; for (const k of st.kategori) katNama[k.id] = k.nama;
    const semua = hidup(st.transaksi).filter((t) => { const w = tglWIB(t.tanggal); return w >= dari && w <= sampai; }).sort((a, b) => Date.parse(b.tanggal) - Date.parse(a.tanggal));
    const transaksi = semua.slice(0, maks).map((t) => ({ tanggal: tglWIB(t.tanggal), jenis: t.jenis, nominal: t.nominal, kategori: katNama[t.kategori_id] || '', akun: akunNama[t.akun_id] || '', keterangan: String(t.keterangan || '').replace(/\s+/g, ' ').trim().slice(0, 40) }));
    const ringkasan = bulan.length === 1 ? ringkasanAI(st, bulan[0], hariIni) : { bulan: bulan.map((ym) => ringkasanAI(st, ym, hariIni, { ringkas: true })) };
    return { periode, dari, sampai, ringkasan, transaksi, total_transaksi: semua.length, terpotong: semua.length > transaksi.length };
  }

  return {
    tglWIB, bulanWIB, hariDalamBulan, tambahBulan, selisihHari, tambahHari, isoWIB, isoDariTanggal, buatId, hidup,
    dataAwal, AKUN_AWAL, KATEGORI_AWAL, PAGU_ASUMSI,
    saldoAkun, ringkasSaldo, pengamanCC,
    validasiTransaksi, peringatanSaldo, barisTransaksi, buatTransfer, biayaRute, kelompokIds, tandaiHapus,
    paguBerlaku, statusPagu, terpakaiPerKategori, anggaranBulan, ubahPagu, arusKas,
    sesuaikanSaldo, aturSaldoAwal, pengingatSaldo, bergeserPenyesuaian, ringkasTarget,
    siklusCC, nominalAutodebet, buatKartuAutodebet,
    kurangKartu, bisaUbahJenisKartu, ubahJenisKartu, kartuSerupa, terapkanKategoriSerupa, bisaSetujuSatuKetuk, layakSetujuiSemua, ringkasSetujuiSemua, setujuiKartu, sebagianSetuju, abaikanKartu,
    buatTagihanManual, kartuAutodebetMenunggu, lengkapiDataAwal, terapkanUbah, ubahKartu, merchantKartu, merchantTransaksi, catatanMerchant, cariBelanjaAsal, buktiGabungan,
    sumberKartu, ringkasSumber, daftarAntrean, akunUntuk, bisaUbahKategori, bisaNonaktifKategori, tambahKategori, gantiNamaKategori, setAktifKategori, galatNamaKategori,
    parseKetikCepat,
    kunciRingkasan, ringkasanAI, saranPagu, terimaSaranPagu, setTidakRutin, bahanChat,
  };
});
