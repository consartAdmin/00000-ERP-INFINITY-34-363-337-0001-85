export const state = {
  manualItems: [],
  labelParametersPresets: [],
  priceTables: [],
  currentPriceId: null,
  selectedProduct: null,
  loading: false,
  sort: { column: '', direction: 'asc' },
};

export function resetSelectedProduct() {
  state.selectedProduct = null;
}

