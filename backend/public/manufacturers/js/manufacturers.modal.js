import { uiAlert, uiConfirm } from '/public/includes/js/centerDialogs.js';
export {
  openManufacturerModal,
  closeManufacturerModal,
  fillManufacturerForm,
  initManufacturerModal,
} from './modalManufacturers.js';

export function showMessage(message) {
  uiAlert(message);
}

export function confirmDelete(message) {
  return uiConfirm(message);
}
