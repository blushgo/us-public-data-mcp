/** Parser for SEC Form D / D/A primary_doc.xml files. */
import { parseXml } from './minixml.ts';
import type { SearchHit } from './formd-sec.ts';
import { SecClient } from './formd-sec.ts';

const parser = { parse: (xml: string) => parseXml(xml, { forceArray: ['relatedPersonInfo', 'relationship', 'item', 'recipient', 'state', 'value', 'signature'] }) };

type X = any;

const arr = (v: X): X[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const str = (v: X): string | null => {
    if (v === undefined || v === null) return null;
    if (Array.isArray(v)) return v.length ? str(v[0]) : null;
    if (typeof v === 'object') {
        if ('#text' in v) return str(v['#text']);
        return null;
    }
    const s = String(v).trim();
    return s.length ? s : null;
};
const bool = (v: X): boolean | null => {
    const s = str(v)?.toLowerCase();
    if (s === undefined || s === null) return null;
    if (s === 'true' || s === '1') return true;
    if (s === 'false' || s === '0') return false;
    return null;
};
/** Form D amounts can be numbers or the literal "Indefinite". */
const amount = (v: X): { value: number | null; indefinite: boolean; raw: string | null } => {
    const s = str(v);
    if (s === null) return { value: null, indefinite: false, raw: null };
    if (/indefinite/i.test(s)) return { value: null, indefinite: true, raw: s };
    const n = Number(s.replace(/[$,]/g, ''));
    return { value: Number.isFinite(n) ? n : null, indefinite: false, raw: s };
};
const int = (v: X): number | null => {
    const s = str(v);
    if (s === null) return null;
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
};
const cleanNames = (list: X): string[] =>
    arr(list?.value)
        .map(str)
        .filter((s): s is string => !!s && s.toLowerCase() !== 'none');

function address(a: X) {
    if (!a) return null;
    return {
        street1: str(a.street1),
        street2: str(a.street2),
        city: str(a.city),
        stateOrCountry: str(a.stateOrCountry),
        stateOrCountryDescription: str(a.stateOrCountryDescription),
        zipCode: str(a.zipCode),
    };
}

export interface RelatedPerson {
    firstName: string | null;
    middleName: string | null;
    lastName: string | null;
    fullName: string;
    relationships: string[];
    relationshipClarification: string | null;
    city: string | null;
    stateOrCountry: string | null;
}

export interface FormDRecord {
    accessionNumber: string;
    formType: string;
    isAmendment: boolean;
    previousAccessionNumber: string | null;
    filingDate: string | null;
    filingUrl: string;
    xmlUrl: string;
    cik: string;
    companyName: string | null;
    entityType: string | null;
    jurisdictionOfIncorporation: string | null;
    yearOfIncorporation: string | null;
    incorporatedWithinFiveYears: boolean | null;
    previousNames: string[];
    phone: string | null;
    address: ReturnType<typeof address>;
    city: string | null;
    state: string | null;
    industryGroup: string | null;
    isPooledInvestmentFund: boolean;
    investmentFundType: string | null;
    revenueRange: string | null;
    aggregateNetAssetValueRange: string | null;
    federalExemptions: string[];
    dateOfFirstSale: string | null;
    firstSaleYetToOccur: boolean | null;
    durationMoreThanOneYear: boolean | null;
    securityTypes: string[];
    isBusinessCombination: boolean | null;
    minimumInvestmentUsd: number | null;
    totalOfferingAmountUsd: number | null;
    offeringAmountIndefinite: boolean;
    totalAmountSoldUsd: number | null;
    totalRemainingUsd: number | null;
    investorsCount: number | null;
    hasNonAccreditedInvestors: boolean | null;
    nonAccreditedInvestorsCount: number | null;
    salesCommissionsUsd: number | null;
    findersFeesUsd: number | null;
    grossProceedsUsedUsd: number | null;
    salesCompensationRecipients: {
        recipientName: string | null;
        recipientCrdNumber: string | null;
        associatedBrokerDealer: string | null;
        associatedBrokerDealerCrd: string | null;
        city: string | null;
        state: string | null;
    }[];
    relatedPersons: RelatedPerson[];
    executivesAndDirectors: string[];
    signerName: string | null;
    signerTitle: string | null;
    signatureDate: string | null;
    scrapedAt: string;
}

export function parseFormD(xml: string, hit: SearchHit): FormDRecord {
    const doc = parser.parse(xml);
    const sub = doc?.edgarSubmission;
    if (!sub) throw new Error(`Not a Form D XML document (accession ${hit.accessionNumber})`);
    const issuer = sub.primaryIssuer ?? {};
    const off = sub.offeringData ?? {};
    const ig = off.industryGroup ?? {};
    const industryGroup = str(ig.industryGroupType);
    const filing = off.typeOfFiling ?? {};
    const amounts = off.offeringSalesAmounts ?? {};
    const offering = amount(amounts.totalOfferingAmount);
    const sold = amount(amounts.totalAmountSold);
    const remaining = amount(amounts.totalRemaining);

    const securities: string[] = [];
    const tso = off.typesOfSecuritiesOffered ?? {};
    if (bool(tso.isEquityType)) securities.push('Equity');
    if (bool(tso.isDebtType)) securities.push('Debt');
    if (bool(tso.isOptionToAcquireType)) securities.push('Option, warrant or other right to acquire another security');
    if (bool(tso.isSecurityToBeAcquiredType)) securities.push('Security to be acquired upon exercise');
    if (bool(tso.isPooledInvestmentFundType)) securities.push('Pooled investment fund interests');
    if (bool(tso.isTenantInCommonType)) securities.push('Tenant-in-common securities');
    if (bool(tso.isMineralPropertyType)) securities.push('Mineral property securities');
    if (bool(tso.isOtherType)) securities.push(str(tso.descriptionOfOtherType) ? `Other: ${str(tso.descriptionOfOtherType)}` : 'Other');

    const relatedPersons: RelatedPerson[] = arr(sub.relatedPersonsList?.relatedPersonInfo).map((p: X) => {
        const n = p?.relatedPersonName ?? {};
        const firstName = str(n.firstName);
        const middleName = str(n.middleName);
        const lastName = str(n.lastName);
        const addr = address(p?.relatedPersonAddress);
        return {
            firstName,
            middleName,
            lastName,
            fullName: [firstName, middleName, lastName].filter(Boolean).join(' '),
            relationships: arr(p?.relatedPersonRelationshipList?.relationship).map(str).filter((s): s is string => !!s),
            relationshipClarification: str(p?.relationshipClarification),
            city: addr?.city ?? null,
            stateOrCountry: addr?.stateOrCountry ?? null,
        };
    });

    const sig = arr(sub.offeringData?.signatureBlock?.signature)[0] ?? arr(sub.signatureBlock?.signature)[0] ?? {};
    const addr = address(issuer.issuerAddress);
    const yearInc = issuer.yearOfInc ?? {};

    return {
        accessionNumber: hit.accessionNumber,
        formType: str(sub.submissionType) ?? hit.form,
        isAmendment: bool(filing.newOrAmendment?.isAmendment) ?? /\/A$/i.test(hit.form),
        previousAccessionNumber: str(filing.newOrAmendment?.previousAccessionNumber),
        filingDate: hit.fileDate || str(sig.signatureDate),
        filingUrl: SecClient.filingIndexUrl(hit),
        xmlUrl: SecClient.filingXmlUrl(hit),
        cik: String(issuer.cik ?? hit.cik).padStart(10, '0'),
        companyName: str(issuer.entityName) ?? (hit.displayName.replace(/\s*\(CIK.*?\)\s*$/, '') || null),
        entityType: str(issuer.entityType) ?? str(issuer.entityTypeOtherDesc),
        jurisdictionOfIncorporation: str(issuer.jurisdictionOfInc),
        yearOfIncorporation: str(yearInc.value),
        incorporatedWithinFiveYears: bool(yearInc.withinFiveYears),
        previousNames: [...cleanNames(issuer.issuerPreviousNameList), ...cleanNames(issuer.edgarPreviousNameList)],
        phone: str(issuer.issuerPhoneNumber),
        address: addr,
        city: addr?.city ?? null,
        state: addr?.stateOrCountry ?? hit.bizStates[0] ?? null,
        industryGroup,
        isPooledInvestmentFund: /pooled investment fund/i.test(industryGroup ?? ''),
        investmentFundType: str(ig.investmentFundInfo?.investmentFundType),
        revenueRange: str(off.issuerSize?.revenueRange),
        aggregateNetAssetValueRange: str(off.issuerSize?.aggregateNetAssetValueRange),
        federalExemptions: arr(off.federalExemptionsExclusions?.item).map(str).filter((s): s is string => !!s),
        dateOfFirstSale: str(filing.dateOfFirstSale?.value),
        firstSaleYetToOccur: bool(filing.dateOfFirstSale?.yetToOccur),
        durationMoreThanOneYear: bool(off.durationOfOffering?.moreThanOneYear),
        securityTypes: securities,
        isBusinessCombination: bool(off.businessCombinationTransaction?.isBusinessCombinationTransaction),
        minimumInvestmentUsd: amount(off.minimumInvestmentAccepted).value,
        totalOfferingAmountUsd: offering.value,
        offeringAmountIndefinite: offering.indefinite,
        totalAmountSoldUsd: sold.value,
        totalRemainingUsd: remaining.value,
        investorsCount: int(off.investors?.totalNumberAlreadyInvested),
        hasNonAccreditedInvestors: bool(off.investors?.hasNonAccreditedInvestors),
        nonAccreditedInvestorsCount: int(off.investors?.numberNonAccreditedInvestors),
        salesCommissionsUsd: amount(off.salesCommissionsFindersFees?.salesCommissions?.dollarAmount).value,
        findersFeesUsd: amount(off.salesCommissionsFindersFees?.findersFees?.dollarAmount).value,
        grossProceedsUsedUsd: amount(off.useOfProceeds?.grossProceedsUsed?.dollarAmount).value,
        salesCompensationRecipients: arr(off.salesCompensationList?.recipient).map((r: X) => ({
            recipientName: str(r?.recipientName),
            recipientCrdNumber: str(r?.recipientCRDNumber),
            associatedBrokerDealer: str(r?.associatedBDName),
            associatedBrokerDealerCrd: str(r?.associatedBDCRDNumber),
            city: str(r?.recipientAddress?.city),
            state: str(r?.recipientAddress?.stateOrCountry),
        })),
        relatedPersons,
        executivesAndDirectors: relatedPersons
            .filter((p) => p.relationships.some((r) => /executive|director/i.test(r)))
            .map((p) => p.fullName)
            .filter(Boolean),
        signerName: str(sig.nameOfSigner) ?? str(sig.signatureName),
        signerTitle: str(sig.signatureTitle),
        signatureDate: str(sig.signatureDate),
        scrapedAt: new Date().toISOString(),
    };
}
