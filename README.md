# Senandung

Pemutar musik pribadi. Lagu disimpan di dalam browser perangkatmu (IndexedDB), tidak dikirim ke server mana pun, dan bisa diputar offline.

- MP3, M4A, FLAC, OGG, Opus, WAV (tergantung dukungan browser)
- Judul, artis, album, dan cover dibaca dari file
- Beranda dengan lagu terakhir diputar dan pilihan cepat
- Album, artis, playlist, favorit, pencarian
- Antrean, acak, ulangi, timer tidur
- Lirik berjalan dari file `.lrc` bernama sama dengan lagunya
- Kontrol di layar kunci, latar mengikuti cover, geser cover untuk pindah lagu

## Menjalankan di komputer

```sh
python3 -m http.server 8000
```

Buka http://localhost:8000. Tidak ada proses build.

## Memasang di HP

1. Di GitHub: Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.
2. Buka alamat Pages-nya di HP.
3. Android (Chrome): menu ⋮ → Tambahkan ke layar utama. iPhone (Safari): Bagikan → Tambah ke Layar Utama.

Lagu tersimpan per perangkat dan per alamat. Menghapus data situs di browser juga menghapus lagunya, jadi simpan file aslinya.

## Isi

| File | Isi |
| --- | --- |
| `app.js` | Tampilan, pemutar, tombol |
| `import.js` | Membaca tag, cover, lirik |
| `db.js` | Penyimpanan |
| `sw.js` | Dukungan offline |
| `vendor/` | [music-metadata](https://github.com/Borewit/music-metadata) (MIT) dibundel esbuild |
