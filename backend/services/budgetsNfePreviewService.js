// ╔══════════════════════════════════════════════════════════════════════╗
// ║ backend/services/budgetsNfePreviewService.js                         ║
// ║ ✅ Monta XML temporário a partir do orçamento                        ║
// ║ ✅ Usa o layout oficial do danfeConsartService                       ║
// ║ ✅ Não transmite para PlugNotas ou SEFAZ                             ║
// ║ ✅ Não utiliza ou consome número fiscal                              ║
// ║ ✅ Marca o PDF como SEM VALOR FISCAL                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { aplicarTextosLegaisSimples } from '../repositories/nfe/nfe.textosLegais.js';
import {
    buildNFeFromOrder,
} from '../repositories/nfe/nfe.index.js';

import {
    generateDanfeFromXml,
} from './danfeConsartService.js';

import {
    request as nfeApiRequest,
} from '../repositories/nfeApi/nfeApiClient.repository.js';

import {
    isEmitenteSemIbsCbs,
    removerIbsCbsDaNota,
} from '../repositories/nfe/nfe.reformaTributaria.js';

function escapeXml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

function digits(value) {
    return String(value ?? '')
        .replace(/\D/g, '');
}

function decimal(
    value,
    decimals = 2
) {
    const parsed = Number(value);

    return Number.isFinite(parsed)
        ? parsed.toFixed(decimals)
        : Number(0).toFixed(decimals);
}

function calculateItemValues(item) {
    const quantity = Number(
        item.quantidade?.comercial ??
        item.quantidade ??
        0
    );

    const unitPrice = Number(
        item.valorUnitario?.comercial ??
        item.valorUnitario ??
        0
    );

    const grossValue = Number(
        item.valor ??
        quantity * unitPrice
    );

    const discount = Number(
        item.valorDesconto || 0
    );

    const total = Number(
        item.valorTotal ??
        Math.max(
            0,
            grossValue - discount
        )
    );

    return {
        quantity,
        unitPrice,
        grossValue,
        discount,
        total,
    };
}

function buildAddressXml(
    tag,
    address = {}
) {
    return `
    <${tag}>
      <xLgr>${escapeXml(
        address.logradouro ||
        'NÃO INFORMADO'
    )}</xLgr>

      <nro>${escapeXml(
        address.numero ||
        'S/N'
    )}</nro>

      ${address.complemento
            ? `<xCpl>${escapeXml(address.complemento)}</xCpl>`
            : ''
        }

      <xBairro>${escapeXml(
            address.bairro ||
            'CENTRO'
        )}</xBairro>

      <cMun>${escapeXml(
            address.codigoCidade ||
            address.codigoMunicipio ||
            ''
        )}</cMun>

<xMun>${escapeXml(
            address.descricaoCidade ||
            address.cidade ||
            address.municipio ||
            address.nomeCidade ||
            ''
        )}</xMun>

      <UF>${escapeXml(
            address.estado ||
            address.uf ||
            ''
        )}</UF>

      <CEP>${digits(
            address.cep
        )}</CEP>

      <cPais>1058</cPais>
      <xPais>BRASIL</xPais>

      ${address.telefone
            ? `<fone>${digits(address.telefone)}</fone>`
            : ''
        }
    </${tag}>
  `;
}

function buildIssuerXml(
    issuer = {}
) {
    const cnpj = digits(
        issuer.cpfCnpj ||
        process.env.EMPRESA_CNPJ
    );

    const fromApi =
        issuer.origem === 'NFE_API';

    // Dados vindos da NF-e API valem como estão: não completa com o .env
    const env = (name) =>
        fromApi
            ? ''
            : (process.env[name] || '');

    const address = {
        logradouro:
            issuer.endereco?.logradouro ||
            env('EMPRESA_LOGRADOURO') ||
            'NÃO INFORMADO',

        numero:
            issuer.endereco?.numero ||
            env('EMPRESA_NUMERO') ||
            'S/N',

        complemento:
            issuer.endereco?.complemento ||
            env('EMPRESA_COMPLEMENTO') ||
            '',

        bairro:
            issuer.endereco?.bairro ||
            env('EMPRESA_BAIRRO') ||
            'CENTRO',

        codigoCidade:
            issuer.endereco?.codigoCidade ||
            env('EMPRESA_CODIGO_IBGE') ||
            '',

        cidade:
            issuer.endereco?.cidade ||
            env('EMPRESA_CIDADE') ||
            '',

        estado:
            issuer.endereco?.estado ||
            issuer.endereco?.uf ||
            env('EMPRESA_UF') ||
            '',

        cep:
            issuer.endereco?.cep ||
            env('EMPRESA_CEP') ||
            '',

        telefone:
            issuer.endereco?.telefone ||
            env('EMPRESA_TELEFONE') ||
            '',
    };

    const ie = String(
        issuer.inscricaoEstadual ||
        env('EMPRESA_IE')
    ).trim();

    return `
    <emit>
      <CNPJ>${cnpj}</CNPJ>

      <xNome>${escapeXml(
        issuer.razaoSocial ||
        process.env.EMPRESA_RAZAO ||
        'EMITENTE'
    )}</xNome>

      <xFant>${escapeXml(
        issuer.nomeFantasia ||
        process.env.EMPRESA_FANTASIA ||
        issuer.razaoSocial ||
        'EMITENTE'
    )}</xFant>

      ${buildAddressXml(
        'enderEmit',
        address
    )}

      <IE>${/^ISENTO$/i.test(ie)
            ? 'ISENTO'
            : digits(ie)
        }</IE>

      <CRT>${escapeXml(
        issuer.regimeTributario ||
        env('EMPRESA_CRT') ||
        '3'
    )}</CRT>
    </emit>
  `;
}

function buildRecipientXml(
    recipient = {}
) {
    const document = digits(
        recipient.cpfCnpj
    );

    const documentTag =
        document.length === 11
            ? 'CPF'
            : 'CNPJ';

    return `
    <dest>
      <${documentTag}>${document}</${documentTag}>

      <xNome>${escapeXml(
        recipient.razaoSocial ||
        recipient.nome ||
        'CONSUMIDOR'
    )}</xNome>

${buildAddressXml(
        'enderDest',
        {
            ...(recipient.endereco || {}),

            telefone:
                recipient.telefone ||
                recipient.endereco?.telefone ||
                '',
        }
    )}

      <indIEDest>${escapeXml(
        recipient.indicadorIEDestinatario ||
        '9'
    )}</indIEDest>

      ${recipient.inscricaoEstadual
            ? `
            <IE>${digits(
                recipient.inscricaoEstadual
            )}</IE>
          `
            : ''
        }

      ${recipient.email
            ? `
            <email>${escapeXml(
                recipient.email
            )}</email>
          `
            : ''
        }
    </dest>
  `;
}

/*
 * Reforma Tributária no preview: mesmos grupos IS / IBSCBS que vão para a
 * SEFAZ (tributos.is / tributos.ibscbs montados por buildReformaTributariaFromFiscal),
 * para o DANFE mostrar IBS, CBS e IS como na nota autorizada.
 */
function buildIbsCbsRateXml(tag, suffix, part = {}) {
    const reducao = part.reducao || null;

    return `
        <${tag}>
          <p${suffix}>${decimal(part.aliquota, 4)}</p${suffix}>
          ${reducao
            ? `<gRed><pRedAliq>${decimal(reducao.aliquota, 4)}</pRedAliq><pAliqEfet>${decimal(reducao.aliquotaEfetiva, 4)}</pAliqEfet></gRed>`
            : ''
        }
          <v${suffix}>${decimal(part.valor, 2)}</v${suffix}>
        </${tag}>`;
}

function buildIbsCbsXml(ibscbs) {
    if (!ibscbs || !ibscbs.cst) {
        return '';
    }

    return `
      <IBSCBS>
        <CST>${escapeXml(ibscbs.cst)}</CST>
        <cClassTrib>${escapeXml(ibscbs.classificacao || '')}</cClassTrib>
        <gIBSCBS>
          <vBC>${decimal(ibscbs.baseCalculo, 2)}</vBC>
          ${buildIbsCbsRateXml('gIBSUF', 'IBSUF', ibscbs.uf)}
          ${buildIbsCbsRateXml('gIBSMun', 'IBSMun', ibscbs.municipio)}
          <vIBS>${decimal(ibscbs.valorIbs, 2)}</vIBS>
          ${buildIbsCbsRateXml('gCBS', 'CBS', ibscbs.cbs)}
        </gIBSCBS>
      </IBSCBS>`;
}

function buildIsXml(is) {
    if (!is || !is.cst) {
        return '';
    }

    return `
      <IS>
        <CSTIS>${escapeXml(is.cst)}</CSTIS>
        <cClassTribIS>${escapeXml(is.classificacao || '')}</cClassTribIS>
        <vBCIS>${decimal(is.baseCalculo, 2)}</vBCIS>
        <pIS>${decimal(is.aliquota, 4)}</pIS>
        <vIS>${decimal(is.valor, 2)}</vIS>
      </IS>`;
}

/*
 * Código de ICMS do item: 3 dígitos = CSOSN (Simples Nacional), 2 dígitos = CST.
 * Mesma regra do mapIcms (nfeApi.mappers.js) usado na emissão real.
 */
function icmsCode(icms = {}) {
    return String(
        icms.csosn ??
        icms.cst ??
        ''
    ).trim();
}

function isCsosn(icms = {}) {
    return icmsCode(icms).length === 3;
}

/*
 * Grupo ICMSSN do Simples Nacional como a NF-e API grava no XML
 * (tax-calculator.js / xml-builder.js da API): sem base nem valor de ICMS
 * próprio; no 101, só o crédito (pCredSN / vCredICMSSN).
 */
const ICMSSN_GROUPS = {
    101: 'ICMSSN101',
    102: 'ICMSSN102',
    103: 'ICMSSN102',
    300: 'ICMSSN102',
    400: 'ICMSSN102',
    500: 'ICMSSN500',
    900: 'ICMSSN900',
};

function buildIcmsSnXml(icms = {}) {
    const code = icmsCode(icms);
    const group = ICMSSN_GROUPS[code] || 'ICMSSN102';

    const credit = group === 'ICMSSN101'
        ? `
          <pCredSN>${decimal(icms.aliquotaCredito ?? icms.creditRate ?? 0, 4)}</pCredSN>
          <vCredICMSSN>${decimal(icms.valorCredito ?? icms.creditValue ?? 0, 2)}</vCredICMSSN>`
        : '';

    return `
      <ICMS>
        <${group}>
          <orig>${escapeXml(icms.origem ?? '0')}</orig>
          <CSOSN>${escapeXml(code)}</CSOSN>${credit}
        </${group}>
      </ICMS>`;
}

function buildTaxXml(item) {
    const taxes =
        item.tributos || {};

    const icms =
        taxes.icms || {};

    const pis =
        taxes.pis || {};

    const cofins =
        taxes.cofins || {};

    const icmsCst = String(
        icms.cst || '00'
    ).padStart(2, '0');

    const pisCst = String(
        pis.cst || '07'
    ).padStart(2, '0');

    const cofinsCst = String(
        cofins.cst || '07'
    ).padStart(2, '0');

    const icmsXml = isCsosn(icms)
        ? buildIcmsSnXml(icms)
        : `
      <ICMS>
        <ICMS${icmsCst}>
          <orig>${escapeXml(
        icms.origem ?? '0'
    )}</orig>

          <CST>${escapeXml(
        icmsCst
    )}</CST>

          ${icmsCst !== '60'
            ? `
                <modBC>0</modBC>

                <vBC>${decimal(
                icms.baseCalculo?.valor,
                2
            )}</vBC>

                <pICMS>${decimal(
                icms.aliquota,
                4
            )}</pICMS>

                <vICMS>${decimal(
                icms.valor,
                2
            )}</vICMS>
              `
            : ''
        }
        </ICMS${icmsCst}>
      </ICMS>`;

    return `
    <imposto>
      ${icmsXml}

      <PIS>
        <PISNT>
          <CST>${escapeXml(
            pisCst
        )}</CST>
        </PISNT>
      </PIS>

      <COFINS>
        <COFINSNT>
          <CST>${escapeXml(
            cofinsCst
        )}</CST>
        </COFINSNT>
      </COFINS>
      ${buildIsXml(taxes.is)}
      ${buildIbsCbsXml(taxes.ibscbs)}
    </imposto>
  `;
}

function buildItemsXml(items = []) {
    return items
        .map(
            (item, index) => {
                const values =
                    calculateItemValues(item);

                const unit =
                    item.unidade?.comercial ||
                    item.unidade ||
                    'UN';

                return `
          <det nItem="${index + 1}">
            <prod>
              <cProd>${escapeXml(
                    item.codigo ||
                    item.sku ||
                    index + 1
                )}</cProd>

              <cEAN>SEM GTIN</cEAN>

              <xProd>${escapeXml(
                    item.descricao ||
                    'PRODUTO'
                )}</xProd>

              <NCM>${digits(
                    item.ncm
                )}</NCM>

              ${item.cest
                        ? `<CEST>${digits(item.cest)}</CEST>`
                        : ''
                    }

              <CFOP>${digits(
                        item.cfop
                    )}</CFOP>

              <uCom>${escapeXml(
                        unit
                    )}</uCom>

              <qCom>${decimal(
                        values.quantity,
                        4
                    )}</qCom>

              <vUnCom>${decimal(
                        values.unitPrice,
                        4
                    )}</vUnCom>

              <vProd>${decimal(
                        values.grossValue,
                        2
                    )}</vProd>

              <cEANTrib>SEM GTIN</cEANTrib>

              <uTrib>${escapeXml(
                        item.unidade?.tributavel ||
                        unit
                    )}</uTrib>

              <qTrib>${decimal(
                        values.quantity,
                        4
                    )}</qTrib>

              <vUnTrib>${decimal(
                        values.unitPrice,
                        4
                    )}</vUnTrib>

              ${values.discount > 0
                        ? `
                    <vDesc>${decimal(
                            values.discount,
                            2
                        )}</vDesc>
                  `
                        : ''
                    }

              <indTot>1</indTot>
            </prod>

            ${buildTaxXml(item)}
          </det>
        `;
            }
        )
        .join('\n');
}

function buildTotalsXml(
    nfe,
    items
) {
    const products = items.reduce(
        (
            total,
            item
        ) => (
            total +
            calculateItemValues(item)
                .grossValue
        ),
        0
    );

    const discount = items.reduce(
        (
            total,
            item
        ) => (
            total +
            calculateItemValues(item)
                .discount
        ),
        0
    );

    const freight = Number(
        nfe.total?.valorFrete || 0
    );

    const invoiceTotal =
        products -
        discount +
        freight;

    const sumTax = (pick) => items.reduce(
        (total, item) => total + Number(pick(item?.tributos || {}) || 0),
        0
    );

    // CST 60 e CSOSN (Simples Nacional) não têm base/valor de ICMS próprio no total
    const noOwnIcms = (icms) => icmsCode(icms || {}) === '60' || isCsosn(icms || {});
    const icmsBase = sumTax((t) => (noOwnIcms(t.icms) ? 0 : t.icms?.baseCalculo?.valor));
    const icmsValue = sumTax((t) => (noOwnIcms(t.icms) ? 0 : t.icms?.valor));
    const ipiValue = sumTax((t) => t.ipi?.valor);

    const hasIbsCbs = items.some((item) => item?.tributos?.ibscbs?.cst);
    const hasIs = items.some((item) => item?.tributos?.is?.cst);

    const ibsUf = sumTax((t) => t.ibscbs?.uf?.valor);
    const ibsMun = sumTax((t) => t.ibscbs?.municipio?.valor);

    const ibsCbsTotXml = hasIbsCbs
        ? `
      <IBSCBSTot>
        <vBCIBSCBS>${decimal(sumTax((t) => t.ibscbs?.baseCalculo), 2)}</vBCIBSCBS>
        <gIBS>
          <gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>${decimal(ibsUf, 2)}</vIBSUF></gIBSUF>
          <gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>${decimal(ibsMun, 2)}</vIBSMun></gIBSMun>
          <vIBS>${decimal(ibsUf + ibsMun, 2)}</vIBS>
          <vCredPres>0.00</vCredPres>
          <vCredPresCondSus>0.00</vCredPresCondSus>
        </gIBS>
        <gCBS>
          <vDif>0.00</vDif>
          <vDevTrib>0.00</vDevTrib>
          <vCBS>${decimal(sumTax((t) => t.ibscbs?.cbs?.valor), 2)}</vCBS>
          <vCredPres>0.00</vCredPres>
          <vCredPresCondSus>0.00</vCredPresCondSus>
        </gCBS>
      </IBSCBSTot>`
        : '';

    const isTotXml = hasIs
        ? `<ISTot><vIS>${decimal(sumTax((t) => t.is?.valor), 2)}</vIS></ISTot>`
        : '';

    return `
    <total>
      <ICMSTot>
        <vBC>${decimal(icmsBase, 2)}</vBC>
        <vICMS>${decimal(icmsValue, 2)}</vICMS>
        <vICMSDeson>0.00</vICMSDeson>
        <vFCP>0.00</vFCP>
        <vBCST>0.00</vBCST>
        <vST>0.00</vST>
        <vFCPST>0.00</vFCPST>
        <vFCPSTRet>0.00</vFCPSTRet>

        <vProd>${decimal(
        products,
        2
    )}</vProd>

        <vFrete>${decimal(
        freight,
        2
    )}</vFrete>

        <vSeg>0.00</vSeg>

        <vDesc>${decimal(
        discount,
        2
    )}</vDesc>

        <vII>0.00</vII>
        <vIPI>${decimal(ipiValue, 2)}</vIPI>
        <vIPIDevol>0.00</vIPIDevol>
        <vPIS>0.00</vPIS>
        <vCOFINS>0.00</vCOFINS>
        <vOutro>0.00</vOutro>

        <vNF>${decimal(
        invoiceTotal,
        2
    )}</vNF>
      </ICMSTot>
      ${isTotXml}
      ${ibsCbsTotXml}
    </total>
  `;
}

/*
 * Grupo <pag> do preview a partir dos pagamentos reais do orçamento
 * (mesmo payload que vai para a SEFAZ: meio = tPag, ex.: 17 = PIX).
 * Sem pagamentos, mantém 90 - Sem pagamento.
 */
function buildPagXml(pagamentos = []) {
    const list = (Array.isArray(pagamentos) ? pagamentos : [])
        .filter((p) => p && p.meio != null);

    if (!list.length) {
        return `<pag>
          <detPag>
            <tPag>90</tPag>
            <vPag>${decimal(0, 2)}</vPag>
          </detPag>
        </pag>`;
    }

    const detPags = list.map((p) => {
        const tPag = String(p.meio).padStart(2, '0');
        const indPag = p.aVista === false ? '1' : '0';
        const xPag = tPag === '99' && p.descricaoMeio
            ? `<xPag>${escapeXml(p.descricaoMeio)}</xPag>`
            : '';

        return `<detPag>
            <indPag>${indPag}</indPag>
            <tPag>${escapeXml(tPag)}</tPag>
            ${xPag}
            <vPag>${decimal(p.valor, 2)}</vPag>
          </detPag>`;
    });

    return `<pag>
          ${detPags.join('\n          ')}
        </pag>`;
}

/*
 * Grupo <cobr> (fatura/duplicatas) do preview, quando a venda é a prazo.
 */
function buildCobrXml(cobranca = null) {
    const parcelas = Array.isArray(cobranca?.parcelas)
        ? cobranca.parcelas
        : [];

    if (!parcelas.length) return '';

    const dups = parcelas.map((p, idx) => `<dup>
            <nDup>${escapeXml(String(p.numero || idx + 1).padStart(3, '0'))}</nDup>
            ${p.dataVencimento ? `<dVenc>${escapeXml(String(p.dataVencimento).slice(0, 10))}</dVenc>` : ''}
            <vDup>${decimal(p.valor, 2)}</vDup>
          </dup>`);

    return `<cobr>
          <fat>
            <nFat>${escapeXml(cobranca.numero || '')}</nFat>
            <vOrig>${decimal(cobranca.valorTotal ?? cobranca.valorLiquido, 2)}</vOrig>
            <vDesc>${decimal(0, 2)}</vDesc>
            <vLiq>${decimal(cobranca.valorLiquido ?? cobranca.valorTotal, 2)}</vLiq>
          </fat>
          ${dups.join('\n          ')}
        </cobr>`;
}

function buildDraftNfeXml(
    nfe,
    budget,
    numeracao = {}
) {
    numeracao = {
        cUF: '31',
        serie: '0',
        numero: '0',
        tpAmb: '2',
        ...numeracao,
    };

    const items =
        Array.isArray(nfe.itens)
            ? nfe.itens
            : [];

    const issueDate =
        new Date().toISOString();

    const budgetId = Number(
        budget.budget_id ||
        budget.id
    );

    return `<?xml version="1.0" encoding="UTF-8"?>
    <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
      <infNFe versao="4.00">
        <ide>
          <cUF>${escapeXml(numeracao.cUF)}</cUF>
          <cNF>00000000</cNF>
          <natOp>${escapeXml(
        nfe.natureza ||
        'VENDA DE MERCADORIAS'
    )}</natOp>

          <mod>55</mod>
          <serie>${escapeXml(numeracao.serie)}</serie>
          <nNF>${escapeXml(numeracao.numero)}</nNF>

          <dhEmi>${escapeXml(
        issueDate
    )}</dhEmi>

          <tpNF>1</tpNF>
          <idDest>${budget?.fiscal_operation?.destination === 'interstate' ? 2 : 1}</idDest>

          <cMunFG>${escapeXml(
        nfe.codigoMunicipioFatoGeradorIbs ||
        nfe.destinatario?.endereco?.codigoCidade ||
        ''
    )}</cMunFG>

          <tpImp>1</tpImp>
          <tpEmis>1</tpEmis>
          <cDV>0</cDV>
          <tpAmb>${escapeXml(numeracao.tpAmb)}</tpAmb>
          <finNFe>1</finNFe>

          <indFinal>${nfe.consumidorFinal
            ? '1'
            : '0'
        }</indFinal>

          <indPres>1</indPres>
          <procEmi>0</procEmi>
          <verProc>CONSART-PREVIEW</verProc>
        </ide>

        ${buildIssuerXml(
            nfe.emitente || {}
        )}

        ${buildRecipientXml(
            nfe.destinatario || {}
        )}

        ${buildItemsXml(
            items
        )}

        ${buildTotalsXml(
            nfe,
            items
        )}

        <transp>
          <modFrete>${escapeXml(
            nfe.transporte?.modalidadeFrete ??
            '9'
        )}</modFrete>
        </transp>

        ${buildCobrXml(
            nfe.cobranca
        )}

        ${buildPagXml(
            nfe.pagamentos
        )}

        <infAdic>
          <infCpl>${escapeXml(
            [
                nfe.informacoesComplementares ||
                budget.notes ||
                '',

                `PRÉ-VISUALIZAÇÃO DO ORÇAMENTO ${budgetId}.`,

                'DOCUMENTO SEM VALOR FISCAL.',
            ]
                .filter(Boolean)
                .join(' | ')
        )}</infCpl>
        </infAdic>
      </infNFe>
    </NFe>
  `;
}

/*
 * Emitente do preview = cadastro da empresa na NF-e API
 * (api.producao.consart.com.br/admin → Empresas), o mesmo que a API usa
 * ao emitir a nota de verdade. Sem NFE_API_KEY ou com a API fora do ar,
 * volta para os dados do .env (EMPRESA_*), como antes.
 */
async function loadIssuerFromNfeApi(cnpj) {
    const cnpjDigits = digits(cnpj);

    if (
        cnpjDigits.length !== 14 ||
        !String(process.env.NFE_API_KEY || '').trim()
    ) {
        return null;
    }

    try {
        const response = await nfeApiRequest(
            'GET',
            `/v1/companies/${cnpjDigits}`
        );

        if (
            response.status !== 200 ||
            !response.data?.name
        ) {
            console.warn(
                '[BUDGET NFE][PREVIEW] Empresa não encontrada na NF-e API; usando dados do .env.',
                { cnpj: cnpjDigits, status: response.status }
            );

            return null;
        }

        const company = response.data;
        const address = company.address || {};

        return {
            origem: 'NFE_API',
            cpfCnpj: cnpjDigits,
            razaoSocial: company.name,
            nomeFantasia: company.tradeName || '',
            inscricaoEstadual: company.stateRegistration || '',
            regimeTributario:
                company.taxRegime != null
                    ? String(company.taxRegime)
                    : '',
            ambienteApi: company.environment || '',

            endereco: {
                logradouro: address.street || '',
                numero: address.number || '',
                complemento: address.complement || '',
                bairro: address.district || '',
                codigoCidade: address.cityCode || '',
                cidade: address.city || '',
                estado: address.state || '',
                cep: address.zipCode || '',
                telefone: address.phone || '',
            },
        };
    } catch (error) {
        console.warn(
            '[BUDGET NFE][PREVIEW] Falha ao ler a empresa na NF-e API; usando dados do .env.',
            error.message
        );

        return null;
    }
}

const UF_IBGE = {
    RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17,
    MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29,
    MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43,
    MS: 50, MT: 51, GO: 52, DF: 53,
};

/*
 * Próxima NF-e = sequência da empresa na NF-e API (painel /admin →
 * Empresas → Numeração), no ambiente atual da empresa. Só LÊ
 * (GET /v1/companies/{cnpj}/sequences): não reserva nem consome número.
 * Regra igual à da API ao emitir: primeiro o menor número liberado
 * (rejeição), senão lastNumber + 1.
 */
async function loadNextNumberFromNfeApi(cnpj, serie) {
    const cnpjDigits = digits(cnpj);

    if (
        cnpjDigits.length !== 14 ||
        !String(process.env.NFE_API_KEY || '').trim()
    ) {
        return null;
    }

    try {
        const response = await nfeApiRequest(
            'GET',
            `/v1/companies/${cnpjDigits}/sequences?document=nfe`
        );

        if (response.status !== 200) {
            console.warn(
                '[BUDGET NFE][PREVIEW] Numeração da NF-e API indisponível; usando a do ERP.',
                { cnpj: cnpjDigits, status: response.status }
            );

            return null;
        }

        const entry =
            response.data?.series?.[String(serie)] || {};

        const released =
            (Array.isArray(entry.released) ? entry.released : [])
                .map(Number)
                .filter((n) => Number.isSafeInteger(n) && n > 0)
                .sort((a, b) => a - b);

        const numero =
            released.length
                ? released[0]
                : (Number(entry.lastNumber) || 0) + 1;

        return {
            numero,
            serie: Number(serie),
            ambiente: response.data?.environment || '',
        };
    } catch (error) {
        console.warn(
            '[BUDGET NFE][PREVIEW] Falha ao ler a numeração na NF-e API; usando a do ERP.',
            error.message
        );

        return null;
    }
}

function applyBudgetFiscalOperationToPreview(
    nfe,
    budget
) {
    const operation =
        budget?.fiscal_operation ||
        budget?.operation ||
        null;

    if (!operation) {
        return nfe;
    }

    const natureOperation = String(
        operation.nature_operation ||
        budget.nature_operation ||
        ''
    ).trim();

    const operationCfop = digits(
        operation.cfop ||
        budget.operation_cfop ||
        ''
    ).slice(0, 4);

    const forceCfop = Boolean(
        operation.force_cfop ??
        budget.operation_forces_cfop ??
        false
    );

    return {
        ...nfe,

        ...(natureOperation
            ? { natureza: natureOperation }
            : {}
        ),

        itens:
            Array.isArray(nfe?.itens)
                ? nfe.itens.map((item) => ({
                    ...item,

                    ...(forceCfop && operationCfop.length === 4
                        ? { cfop: operationCfop }
                        : {}
                    ),
                }))
                : [],
    };
}

export async function generateBudgetNfePreviewPdf(
    budget
) {
    const budgetId = Number(
        budget.budget_id ||
        budget.id
    );

    if (
        !Number.isSafeInteger(budgetId) ||
        budgetId <= 0
    ) {
        throw new Error(
            'ID do orçamento inválido.'
        );
    }

    const previewInput = {
        header: {
            ...budget,

            /*
             * Evita que buildNFeFromOrder considere
             * o orçamento como um pedido.
             */
            id: null,
            order_id: null,
            budget_id: budgetId,
            shipping:
                budget.shipping || null,
        },

        items:
            Array.isArray(budget.items)
                ? budget.items
                : [],
    };

    /*
     * Apenas monta os dados.
     * Não chama emitirNFe().
     */
    const builtNfe =
        await buildNFeFromOrder(
            previewInput,
            {
                preview: true,
            },
        );

    const apiIssuer =
        await loadIssuerFromNfeApi(
            builtNfe?.emitente?.cpfCnpj ||
            process.env.EMPRESA_CNPJ
        );

    const nfeComOperacao =
        applyBudgetFiscalOperationToPreview(
            apiIssuer
                ? { ...builtNfe, emitente: apiIssuer }
                : builtNfe,
            budget
        );

    /*
     * Simples Nacional (CRT 1) / MEI (CRT 4): a nota real sai sem IBS/CBS
     * (nfeApi.index.js), então o preview também não mostra.
     */
    const nfeSemIbsCbs =
        isEmitenteSemIbsCbs(
            apiIssuer?.regimeTributario,
            nfeComOperacao.itens
        )
            ? removerIbsCbsDaNota(nfeComOperacao)
            : nfeComOperacao;

    /*
     * Mesmos textos legais do Simples que a emissão acrescenta
     * (nfeApi.index.js → aplicarTextosLegaisSimples).
     */
    const nfe =
        aplicarTextosLegaisSimples(
            nfeSemIbsCbs,
            apiIssuer?.regimeTributario
        );

    /*
     * Número/série da prévia: sequência da NF-e API (a mesma série que a
     * emissão envia, nfe.serie = NFE_SERIE). Sem a API, fica o número do ERP.
     */
    const serie =
        Number(nfe.serie ?? 1) || 1;

    const apiNumbering =
        apiIssuer
            ? await loadNextNumberFromNfeApi(
                apiIssuer.cpfCnpj,
                serie
            )
            : null;

    const previewNumber =
        apiNumbering?.numero ||
        Number(nfe.numero) ||
        null;

    const ambiente =
        apiNumbering?.ambiente ||
        apiIssuer?.ambienteApi ||
        '';

    const draftXml =
        buildDraftNfeXml(
            nfe,
            budget,
            previewNumber
                ? {
                    cUF: String(
                        UF_IBGE[
                            String(nfe.emitente?.endereco?.estado || '').toUpperCase()
                        ] || 31
                    ),
                    serie: String(serie),
                    numero: String(previewNumber),
                    tpAmb: ambiente === 'production' ? '1' : '2',
                }
                : {}
        );

    /*
     * Usa o layout já existente do DANFE CONSART.
     */
    const result =
        await generateDanfeFromXml({
            numero:
                String(budgetId),

            serie:
                '0',

            chave:
                '',

            xmlContent:
                draftXml,

            prot: {
                status:
                    'PREVIEW',
            },

            complementaryInfo:
                [
                    nfe.informacoesComplementares ||
                    budget.notes ||
                    '',

                    `PRÉ-VISUALIZAÇÃO DO ORÇAMENTO ${budgetId}.`,

                    'DOCUMENTO SEM VALOR FISCAL.',
                ]
                    .filter(Boolean)
                    .join(' | '),

            orderItems:
                budget.items || [],

            orderPayments:
                budget.payments || [],

            orderInstallments:
                budget.payment_installments || [],

            orderShipping:
                budget.shipping || null,

            preview:
                true,
        });

    console.log(
        '[BUDGET NFE][PREVIEW NUMBER]',
        {
            budgetId,
            nfeNumero: nfe.numero,
            origem: apiNumbering ? 'NFE_API' : 'ERP',
            serie,
            previewNfeNumber: previewNumber,
        },
    );

    return {
        ...result,

        previewNfeNumber: previewNumber,

        filename:
            `DANFE PREVIEW ORCAMENTO ${budgetId}.pdf`,
    };
}

export default {
    generateBudgetNfePreviewPdf,
};