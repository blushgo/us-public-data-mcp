/** Parser for SEC Form 4 / 4/A ownership XML (<ownershipDocument>). */
import { parseXml } from './minixml.ts';
import type { SearchHit } from "./form4-sec.ts";

const ARRAY_TAGS = new Set([
    'reportingOwner',
    'nonDerivativeTransaction',
    'derivativeTransaction',
    'nonDerivativeHolding',
    'derivativeHolding',
    'footnote',
]);

const parser = { parse: (xml: string) => parseXml(xml, { keepAttributes: true, forceArray: [...ARRAY_TAGS] }) };

type X = any;

export const TRANSACTION_TYPES: Record<string, string> = {
    P: 'Open Market Purchase',
    S: 'Open Market Sale',
    V: 'Voluntary Early Report',
    A: 'Grant / Award',
    D: 'Sale / Disposition to Issuer',
    F: 'Tax Withholding',
    I: 'Discretionary Transaction',
    M: 'Option Exercise',
    C: 'Conversion of Derivative',
    E: 'Expiration of Short Derivative',
    H: 'Expiration of Long Derivative',
    O: 'Exercise of Out-of-the-Money Derivative',
    X: 'Exercise of In-the-Money Derivative',
    G: 'Gift',
    L: 'Small Acquisition',
    W: 'Will / Inheritance',
    Z: 'Voting Trust Deposit / Withdrawal',
    J: 'Other',
    K: 'Equity Swap',
    U: 'Tender of Shares in Change of Control',
};

export interface InsiderTrade {
    accessionNumber: string;
    formType: string;
    isAmendment: boolean;
    filingDate: string | null;
    periodOfReport: string | null;
    transactionDate: string | null;
    issuerName: string | null;
    issuerTicker: string | null;
    issuerCik: string | null;
    insiderName: string | null;
    insiderCik: string | null;
    reportingOwners: { name: string | null; cik: string | null }[];
    isDirector: boolean;
    isOfficer: boolean;
    isTenPercentOwner: boolean;
    isOther: boolean;
    officerTitle: string | null;
    insiderRoles: string[];
    securityTitle: string | null;
    isDerivative: boolean;
    transactionCode: string | null;
    transactionType: string | null;
    acquiredDisposedCode: string | null;
    isOpenMarketBuy: boolean;
    isOpenMarketSale: boolean;
    shares: number | null;
    pricePerShare: number | null;
    transactionValueUsd: number | null;
    sharesOwnedAfter: number | null;
    ownershipType: string | null;
    natureOfOwnership: string | null;
    conversionOrExercisePrice: number | null;
    underlyingSecurityTitle: string | null;
    underlyingSecurityShares: number | null;
    exerciseDate: string | null;
    expirationDate: string | null;
    is10b51Plan: boolean;
    transactionIndex: number;
    secFilingUrl: string;
    xmlUrl: string;
    fetchedAt: string;
}

const arr = (v: X): X[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

function text(v: X): string | null {
    if (v === undefined || v === null) return null;
    if (Array.isArray(v)) return v.length ? text(v[0]) : null;
    if (typeof v === 'object') {
        if ('#text' in v) return text(v['#text']);
        if ('value' in v) return text(v.value);
        return null;
    }
    const s = String(v).replace(/\s+/g, ' ').trim();
    return s.length ? s : null;
}

function num(v: X): number | null {
    const s = text(v);
    if (s === null) return null;
    const n = Number(s.replace(/[$,]/g, ''));
    return Number.isFinite(n) ? n : null;
}

function flag(v: X): boolean {
    const s = text(v);
    return s !== null && /^(1|true|yes|y)$/i.test(s);
}

function isoDate(v: X): string | null {
    const s = text(v);
    if (!s) return null;
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : s;
}

const cik10 = (v: X): string | null => {
    const s = text(v);
    if (!s) return null;
    const d = s.replace(/\D/g, '');
    return d ? d.padStart(10, '0') : null;
};

const round = (n: number, dp = 6) => Math.round(n * 10 ** dp) / 10 ** dp;

function footnoteIds(node: X, out: Set<string> = new Set()): Set<string> {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
        for (const n of node) footnoteIds(n, out);
        return out;
    }
    for (const [k, v] of Object.entries(node)) {
        if (k === 'footnoteId') {
            for (const f of arr(v)) {
                const id = (f as X)?.['@_id'];
                if (id) out.add(String(id));
            }
        } else footnoteIds(v, out);
    }
    return out;
}

export function normalizeTicker(t: string | null | undefined): string | null {
    if (!t) return null;
    const s = t.trim().toUpperCase().replace(/\./g, '-');
    return s && s !== 'NONE' && s !== 'N/A' ? s : null;
}

export function parseForm4(xml: string, hit: SearchHit, xmlUrl: string): InsiderTrade[] {
    const doc = parser.parse(xml);
    const od = doc?.ownershipDocument;
    if (!od) throw new Error('not an ownershipDocument XML');

    const issuer = od.issuer ?? {};
    const issuerCik = cik10(issuer.issuerCik);
    const issuerName = text(issuer.issuerName);
    const issuerTicker = normalizeTicker(text(issuer.issuerTradingSymbol));
    const formType = text(od.documentType) ?? hit.form ?? '4';

    const owners = arr(od.reportingOwner).map((o: X) => {
        const rel = o?.reportingOwnerRelationship ?? {};
        return {
            name: text(o?.reportingOwnerId?.rptOwnerName),
            cik: cik10(o?.reportingOwnerId?.rptOwnerCik),
            isDirector: flag(rel.isDirector),
            isOfficer: flag(rel.isOfficer),
            isTenPercentOwner: flag(rel.isTenPercentOwner),
            isOther: flag(rel.isOther),
            officerTitle: text(rel.officerTitle),
            otherText: text(rel.otherText),
        };
    });
    const roles: string[] = [];
    const titles = [...new Set(owners.map((o: X) => o.officerTitle).filter(Boolean))] as string[];
    if (owners.some((o: X) => o.isDirector)) roles.push('Director');
    if (owners.some((o: X) => o.isOfficer)) roles.push(titles.length ? `Officer (${titles.join(' / ')})` : 'Officer');
    if (owners.some((o: X) => o.isTenPercentOwner)) roles.push('10% Owner');
    if (owners.some((o: X) => o.isOther)) {
        const other = [...new Set(owners.map((o: X) => o.otherText).filter(Boolean))];
        roles.push(other.length ? `Other (${other.join(' / ')})` : 'Other');
    }

    const footnotes = new Map<string, string>();
    for (const f of arr(od.footnotes?.footnote)) {
        const id = f?.['@_id'];
        if (id) footnotes.set(String(id), text(f) ?? '');
    }
    const docAff = od.aff10b5One !== undefined ? flag(od.aff10b5One) : false;
    const remarks = text(od.remarks) ?? '';
    const mentions10b51 = (s: string) => /10b5-?1/i.test(s);

    const cikForUrl = issuerCik ? String(Number(issuerCik)) : String(Number(hit.cik));
    const secFilingUrl = `https://www.sec.gov/Archives/edgar/data/${cikForUrl}/${hit.accessionNumber.replace(/-/g, '')}/${hit.accessionNumber}-index.htm`;
    const fetchedAt = new Date().toISOString();

    const out: InsiderTrade[] = [];
    const tables: [string, boolean][] = [
        ['nonDerivativeTransaction', false],
        ['derivativeTransaction', true],
    ];
    let idx = 0;
    for (const [tag, isDerivative] of tables) {
        const table = isDerivative ? od.derivativeTable : od.nonDerivativeTable;
        for (const t of arr(table?.[tag])) {
            idx++;
            const code = text(t?.transactionCoding?.transactionCode)?.toUpperCase() ?? null;
            const ad = text(t?.transactionAmounts?.transactionAcquiredDisposedCode)?.toUpperCase() ?? null;
            const shares = num(t?.transactionAmounts?.transactionShares);
            const price = num(t?.transactionAmounts?.transactionPricePerShare);
            const own = text(t?.ownershipNature?.directOrIndirectOwnership)?.toUpperCase() ?? null;
            const ids = footnoteIds(t);
            const fnTexts = [...ids].map((id) => footnotes.get(id) ?? '');
            const is10b51Plan = docAff || fnTexts.some(mentions10b51) || mentions10b51(remarks);
            const value = shares !== null && price !== null ? round(shares * price, 2) : null;
            out.push({
                accessionNumber: hit.accessionNumber,
                formType,
                isAmendment: /\/A$/i.test(formType),
                filingDate: hit.fileDate || null,
                periodOfReport: isoDate(od.periodOfReport),
                transactionDate: isoDate(t?.transactionDate),
                issuerName,
                issuerTicker,
                issuerCik,
                insiderName: owners.map((o: X) => o.name).filter(Boolean).join('; ') || null,
                insiderCik: owners[0]?.cik ?? null,
                reportingOwners: owners.map((o: X) => ({ name: o.name, cik: o.cik })),
                isDirector: owners.some((o: X) => o.isDirector),
                isOfficer: owners.some((o: X) => o.isOfficer),
                isTenPercentOwner: owners.some((o: X) => o.isTenPercentOwner),
                isOther: owners.some((o: X) => o.isOther),
                officerTitle: titles.length ? titles.join(' / ') : null,
                insiderRoles: roles,
                securityTitle: text(t?.securityTitle),
                isDerivative,
                transactionCode: code,
                transactionType: code ? TRANSACTION_TYPES[code] ?? `Other (${code})` : null,
                acquiredDisposedCode: ad,
                isOpenMarketBuy: code === 'P',
                isOpenMarketSale: code === 'S',
                shares,
                pricePerShare: price,
                transactionValueUsd: value,
                sharesOwnedAfter: num(t?.postTransactionAmounts?.sharesOwnedFollowingTransaction),
                ownershipType: own === 'D' ? 'Direct' : own === 'I' ? 'Indirect' : own,
                natureOfOwnership: text(t?.ownershipNature?.natureOfOwnership),
                conversionOrExercisePrice: isDerivative ? num(t?.conversionOrExercisePrice) : null,
                underlyingSecurityTitle: isDerivative ? text(t?.underlyingSecurity?.underlyingSecurityTitle) : null,
                underlyingSecurityShares: isDerivative ? num(t?.underlyingSecurity?.underlyingSecurityShares) : null,
                exerciseDate: isDerivative ? isoDate(t?.exerciseDate) : null,
                expirationDate: isDerivative ? isoDate(t?.expirationDate) : null,
                is10b51Plan,
                transactionIndex: idx,
                secFilingUrl,
                xmlUrl,
                fetchedAt,
            });
        }
    }
    return out;
}
