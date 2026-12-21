/**
 * Free-preview upstream fetchers for US public data sources.
 * Each fetcher queries the official public US government source directly and
 * returns at most PREVIEW_LIMIT normalized sample records.
 */

import { SecClient as FormDSecClient, type SearchHit as FormDHit } from "./formd-sec.ts";
import { parseFormD } from "./formd-parse.ts";
import { SecClient as Form4SecClient, type SearchHit as Form4Hit } from "./form4-sec.ts";
import { parseForm4 } from "./form4-parse.ts";

export const PREVIEW_LIMIT = 3;

export interface SourceDef {
  id: string;
  tool: string;
  title: string;
  description: string;
  worker: string; // direct x402 base URL
  rapidApiHost: string; // RapidAPI gateway host
  rapidApiUrl: string; // RapidAPI Hub listing
  apifyUrl: string | null;
  listPath: string;
  searchPath: string;
  maxPaidLimit: number;
  paidParams: string[];
  inputSchema: Record<string, unknown>;
}

const RAPID_PROVIDER = "https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/";
const APIFY_USER = "https://apify.com/contributory_eccentric/";

const str = (description: string) => ({ type: "string", description });
const int = (description: string, maximum?: number) => ({ type: "integer", description, minimum: 1, ...(maximum ? { maximum } : {}) });
const num = (description: string) => ({ type: "number", description, minimum: 0 });
const bool = (description: string) => ({ type: "boolean", description });
const lim = (max: number) => ({ type: "integer", description: "Max records for paid modes (free preview always returns at most 3).", minimum: 1, maximum: max });

export const SOURCES: SourceDef[] = [
  {
    id: "sec-form-d",
    tool: "search_sec_form_d",
    title: "SEC Form D Funding Leads",
    description:
      "Search SEC Form D startup fundraising & private placement filings (recent raises, amounts sold, investors, executives, contact address). Free preview returns up to 3 live samples; pass X-RapidAPI-Key or an x402 PAYMENT-SIGNATURE header for full results (up to 50).",
    worker: "https://sec-form-d-api.blushdata.workers.dev",
    rapidApiHost: "sec-form-d-funding-leads.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "sec-form-d-funding-leads",
    apifyUrl: APIFY_USER + "sec-form-d-funding-leads",
    listPath: "/v1/filings",
    searchPath: "/v1/search",
    maxPaidLimit: 50,
    paidParams: ["q", "daysBack", "startDate", "endDate", "state", "industry", "minAmountSold", "excludePooledFunds", "includeAmendments", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Company name or keyword (uses keyword search when set)."),
        daysBack: int("Look back N days (filings: default 7, max 30; keyword search: default 90, max 365).", 365),
        startDate: str("Start date YYYY-MM-DD (filings list only)."),
        endDate: str("End date YYYY-MM-DD (filings list only)."),
        state: str("2-letter US state code(s), comma separated, e.g. CA,NY."),
        industry: str("Industry group filter, e.g. Technology, Health Care (filings list only)."),
        minAmountSold: num("Minimum USD amount sold."),
        excludePooledFunds: bool("Exclude pooled investment funds (default true for list, false for keyword search)."),
        includeAmendments: bool("Include D/A amendments."),
        limit: lim(50),
      },
    },
  },
  {
    id: "sam-gov",
    tool: "search_sam_gov_opportunities",
    title: "SAM.gov Federal Contract Opportunities",
    description:
      "Search active US federal government contract opportunities on SAM.gov by keyword, place of performance state, NAICS, set-aside and notice type. Free preview returns up to 3 live samples; paid modes return up to 100.",
    worker: "https://sam-gov-api.blushdata.workers.dev",
    rapidApiHost: "sam-gov-contract-opportunities1.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "sam-gov-contract-opportunities1",
    apifyUrl: APIFY_USER + "sam-gov-contract-opportunities",
    listPath: "/v1/opportunities",
    searchPath: "/v1/search",
    maxPaidLimit: 100,
    paidParams: ["q", "state", "naics", "setAside", "noticeType", "days", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Keyword, e.g. cybersecurity, janitorial, software."),
        state: str("Place of performance 2-letter state code(s), comma separated."),
        naics: str("NAICS code(s), comma separated."),
        setAside: str("Set-aside code(s), e.g. SBA, 8A, WOSB, SDVOSBC."),
        noticeType: str("Notice type(s), e.g. solicitation, presolicitation, combined."),
        days: int("Only notices modified within the last N days (1-365).", 365),
        limit: lim(100),
      },
    },
  },
  {
    id: "fmcsa",
    tool: "search_fmcsa_carriers",
    title: "FMCSA New Trucking Carrier Leads",
    description:
      "Search newly registered US trucking & freight carriers from the FMCSA Company Census (USDOT number, legal name, address, phone, email, fleet size, officer). Free preview returns up to 3 live samples; paid modes return up to 100.",
    worker: "https://fmcsa-carriers-api.blushdata.workers.dev",
    rapidApiHost: "fmcsa-new-trucking-carrier-leads.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "fmcsa-new-trucking-carrier-leads",
    apifyUrl: APIFY_USER + "fmcsa-new-carrier-leads",
    listPath: "/v1/carriers",
    searchPath: "/v1/search",
    maxPaidLimit: 100,
    paidParams: ["q", "state", "minPowerUnits", "maxPowerUnits", "days", "carrierOperation", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Company name, DBA or city keyword (uses name search when set)."),
        state: str("2-letter US state code(s), comma separated, e.g. TX,FL."),
        minPowerUnits: int("Minimum power units (fleet size)."),
        maxPowerUnits: int("Maximum power units."),
        days: int("Only carriers added within the last N days.", 3650),
        carrierOperation: str("A / interstate, B / intrastate hazmat, C / intrastate non-hazmat."),
        limit: lim(100),
      },
    },
  },
  {
    id: "npi",
    tool: "search_npi_healthcare_providers",
    title: "CMS NPI Healthcare Provider Leads",
    description:
      "Search US doctors, clinics & healthcare organizations in the CMS NPI (NPPES) registry by state, city, ZIP, specialty/taxonomy, entity type or name. Free preview returns up to 3 live samples; paid modes return up to 200.",
    worker: "https://npi-healthcare-api.blushdata.workers.dev",
    rapidApiHost: "npi-healthcare-provider-leads.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "npi-healthcare-provider-leads",
    apifyUrl: APIFY_USER + "npi-healthcare-provider-leads",
    listPath: "/v1/providers",
    searchPath: "/v1/search",
    maxPaidLimit: 200,
    paidParams: ["q", "state", "city", "postalCode", "taxonomy", "entityType", "name", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Free-text keyword (name, specialty or city)."),
        state: str("2-letter US state code, e.g. TX."),
        city: str("City name."),
        postalCode: str("5-digit ZIP code."),
        taxonomy: str("Specialty description, e.g. Dentist, Cardiology, Pharmacy."),
        entityType: { type: "string", description: "individual (NPI-1) or organization (NPI-2).", enum: ["individual", "organization"] },
        name: str("Provider last name or organization name."),
        limit: lim(200),
      },
    },
  },
  {
    id: "sec-form-4",
    tool: "search_sec_form_4",
    title: "SEC Form 4 Insider Trades",
    description:
      "Search SEC Form 4 corporate insider buying & selling transactions (insider, role, ticker, transaction code, shares, price, value). Free preview returns up to 3 live samples; paid modes return up to 15.",
    worker: "https://sec-form-4-api.blushdata.workers.dev",
    rapidApiHost: "sec-form-4-insider-trades1.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "sec-form-4-insider-trades1",
    apifyUrl: APIFY_USER + "sec-form-4-insider-trades",
    listPath: "/v1/trades",
    searchPath: "/v1/search",
    maxPaidLimit: 15,
    paidParams: ["q", "ticker", "transactionCode", "days", "minValue", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Keyword for full-text search of Form 4 filings (company or insider name)."),
        ticker: str("Issuer ticker, e.g. AAPL."),
        transactionCode: str("Transaction code(s), comma separated: P open-market purchase, S sale, A grant, M option exercise, etc."),
        days: int("Look back N days (default 7 without ticker, 30 with ticker/keyword; max 365).", 365),
        minValue: num("Minimum transaction value in USD."),
        limit: lim(15),
      },
    },
  },
  {
    id: "grants-gov",
    tool: "search_grants_gov",
    title: "Grants.gov Federal Grant Opportunities",
    description:
      "Search US federal grant opportunities on Grants.gov by keyword, agency, status, category and eligibility. Free preview returns up to 3 live samples; paid modes return up to 100.",
    worker: "https://grants-gov-api.blushdata.workers.dev",
    rapidApiHost: "grants-gov-federal-grant-opportunities.p.rapidapi.com",
    rapidApiUrl: RAPID_PROVIDER + "grants-gov-federal-grant-opportunities",
    apifyUrl: null,
    listPath: "/v1/grants",
    searchPath: "/v1/search",
    maxPaidLimit: 100,
    paidParams: ["q", "agency", "status", "category", "eligibility", "limit"],
    inputSchema: {
      type: "object",
      properties: {
        q: str("Keyword, e.g. education, renewable energy, rural health."),
        agency: str("Agency code(s), e.g. HHS, NSF, DOE."),
        status: str("posted, forecasted, closed, archived (comma separated). Default posted."),
        category: str("Funding activity category code(s)."),
        eligibility: str("Eligibility code(s)."),
        limit: lim(100),
      },
    },
  },
];

export type Args = Record<string, unknown>;

export class PreviewError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export function argStr(a: Args, k: string): string | undefined {
  const v = a[k];
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s === "" ? undefined : s;
}
function argInt(a: Args, k: string, min: number, max: number): number | undefined {
  const s = argStr(a, k);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw new PreviewError("bad_request", "\"" + k + "\" must be an integer between " + min + " and " + max + ".");
  return n;
}
function argNum(a: Args, k: string): number | undefined {
  const s = argStr(a, k);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) throw new PreviewError("bad_request", "\"" + k + "\" must be a non-negative number.");
  return n;
}
function argBool(a: Args, k: string, def: boolean): boolean {
  const s = argStr(a, k);
  if (s === undefined) return def;
  return ["true", "1", "yes"].includes(s.toLowerCase());
}
function states(a: Args): string[] {
  const s = argStr(a, "state");
  if (!s) return [];
  const out = [...new Set(s.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean))];
  for (const x of out) if (!/^[A-Z]{2}$/.test(x)) throw new PreviewError("bad_request", "Invalid state \"" + x + "\". Use 2-letter US state codes like TX, CA.");
  return out;
}
const isoDay = (offsetDays: number) => new Date(Date.now() - offsetDays * 86_400_000).toISOString().slice(0, 10);
const ymd = (d: string | undefined | null) => (d && /^\d{8}$/.test(d) ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : d ?? null);
const clean = (v: unknown) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());
const toInt = (v: unknown) => {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const phone = (v: unknown) => {
  const s = clean(v);
  if (!s) return null;
  const d = s.replace(/\D/g, "");
  return d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : s;
};

async function getJson(url: string, headers: Record<string, string>, init: RequestInit = {}): Promise<any> {
  let attempt = 0;
  for (;;) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(25_000) });
    } catch (e) {
      if (attempt++ < 2) continue;
      throw new PreviewError("upstream_error", "Upstream request failed: " + (e as Error).message);
    }
    if (res.ok) {
      try {
        return await res.json();
      } catch {
        throw new PreviewError("upstream_error", "Upstream returned non-JSON content.");
      }
    }
    if ((res.status === 429 || res.status >= 500) && attempt++ < 2) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
      continue;
    }
    throw new PreviewError("upstream_error", "Upstream returned HTTP " + res.status + ".");
  }
}

export interface PreviewResult {
  totalMatches: number | null;
  records: unknown[];
  filters: Record<string, unknown>;
}

// ---------------- FMCSA ----------------
const DOT_OPS: Record<string, string> = { A: "Interstate", B: "Intrastate Hazmat", C: "Intrastate Non-Hazmat" };
const OP_ALIAS: Record<string, string> = { a: "A", interstate: "A", b: "B", "intrastate hazmat": "B", hazmat: "B", c: "C", "intrastate non-hazmat": "C", intrastate: "C" };
const soql = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const like = (s: string) => soql("%" + s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_") + "%");

function fmcsaRecord(r: Record<string, string | undefined>) {
  const pu = toInt(r.power_units);
  return {
    dotNumber: clean(r.dot_number),
    legalName: clean(r.legal_name),
    dbaName: clean(r.dba_name),
    status: r.status_code === "A" ? "Active" : clean(r.status_code),
    addedDate: ymd(r.add_date),
    carrierOperation: r.carrier_operation ? (DOT_OPS[r.carrier_operation] ?? r.carrier_operation) : null,
    phone: phone(r.phone),
    email: clean(r.email_address)?.toLowerCase() ?? null,
    companyOfficer: clean(r.company_officer_1),
    address: [clean(r.phy_street), clean(r.phy_city), clean(r.phy_state), clean(r.phy_zip)].filter(Boolean).join(", ") || null,
    city: clean(r.phy_city),
    state: clean(r.phy_state),
    powerUnits: pu,
    truckUnits: toInt(r.truck_units),
    totalDrivers: toInt(r.total_drivers),
    hazmat: r.hm_ind === "Y",
    classification: clean(r.classdef),
    sourceUrl: r.dot_number ? "https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=" + r.dot_number : null,
  };
}

async function previewFmcsa(a: Args): Promise<PreviewResult> {
  const st = states(a);
  const q = argStr(a, "q");
  const where: string[] = ["status_code = 'A'"];
  if (st.length) where.push("phy_state in (" + st.map(soql).join(", ") + ")");
  let order = "add_date DESC, dot_number DESC";
  const filters: Record<string, unknown> = { state: st };
  if (q) {
    const lit = like(q.toUpperCase());
    where.push("(upper(legal_name) like " + lit + " OR upper(dba_name) like " + lit + " OR upper(phy_city) like " + lit + ")");
    order = "power_units::number DESC, dot_number DESC";
    filters.q = q;
  } else {
    const minPu = argInt(a, "minPowerUnits", 0, 10_000_000);
    const maxPu = argInt(a, "maxPowerUnits", 0, 10_000_000);
    const days = argInt(a, "days", 0, 3650);
    if (minPu !== undefined) { where.push("power_units::number >= " + minPu); filters.minPowerUnits = minPu; }
    if (maxPu !== undefined) { where.push("power_units::number <= " + maxPu); filters.maxPowerUnits = maxPu; }
    if (days) { where.push("add_date >= '" + isoDay(days).replace(/-/g, "") + "'"); filters.days = days; }
    const opRaw = argStr(a, "carrierOperation");
    if (opRaw) {
      const ops = [...new Set(opRaw.split(",").map((o) => {
        const c = OP_ALIAS[o.trim().toLowerCase()];
        if (!c) throw new PreviewError("bad_request", "Invalid carrierOperation \"" + o + "\".");
        return c;
      }))];
      where.push("carrier_operation in (" + ops.map(soql).join(", ") + ")");
      filters.carrierOperation = ops;
    }
  }
  const base = "https://data.transportation.gov/resource/az4n-8mr2.json";
  const ua = { "User-Agent": "Mozilla/5.0 (compatible; USPublicDataMCP/1.0)" };
  const w = encodeURIComponent(where.join(" AND "));
  const [rows, cnt] = await Promise.all([
    getJson(base + "?$where=" + w + "&$order=" + encodeURIComponent(order) + "&$limit=" + PREVIEW_LIMIT, ua),
    getJson(base + "?$select=count(*)&$where=" + w, ua).catch(() => null),
  ]);
  if (!Array.isArray(rows)) throw new PreviewError("upstream_error", "Unexpected FMCSA response.");
  const total = Array.isArray(cnt) && cnt[0]?.count !== undefined ? Number(cnt[0].count) : null;
  return { totalMatches: total, records: rows.map(fmcsaRecord), filters };
}

// ---------------- NPI ----------------
function npiRecord(r: any) {
  const b = r.basic ?? {};
  const addrs: any[] = Array.isArray(r.addresses) ? r.addresses : [];
  const loc = addrs.find((x) => x.address_purpose === "LOCATION") ?? addrs[0] ?? {};
  const tax: any[] = Array.isArray(r.taxonomies) ? r.taxonomies : [];
  const primary = tax.find((t) => t.primary) ?? tax[0] ?? {};
  const org = r.enumeration_type === "NPI-2";
  return {
    npi: clean(r.number),
    entityType: org ? "organization" : "individual",
    name: org ? clean(b.organization_name) : [clean(b.name_prefix), clean(b.first_name), clean(b.middle_name), clean(b.last_name), clean(b.credential)].filter(Boolean).join(" ") || null,
    specialty: clean(primary.desc),
    taxonomyCode: clean(primary.code),
    license: clean(primary.license),
    licenseState: clean(primary.state),
    address: [clean(loc.address_1), clean(loc.address_2), clean(loc.city), clean(loc.state), clean(loc.postal_code)].filter(Boolean).join(", ") || null,
    city: clean(loc.city),
    state: clean(loc.state),
    postalCode: clean(loc.postal_code),
    phone: clean(loc.telephone_number),
    fax: clean(loc.fax_number),
    authorizedOfficial: org ? [clean(b.authorized_official_first_name), clean(b.authorized_official_last_name), clean(b.authorized_official_title_or_position) ? "(" + b.authorized_official_title_or_position + ")" : null].filter(Boolean).join(" ") || null : null,
    enumerationDate: clean(b.enumeration_date),
    lastUpdated: clean(b.last_updated),
    status: b.status === "A" ? "Active" : clean(b.status),
    sourceUrl: r.number ? "https://npiregistry.cms.hhs.gov/provider-view/" + r.number : null,
  };
}

async function previewNpi(a: Args): Promise<PreviewResult> {
  const qs = new URLSearchParams({ version: "2.1", limit: String(PREVIEW_LIMIT) });
  const filters: Record<string, unknown> = {};
  const st = states(a);
  if (st.length > 1) throw new PreviewError("bad_request", "NPI search accepts a single state.");
  if (st.length) { qs.set("state", st[0]); filters.state = st[0]; }
  for (const k of ["city", "postalCode", "taxonomy", "name", "q"]) {
    const v = argStr(a, k);
    if (!v) continue;
    filters[k] = v;
    if (k === "postalCode") qs.set("postal_code", v);
    else if (k === "taxonomy") qs.set("taxonomy_description", v);
    else if (k === "name") {
      const et = argStr(a, "entityType")?.toLowerCase();
      if (et === "organization" || /\b(inc|llc|clinic|hospital|center|health|medical|group|associates|pc|pllc)\b/i.test(v)) qs.set("organization_name", v.includes("*") ? v : v + "*");
      else qs.set("last_name", v.includes("*") ? v : v + "*");
    } else if (k === "q") {
      // Free-text: NPPES has no keyword search; try organization name, fall back to taxonomy description.
      qs.set("organization_name", v.includes("*") ? v : "*" + v + "*");
    } else qs.set(k, v);
  }
  const et = argStr(a, "entityType")?.toLowerCase();
  if (et) {
    if (!["individual", "organization"].includes(et)) throw new PreviewError("bad_request", "entityType must be individual or organization.");
    qs.set("enumeration_type", et === "organization" ? "NPI-2" : "NPI-1");
    filters.entityType = et;
  }
  if ([...qs.keys()].filter((k) => !["version", "limit"].includes(k)).length === 0) {
    qs.set("state", "CA");
    filters.state = "CA";
    filters.note = "No filters given; defaulted to state=CA.";
  }
  const url = "https://npiregistry.cms.hhs.gov/api/?";
  let data = await getJson(url + qs.toString(), {});
  let results: any[] = Array.isArray(data?.results) ? data.results : [];
  const q = argStr(a, "q");
  if (!results.length && q && qs.has("organization_name")) {
    qs.delete("organization_name");
    qs.set("taxonomy_description", q);
    data = await getJson(url + qs.toString(), {});
    results = Array.isArray(data?.results) ? data.results : [];
    if (!results.length) {
      qs.delete("taxonomy_description");
      qs.set("last_name", q.includes("*") ? q : q + "*");
      data = await getJson(url + qs.toString(), {});
      results = Array.isArray(data?.results) ? data.results : [];
    }
  }
  if (data?.Errors) throw new PreviewError("bad_request", "NPI Registry: " + data.Errors.map((e: any) => e.description).join("; "));
  return { totalMatches: null, records: results.slice(0, PREVIEW_LIMIT).map(npiRecord), filters };
}

// ---------------- SAM.gov ----------------
function samRecord(h: any) {
  const orgs: any[] = Array.isArray(h.organizationHierarchy) ? h.organizationHierarchy : [];
  const dept = orgs.find((o) => o.type === "DEPARTMENT")?.name ?? orgs[0]?.name ?? null;
  const office = orgs.length ? orgs[orgs.length - 1] : null;
  const desc = Array.isArray(h.descriptions) && h.descriptions[0]?.content ? String(h.descriptions[0].content).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : null;
  return {
    noticeId: clean(h._id),
    title: clean(h.title),
    solicitationNumber: clean(h.solicitationNumber),
    noticeType: clean(h.type?.value),
    department: clean(dept),
    office: clean(office?.name),
    officeState: clean(office?.address?.state),
    publishedDate: clean(h.publishDate),
    modifiedDate: clean(h.modifiedDate),
    responseDeadline: clean(h.responseDateActual ?? h.responseDate),
    active: h.isActive ?? null,
    description: desc ? (desc.length > 400 ? desc.slice(0, 400) + "…" : desc) : null,
    sourceUrl: h._id ? "https://sam.gov/opp/" + h._id + "/view" : null,
  };
}

async function previewSam(a: Args): Promise<PreviewResult> {
  const qs = new URLSearchParams({ index: "opp", mode: "search", sort: "-modifiedDate", page: "0", size: String(PREVIEW_LIMIT), is_active: "true" });
  const filters: Record<string, unknown> = {};
  const q = argStr(a, "q");
  if (q) { qs.set("q", q); filters.q = q; }
  const st = states(a);
  if (st.length) { qs.set("pop_state", st.join(",")); filters.state = st; }
  for (const [k, p] of [["naics", "naics"], ["setAside", "set_aside"], ["noticeType", "notice_type"]] as const) {
    const v = argStr(a, k);
    if (v) { qs.set(p, k === "setAside" ? v.toUpperCase() : v); filters[k] = v; }
  }
  const days = argInt(a, "days", 1, 365);
  if (days) { qs.set("size", "40"); filters.days = days; }
  const data = await getJson("https://sam.gov/api/prod/sgs/v1/search/?" + qs.toString(), { "User-Agent": "Mozilla/5.0 (compatible; USPublicDataMCP/1.0)", Accept: "application/hal+json, */*" });
  let hits: any[] = data?._embedded?.results ?? [];
  if (days) {
    const cutoff = Date.now() - days * 86_400_000;
    hits = hits.filter((h) => {
      const ts = Date.parse(h.modifiedDate ?? h.publishDate ?? "");
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }
  return { totalMatches: days ? null : (data?.page?.totalElements ?? null), records: hits.slice(0, PREVIEW_LIMIT).map(samRecord), filters };
}

// ---------------- Grants.gov ----------------
async function previewGrants(a: Args): Promise<PreviewResult> {
  const q = argStr(a, "q");
  const status = argStr(a, "status") ?? "posted";
  const statuses = status.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const s of statuses) if (!["posted", "forecasted", "closed", "archived"].includes(s)) throw new PreviewError("bad_request", "Invalid status \"" + s + "\".");
  const body: Record<string, unknown> = { oppStatuses: statuses.join("|"), rows: PREVIEW_LIMIT, startRecordNum: 0 };
  const filters: Record<string, unknown> = { status: statuses };
  if (q) { body.keyword = q; filters.q = q; }
  for (const k of ["agency", "category", "eligibility"] as const) {
    const v = argStr(a, k);
    if (!v) continue;
    filters[k] = v;
    body[k === "category" ? "fundingCategories" : k === "eligibility" ? "eligibilities" : "agencies"] = v.toUpperCase();
  }
  const json = await getJson("https://api.grants.gov/v1/api/search2", {}, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (json?.errorcode !== undefined && json.errorcode !== 0) throw new PreviewError("upstream_error", "Grants.gov error: " + (json.msg ?? json.errorcode));
  const d = json?.data ?? {};
  const hits: any[] = Array.isArray(d.oppHits) ? d.oppHits : [];
  const mdY = (s: string | undefined) => {
    const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? m[3] + "-" + m[1] + "-" + m[2] : (s ?? null);
  };
  const records = hits.slice(0, PREVIEW_LIMIT).map((h) => ({
    opportunityId: clean(h.id),
    opportunityNumber: clean(h.number),
    title: clean(h.title),
    agencyCode: clean(h.agencyCode),
    agency: clean(h.agency),
    openDate: mdY(h.openDate),
    closeDate: mdY(h.closeDate),
    status: clean(h.oppStatus),
    documentType: clean(h.docType),
    assistanceListingNumbers: Array.isArray(h.cfdaList) ? h.cfdaList : [],
    sourceUrl: h.id ? "https://www.grants.gov/search-results-detail/" + h.id : null,
  }));
  return { totalMatches: d.hitCount ?? null, records, filters };
}

// ---------------- SEC Form D ----------------
export interface SecEnv { SEC_USER_AGENT?: string }
const DEFAULT_SEC_UA = "USPublicDataMCP/1.0 (contact: dzq1007650105@gmail.com)";

function formDHit(h: any): FormDHit | null {
  const [accessionNumber, fileName] = String(h?._id ?? "").split(":");
  const src = h?._source ?? {};
  if (!accessionNumber || !src?.ciks?.[0]) return null;
  return {
    accessionNumber,
    fileName: fileName || "primary_doc.xml",
    cik: String(src.ciks[0]),
    form: String(src.form ?? src.file_type ?? ""),
    fileDate: String(src.file_date ?? ""),
    displayName: String(src.display_names?.[0] ?? ""),
    bizStates: Array.isArray(src.biz_states) ? src.biz_states : [],
    bizLocation: src.biz_locations?.[0] ?? null,
    incStates: Array.isArray(src.inc_states) ? src.inc_states : [],
  };
}

async function previewFormD(a: Args, env: SecEnv): Promise<PreviewResult> {
  const client = new FormDSecClient(env.SEC_USER_AGENT?.trim() || DEFAULT_SEC_UA);
  const q = argStr(a, "q");
  const st = states(a);
  const daysBack = argInt(a, "daysBack", 1, 365) ?? (q ? 90 : 7);
  const sd = argStr(a, "startDate");
  const ed = argStr(a, "endDate");
  for (const d of [sd, ed]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new PreviewError("bad_request", "Dates must be YYYY-MM-DD.");
  const endDate = (!q && ed) || isoDay(0);
  const startDate = (!q && sd) || isoDay(Math.min(daysBack, q ? 365 : 30) - 1);
  const includeAmendments = argBool(a, "includeAmendments", Boolean(q));
  const excludePooled = argBool(a, "excludePooledFunds", !q);
  const minAmount = argNum(a, "minAmountSold");
  const industry = q ? undefined : argStr(a, "industry");
  const filters: Record<string, unknown> = { q: q ?? null, startDate, endDate, state: st, excludePooledFunds: excludePooled, includeAmendments, minAmountSold: minAmount ?? null, industry: industry ?? null };

  const records: unknown[] = [];
  let total: number | null = null;
  let scanned = 0;
  for (let from = 0; from < 100 && records.length < PREVIEW_LIMIT; from += 100) {
    const page = await client.searchFormD({ query: q, forms: includeAmendments ? "D,D/A" : "D", startDate, endDate, from, locationCodes: st.length ? st : undefined });
    if (total === null) total = page.total;
    if (!page.hits.length) break;
    for (const hit of page.hits) {
      if (records.length >= PREVIEW_LIMIT || scanned >= 40) break;
      scanned++;
      let rec: any;
      try {
        const xml = await client.getText(FormDSecClient.filingXmlUrl(hit));
        rec = parseFormD(xml, hit);
      } catch {
        continue;
      }
      if (excludePooled && rec.isPooledInvestmentFund) continue;
      if (minAmount !== undefined && (rec.totalAmountSoldUsd ?? 0) < minAmount) continue;
      if (industry && !String(rec.industryGroup ?? "").toLowerCase().includes(industry.toLowerCase())) continue;
      records.push({
        accessionNumber: rec.accessionNumber,
        formType: rec.formType,
        filingDate: rec.filingDate ?? hit.fileDate,
        companyName: rec.companyName ?? hit.displayName,
        cik: rec.cik,
        entityType: rec.entityType,
        city: rec.city,
        state: rec.state,
        phone: rec.phone,
        industryGroup: rec.industryGroup,
        isPooledInvestmentFund: rec.isPooledInvestmentFund,
        dateOfFirstSale: rec.dateOfFirstSale,
        totalOfferingAmountUsd: rec.totalOfferingAmountUsd,
        totalAmountSoldUsd: rec.totalAmountSoldUsd,
        investorsCount: rec.investorsCount,
        minimumInvestmentUsd: rec.minimumInvestmentUsd,
        executivesAndDirectors: (rec.executivesAndDirectors ?? []).slice(0, 5),
        filingUrl: rec.filingUrl,
      });
    }
    if (page.hits.length < 100 || scanned >= 40) break;
  }
  return { totalMatches: total, records, filters };
}

// ---------------- SEC Form 4 ----------------
let tickerMap: Map<string, string> | null = null;
let tickerMapExpires = 0;

function form4Hit(h: any): Form4Hit | null {
  const [accessionNumber, fileName] = String(h?._id ?? "").split(":");
  const src = h?._source ?? {};
  if (!accessionNumber || !fileName || !Array.isArray(src?.ciks) || !src.ciks.length) return null;
  if (!fileName.toLowerCase().endsWith(".xml")) return null;
  return {
    accessionNumber,
    fileName,
    cik: String(src.ciks[src.ciks.length - 1]),
    ciks: src.ciks.map((c: unknown) => String(c)),
    form: String(src.form ?? src.file_type ?? ""),
    fileDate: String(src.file_date ?? ""),
    displayName: Array.isArray(src.display_names) ? src.display_names.join(" | ") : "",
    bizStates: Array.isArray(src.biz_states) ? src.biz_states : [],
    bizLocation: src.biz_locations?.[0] ?? null,
    incStates: Array.isArray(src.inc_states) ? src.inc_states : [],
  };
}

async function previewForm4(a: Args, env: SecEnv): Promise<PreviewResult> {
  const client = new Form4SecClient(env.SEC_USER_AGENT?.trim() || DEFAULT_SEC_UA);
  const q = argStr(a, "q");
  const ticker = argStr(a, "ticker")?.toUpperCase();
  const codes = (argStr(a, "transactionCode") ?? "").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);
  const days = argInt(a, "days", 1, 365) ?? (ticker || q ? 30 : 7);
  const minValue = argNum(a, "minValue");
  const filters: Record<string, unknown> = { q: q ?? null, ticker: ticker ?? null, transactionCode: codes, days, minValue: minValue ?? null };
  let ciks: string[] | undefined;
  if (ticker) {
    if (!tickerMap || tickerMapExpires <= Date.now()) {
      const parsed = JSON.parse(await client.getText("https://www.sec.gov/files/company_tickers.json"));
      const m = new Map<string, string>();
      for (const e of Object.values(parsed) as any[]) if (e?.ticker && e?.cik_str !== undefined) m.set(String(e.ticker).toUpperCase(), String(e.cik_str).padStart(10, "0"));
      tickerMap = m;
      tickerMapExpires = Date.now() + 6 * 3600_000;
    }
    const cik = tickerMap.get(ticker);
    if (!cik) return { totalMatches: 0, records: [], filters };
    ciks = [cik];
  }
  const startDate = isoDay(days);
  const endDate = isoDay(0);
  const records: unknown[] = [];
  let total: number | null = null;
  let scanned = 0;
  for (let from = 0; from < 100 && records.length < PREVIEW_LIMIT; from += 100) {
    // EDGAR full-text search returns 0 hits for forms "4,4/A" combined with a CIK filter, so use "4" when filtering by ticker.
    const page = await client.searchForm4({ q, forms: ciks ? "4" : "4,4/A", startDate, endDate, from, ciks });
    if (total === null) total = page.total;
    if (!page.hits.length) break;
    for (const hit of page.hits) {
      if (records.length >= PREVIEW_LIMIT || scanned >= 15) break;
      scanned++;
      let trades: any[];
      try {
        const xmlUrl = Form4SecClient.filingXmlUrl(hit);
        trades = parseForm4(await client.getText(xmlUrl), hit, xmlUrl);
      } catch {
        continue;
      }
      for (const t of trades) {
        if (ticker && t.issuerTicker && String(t.issuerTicker).toUpperCase() !== ticker) continue;
        if (codes.length && (!t.transactionCode || !codes.includes(String(t.transactionCode).toUpperCase()))) continue;
        if (minValue !== undefined && (t.transactionValueUsd === null || t.transactionValueUsd < minValue)) continue;
        records.push({
          accessionNumber: t.accessionNumber,
          filingDate: t.filingDate ?? hit.fileDate,
          transactionDate: t.transactionDate,
          issuerName: t.issuerName,
          issuerTicker: t.issuerTicker,
          insiderName: t.insiderName,
          insiderRoles: t.insiderRoles,
          officerTitle: t.officerTitle,
          securityTitle: t.securityTitle,
          transactionCode: t.transactionCode,
          transactionType: t.transactionType,
          shares: t.shares ?? t.transactionShares ?? null,
          pricePerShare: t.pricePerShare ?? null,
          transactionValueUsd: t.transactionValueUsd ?? null,
          sharesOwnedAfter: t.sharesOwnedAfter ?? t.sharesOwnedFollowingTransaction ?? null,
          filingUrl: t.filingUrl ?? Form4SecClient.filingIndexUrl(hit),
        });
        if (records.length >= PREVIEW_LIMIT) break;
      }
    }
    if (page.hits.length < 100 || scanned >= 15) break;
  }
  return { totalMatches: total, records, filters };
}

export async function runPreview(id: string, a: Args, env: SecEnv): Promise<PreviewResult> {
  switch (id) {
    case "fmcsa": return previewFmcsa(a);
    case "npi": return previewNpi(a);
    case "sam-gov": return previewSam(a);
    case "grants-gov": return previewGrants(a);
    case "sec-form-d": return previewFormD(a, env);
    case "sec-form-4": return previewForm4(a, env);
    default: throw new PreviewError("not_found", "Unknown source " + id);
  }
}
