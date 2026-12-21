/**
 * Thin, polite HTTP client for SEC EDGAR public endpoints.
 * SEC asks for a descriptive User-Agent with contact info and <= 10 requests/second.
 */
const log = { warning: (...a: unknown[]) => console.warn(...a) };

export const DEFAULT_USER_AGENT = 'FormDFundingLeadsAPI/1.0 (contact: research@example.com)';

export interface SearchHit {
    accessionNumber: string;
    fileName: string;
    cik: string;
    form: string;
    fileDate: string;
    displayName: string;
    bizStates: string[];
    bizLocation: string | null;
    incStates: string[];
}

export interface SearchPage {
    total: number;
    totalRelation: string;
    hits: SearchHit[];
}

export class SecClient {
    private lastRequestAt = 0;
    private chain: Promise<void> = Promise.resolve();
    public requestCount = 0;

    constructor(
        private readonly userAgent: string = DEFAULT_USER_AGENT,
        /** Minimum spacing between request starts (ms). 125 ms => max 8 req/s, under SEC's 10 req/s fair-access limit. */
        private readonly minIntervalMs = 125,
        private readonly maxRetries = 4,
    ) {}

    /** Serializes request starts so concurrent workers still respect the global rate limit. */
    private throttle(): Promise<void> {
        const next = this.chain.then(async () => {
            const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
            if (wait > 0) await sleep(wait);
            this.lastRequestAt = Date.now();
        });
        this.chain = next.catch(() => undefined);
        return next;
    }

    async getText(url: string): Promise<string> {
        let attempt = 0;
        for (;;) {
            await this.throttle();
            this.requestCount++;
            let res: Response | undefined;
            try {
                res = await fetch(url, {
                    headers: {
                        'User-Agent': this.userAgent,
                        Accept: 'application/json, text/xml, application/xml, */*',
                        'Accept-Encoding': 'gzip, deflate',
                    },
                    signal: AbortSignal.timeout(30_000),
                });
            } catch (err) {
                if (attempt++ < this.maxRetries) {
                    const backoff = 500 * 2 ** attempt;
                    log.warning(`Network error for ${url}: ${(err as Error).message}. Retrying in ${backoff} ms`);
                    await sleep(backoff);
                    continue;
                }
                throw err;
            }
            if (res.ok) return res.text();
            if (res.status === 404) throw new NotFoundError(url);
            const retryable = res.status === 429 || res.status === 403 || res.status >= 500;
            if (retryable && attempt++ < this.maxRetries) {
                const retryAfter = Number(res.headers.get('retry-after'));
                const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
                log.warning(`SEC returned HTTP ${res.status} for ${url}. Retrying in ${backoff} ms (attempt ${attempt}/${this.maxRetries})`);
                await sleep(backoff);
                continue;
            }
            throw new Error(`SEC request failed: HTTP ${res.status} ${res.statusText} for ${url}`);
        }
    }

    async searchFormD(params: {
        query?: string;
        forms: string;
        startDate: string;
        endDate: string;
        from: number;
        locationCodes?: string[];
        ciks?: string[];
    }): Promise<SearchPage> {
        const qs = new URLSearchParams();
        qs.set('q', params.query ?? '');
        qs.set('forms', params.forms);
        qs.set('dateRange', 'custom');
        qs.set('startdt', params.startDate);
        qs.set('enddt', params.endDate);
        if (params.from > 0) qs.set('from', String(params.from));
        if (params.locationCodes?.length) qs.set('locationCodes', params.locationCodes.join(','));
        if (params.ciks?.length) qs.set('ciks', params.ciks.join(','));
        const url = `https://efts.sec.gov/LATEST/search-index?${qs.toString()}`;
        const body = await this.getText(url);
        let json: any;
        try {
            json = JSON.parse(body);
        } catch {
            throw new Error('SEC full-text search returned a non-JSON response (possibly a temporary block).');
        }
        const hitsRaw: any[] = json?.hits?.hits ?? [];
        const hits: SearchHit[] = [];
        for (const h of hitsRaw) {
            const id: string = h?._id ?? '';
            const [accessionNumber, fileName] = id.split(':');
            const src = h?._source ?? {};
            if (!accessionNumber || !fileName || !src?.ciks?.[0]) continue;
            hits.push({
                accessionNumber,
                fileName,
                cik: String(src.ciks[0]),
                form: String(src.form ?? src.file_type ?? ''),
                fileDate: String(src.file_date ?? ''),
                displayName: String(src.display_names?.[0] ?? ''),
                bizStates: Array.isArray(src.biz_states) ? src.biz_states : [],
                bizLocation: src.biz_locations?.[0] ?? null,
                incStates: Array.isArray(src.inc_states) ? src.inc_states : [],
            });
        }
        return {
            total: Number(json?.hits?.total?.value ?? 0),
            totalRelation: String(json?.hits?.total?.relation ?? 'eq'),
            hits,
        };
    }

    /** Look up a single Form D / D/A filing by dashed accession number via EDGAR full-text search. */
    async findByAccession(accession: string): Promise<SearchHit | null> {
        const qs = new URLSearchParams({ q: accession });
        const body = await this.getText("https://efts.sec.gov/LATEST/search-index?" + qs.toString());
        let json: any;
        try {
            json = JSON.parse(body);
        } catch {
            throw new Error('SEC full-text search returned a non-JSON response (possibly a temporary block).');
        }
        for (const h of json?.hits?.hits ?? []) {
            const [accessionNumber, fileName] = String(h?._id ?? '').split(':');
            const src = h?._source ?? {};
            if (accessionNumber !== accession || !src?.ciks?.[0]) continue;
            const form = String(src.form ?? src.file_type ?? '');
            if (!/^D(\/A)?$/i.test(form)) continue;
            return {
                accessionNumber,
                fileName: fileName || 'primary_doc.xml',
                cik: String(src.ciks[0]),
                form,
                fileDate: String(src.file_date ?? ''),
                displayName: String(src.display_names?.[0] ?? ''),
                bizStates: Array.isArray(src.biz_states) ? src.biz_states : [],
                bizLocation: src.biz_locations?.[0] ?? null,
                incStates: Array.isArray(src.inc_states) ? src.inc_states : [],
            };
        }
        return null;
    }

    static filingXmlUrl(hit: SearchHit): string {
        const cikNum = String(Number(hit.cik));
        return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${hit.accessionNumber.replace(/-/g, '')}/${hit.fileName}`;
    }

    static filingIndexUrl(hit: Pick<SearchHit, 'cik' | 'accessionNumber'>): string {
        const cikNum = String(Number(hit.cik));
        return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${hit.accessionNumber.replace(/-/g, '')}/${hit.accessionNumber}-index.htm`;
    }
}

export class NotFoundError extends Error {}

export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
