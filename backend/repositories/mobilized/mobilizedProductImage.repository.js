// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilizedProductImage.repository.js — foto do produto pelo SKU     ║
// ║ Último recurso da foto do item: imagem do cadastro do produto      ║
// ║ (productsImages), quando o SKU do item é o código de um produto.   ║
// ╚════════════════════════════════════════════════════════════════════╝

import { safeStr } from './mobilized.sanitizers.js';
import { q } from './mobilized.utils.js';

const TB_IMAGES = 'public."productsImages"';

/** { image_url, image_path } da imagem principal do produto (product_code = SKU) ou null. */
export async function getProductImageBySku(sku) {
  const code = safeStr(sku, 80);
  if (!code) return null;
  const res = await q(
    `SELECT img.image_url, img.image_path
       FROM ${TB_IMAGES} img
      WHERE img.product_code = $1
        AND img.is_active IS TRUE
        AND (COALESCE(img.image_path, '') <> '' OR COALESCE(img.image_url, '') <> '')
      ORDER BY (img.barcode_id IS NULL) DESC, img.is_primary DESC,
               img.position ASC, img.product_image_id ASC
      LIMIT 1`,
    [code]
  );
  return res.rows[0] || null;
}
