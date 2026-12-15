# Jajan Times API

## Midtrans Snap

Checkout online memakai Midtrans Snap. Simpan kredensial hanya di environment backend; jangan gunakan atau commit server key di frontend.

Tambahkan konfigurasi berikut ke file `.env` backend:

```env
MIDTRANS_MODE=sandbox
MIDTRANS_SERVER_KEY=SB-Mid-server-your-key
FRONTEND_URL=http://localhost:5173
```

Gunakan server key sandbox dari dashboard Midtrans untuk pengembangan. Untuk produksi, set `MIDTRANS_MODE=production` dan gunakan server key produksi. Pastikan frontend dapat diakses melalui `FRONTEND_URL`.

Atur `VITE_API_URL` pada environment build frontend ke URL backend jika backend tidak berjalan di `http://localhost:3000`. Origin dari `FRONTEND_URL` diizinkan oleh CORS backend.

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
