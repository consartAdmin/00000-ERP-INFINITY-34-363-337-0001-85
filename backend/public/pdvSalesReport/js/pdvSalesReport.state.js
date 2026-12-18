import { DEFAULT_TAB } from './pdvSalesReport.config.js';

const state = {
  reportData: null,
  currentTab: DEFAULT_TAB,
  page: 1,
  pageSize: 50
};

export const getReportData = () => state.reportData;
export const setReportData = (data) => { state.reportData = data; };
export const getCurrentTab = () => state.currentTab;
export const setCurrentTab = (tab) => { state.currentTab = tab; state.page = 1; };
export const getPaging = () => ({ page: state.page, pageSize: state.pageSize });
export const setPage = (page) => { state.page = Math.max(1, Number(page) || 1); };
export const setPageSize = (size) => { state.pageSize = Number(size) || 50; state.page = 1; };
