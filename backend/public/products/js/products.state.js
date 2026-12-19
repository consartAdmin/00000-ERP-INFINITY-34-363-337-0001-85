// ╔══════════════════════════════════════════════════════════════════════╗
// ║ products.state.js — Estado do módulo de produtos                    ║
// ║ CONSART ERP | ESM                                                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const state = {
  page: 1,
  limit: 50,
  q: '',

  // Ordenação no servidor (?sort=&dir=). Padrão igual ao antigo: código decrescente.
  sort: 'product_code',
  dir: 'desc',
  sorter: null,
  loading: false,
  aborter: null,

  // appFeature PRODUCT_SEARCH_IMAGE_MODE (IMAGE_HIDE → false)
  showImages: true,

  // appFeature PRODUCT_LOCATIONS (LOCATIONS_DISABLED → false)
  showLocations: true,

  filters: {
    status: '',
    manufacturer_id: '',
    supplier_id: '',
    group_id: '',
    subgroup_id: '',
    family_id: '',
  },
};