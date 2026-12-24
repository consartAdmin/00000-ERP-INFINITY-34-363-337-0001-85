// ╔════════════════════════════════════════════════════════════════════╗
// ║ fiscalClassificationV2.index.js — ponto de entrada do módulo       ║
// ║ Mantém a mesma API pública do antigo fiscalClassificationV2Api.js  ║
// ╚════════════════════════════════════════════════════════════════════╝

import { list, getById, listByIds } from './fiscalClassificationV2Query.repository.js';
import { create } from './fiscalClassificationV2Create.repository.js';
import { update, setActive } from './fiscalClassificationV2Update.repository.js';

export { list, getById, listByIds, create, update, setActive };

export default { list, getById, listByIds, create, update, setActive };
