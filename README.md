# Jajan Times API

## Midtrans Snap

Checkout online memakai Midtrans Snap. Simpan kredensial hanya di environment backend; jangan gunakan atau commit server key di frontend.

Tambahkan konfigurasi berikut ke file `.env` backend:

```env
MIDTRANS_MODE=sandbox
MIDTRANS_SERVER_KEY=SB-Mid-server-your-key
MIDTRANS_SIGNATURE_KEY=your-sandbox-signature-secret-key
CUSTOMER_FRONTEND_URL=http://localhost:5174
```

Gunakan Server Key dan Signature Secret Key dari dashboard Sandbox untuk pengembangan. Server Key perlu izin **Snap Checkout: Write** untuk membuat sesi pembayaran dan **Core API: Read** untuk memeriksa status transaksi. `MIDTRANS_SIGNATURE_KEY` adalah Signature Secret Key dan digunakan untuk memverifikasi notifikasi webhook. Untuk produksi, gunakan key dari environment produksi dan set `MIDTRANS_MODE=production`. Pastikan URL frontend pelanggan yang dapat diakses pengguna disetel melalui `CUSTOMER_FRONTEND_URL`. URL ini juga digunakan sebagai tujuan kembali dari Midtrans, sehingga jangan isi dengan URL dashboard admin. `FRONTEND_URL` masih didukung sebagai nama konfigurasi lama.

Atur `VITE_API_URL` pada environment build frontend ke URL backend jika backend tidak berjalan di `http://localhost:3000`. Origin dari `CUSTOMER_FRONTEND_URL` diizinkan oleh CORS backend.

Jalankan migrasi database setelah backend dikonfigurasi:

```sh
npm run migrate:up
```

Set URL notifikasi pembayaran di dashboard Midtrans ke:

```text
https://your-api-domain/api/payments/midtrans/notification
```

Endpoint checkout `POST /api/orders` menerima `customerName`, `phone`, `notes`, `paymentMethod` (`midtrans` atau `cash`), dan `items` berupa daftar `{ "productId": 1, "quantity": 2 }`. Harga dan ketersediaan produk selalu diambil ulang dari database. Pilihan pembayaran online akan mengembalikan `order.redirectUrl` untuk membuka halaman pembayaran Snap.

Midtrans mengirim status pembayaran ke endpoint notifikasi. Status pesanan tidak ditetapkan dari redirect browser; backend memverifikasi signature notifikasi sebelum memperbarui status. `GET /api/orders/:orderNumber` menyediakan status pesanan untuk halaman konfirmasi.

## Hak akses API

Otorisasi diperiksa oleh backend pada setiap endpoint yang memerlukan akun staf. Mengubah endpoint dari frontend atau memanggil API secara langsung tidak melewati pemeriksaan role.

| Hak akses | Admin | Kasir | Publik |
| --- | --- | --- | --- |
| Melihat produk dan kategori | Ya | Ya | Ya |
| Membuat/mengubah/menghapus produk, kategori, dan stok | Ya | Tidak | Tidak |
| Melihat semua order beserta data pelanggan, item, pembayaran, dan status | Ya | Ya | Tidak |
| Mencatat order di tempat melalui `POST /api/orders/pos` | Ya | Ya | Tidak |
| Mengonfirmasi pembayaran tunai dan mengubah status order | Ya | Ya | Tidak |
| Membuat checkout pelanggan melalui `POST /api/orders` | Ya | Ya | Ya |
| Melihat status order melalui `GET /api/orders/:orderNumber` | Ya | Ya | Ya |

Dashboard admin dan kasir mengambil semua antrean order dari `GET /api/orders` menggunakan token login. Pembayaran tunai dapat dikonfirmasi melalui `PATCH /api/orders/:orderNumber/payment`; setelah pembayaran berstatus lunas, staf dapat memindahkan status secara berurutan melalui `PATCH /api/orders/:orderNumber/status` dengan body `{ "status": "processing" }`, lalu `ready`, kemudian `completed`. Order selesai tetap muncul pada riwayat order. Endpoint staf tersebut hanya menerima token admin atau kasir. Operasi katalog dan stok hanya menerima token admin. Endpoint checkout dan status order publik dibatasi pada alur pelanggan; endpoint status hanya mengembalikan ringkasan status, bukan data pelanggan atau daftar item.

## Rekomendasi produk

Frontend pelanggan memakai `GET /api/recommendations/products` dan `POST /api/recommendations/recommend` pada backend sebagai proxy ke API rekomendasi. URL upstream dapat diubah lewat `RECOMMENDATION_API_URL`; nilai default-nya adalah `https://jajantimes-rekomendation-api.onrender.com`.

Jalankan `npm run migrate:up` untuk memasukkan nama produk dari katalog rekomendasi ke database. Produk impor ditandai belum tersedia dan harganya belum diatur sampai admin melengkapi data tersebut melalui dashboard, sehingga tidak dapat dipesan dengan harga nol.
