import { Router } from "express";

const router = Router();
const getApiBaseUrl = () => (
  process.env.RECOMMENDATION_API_URL
  || "https://jajantimes-rekomendation-api.onrender.com"
).replace(/\/+$/, "");

router.get("/products", async (_req, res) => {
  try {
    const response = await fetch(`${getApiBaseUrl()}/products`, {
      signal: AbortSignal.timeout(60000),
    });
    const data = await response.json();

    if (!response.ok || !Array.isArray(data.products)
      || !data.products.every((product) => typeof product === "string")) {
      console.error("Recommendation products upstream error:", response.status, data);
      return res.status(502).json({
        success: false,
        message: "Daftar produk rekomendasi sedang tidak dapat dimuat.",
      });
    }

    return res.json({ success: true, products: data.products });
  } catch (error) {
    console.error("Fetch recommendation products error:", error);
    return res.status(502).json({
      success: false,
      message: "Daftar produk rekomendasi sedang tidak dapat dimuat.",
    });
  }
});

router.post("/recommend", async (req, res) => {
  const { cart, use_genai: useGenai = true } = req.body ?? {};
  if (
    !Array.isArray(cart)
    || cart.length === 0
    || !cart.every((product) => typeof product === "string" && product.trim())
    || typeof useGenai !== "boolean"
  ) {
    return res.status(400).json({
      success: false,
      message: "Pilih minimal satu produk untuk mendapatkan rekomendasi.",
    });
  }

  try {
    const response = await fetch(`${getApiBaseUrl()}/recommend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cart, use_genai: useGenai }),
      signal: AbortSignal.timeout(60000),
    });
    const data = await response.json();

    if (!response.ok) {
      console.error("Recommendation upstream error:", response.status, data);
      return res.status(response.status === 422 ? 422 : 502).json({
        success: false,
        message: typeof data.detail === "string"
          ? data.detail
          : "Permintaan rekomendasi tidak dapat diproses.",
      });
    }

    return res.json({ success: true, ...data });
  } catch (error) {
    console.error("Create product recommendation error:", error);
    return res.status(502).json({
      success: false,
      message: "Rekomendasi produk sedang tidak dapat dibuat.",
    });
  }
});

export default router;
