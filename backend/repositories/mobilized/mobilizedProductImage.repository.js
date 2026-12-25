// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilizedProductImage.repository.js — foto do produto pelo SKU     ║
// ║ Item do mobilizado sem foto enviada: usa a imagem do cadastro do   ║
// ║ produto (productsImages, GCS), a mesma da Edição de Produtos.      ║
// ╚════════════════════════════════════════════════════════════════════╝

import { safeStr } from './mobilized.sanitizers.js';
import { q } from './mobilized.utils.js';

const TB_IMAGES = 'public."productsImages"';

/** URL da imagem principal do produto (product_code = SKU do item) ou null. */
export async function getProductImageUrlBySku(sku) {
  const code = safeStr(sku, 80);
  if (!code) return null;
  const res = await q(
    `SELECT img.image_url
       FROM ${TB_IMAGES} img
      WHERE img.product_code = $1
        AND img.is_active IS TRUE
        AND COALESCE(img.image_url, '') <> ''
      ORDER BY (img.barcode_id IS NULL) DESC, img.is_primary DESC,
               img.position ASC, img.product_image_id ASC
      LIMIT 1`,
    [code]
  );
  return res.rows[0]?.image_url || null;
}
