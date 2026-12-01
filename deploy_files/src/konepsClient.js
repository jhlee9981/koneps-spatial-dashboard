/**
 * 공공데이터포털 조달청 나라장터 입찰공고정보서비스02 OpenAPI 클라이언트
 * 공식 엔드포인트: https://apis.data.go.kr/1230000/ad/BidPublicInfoService02
 * 
 * [조달청 서비스 변경 안내 2026-11 반영]
 * 1. BASE URL: https://apis.data.go.kr/1230000/ad/BidPublicInfoService02 (오퍼레이션별 02 접미사)
 * 2. getBidPblancListInfoAtchFileInfo02: 첨부파일(과업지시서, 공고서, 제안요청서 등) 정보조회 분리 오퍼레이션
 * 3. getBidPblancJntcontrctDutyRgnListInfo02: 공동도급의무지역 및 지역의무공동도급비율 정보조회 분리 오퍼레이션
 * 4. getBidPblancIncntvRgnListInfo02: 가산지역 정보조회 분리 오퍼레이션
 * 5. getBidPblancSubsiCnsttyIndstrytyListInfo02: 부공종 정보조회 분리 오퍼레이션
 */

const DEFAULT_SERVICE_KEY = process.env.KONEPS_API_KEY || "";
const BASE_ENDPOINT = "https://apis.data.go.kr/1230000/ad/BidPublicInfoService02";
const DEFAULT_SEARCH_KEYWORDS = ["공간정보", "도로대장", "GIS", "지하시설물"];

function inferCategory(title) {
  const t = title || "";
  if (/디지털트윈|3차원|3D|실감모형|LOD|가상공간/.test(t)) return "디지털트윈/융합";
  if (/DB|데이터|측량|전산화|갱신|구축|수치지도|지적|지하매설물|지하시설물|도로대장/.test(t)) return "DB/데이터구축";
  if (/유지보수|유지관리|운영|위탁운영|모니터링|헬프데스크/.test(t)) return "유지보수/운영";
  if (/연구|기획|전략|ISP|실태조사|방안|평가|타당성/.test(t)) return "기획/연구/ISP";
  return "시스템/SW구축";
}

function inferOrgType(instName) {
  const name = instName || "";
  if (/부$|처$|청$|원$|국토지리정보원|산림청|해양수산부|국토교통부|국방/.test(name)) return "국가기관";
  if (/특별시$|광역시$|특별자치도$|도$|시$|군$|구$|청사/.test(name)) return "지자체";
  if (/공사$|공단$|진흥원$|정보원$|센터$|기술원$|연구원$|협회$/.test(name)) return "공공기관";
  return "공공기관";
}

function inferKeyThemes(title) {
  const themes = [];
  const map = {
    "공간정보": /공간정보/,
    "도로대장": /도로대장|도로관리|도로시설물/,
    "GIS": /gis|지리정보/i,
    "디지털트윈": /디지털트윈|가상도시/,
    "3D/3차원": /3차원|3D|LOD/,
    "지하시설물": /지하공간|지하시설물|지하매설물|상하수도|가스배관/,
    "지적재조사": /지적|연속지적/,
    "수치지도": /수치지도|국가기본도/,
    "클라우드": /클라우드|네이티브/,
    "자율주행": /자율주행|정밀도로/,
    "스마트시티": /스마트시티|스마트도시/,
    "오픈API/포털": /포털|오픈플랫폼|브이월드|API/,
    "해양/수자원": /해양|수자원|하천|댐/,
    "재난안전": /재난|안전|방재|산불/
  };

  for (const [key, regex] of Object.entries(map)) {
    if (regex.test(title)) {
      themes.push(key);
    }
  }

  if (themes.length === 0) themes.push("공간정보", "GIS");
  return themes;
}

// 7일 단위 날짜 청크 생성기 (조달청 Open API 조회기간 최대 7일 제한 준수)
function generateDateRanges(beginDateStr, endDateStr) {
  const pad = n => String(n).padStart(2, '0');
  const formatDt = (d, isEnd = false) => {
    const y = d.getFullYear();
    const m = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    return `${y}${m}${day}${isEnd ? '2359' : '0000'}`;
  };

  let start, end;
  if (!beginDateStr || !endDateStr) {
    end = new Date();
    start = new Date();
    start.setDate(start.getDate() - 28); // 최근 4주(28일)
  } else {
    const parseDt = s => new Date(
      parseInt(s.substring(0, 4), 10),
      parseInt(s.substring(4, 6), 10) - 1,
      parseInt(s.substring(6, 8), 10)
    );
    start = parseDt(beginDateStr);
    end = parseDt(endDateStr);
  }

  const ranges = [];
  let curr = new Date(start);
  while (curr <= end) {
    let next = new Date(curr);
    next.setDate(next.getDate() + 6); // 7일 범위 (조달청 검색 제한 7일 이내 준수)
    if (next > end) next = new Date(end);

    ranges.push({
      bgn: formatDt(curr, false),
      end: formatDt(next, true)
    });

    curr = new Date(next);
    curr.setDate(curr.getDate() + 1);
  }

  return ranges;
}

function isValidKeywordMatch(title, kw) {
  if (!title || !kw) return true;
  if (kw.toUpperCase() === "GIS") {
    // DGIST, GIST, LOGIS, REGIST 등 영문 단어 일부 오매칭 제외 (GIS 단독, GISDB, 한글·기호 인접만 허용)
    return /(^|[^A-Za-z])GIS(DB|[^A-Za-z]|$)/i.test(title);
  }
  return true;
}

/**
 * 1. 실시간 공고 목록 조회 (02 오퍼레이션 다중 키워드 병렬 고속 수신)
 */
async function fetchKonepsBids({
  serviceKey = DEFAULT_SERVICE_KEY,
  keyword = null,
  keywords = null,
  beginDate = null,
  endDate = null,
  maxPages = 1
} = {}) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY || "").trim();
  if (!cleanKey) {
    console.warn('⚠️ KONEPS_API_KEY 환경변수가 설정되지 않아 실시간 OpenAPI 조회를 건너뜁니다.');
    return [];
  }

  // 다중 키워드 정규화 (배열 또는 쉼표 구분 문자열 지원)
  let keywordList = [];
  if (Array.isArray(keywords) && keywords.length > 0) {
    keywordList = keywords;
  } else if (typeof keyword === "string" && keyword.trim()) {
    keywordList = keyword.split(",").map(k => k.trim()).filter(Boolean);
  } else {
    keywordList = [...DEFAULT_SEARCH_KEYWORDS];
  }
  keywordList = Array.from(new Set(keywordList));

  const itemMap = new Map();
  
  // 02 서비스 엔드포인트
  const operations = [
    { op: "getBidPblancListInfoServcPPSSrch02", workType: "일반용역" },
    { op: "getBidPblancListInfoThngPPSSrch02", workType: "물품" },
    { op: "getBidPblancListInfoCnstwkPPSSrch02", workType: "공사" }
  ];

  // 최근 28일 7일 단위 청크
  const chunks = generateDateRanges(beginDate, endDate);
  chunks.reverse(); // 최신 날짜 청크부터 우선 처리

  // 키워드별로 병렬 요청(키워드당 최대 12건 동시 요청으로 공공데이터포털 Rate Limit 안전 준수)
  const flatItems = [];
  for (const kw of keywordList) {
    const tasks = [];
    for (const { op, workType } of operations) {
      const baseUrl = `${BASE_ENDPOINT}/${op}`;
      for (const chunk of chunks) {
        tasks.push((async () => {
          const params = new URLSearchParams({
            serviceKey: cleanKey,
            numOfRows: "100",
            pageNo: "1",
            inqryDiv: "1",
            inqryBgnDt: chunk.bgn,
            inqryEndDt: chunk.end,
            bidNtceNm: kw,
            type: "json"
          });

          const targetUrl = `${baseUrl}?${params.toString()}`;
          try {
            const response = await fetch(targetUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
              signal: AbortSignal.timeout(8000)
            });

            const rawText = await response.text();
            let data = null;
            try {
              data = JSON.parse(rawText);
            } catch (err) {
              return [];
            }

            if (data?.nkoneps?.com?.response?.ResponseError) {
              return [];
            }

            const body = data?.response?.body;
            if (!body || !body.items) {
              return [];
            }

            const items = Array.isArray(body.items) ? body.items : [body.items];
            return items.map(item => ({ item, workType, matchedKeyword: kw }));
          } catch (e) {
            return [];
          }
        })());
      }
    }
    const kwResults = await Promise.all(tasks);
    flatItems.push(...kwResults.flat());
  }

  for (const { item, workType, matchedKeyword } of flatItems) {
    if (!isValidKeywordMatch(item.bidNtceNm || "", matchedKeyword)) {
      continue;
    }
    const fullNo = `${item.bidNtceNo || ""}-${item.bidNtceOrd || "000"}`;
    if (itemMap.has(fullNo)) {
      const existing = itemMap.get(fullNo);
      if (matchedKeyword && !existing.searchKeywords.includes(matchedKeyword)) {
        existing.searchKeywords.push(matchedKeyword);
      }
      continue;
    }

    const budget = Number(item.asignBdgtAmt || item.presmptPrce || 0);
    const noticeDt = item.bidNtceDt ? `${item.bidNtceDt.substring(0, 10)} ${item.bidNtceDt.substring(11, 19)}` : "";
    const closeDt = item.bidClseDt ? `${item.bidClseDt.substring(0, 10)} ${item.bidClseDt.substring(11, 19)}` : "";
    const openDt = item.opengDt ? `${item.opengDt.substring(0, 10)} ${item.opengDt.substring(11, 19)}` : "";

    const proj = {
      bidNtceNo: fullNo,
      bidNtceOrd: item.bidNtceOrd || "000",
      bidNtceNm: item.bidNtceNm || "",
      ntceInsttNm: item.ntceInsttNm || "조달청",
      dminsttNm: item.dminsttNm || item.ntceInsttNm || "",
      orgType: inferOrgType(item.dminsttNm || item.ntceInsttNm),
      category: inferCategory(item.bidNtceNm),
      workType: workType,
      noticeType: item.cntrctCnclsMthdNm || "제한경쟁",
      awardMethod: item.sucsfbidMthdNm || "협상에 의한 계약",
      assignBdgtAmt: budget,
      presmptPrce: Number(item.presmptPrce || Math.round(budget / 1.1)),
      bsisAmt: Number(item.bsisAmount || 0),
      bidNtceDt: noticeDt,
      bidClseDt: closeDt,
      opengDt: openDt,
      bidPrcsTypeNm: "입찰공고중",
      bidNtceDtlUrl: item.bidNtceDtlUrl ? item.bidNtceDtlUrl.replace(':8081', '') : `https://www.g2b.go.kr#PNPE027_01?bidPbancNo=${item.bidNtceNo}&bidPbancOrd=${item.bidNtceOrd || '000'}`,
      isSuccessBidded: false,
      succBidAmt: null,
      succBidCorp: null,
      bidRate: null,
      isUnder500M: budget < 500000000,
      budgetTier: budget < 50000000 ? "5천만 미만" : (budget < 100000000 ? "5천만~1억" : (budget < 300000000 ? "1억~3억" : (budget < 500000000 ? "3억~5억" : "5억 이상"))),
      keyThemes: inferKeyThemes(item.bidNtceNm),
      searchKeywords: matchedKeyword ? [matchedKeyword] : [],
      // 조달청 OpenAPI 공식 입찰자격 기본 내장 필드
      indstrytyLmtYn: item.indstrytyLmtYn || "",
      prdctClsfcLmtYn: item.prdctClsfcLmtYn || "",
      purchsObjPrdctList: item.purchsObjPrdctList || "",
      arsltCmptYn: item.arsltCmptYn || "",
      bidPrtcptLmtYn: item.bidPrtcptLmtYn || "",
      cmmnSpldmdCorpRgnLmtYn: item.cmmnSpldmdCorpRgnLmtYn || "",
      cmmnSpldmdMethdNm: item.cmmnSpldmdMethdNm || "",
      rgnLmtBidLocplcJdgmBssNm: item.rgnLmtBidLocplcJdgmBssNm || "",
      jntcontrctDutyRgnNm1: item.jntcontrctDutyRgnNm1 || "",
      rgnDutyJntcontrctRt: item.rgnDutyJntcontrctRt || "",
      pubPrcrmntClsfcNo: item.pubPrcrmntClsfcNo || "",
      pubPrcrmntClsfcNm: item.pubPrcrmntClsfcNm || "",
      techAbltEvlRt: item.techAbltEvlRt || "",
      bidPrceEvlRt: item.bidPrceEvlRt || "",
      summary: `${item.dminsttNm || item.ntceInsttNm}에서 발주한 ${item.bidNtceNm} 실제 조달청 나라장터 공고입니다.`
    };
    itemMap.set(fullNo, proj);
  }

  const allItems = Array.from(itemMap.values());
  // 최신 공고순 정렬
  allItems.sort((a, b) => (b.bidNtceDt || "").localeCompare(a.bidNtceDt || ""));
  return allItems;
}

/**
 * 2. [신규 02 오퍼레이션] getBidPblancListInfoAtchFileInfo02 (첨부파일정보조회)
 * 과업지시서, 제안요청서, 공고서 원문 다운로드 URL 추출
 */
async function fetchBidAttachments({ bidNtceNo, bidNtceOrd = "000", serviceKey = DEFAULT_SERVICE_KEY }) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  const cleanNo = (bidNtceNo || "").split("-")[0];
  const cleanOrd = (bidNtceOrd || "000").split("-").pop();

  const url = `${BASE_ENDPOINT}/getBidPblancListInfoAtchFileInfo02?` + new URLSearchParams({
    serviceKey: cleanKey,
    inqryDiv: "2",
    bidNtceNo: cleanNo,
    bidNtceOrd: cleanOrd,
    type: "json",
    numOfRows: "20",
    pageNo: "1"
  }).toString();

  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    const text = await res.text();
    const data = JSON.parse(text);
    const body = data?.response?.body;
    if (!body || !body.items) return [];

    const items = Array.isArray(body.items) ? body.items : [body.items];
    return items.map(item => ({
      sno: item.atchSno,
      docType: item.atchDocDivNm || "첨부파일",
      fileName: item.atchFileNm || "첨부파일",
      fileUrl: item.atchFileUrl || "",
      noticeDt: item.ntceNticeDt || ""
    }));
  } catch (err) {
    console.error(`fetchBidAttachments error for ${bidNtceNo}:`, err.message);
    return [];
  }
}

/**
 * 3. [신규 02 오퍼레이션] getBidPblancJntcontrctDutyRgnListInfo02 (공동도급의무지역 정보조회)
 * 지역의무공동도급비율 및 공동도급의무지역명 조회
 */
async function fetchBidJointContract({ bidNtceNo, bidNtceOrd = "000", serviceKey = DEFAULT_SERVICE_KEY }) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  const cleanNo = (bidNtceNo || "").split("-")[0];
  const cleanOrd = (bidNtceOrd || "000").split("-").pop();

  const url = `${BASE_ENDPOINT}/getBidPblancJntcontrctDutyRgnListInfo02?` + new URLSearchParams({
    serviceKey: cleanKey,
    inqryDiv: "2",
    bidNtceNo: cleanNo,
    bidNtceOrd: cleanOrd,
    type: "json",
    numOfRows: "10",
    pageNo: "1"
  }).toString();

  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    const text = await res.text();
    const data = JSON.parse(text);
    const body = data?.response?.body;
    if (!body || !body.items) return [];

    const items = Array.isArray(body.items) ? body.items : [body.items];
    return items.map(item => ({
      dutyRgnNm: item.jntcontrctDutyRgnNm || "",
      dutyRate: item.rgnDutyJntcontrctRt || ""
    }));
  } catch (err) {
    console.error(`fetchBidJointContract error for ${bidNtceNo}:`, err.message);
    return [];
  }
}

/**
 * 4. [신규 02 오퍼레이션] getBidPblancIncntvRgnListInfo02 (가산지역 정보조회)
 */
async function fetchBidIncentiveRegion({ bidNtceNo, bidNtceOrd = "000", serviceKey = DEFAULT_SERVICE_KEY }) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  const cleanNo = (bidNtceNo || "").split("-")[0];
  const cleanOrd = (bidNtceOrd || "000").split("-").pop();

  const url = `${BASE_ENDPOINT}/getBidPblancIncntvRgnListInfo02?` + new URLSearchParams({
    serviceKey: cleanKey,
    inqryDiv: "2",
    bidNtceNo: cleanNo,
    bidNtceOrd: cleanOrd,
    type: "json",
    numOfRows: "10",
    pageNo: "1"
  }).toString();

  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    const text = await res.text();
    const data = JSON.parse(text);
    const body = data?.response?.body;
    if (!body || !body.items) return [];

    const items = Array.isArray(body.items) ? body.items : [body.items];
    return items.map(item => ({
      incentiveRgnNm: item.incntvRgnNm || ""
    }));
  } catch (err) {
    console.error(`fetchBidIncentiveRegion error for ${bidNtceNo}:`, err.message);
    return [];
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(8000)
      });
      const text = await res.text();
      if (res.status === 429 || text.includes("LIMITED_NUMBER_OF_SERVICE_REQUESTS")) {
        if (attempt < maxRetries) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        return { ok: false, rateLimited: true, data: null };
      }
      const data = JSON.parse(text);
      const headerCode = data?.response?.header?.resultCode;
      if (headerCode && headerCode !== "00") {
        return { ok: false, rateLimited: false, data };
      }
      if (data?.OpenAPI_ServiceResponse) {
        if (attempt < maxRetries) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        return { ok: false, rateLimited: true, data };
      }
      return { ok: true, rateLimited: false, data };
    } catch (err) {
      if (attempt < maxRetries) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      return { ok: false, rateLimited: false, data: null };
    }
  }
  return { ok: false, rateLimited: false, data: null };
}

/**
 * 5. [공식 02 오퍼레이션] getBidPblancListInfoPrtcptPsblRgn02 (참가가능지역 정보조회)
 */
async function fetchBidPrtcptPsblRgn({ bidNtceNo, bidNtceOrd = "000", serviceKey = DEFAULT_SERVICE_KEY }) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  if (!cleanKey) return { ok: false, regions: [] };
  const cleanNo = (bidNtceNo || "").split("-")[0];
  const cleanOrd = (bidNtceOrd || "000").split("-").pop();

  const url = `${BASE_ENDPOINT}/getBidPblancListInfoPrtcptPsblRgn02?` + new URLSearchParams({
    serviceKey: cleanKey,
    inqryDiv: "2",
    bidNtceNo: cleanNo,
    bidNtceOrd: cleanOrd,
    type: "json",
    numOfRows: "50",
    pageNo: "1"
  }).toString();

  const { ok, data } = await fetchJsonWithRetry(url, 2);
  if (!ok) return { ok: false, regions: [] };
  const body = data?.response?.body;
  if (!body || !body.items) return { ok: true, regions: [] };

  const items = Array.isArray(body.items) ? body.items : [body.items];
  return {
    ok: true,
    regions: Array.from(new Set(items.map(item => (item.prtcptPsblRgnNm || "").trim()).filter(Boolean)))
  };
}

/**
 * 6. [공식 02 오퍼레이션] getBidPblancListInfoLicenseLimit02 (면허제한 정보조회)
 */
async function fetchBidLicenseLimit({ bidNtceNo, bidNtceOrd = "000", serviceKey = DEFAULT_SERVICE_KEY }) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  if (!cleanKey) return { ok: false, list: [], groups: {} };
  const cleanNo = (bidNtceNo || "").split("-")[0];
  const cleanOrd = (bidNtceOrd || "000").split("-").pop();

  const url = `${BASE_ENDPOINT}/getBidPblancListInfoLicenseLimit02?` + new URLSearchParams({
    serviceKey: cleanKey,
    inqryDiv: "2",
    bidNtceNo: cleanNo,
    bidNtceOrd: cleanOrd,
    type: "json",
    numOfRows: "50",
    pageNo: "1"
  }).toString();

  const { ok, data } = await fetchJsonWithRetry(url, 2);
  if (!ok) return { ok: false, list: [], groups: {} };
  const body = data?.response?.body;
  if (!body || !body.items) return { ok: true, list: [], groups: {} };

  const items = Array.isArray(body.items) ? body.items : [body.items];
  const groups = {};
  const dedupMap = new Map();

  items.forEach(item => {
    const rawName = (item.lcnsLmtNm || "").trim();
    if (!rawName) return;
    const grpNo = String(item.lmtGrpNo || "1");
    const permitted = (item.permsnIndstrytyList || "").trim();

    // "소프트웨어사업자(컴퓨터관련서비스사업)/1468" -> name, code 분리
    const slashIdx = rawName.lastIndexOf("/");
    const nameOnly = slashIdx > 0 ? rawName.substring(0, slashIdx).trim() : rawName;
    const code = slashIdx > 0 ? rawName.substring(slashIdx + 1).trim() : "";

    // 짧은 표시명 생성 (괄호 내부 핵심명 우선 추출)
    let shortName = nameOnly;
    const parenMatch = nameOnly.match(/\((?:기타-)?([^)]+)\)/);
    if (parenMatch && parenMatch[1]) {
      shortName = parenMatch[1].trim();
    }

    const entry = { rawName, name: nameOnly, shortName, code, permitted };
    if (!groups[grpNo]) groups[grpNo] = [];
    if (!groups[grpNo].some(x => x.rawName === rawName)) {
      groups[grpNo].push(entry);
    }

    if (!dedupMap.has(rawName)) {
      dedupMap.set(rawName, { ...entry, groups: [grpNo] });
    } else {
      const ex = dedupMap.get(rawName);
      if (!ex.groups.includes(grpNo)) ex.groups.push(grpNo);
      if (permitted && !ex.permitted) ex.permitted = permitted;
    }
  });

  return {
    ok: true,
    list: Array.from(dedupMap.values()),
    groups
  };
}

/**
 * 7. 공고 배열에 조달청 공식 입찰자격(참가가능지역 + 면허제한) 증분 보강
 *    - 공공데이터포털 초당 요청제한(TPS 429)을 준수하기 위해 소배치(3건) + 350ms 간격 + 자동 재시도 적용
 *    - 성공(ok=true)한 건만 qualificationFetched=true로 확정하여 누락 원천 방지
 */
async function enrichBidsWithQualifications(bids = [], {
  serviceKey = DEFAULT_SERVICE_KEY,
  concurrency = 3,
  delayMs = 350,
  force = false
} = {}) {
  const cleanKey = (serviceKey || DEFAULT_SERVICE_KEY).trim();
  if (!cleanKey || !Array.isArray(bids) || bids.length === 0) return bids;

  const targets = bids.filter(b => force || !b.qualificationFetched);
  if (targets.length === 0) return bids;

  console.log(`🔎 조달청 공식 입찰자격(지역·업종제한) 증분 조회 시작: 대상 ${targets.length}건 / 전체 ${bids.length}건`);
  const t0 = Date.now();
  let successCount = 0;

  for (let i = 0; i < targets.length; i += concurrency) {
    const batch = targets.slice(i, i + concurrency);
    await Promise.all(batch.map(async b => {
      const [rgnRes, licRes] = await Promise.all([
        fetchBidPrtcptPsblRgn({ bidNtceNo: b.bidNtceNo, bidNtceOrd: b.bidNtceOrd || "000", serviceKey: cleanKey }),
        fetchBidLicenseLimit({ bidNtceNo: b.bidNtceNo, bidNtceOrd: b.bidNtceOrd || "000", serviceKey: cleanKey })
      ]);

      if (rgnRes.ok && licRes.ok) {
        const rgns = rgnRes.regions || [];
        b.prtcptPsblRgns = rgns;
        b.regionLimitYn = rgns.length > 0 ? "Y" : "N";
        b.regionLimitLabel = rgns.length > 0 ? "투찰제한" : "제한없음";
        b.licenseLimits = licRes.list || [];
        b.licenseLimitGroups = licRes.groups || {};
        b.qualificationFetched = true;
        b.qualificationFetchedAt = new Date().toISOString();
        successCount++;
      }
    }));

    if (i + concurrency < targets.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  console.log(`✅ 조달청 공식 입찰자격 조회 완료: 성공 ${successCount}/${targets.length}건 (${Date.now() - t0}ms)`);
  return bids;
}

module.exports = {
  fetchKonepsBids,
  fetchBidAttachments,
  fetchBidJointContract,
  fetchBidIncentiveRegion,
  fetchBidPrtcptPsblRgn,
  fetchBidLicenseLimit,
  enrichBidsWithQualifications,
  isValidKeywordMatch,
  inferCategory,
  inferOrgType,
  inferKeyThemes,
  DEFAULT_SERVICE_KEY,
  DEFAULT_SEARCH_KEYWORDS,
  BASE_ENDPOINT
};
