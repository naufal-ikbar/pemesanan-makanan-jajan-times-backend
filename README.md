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

Dashboard admin dan kasir mengambil antrean order dari `GET /api/orders` menggunakan token login. Endpoint staf tersebut mengembalikan data pelanggan, item, pembayaran, dan status pesanan. Pembayaran tunai dapat dikonfirmasi melalui `PATCH /api/orders/:orderNumber/payment`; setelah pembayaran berstatus lunas, staf dapat memindahkan status secara berurutan dengan `PATCH /api/orders/:orderNumber/status` dan body `{ "status": "processing" }`, lalu `ready`, kemudian `completed`. Order selesai akan muncul pada riwayat order selesai. Kedua endpoint pengelolaan hanya menerima token admin atau kasir.
