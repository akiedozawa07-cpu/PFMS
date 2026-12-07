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
    let totalLikuid = 0, tagihanKredit = 0; const perAkun = {};
    for (const a of hidup(akunList).filter((x) => x.aktif !== false)) {
      const s = saldoAkun(a, transaksi, sampai); perAkun[a.id] = s;
      if (a.tipe === 'likuid') totalLikuid += s; else if (a.tipe === 'kredit') tagihanKredit += Math.max(0, -s);
    }
    return { totalLikuid, tagihanKredit, perAkun };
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
    for (const k of hidup(st.kategori).filter((x) => x.jenis === 'pengeluaran' && x.aktif !== false)) {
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

  // ---------- Antrean ----------
  const jenisKartu = (k) => k.template === 'terjadwal_autodebet';
  function kurangKartu(k) {
    const m = [];
    if (!(k.nominal > 0)) m.push('nominal'); if (!k.akun_id) m.push('akun');
    // Refund: kategori diwarisi dari belanja asal oleh pembaca email; bila tidak ketemu, dipilih di kartu (spek 4.5).
    if ((k.jenis === 'pengeluaran' || k.jenis === 'refund') && !k.kategori_id) m.push('kategori');
    if (k.jenis === 'transfer' && !k.akun_tujuan_id) m.push('akun_tujuan');
    if (k.jenis === 'pemasukan' && (!k.kategori_id || !k.tag)) m.push(!k.kategori_id ? 'sumber' : 'tag');
    return m;
  }
  /**
   * Kartu email boleh dipindah antara Pengeluaran dan Transfer (mis. transfer myBCA/Flip ke rekening sendiri).
   * Tidak untuk kartu Autodebet, Refund, Pemasukan, atau kartu dari akun kredit (transfer hanya dari akun likuid).
   */
  function bisaUbahJenisKartu(k, akunList) {
    if (!k || k.status !== 'baru' || jenisKartu(k) || (k.jenis !== 'pengeluaran' && k.jenis !== 'transfer')) return false;
    const a = (akunList || []).find((x) => x.id === k.akun_id);
    return !a || a.tipe === 'likuid';
  }
  /** Pengeluaran ↔ Transfer. Kategori dikosongkan untuk Transfer; akun tujuan dikosongkan untuk Pengeluaran. */
  function ubahJenisKartu(k, jenis, ctx) {
    if (jenis !== 'pengeluaran' && jenis !== 'transfer') return false;
    if (k.jenis === jenis) return true;
    k.jenis = jenis;
    if (jenis === 'transfer') k.kategori_id = ''; else k.akun_tujuan_id = '';
    k.kurang = kurangKartu(k); k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1;
    return true;
  }
  const normKet = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  /** Kartu Pengeluaran lain yang masih menunggu, berketerangan (merchant/penerima) sama, dan belum berkategori. */
  function kartuSerupa(k, antrean) {
    const n = normKet(k.keterangan);
    if (!n || k.jenis !== 'pengeluaran') return [];
    return (antrean || []).filter((x) => x !== k && x.id !== k.id && !x.deleted && x.status === 'baru' && !jenisKartu(x)
      && x.jenis === 'pengeluaran' && !x.kategori_id && normKet(x.keterangan) === n);
  }
  /** Terapkan kategori kartu k ke kartu serupa. Hasil: jumlah kartu yang diubah. */
  function terapkanKategoriSerupa(k, antrean, ctx) {
    if (!k.kategori_id) return 0;
    const daftar = kartuSerupa(k, antrean);
    daftar.forEach((x) => { x.kategori_id = k.kategori_id; x.kurang = kurangKartu(x); x.updated_at = isoWIB(ctx && ctx.now); x.rev = (x.rev || 1) + 1; });
    return daftar.length;
  }
  /** Satu ketuk: hanya kartu lengkap, tanpa tanda duplikat, bukan terjadwal. */
  function bisaSetujuSatuKetuk(k) { return k.status === 'baru' && kurangKartu(k).length === 0 && !k.tanda_duplikat && !jenisKartu(k) && k.template !== 'terjadwal'; }
  function layakSetujuiSemua(kartu) { return kartu.filter((k) => !k.deleted && bisaSetujuSatuKetuk(k)); }
  function ringkasSetujuiSemua(kartu) { const l = layakSetujuiSemua(kartu); return { jumlah: l.length, total: l.reduce((s, k) => s + k.nominal, 0) }; }
  /** Kartu -> baris transaksi (transfer dapat admin). Autodebet wajib opsi.konfirmasiTerdebet === true. */
  function setujuiKartu(k, ctx, opsi) {
    opsi = opsi || {};
    if (k.status !== 'baru') return { ok: false, galat: ['Kartu sudah diputuskan.'] };
    const kurang = kurangKartu(k); if (kurang.length) return { ok: false, galat: ['Lengkapi dulu: ' + kurang.join(', ')] };
    if (jenisKartu(k) && opsi.konfirmasiTerdebet !== true) return { ok: false, galat: ['Konfirmasi dulu bahwa saldo BCA sudah berkurang.'], perluKonfirmasi: true };
    if (k.tanda_duplikat && !opsi.tetapCatat) return { ok: false, galat: ['Kartu bertanda mungkin duplikat: pilih Gabung atau Tetap catat.'] };
    const asal = jenisKartu(k) ? 'terjadwal' : 'email';
    let baris;
    if (k.jenis === 'transfer') {
      const r = buatTransfer({ tanggal: k.tanggal_transaksi, nominal: k.nominal, akun_id: k.akun_id, akun_tujuan_id: k.akun_tujuan_id, biaya_admin: k.biaya_admin || 0, keterangan: k.keterangan, asal }, ctx);
      if (!r.ok) return r; baris = r.baris;
    } else {
      const v = validasiTransaksi({ jenis: k.jenis, nominal: k.nominal, akun_id: k.akun_id, kategori_id: k.kategori_id, tag: k.tag }, ctx.akunList); if (!v.ok) return { ok: false, galat: v.galat };
      baris = [barisTransaksi({ jenis: k.jenis, tanggal: k.tanggal_transaksi, nominal: k.nominal, akun_id: k.akun_id, kategori_id: k.kategori_id, tag: k.jenis === 'pemasukan' ? k.tag : '', keterangan: k.keterangan || '', asal, ref_no: k.ref_no || '', ref_kunci: k.ref_kunci || '' }, ctx)];
      // Biaya admin di email Pengeluaran (mis. BI FAST ke orang lain, Shopee digital) → baris Biaya Admin terhubung, seperti transfer.
      const adm = Number(k.biaya_admin) || 0;
      if (k.jenis === 'pengeluaran' && adm > 0) {
        if (!Number.isInteger(adm)) return { ok: false, galat: ['Biaya admin tidak valid.'] };
        baris.push(barisTransaksi({ jenis: 'pengeluaran', tanggal: k.tanggal_transaksi, nominal: adm, akun_id: k.akun_id, kategori_id: 'kat_biayaadmin', keterangan: 'Biaya admin', induk_id: baris[0].id, asal }, Object.assign({}, ctx, { id: buatId('trx', ((ctx && ctx.now) || Date.now()) + 1) })));
      }
    }
    baris.forEach((b) => { b.antrean_id = k.id; });
    return { ok: true, baris, statusKartu: 'disetujui', transaksiId: baris[0].id };
  }
  function sebagianSetuju(k, transaksiId, ctx) { k.status = 'disetujui'; k.transaksi_id = transaksiId; k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; }
  function abaikanKartu(k, abaikan, ctx) { k.status = abaikan ? 'diabaikan' : 'baru'; k.updated_at = isoWIB(ctx && ctx.now); k.rev = (k.rev || 1) + 1; }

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
        if (k.deleted || k.sistem || k.jenis !== jenisKat) continue;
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

  return {
    tglWIB, bulanWIB, hariDalamBulan, tambahBulan, selisihHari, tambahHari, isoWIB, isoDariTanggal, buatId, hidup,
    dataAwal, AKUN_AWAL, KATEGORI_AWAL, PAGU_ASUMSI,
    saldoAkun, ringkasSaldo, pengamanCC,
    validasiTransaksi, peringatanSaldo, barisTransaksi, buatTransfer, biayaRute, kelompokIds, tandaiHapus,
    paguBerlaku, statusPagu, terpakaiPerKategori, anggaranBulan, ubahPagu, arusKas,
    sesuaikanSaldo, aturSaldoAwal, pengingatSaldo, bergeserPenyesuaian, ringkasTarget,
    siklusCC, nominalAutodebet, buatKartuAutodebet,
    kurangKartu, bisaUbahJenisKartu, ubahJenisKartu, kartuSerupa, terapkanKategoriSerupa, bisaSetujuSatuKetuk, layakSetujuiSemua, ringkasSetujuiSemua, setujuiKartu, sebagianSetuju, abaikanKartu,
    parseKetikCepat,
  };
});
