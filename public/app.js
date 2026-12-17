/**
 * 2026 나라장터 공간정보 사업 [전 구간 통합] 분석 스크립트
 */

// 전역 상태
let allProjects = [];
let analyticsData = null;
let recurringData = null;
let recurringFilteredFamilies = [];
let currentRecurringQuickFilter = 'all';
let currentDashboardYear = 'all';
let currentAnalyticsYear = 'all'; // 'all', '2026', '2025', '2024' // 'all', '2026', '2025', '2024'
let serverInfo = { primaryIp: 'localhost', port: 3000 };
let currentTab = 'projects';
let currentFilters = {
  q: '',
  category: '전체',
  budgetRange: '전체',
  year: 'all',
  stage: '전체', // '전체', '본공고', '사전규격'
  contractMethod: '전체', // '전체', '제한경쟁', '수의계약', '일반/협상'
  bookmarkOnly: false,
  sort: 'date_desc'
};
let pagination = {
  page: 1,
  limit: 15
};
let viewMode = window.innerWidth < 768 ? 'card' : 'table';
let bookmarks = new Set(JSON.parse(localStorage.getItem('koneps_spatial_bookmarks') || '[]'));
let selectedProject = null;
let projectViewSource = 'live'; // 'live', 'past', 'all'
let liveBidsData = [];

// 당사 등록 면허 및 직접생산증명서 매칭 함수 (출처: 업등록 및 코드_261125.xlsx)
function matchLicenses(p) {
  if (!p) return [];
  const text = ((p.bidNtceNm || '') + ' ' + (p.summary || '') + ' ' + (p.category || '')).toLowerCase();
  const licenses = [];

  // 1. 측량업 (5021, 5027, 5028, 5029, 5031)
  if (/지하시설물|상하수도|배관|관망/.test(text)) {
    licenses.push({ category: '측량업', code: '5031', name: '지하시설물측량업', fullName: '측량업(기타-지하시설물측량업)' });
  }
  if (/수치지도|지형도|수치지형도/.test(text)) {
    licenses.push({ category: '측량업', code: '5029', name: '수치지도제작업', fullName: '측량업(기타-수치지도제작업)' });
  }
  if (/드론|항공|정사영상|도화|공간영상|수직/.test(text)) {
    licenses.push({ category: '측량업', code: '5027', name: '공간영상도화업', fullName: '측량업(기타-공간영상도화업)' });
  }
  if (/영상처리|위성|센서|lidar|라이다|원격탐사/.test(text)) {
    licenses.push({ category: '측량업', code: '5028', name: '영상처리업', fullName: '측량업(기타-영상처리업)' });
  }
  if (/측량|기준점|지적|현황측량/.test(text) && !licenses.some(l => l.category === '측량업')) {
    licenses.push({ category: '측량업', code: '5021', name: '측지측량업', fullName: '측량업(측지측량업)' });
  }

  // 2. 직접생산확인 (8115169901, 8111159901, 8111189901)
  if (/db|데이터|구축|현행화|갱신|공간정보|전산화|정비|속성|공간화/.test(text)) {
    licenses.push({ category: '직생', code: '8115169901', name: '공간정보DB구축', fullName: '공간정보DB구축서비스' });
  }
  if (/시스템|개발|소프트웨어|sw|플랫폼|뷰어|웹|포털|고도화|클라우드/.test(text)) {
    licenses.push({ category: '직생', code: '8111159901', name: '정보시스템개발', fullName: '정보시스템개발서비스' });
  }
  if (/유지보수|유지관리|운영|위탁운영/.test(text)) {
    licenses.push({ category: '직생', code: '8111189901', name: '정보시스템유지관리', fullName: '정보시스템유지관리서비스' });
  }

  // 3. SW사업자 (1468, 1426, 1469, 1470)
  if (/소프트웨어|sw|개발|시스템|플랫폼|고도화|운영|유지/.test(text)) {
    licenses.push({ category: 'SW', code: '1468', name: '컴퓨터관련서비스', fullName: '컴퓨터관련 서비스사업' });
    licenses.push({ category: 'SW', code: '1426', name: '패키지SW개발', fullName: '패키지소프트웨어 개발·공급사업' });
  }
  if (/콘텐츠|3차원|3d|디지털트윈|메타버스|가상|실내공간|시뮬레이션/.test(text)) {
    licenses.push({ category: 'SW', code: '1469', name: '디지털콘텐츠개발', fullName: '디지털콘텐츠 개발서비스사업' });
  }
  if (/데이터베이스|db|검색|조회|포털|데이터통합/.test(text)) {
    licenses.push({ category: 'SW', code: '1470', name: 'DB제작·검색', fullName: '데이터베이스 제작 및 검색서비스사업' });
  }

  // 4. 학술연구용역 (1169)
  if (/연구|기획|isp|타당성|컨설팅|평가|정책|전략|기본계획/.test(text)) {
    licenses.push({ category: '학술연구', code: '1169', name: '학술·연구용역', fullName: '학술.연구용역' });
  }

  if (!licenses.some(l => l.category === '직생')) {
    licenses.push({ category: '직생', code: '8115169901', name: '공간정보DB구축', fullName: '공간정보DB구축서비스' });
  }

  return licenses;
}

function normalizeBid(b) {
  if (!b) return b;
  b.cntrctCnclsMthdNm = b.cntrctCnclsMthdNm || b.noticeType || '제한경쟁';
  const isPre = !!(b.isPreSpec || b.stageType === '사전규격');
  const isRe = !isPre && !!(b.isReNotice || (b.ntceKindNm && b.ntceKindNm.includes('재공고')) || b.reNtceYn === 'Y' || /재공고/.test(b.bidNtceNm || ''));
  b.stageType = isPre ? '사전규격' : (isRe ? '재공고' : (b.stageType || ((/사전|규격/.test(b.bidNtceNm)) ? '사전규격' : '본공고')));
  b.industryLimit = '공고서 참고';
  b.directProductLimit = '공고서 참고';
  delete b.matchedLicenses;
  return b;
}

let currentLiveQuickFilter = 'all';
let currentLiveKeywordFilter = 'all';
const LIVE_SEARCH_KEYWORDS = [
  '공간정보', '도로대장', 'GIS', '지하시설물', '항공사진', '위성영상', '측량', '드론', 'BIM',
  '디지털트윈', '국토이용', '지형도면', '기준점', '위치탐사', '지하공간', '지하정보', '부동산종합공부'
];
let currentLiveRegionFilter = 'all'; // 'all' | 'nationwide' | 'restricted' | 'sido:<시도명>'
let currentLiveEligibilityFilter = 'all'; // 'all' | 'eligible' | 'eligible_nationwide' | 'eligible_gyeonggi' | 'partial_joint' | 'check_doc' | 'ineligible'
const COMPANY_LICENSE_CODE_SET_UI = new Set(['5021', '5027', '5028', '5029', '5031', '1169', '1468', '1426', '1469', '1470', '6039']);
const COMPANY_DIRECT_PRODUCT_CODE_SET_UI = new Set(['8115169901', '8111159901', '8111189901']);

function getEnterpriseSizeBadgeHtml(limitType) {
  if (limitType === 'sme') {
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap" title="공고문 원문 감지 · 자사 소기업(중소기업) 확인서 보유 충족">중소기업 제한 ✓</span>';
  }
  if (limitType === 'small_micro') {
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap" title="공고문 원문 감지 · 자사 소기업 확인서 보유 충족">소기업·소상공인 제한 ✓</span>';
  }
  return '';
}

function getEligibilityBadgeHtml(ev) {
  if (!ev) return '';
  if (ev.status === 'eligible') {
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap">지원 가능</span>';
  }
  if (ev.status === 'partial_joint') {
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap">공동수급 검토</span>';
  }
  if (ev.status === 'ineligible') {
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9] whitespace-nowrap">지원 불가</span>';
  }
  return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#f1f3f5] text-[#495057] border border-[#ced4da] whitespace-nowrap">${ev.label || '공고서 확인'}</span>`;
}

function isCompanyHeldLicenseItem(l) {
  if (!l) return { held: false, subCode: null };
  const code = String(l.code || '').trim();
  if (code && COMPANY_LICENSE_CODE_SET_UI.has(code)) {
    return { held: true, subCode: null };
  }
  if (l.permitted) {
    const matches = String(l.permitted).match(/\/(\d{4})/g) || [];
    const hit = matches.map(m => m.slice(1)).find(c => COMPANY_LICENSE_CODE_SET_UI.has(c));
    if (hit) return { held: true, subCode: hit };
  }
  return { held: false, subCode: null };
}

function renderCompanyLicenseDrawer(licenses, directProducts) {
  const body = document.getElementById('company-license-drawer-body');
  if (!body) return;
  const groups = { '측량업': [], '학술연구': [], 'SW사업자': [] };
  (licenses || []).forEach(l => {
    if (!groups[l.category]) groups[l.category] = [];
    groups[l.category].push(l);
  });

  const licHtml = Object.entries(groups).filter(([, arr]) => arr.length > 0).map(([cat, arr]) => `
    <div class="p-2 bg-[#f8f9fa] rounded border border-[#e5e8eb]">
      <div class="font-bold text-[#071952] mb-1">${cat} (${arr.length}종)</div>
      <div class="flex flex-wrap gap-1">
        ${arr.map(l => `<span class="px-1.5 py-0.5 rounded bg-white border border-[#cfdfff] text-[#1543a3] font-semibold">[${l.code}] ${l.shortName || l.name}</span>`).join('')}
      </div>
    </div>
  `).join('');

  const dpHtml = (directProducts && directProducts.length > 0) ? `
    <div class="p-2 bg-[#f8f9fa] rounded border border-[#e5e8eb]">
      <div class="font-bold text-[#00835f] mb-1">직접생산확인증명서 (${directProducts.length}종)</div>
      <div class="flex flex-wrap gap-1">
        ${directProducts.map(d => `<span class="px-1.5 py-0.5 rounded bg-white border border-[#b2e7d7] text-[#00835f] font-semibold">[${d.code}] ${d.name}</span>`).join('')}
      </div>
    </div>
  ` : '';

  body.innerHTML = licHtml + dpHtml;
}

let isAdvancedSearchOpen = null; // null = 반응형 초기값 (모바일 접힘, PC 펼침)

function toggleAdvancedSearchDrawer(forceState = null) {
  const drawer = document.getElementById('advanced-search-drawer');
  const chevron = document.getElementById('icon-adv-search-chevron');
  const btn = document.getElementById('btn-toggle-advanced-search');
  if (!drawer) return;

  if (isAdvancedSearchOpen === null) {
    isAdvancedSearchOpen = window.innerWidth >= 640;
  }
  const nextOpen = (typeof forceState === 'boolean') ? forceState : !isAdvancedSearchOpen;
  isAdvancedSearchOpen = nextOpen;

  // sm:block 유틸리티가 모바일/PC 강제 표시를 방해하지 않도록 제거 후 명시적 hidden 토글
  drawer.classList.remove('sm:block');
  drawer.classList.toggle('hidden', !nextOpen);

  if (chevron) {
    chevron.style.transform = nextOpen ? 'rotate(180deg)' : 'rotate(0deg)';
  }
  if (btn) {
    btn.classList.toggle('ring-1', nextOpen);
    btn.classList.toggle('ring-[#1543a3]', nextOpen);
  }
}

function updateActiveFiltersSummary(totalCount) {
  const drawerResultEl = document.getElementById('badge-adv-drawer-result');
  if (drawerResultEl && typeof totalCount === 'number') {
    drawerResultEl.innerText = totalCount.toLocaleString();
  }

  const tags = [];
  if (projectViewSource === 'live' || projectViewSource === 'closed') {
    if (currentLiveEligibilityFilter && currentLiveEligibilityFilter !== 'all') {
      const mapElig = {
        eligible: '지원 가능',
        eligible_nationwide: '지원 가능 · 전국',
        eligible_gyeonggi: '지원 가능 · 경기도',
        partial_joint: '공동수급 검토',
        check_doc: '공고서·시군 확인',
        ineligible: '지원 불가'
      };
      tags.push(`대조: ${mapElig[currentLiveEligibilityFilter] || currentLiveEligibilityFilter}`);
    }
    if (currentLiveKeywordFilter && currentLiveKeywordFilter !== 'all') {
      tags.push(`키워드: ${currentLiveKeywordFilter}`);
    }
    if (currentLiveRegionFilter && currentLiveRegionFilter !== 'all') {
      const rLabel = currentLiveRegionFilter === 'nationwide'
        ? '전국'
        : (currentLiveRegionFilter === 'restricted' ? '지역제한' : currentLiveRegionFilter.replace('sido:', ''));
      tags.push(`지역: ${rLabel}`);
    }
    if (currentLiveQuickFilter && currentLiveQuickFilter !== 'all') {
      const mapQ = { dday3: '마감임박 D-3', small: '소액 수의시담', single_corp: '중소기업 단독', matched: '전년 실적 연계' };
      tags.push(mapQ[currentLiveQuickFilter] || currentLiveQuickFilter);
    }
  } else {
    if (currentFilters.year && currentFilters.year !== 'all' && currentFilters.year !== '전체') {
      tags.push(`연도: ${currentFilters.year}년`);
    }
  }

  if (currentFilters.budgetRange && currentFilters.budgetRange !== '전체') {
    tags.push(`예산: ${currentFilters.budgetRange}`);
  }
  if (currentFilters.stage && currentFilters.stage !== '전체') {
    tags.push(`단계: ${currentFilters.stage}`);
  }
  if (currentFilters.contractMethod && currentFilters.contractMethod !== '전체') {
    tags.push(`계약: ${currentFilters.contractMethod}`);
  }
  if (currentFilters.category && currentFilters.category !== '전체') {
    tags.push(`분류: ${currentFilters.category}`);
  }
  if (currentFilters.bookmarkOnly) {
    tags.push('관심 등록만');
  }

  const badgeEl = document.getElementById('badge-adv-filter-count');
  if (badgeEl) {
    if (tags.length > 0) {
      badgeEl.innerText = tags.length;
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.classList.add('hidden');
    }
  }

  const bar = document.getElementById('active-filters-summary-bar');
  const tagsBox = document.getElementById('active-filters-tags');
  if (bar && tagsBox) {
    if (tags.length > 0) {
      bar.classList.remove('hidden');
      tagsBox.innerHTML = '<span class="font-bold text-[#071952] mr-0.5">적용:</span>' +
        tags.map(t => `<span class="px-1.5 py-0.5 rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] font-semibold">${t}</span>`).join('');
    } else {
      bar.classList.add('hidden');
      tagsBox.innerHTML = '';
    }
  }
}

function resetAllAdvancedFilters() {
  currentFilters.q = '';
  const sInput = document.getElementById('input-search');
  if (sInput) sInput.value = '';
  document.getElementById('btn-clear-search')?.classList.add('hidden');

  currentFilters.budgetRange = '전체';
  currentFilters.category = '전체';
  currentFilters.year = 'all';
  currentFilters.stage = '전체';
  currentFilters.contractMethod = '전체';
  currentFilters.bookmarkOnly = false;

  document.getElementById('btn-filter-bookmark')?.classList.remove('bg-[#eef4ff]', 'text-[#1543a3]', 'border-[#1543a3]', 'font-bold');
  filterBudgetRange('전체');
  filterStage('전체');
  filterContractMethod('전체');
  filterCategory('전체');
  filterProjectYear('all');

  if (projectViewSource === 'live' || projectViewSource === 'closed') {
    setLiveEligibilityFilter('all');
    setLiveKeywordFilter('all');
    setLiveRegionFilter('all');
    setLiveQuickFilter('all');
  }
  pagination.page = 1;
  renderProjectsList();
}

function toggleCompanyLicenseDrawer() {
  const drawer = document.getElementById('company-license-drawer');
  const txt = document.getElementById('btn-company-lic-drawer-text');
  if (!drawer) return;
  const willOpen = drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !willOpen);
  if (txt) {
    txt.innerText = willOpen ? '자사 보유 업등록 코드 닫기' : '자사 보유 업등록 코드 보기 (11종 · 직생 3종)';
  }
}

function extractSidoName(rgn) {
  if (!rgn) return '';
  return String(rgn).trim().split(/\s+/)[0];
}

function formatRegionSummary(rgns) {
  if (!Array.isArray(rgns) || rgns.length === 0) {
    return { restricted: false, short: '전국(제한없음)', full: '제한없음 (전국)' };
  }
  const unique = Array.from(new Set(rgns.filter(Boolean)));
  if (unique.length === 1) return { restricted: true, short: unique[0], full: unique[0] };
  if (unique.length === 2) return { restricted: true, short: unique.join(', '), full: unique.join(', ') };
  return { restricted: true, short: `${unique[0]} 외 ${unique.length - 1}곳`, full: unique.join(', ') };
}

function formatJointShort(mthd) {
  if (!mthd) return '';
  if (mthd.includes('불허')) return '불허';
  return mthd.replace(/^\([^)]*\)/, '').trim();
}

function formatAwardMethodShort(awardMethod, isPreSpec = false) {
  const raw = String(awardMethod || '').trim();
  if (isPreSpec || raw.includes('본공고 시 확정')) {
    return raw.includes('SW') ? '본공고 시 확정(SW)' : '본공고 시 확정';
  }
  if (!raw || raw === '-') return '낙찰방법 미표기';
  if (/협상에\s*의한|협상에의한/.test(raw)) {
    return raw.includes('SW') ? '협상에 의한 계약(SW)' : '협상에 의한 계약';
  }
  if (raw.includes('소액수의')) {
    return raw.includes('2인') ? '소액수의견적(2인↑)' : '소액수의견적';
  }
  if (raw.includes('적격심사')) return '적격심사제';
  if (raw.includes('수의시담')) return '수의시담';
  if (raw.includes('2단계')) return '2단계 경쟁입찰';
  if (raw.includes('규격') && raw.includes('가격')) return '규격·가격 분리';
  if (raw.includes('종합심사')) return '종합심사낙찰제';
  if (raw.includes('최저가')) return '최저가낙찰제';
  const head = raw.split('-')[0].trim();
  return head.length > 18 ? head.slice(0, 18) + '…' : head;
}

function renderLiveQualificationBox(p, isMobile = false) {
  const isRestrictedMethod = (p.cntrctCnclsMthdNm && p.cntrctCnclsMthdNm.includes('제한')) || (p.noticeType && p.noticeType.includes('제한'));

  // 과거 계약완료 실적은 기존 사실 기반 안내 유지
  if (!p.isLiveNotice) {
    if (!isRestrictedMethod) return '';
    if (isMobile) {
      return `
        <div class="mt-2 mb-2 p-2 bg-[#f8f9fa] border border-[#ced4da] rounded-lg text-xs space-y-1">
          <div class="flex items-center justify-between pb-1 border-b border-[#e5e8eb]">
            <span class="text-[11px] font-bold text-[#495057]">제한경쟁 참가자격</span>
            <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#1543a3] underline font-bold flex items-center space-x-0.5">
              <span>공고서 확인</span>
              <svg class="w-3 h-3 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
            </button>
          </div>
          <div class="flex items-center justify-between text-[11px] pt-0.5">
            <span class="text-[#495057]">업종제한: <strong class="text-[#1543a3]">공고서참조</strong></span>
            <span class="text-[#087f5b]">필요직생: <strong class="text-[#087f5b]">공고서참조</strong></span>
          </div>
        </div>
      `;
    }
    return `
      <div class="mt-1 mb-1 p-1.5 bg-[#f8f9fa] border border-[#e5e8eb] rounded text-[11px] flex items-center flex-wrap gap-x-2 gap-y-1">
        <span class="px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#f1f3f5] text-[#495057] border border-[#ced4da] shrink-0">제한경쟁</span>
        <span class="text-[10px] text-[#495057]">업종제한: <strong class="text-[#1543a3]">공고서참조</strong></span>
        <span class="text-[#ced4da] hidden sm:inline">|</span>
        <span class="text-[10px] text-[#087f5b]">필요직생: <strong class="text-[#087f5b]">공고서참조</strong></span>
        <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#1543a3] underline font-bold hover:text-[#0f3282] shrink-0 sm:ml-auto flex items-center space-x-0.5">
          <span>공고서 확인</span>
          <svg class="w-3 h-3 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </button>
      </div>
    `;
  }

  // 사전규격 공고: 첨부 규격서/제안요청서(.hwp/.hwpx/.pdf) 분석 업종·직생 + 자사 대조 표출
  if (p.isPreSpec || p.stageType === '사전규격') {
    const fileCnt = Array.isArray(p.specDocFiles) ? p.specDocFiles.length : 0;
    const ofclTxt = [p.ofclNm, p.ofclTelNo].filter(Boolean).join(' ');
    const ev = p.companyEligibility || null;
    const matchState = ev?.preSpecMatchState || 'none';
    const licList = Array.isArray(p.licenseLimits) ? p.licenseLimits : [];
    const docDps = (ev && Array.isArray(ev.docDirectProducts) && ev.docDirectProducts.length > 0)
      ? ev.docDirectProducts
      : (Array.isArray(p.docDirectProducts) ? p.docDirectProducts : []);

    let statusPill = '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff4e6] text-[#d9480f] border border-[#ffd8a8] whitespace-nowrap">사전규격공개</span>';
    if (matchState === 'all_held') {
      statusPill = '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap">사전규격 · 업종충족</span>';
    } else if (matchState === 'partial' || matchState === 'missing') {
      statusPill = '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9] whitespace-nowrap">사전규격 · 미보유포함</span>';
    } else if (docDps.length > 0) {
      statusPill = '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap">사전규격 · 직생확인</span>';
    }

    const swTag = p.swBizObjYn === 'Y'
      ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap">SW사업대상</span>'
      : '';
    const fileTag = fileCnt > 0
      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white text-[#495057] border border-[#dee2e6] whitespace-nowrap">규격서 ${fileCnt}건</span>`
      : '<span class="text-[10px] text-[#868e96]">규격서 미첨부</span>';

    let licHtml = '';
    if (licList.length > 0) {
      const fullLicTitle = licList.map(l => l.rawName).join(', ');
      const sortedLics = [...licList].sort((a, b) => Number(isCompanyHeldLicenseItem(a).held) - Number(isCompanyHeldLicenseItem(b).held));
      const maxBadges = isMobile ? 2 : 3;
      const shown = sortedLics.slice(0, maxBadges).map(l => {
        const check = isCompanyHeldLicenseItem(l);
        const codeStr = l.code ? `[${l.code}] ` : '';
        if (check.held) {
          const subLabel = check.subCode ? `(${check.subCode}대체)` : '';
          return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap" title="규격서 원문 추출 · 자사 보유 충족: ${l.rawName}">${codeStr}${l.shortName || l.name}${subLabel} ✓</span>`;
        }
        return `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9] whitespace-nowrap" title="규격서 원문 추출 · 자사 미보유: ${l.rawName}">${codeStr}${l.shortName || l.name} ✕</span>`;
      }).join(' ');
      const more = sortedLics.length > maxBadges
        ? ` <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#e9ecef] text-[#495057] whitespace-nowrap" title="${fullLicTitle}">+${sortedLics.length - maxBadges}종</span>`
        : '';
      licHtml = `<span class="font-bold text-[#9c360b] shrink-0 text-[10px]" title="규격서 원문 추출: ${p.noticeSourceFile || '규격서'}">업종(규격서):</span> ${shown}${more}`;
    }

    const dpTags = docDps.slice(0, 2).map(d => {
      const isHeld = d.held !== undefined ? d.held : COMPANY_DIRECT_PRODUCT_CODE_SET_UI.has(String(d.code || '').trim());
      if (isHeld) {
        return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap" title="규격서 원문 추출 · 자사 보유 직생: ${d.code} ${d.name}">직생: [${String(d.code).slice(0, 4)}] ${d.name} ✓</span>`;
      }
      return `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap" title="규격서 원문 추출 · 자사 미보유 직생: ${d.code} ${d.name}">직생: [${String(d.code).slice(0, 4)}] ${d.name} (미보유)</span>`;
    }).join(' ');

    const entBadge = getEnterpriseSizeBadgeHtml(p.docEnterpriseSizeLimit || ev?.docEnterpriseSizeLimit);
    const hasExtracted = licList.length > 0 || docDps.length > 0 || Boolean(entBadge);
    const fallbackNote = fileCnt > 0
      ? '규격서 내 업종·직생 미기재 (본공고 시 확정)'
      : '규격서 미첨부 (본공고 시 확정)';

    if (isMobile) {
      return `
        <div class="mt-2 mb-2 p-2 bg-[#fff9f2] border border-[#ffd8a8] rounded-lg text-xs space-y-1.5">
          <div class="flex items-center justify-between gap-1">
            <div class="flex items-center gap-1 flex-wrap">
              ${statusPill}
              ${fileTag} ${swTag}
            </div>
            <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#d9480f] underline font-bold shrink-0">규격서 확인 →</button>
          </div>
          ${hasExtracted ? `
            <div class="flex items-center flex-wrap gap-1 pt-0.5">${licHtml} ${dpTags} ${entBadge}</div>
            <div class="text-[10px] text-[#6c757d]">본공고 전환 시 최종 확정${ofclTxt ? ' · 담당: ' + ofclTxt : ''}</div>
          ` : `
            <div class="text-[10px] text-[#6c757d]">${fallbackNote}${ofclTxt ? ' · 담당: ' + ofclTxt : ''}</div>
          `}
        </div>
      `;
    }
    return `
      <div class="mt-1 mb-1 p-1.5 bg-[#fff9f2] border border-[#ffd8a8] rounded text-[11px] space-y-1">
        <div class="flex items-center flex-wrap gap-x-2 gap-y-1">
          ${statusPill}
          ${hasExtracted ? `<div class="flex items-center flex-wrap gap-1">${licHtml} ${dpTags} ${entBadge}</div>` : `<span class="text-[10px] text-[#6c757d]">${fallbackNote}</span>`}
          <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#d9480f] underline font-bold hover:text-[#a63608] shrink-0 sm:ml-auto">규격서 확인 →</button>
        </div>
        <div class="flex items-center flex-wrap gap-x-2 gap-y-0.5 pt-0.5 border-t border-[#ffe8cc] text-[10px] text-[#6c757d]">
          ${fileTag}
          ${swTag}
          ${ofclTxt ? `<span>담당: <strong class="text-[#343a40]">${ofclTxt}</strong></span>` : ''}
          ${p.noticeSourceFile ? `<span class="truncate max-w-[260px]" title="분석 파일: ${p.noticeSourceFile}">분석원문: ${p.noticeSourceFile}</span>` : ''}
        </div>
      </div>
    `;
  }

  // 실시간 접수중 공고: 조달청 공식 OpenAPI 입찰자격 + 자사 업등록 코드 대조 표출
  const rgnInfo = formatRegionSummary(p.prtcptPsblRgns);
  const licList = Array.isArray(p.licenseLimits) ? p.licenseLimits : [];
  const ev = p.companyEligibility || null;
  const eligBadge = getEligibilityBadgeHtml(ev);

  const rStatus = ev ? ev.regionStatus : null;
  let rgnBadge = '';
  if (!rgnInfo.restricted) {
    rgnBadge = p.qualificationFetched
      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#ebfbee] text-[#2b8a3e] border border-[#b2f2bb] whitespace-nowrap">지역: 전국 ✓</span>`
      : `<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#f1f3f5] text-[#868e96] border border-[#dee2e6] whitespace-nowrap">지역: 조회중</span>`;
  } else if (rStatus === 'ok_sido' || rStatus === 'ok_sigungu') {
    rgnBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap" title="자사 본사(경기도 여주시) 지역요건 충족: ${rgnInfo.full}">지역: ${rgnInfo.short} ✓</span>`;
  } else if (rStatus === 'check_sigungu') {
    rgnBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap" title="경기도 내 기초 시·군 제한 (본사 시·군 확인 필요): ${rgnInfo.full}">지역: ${rgnInfo.short} (시·군확인)</span>`;
  } else {
    rgnBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9] whitespace-nowrap" title="타지역 투찰제한 (자사 본사 경기도 여주시): ${rgnInfo.full}">지역: ${rgnInfo.short} ✕</span>`;
  }

  let licHtml = '';
  if (licList.length > 0) {
    const fullLicTitle = licList.map(l => l.rawName).join(', ');
    // 미보유 코드를 먼저 보이게 정렬(지원불가/공동수급 사유가 한눈에 보이도록)
    const sortedLics = [...licList].sort((a, b) => Number(isCompanyHeldLicenseItem(a).held) - Number(isCompanyHeldLicenseItem(b).held));
    const maxBadges = isMobile ? 2 : 3;
    const shown = sortedLics.slice(0, maxBadges).map(l => {
      const check = isCompanyHeldLicenseItem(l);
      const codeStr = l.code ? `[${l.code}] ` : '';
      if (check.held) {
        const subLabel = check.subCode ? `(${check.subCode}대체)` : '';
        return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap" title="자사 보유 충족: ${l.rawName}${check.subCode ? ' (보유코드 ' + check.subCode + ' 허용대체)' : ''}">${codeStr}${l.shortName || l.name}${subLabel} ✓</span>`;
      }
      return `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9] whitespace-nowrap" title="자사 미보유 업종: ${l.rawName}">${codeStr}${l.shortName || l.name} ✕</span>`;
    }).join(' ');
    const more = sortedLics.length > maxBadges
      ? ` <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#e9ecef] text-[#495057] whitespace-nowrap" title="${fullLicTitle}">+${sortedLics.length - maxBadges}종</span>`
      : '';
    licHtml = shown + more;
  } else {
    licHtml = `<span class="text-[10px] font-semibold text-[#495057]">공고서참조</span>`;
  }

  const licLabelText = p.licenseSource === 'notice_doc'
    ? `<span class="font-bold text-[#1543a3] shrink-0 text-[10px]" title="공식 공고문 원문 추출: ${p.noticeSourceFile || '공고문'}">업종(공고문):</span>`
    : `<span class="font-bold text-[#495057] shrink-0 text-[10px]">업종:</span>`;

  const extraTags = [];
  if (p.arsltCmptYn === 'Y') {
    extraTags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff9db] text-[#e67700] border border-[#ffec99] whitespace-nowrap">실적제한: 있음</span>`);
  } else if (p.arsltCmptYn === 'N') {
    extraTags.push(`<span class="text-[10px] text-[#6c757d] whitespace-nowrap">실적제한: 아니오</span>`);
  }
  const jShort = formatJointShort(p.cmmnSpldmdMethdNm);
  if (jShort) {
    extraTags.push(`<span class="text-[10px] text-[#6c757d] whitespace-nowrap">공동수급: <strong class="text-[#343a40]">${jShort}</strong></span>`);
  }
  const docDps = (ev && Array.isArray(ev.docDirectProducts) && ev.docDirectProducts.length > 0) ? ev.docDirectProducts : [];
  if (docDps.length > 0) {
    docDps.slice(0, 2).forEach(d => {
      if (d.held) {
        extraTags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb] whitespace-nowrap" title="공고문 원문 확인 · 자사 보유 직생: ${d.code} ${d.name}">직생: [${d.code.slice(0, 4)}] ${d.name} ✓</span>`);
      } else {
        extraTags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap" title="공고문 원문 확인 · 자사 미보유 직생: ${d.code} ${d.name}">직생: [${d.code.slice(0, 4)}] ${d.name} (미보유)</span>`);
      }
    });
  } else if (p.prdctClsfcLmtYn === 'Y') {
    extraTags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e6fcf5] text-[#087f5b] border border-[#96f2d7] whitespace-nowrap">품명(직생): 공고서참조</span>`);
  }
  const entLimitType = p.docEnterpriseSizeLimit || ev?.docEnterpriseSizeLimit || null;
  const entBadgeHtml = getEnterpriseSizeBadgeHtml(entLimitType);
  if (entBadgeHtml) {
    extraTags.push(entBadgeHtml);
  }

  if (isMobile) {
    return `
      <div class="mt-2 mb-2 p-2 bg-[#f8f9fa] border border-[#ced4da] rounded-lg text-xs space-y-1.5">
        <div class="flex items-center justify-between pb-1 border-b border-[#e5e8eb] gap-1">
          <div class="flex items-center gap-1 flex-wrap">
            ${eligBadge}
            ${rgnBadge}
          </div>
          <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#1543a3] underline font-bold flex items-center space-x-0.5 shrink-0">
            <span>상세·공고서</span>
            <svg class="w-3 h-3 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
          </button>
        </div>
        <div class="flex items-start gap-1 flex-wrap text-[10px]">
          ${licLabelText}
          <div class="flex flex-wrap gap-1">${licHtml}</div>
        </div>
        ${extraTags.length > 0 ? `<div class="flex items-center flex-wrap gap-x-2 gap-y-1 pt-0.5 border-t border-[#eef1f4]">${extraTags.join('')}</div>` : ''}
      </div>
    `;
  }

  return `
    <div class="mt-1 mb-1 p-1.5 bg-[#f8f9fa] border border-[#e5e8eb] rounded text-[11px] space-y-1">
      <div class="flex items-center flex-wrap gap-x-1.5 gap-y-1">
        ${eligBadge}
        ${rgnBadge}
        <div class="flex items-center gap-1 flex-wrap">
          ${licLabelText}
          ${licHtml}
        </div>
        <button onclick="event.stopPropagation(); openDetailModalById('${p.bidNtceNo}')" class="text-[10px] text-[#1543a3] underline font-bold hover:text-[#0f3282] shrink-0 sm:ml-auto flex items-center space-x-0.5" title="입찰자격 상세 및 공고서 원문 확인">
          <span>자격·공고서</span>
          <svg class="w-3 h-3 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </button>
      </div>
      ${extraTags.length > 0 ? `<div class="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 pt-0.5 border-t border-[#eef1f4]">${extraTags.join('')}</div>` : ''}
    </div>
  `;
}

function renderDetailQualificationTable(p) {
  if (p.isPreSpec || p.stageType === '사전규격') {
    const ofclTxt = [p.ofclNm, p.ofclTelNo].filter(Boolean).join(' / ') || '-';
    const dlvrTxt = p.dlvrTmlmtDt || (p.dlvrDaynum && p.dlvrDaynum !== '0' ? `착수일로부터 ${p.dlvrDaynum}일` : '규격서 참조');
    const ev = p.companyEligibility || null;
    const matchState = ev?.preSpecMatchState || 'none';
    const licList = Array.isArray(p.licenseLimits) ? p.licenseLimits : [];
    const docDps = (ev && Array.isArray(ev.docDirectProducts) && ev.docDirectProducts.length > 0)
      ? ev.docDirectProducts
      : (Array.isArray(p.docDirectProducts) ? p.docDirectProducts : []);

    let bannerStyle = 'bg-[#fff9f2] border-[#ffd8a8] text-[#9c360b]';
    if (matchState === 'all_held') bannerStyle = 'bg-[#e6f6f1] border-[#96e3cb] text-[#00664a]';
    else if (matchState === 'partial' || matchState === 'missing') bannerStyle = 'bg-[#fff0f0] border-[#ffc9c9] text-[#a51d1d]';

    const licHtml = licList.length > 0
      ? `<div class="flex flex-wrap gap-1">` + licList.map(l => {
        const check = isCompanyHeldLicenseItem(l);
        if (check.held) {
          const sub = check.subCode ? ` (${check.subCode} 대체)` : '';
          return `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]">${l.rawName}${sub} (자사 보유 ✓)</span>`;
        }
        return `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-[#fff0f0] text-[#c92a2a] border border-[#ffc9c9]">${l.rawName} (미보유 ✕)</span>`;
      }).join('') + `</div>` + (p.noticeSourceFile ? `<div class="text-[10px] text-[#6c757d] mt-1">※ 첨부 규격서 원문(${p.noticeSourceFile}) 자동 추출</div>` : '')
      : '<span class="text-[#6c757d]">규격서 내 업종 미기재 (본공고 시 확정)</span>';

    const dpHtml = docDps.length > 0
      ? `<div class="flex flex-wrap gap-1">` + docDps.map(d => {
        const isHeld = d.held !== undefined ? d.held : COMPANY_DIRECT_PRODUCT_CODE_SET_UI.has(String(d.code || '').trim());
        if (isHeld) {
          return `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb]">[${d.code}] ${d.name} (자사 보유 ✓)</span>`;
        }
        return `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066]">[${d.code}] ${d.name} (자사 미보유)</span>`;
      }).join('') + `</div>`
      : '<span class="text-[#6c757d]">규격서 내 직생 미기재 (본공고 시 확정)</span>';

    const preEntVal = p.docEnterpriseSizeLimit || ev?.docEnterpriseSizeLimit || null;
    const preEntRow = preEntVal
      ? `<tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">기업규모 제한</th><td class="px-3 py-2">${getEnterpriseSizeBadgeHtml(preEntVal)} <span class="text-[11px] text-[#00835f] font-medium ml-1">${preEntVal === 'sme' ? '자사 소기업(중소기업) 확인서 보유 충족' : '자사 소기업 확인서 보유 충족'}</span></td></tr>`
      : '';

    return `
      <div class="w-full mb-2 p-2.5 rounded border ${bannerStyle} text-xs">
        <div class="font-bold">${ev?.label || '사전규격공개 단계 (본공고 전 규격 사전공개)'}</div>
        <div class="text-[11px] mt-0.5">${ev?.reason || '본공고 이전 단계로 최종 업종·지역제한은 본공고 게시 시 확정됩니다.'}</div>
      </div>
      <div class="w-full border-t-2 border-t-[#d9480f] border border-[#dee2e6] rounded-b overflow-hidden text-xs bg-white">
        <table class="w-full border-collapse">
          <tbody class="divide-y divide-[#e5e8eb]">
            ${preEntRow}
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">업종제한 (규격서)</th><td class="px-3 py-2">${licHtml}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">직접생산확인 (규격서)</th><td class="px-3 py-2">${dpHtml}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">사전규격등록번호</th><td class="px-3 py-2 font-mono font-bold text-[#212529]">${p.bfSpecRgstNo || p.bidNtceNo}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">의견등록마감일시</th><td class="px-3 py-2 font-bold text-[#d9383a]">${p.bidClseDt || '-'}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">SW사업대상여부</th><td class="px-3 py-2 text-[#212529]">${p.swBizObjYn === 'Y' ? '예 (SW사업)' : (p.swBizObjYn === 'N' ? '아니오' : '-')}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">납품기한 / 기간</th><td class="px-3 py-2 text-[#212529]">${dlvrTxt}</td></tr>
            <tr><th class="w-32 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb]">발주기관 담당자</th><td class="px-3 py-2 text-[#212529]">${ofclTxt}</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }
  const rgnInfo = formatRegionSummary(p.prtcptPsblRgns);
  const licList = Array.isArray(p.licenseLimits) ? p.licenseLimits : [];
  const licGroups = (p.licenseLimitGroups && typeof p.licenseLimitGroups === 'object') ? p.licenseLimitGroups : {};
  const grpKeys = Object.keys(licGroups).sort((a, b) => Number(a) - Number(b));

  // 업종제한 표출 구성
  let licCellHtml = '';
  if (licList.length > 0) {
    if (grpKeys.length > 1) {
      licCellHtml = grpKeys.map((gk, idx) => {
        const items = licGroups[gk] || [];
        const badges = items.map(l => {
          const perm = l.permitted ? ` <span class="text-[10px] text-[#6c757d]">(허용: ${l.permitted})</span>` : '';
          return `<span class="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]">${l.rawName}${perm}</span>`;
        }).join(' <span class="text-[#868e96] font-bold text-[10px]">+</span> ');
        return `<div class="mb-1.5 last:mb-0"><span class="inline-block px-1.5 py-0.2 mr-1 rounded text-[10px] font-bold bg-[#f1f3f5] text-[#495057] border border-[#dee2e6]">조합 ${idx + 1}</span> ${badges}</div>`;
      }).join('');
      licCellHtml += `<div class="text-[10px] text-[#6c757d] mt-1">※ 복수 조합(그룹) 중 어느 하나의 조건을 충족해야 합니다. 세부 요건은 첨부 공고서를 확인하세요.</div>`;
    } else {
      licCellHtml = `<div class="flex flex-wrap gap-1">` + licList.map(l => {
        const perm = l.permitted ? ` (허용: ${l.permitted})` : '';
        return `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]">${l.rawName}${perm}</span>`;
      }).join('') + `</div>`;
    }
    if (p.licenseSource === 'notice_doc') {
      licCellHtml += `<div class="text-[10px] text-[#1543a3] mt-1 font-medium">※ 조달청 첨부 공고문 원문(${p.noticeSourceFile || '공고문'}) 입찰참가자격 조항에서 자동 추출된 내용입니다.</div>`;
    }
  } else {
    licCellHtml = `<span class="font-bold text-[#212529]">공고서참조</span> <span class="text-[11px] text-[#6c757d] ml-1">(조달청 전산 업종코드 미등록 — 상단 공고문 PDF/HWPX 제4조 확인)</span>`;
  }

  const rgnLimitText = rgnInfo.restricted
    ? `<span class="font-bold text-[#c92a2a]">투찰제한</span>`
    : (p.qualificationFetched ? `<span class="font-bold text-[#2b8a3e]">제한없음 (전국)</span>` : `<span class="text-[#868e96]">조회중</span>`);

  const rgnDetailHtml = rgnInfo.restricted
    ? `<div class="font-bold text-[#071952]">[${rgnInfo.full}]</div>
       <div class="text-[11px] text-[#495057] mt-0.5">· 본 공고에 단독으로 입찰 참여하는 경우, <span class="text-[#c92a2a] font-semibold">입찰 참여자</span>의 주된 영업소재지(<span class="text-[#c92a2a] font-semibold">법인인 경우 본사 소재지</span>)가 참가가능지역에 있어야 합니다.</div>`
    : `<span class="text-[#495057]">전국 (지역제한 없음)</span>`;

  const arsltText = p.arsltCmptYn === 'Y'
    ? `<span class="font-bold text-[#e67700]">예 (실적제한 있음 — 공고서참조)</span>`
    : (p.arsltCmptYn === 'N' ? '아니오' : '공고서참조');

  const corpRgnText = p.cmmnSpldmdCorpRgnLmtYn === 'Y'
    ? '<span class="font-bold text-[#c92a2a]">적용</span>'
    : (p.cmmnSpldmdCorpRgnLmtYn === 'N' ? '미적용' : '-');

  const ev = p.companyEligibility || null;
  const docDps = (ev && Array.isArray(ev.docDirectProducts) && ev.docDirectProducts.length > 0) ? ev.docDirectProducts : [];
  let prdctText = '';
  if (docDps.length > 0) {
    prdctText = `<div class="flex flex-wrap gap-1">` + docDps.map(d => {
      if (d.held) {
        return `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#96e3cb]">[${d.code}] ${d.name} (자사 보유 ✓)</span>`;
      }
      return `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-[#fff9db] text-[#d97706] border border-[#ffe066]">[${d.code}] ${d.name} (자사 미보유)</span>`;
    }).join('') + `</div><div class="text-[10px] text-[#6c757d] mt-1">※ 공고문 원문(${p.noticeSourceFile || '공고문'})에서 추출된 직접생산확인 세부품명입니다.</div>`;
  } else {
    prdctText = p.prdctClsfcLmtYn === 'Y'
      ? '<span class="font-bold text-[#087f5b]">제한 있음 (직접생산확인 등 공고서참조)</span>'
      : (p.prdctClsfcLmtYn === 'N' ? '제한없음' : '공고서참조');
  }

  const jointText = p.cmmnSpldmdMethdNm || '공고서참조';

  let eligBannerHtml = '';
  if (ev) {
    const bannerStyle = ev.status === 'eligible'
      ? 'bg-[#e6f6f1] border-[#96e3cb] text-[#0b5d47]'
      : (ev.status === 'partial_joint'
        ? 'bg-[#fff9db] border-[#ffe066] text-[#92400e]'
        : (ev.status === 'ineligible'
          ? 'bg-[#fff0f0] border-[#ffc9c9] text-[#a61e1e]'
          : 'bg-[#f8f9fa] border-[#ced4da] text-[#343a40]'));
    const matchedHtml = (ev.matchedCodes && ev.matchedCodes.length > 0)
      ? `<div class="mt-1.5 flex flex-wrap gap-1 items-center"><span class="font-bold text-[11px]">자사 보유 충족:</span> ` +
      ev.matchedCodes.map(m => `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white border border-[#96e3cb] text-[#00835f]">[${m.code}] ${m.name}${m.isSubstitute ? ' (' + m.viaCode + ' 허용대체)' : ''} ✓</span>`).join('') + '</div>'
      : '';
    const missingHtml = (ev.missingCodes && ev.missingCodes.length > 0)
      ? `<div class="mt-1 flex flex-wrap gap-1 items-center"><span class="font-bold text-[11px]">자사 미보유 업종:</span> ` +
      ev.missingCodes.map(m => `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white border border-[#ffc9c9] text-[#c92a2a]">[${m.code}] ${m.name} ✕</span>`).join('') + '</div>'
      : '';
    const dpHint = ev.needsDirectProdCheck
      ? '<div class="mt-1 text-[11px] text-[#087f5b]">· 세부품명(직생) 제한 공고입니다. 당사 보유 직생(8115169901 공간정보DB구축, 8111159901 정보시스템개발, 8111189901 정보시스템유지관리)과 첨부 공고문 대조를 권장합니다.</div>'
      : '';
    const entLimitVal = p.docEnterpriseSizeLimit || ev.docEnterpriseSizeLimit || null;
    const entHint = entLimitVal === 'sme'
      ? '<div class="mt-1 text-[11px] text-[#00835f] font-semibold">· 중소기업 제한 공고 — 자사 소기업(중소기업) 확인서로 충족됩니다. ✓</div>'
      : (entLimitVal === 'small_micro'
        ? '<div class="mt-1 text-[11px] text-[#00835f] font-semibold">· 소기업·소상공인 제한 공고 — 자사 소기업 확인서로 충족됩니다. ✓</div>'
        : '');

    eligBannerHtml = `
      <div class="w-full mb-2.5 p-3 rounded border ${bannerStyle} text-xs">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5">
            <span class="font-bold">자사 업등록 코드 대조 판정:</span>
            ${getEligibilityBadgeHtml(ev)}
          </div>
          <span class="text-[10px] opacity-80">경기도 여주시 본사 · 소기업 확인서 · 업등록 밎 코드_261125.xlsx 기준</span>
        </div>
        <div class="mt-1 text-[11px] font-medium">${ev.reason}</div>
        ${matchedHtml}
        ${missingHtml}
        ${dpHint}
        ${entHint}
      </div>
    `;
  }

  const entLimitTableVal = p.docEnterpriseSizeLimit || ev?.docEnterpriseSizeLimit || null;
  const entRowHtml = entLimitTableVal
    ? `<tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">기업규모 제한</th>
            <td class="px-3 py-2 text-[#212529]">${getEnterpriseSizeBadgeHtml(entLimitTableVal)} <span class="text-[11px] text-[#00835f] font-medium ml-1">${entLimitTableVal === 'sme' ? '자사 소기업(중소기업) 확인서 보유 충족' : '자사 소기업 확인서 보유 충족'}</span></td>
          </tr>`
    : '';

  return `${eligBannerHtml}
    <div class="w-full border-t-2 border-t-[#1543a3] border border-[#dee2e6] rounded-b overflow-hidden text-xs bg-white">
      <table class="w-full border-collapse">
        <tbody class="divide-y divide-[#e5e8eb]">
          ${entRowHtml}
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">지역제한여부</th>
            <td class="px-3 py-2 text-[#212529]">${rgnLimitText}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">참가가능지역</th>
            <td class="px-3 py-2 text-[#212529]">${rgnDetailHtml}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">업종제한여부</th>
            <td class="px-3 py-2 text-[#212529]">${licCellHtml}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">실적제한여부</th>
            <td class="px-3 py-2 text-[#212529]">${arsltText}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">공동수급방식</th>
            <td class="px-3 py-2 text-[#212529]">${jointText}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">공동수급체구성원<br/>지역제한적용여부</th>
            <td class="px-3 py-2 text-[#212529]">${corpRgnText}</td>
          </tr>
          <tr>
            <th class="w-28 sm:w-40 bg-[#f8f9fa] text-left px-3 py-2 font-bold text-[#343a40] border-r border-[#e5e8eb] align-top">세부품명(직생) 제한</th>
            <td class="px-3 py-2 text-[#212529]">${prdctText}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

// Chart.js 인스턴스 보관
const chartInstances = {};

// 금액 포맷터 (모바일 줄바꿈 방지: non-breaking space & 만원 단일 토큰화)
function formatMoney(amount) {
  if (!amount || isNaN(amount)) return '0원';
  const val = Number(amount);
  if (val >= 100000000) {
    const eok = Math.floor(val / 100000000);
    const man = Math.round((val % 100000000) / 10000);
    return man > 0 ? `${eok}억\u00A0${man.toLocaleString()}만원` : `${eok}억원`;
  } else if (val >= 10000) {
    const man = Math.round(val / 10000).toLocaleString();
    return `${man}만원`;
  }
  return `${val.toLocaleString()}원`;
}

function formatRawWon(amount) {
  if (!amount || isNaN(amount)) return '0 원';
  return `${Number(amount).toLocaleString()} 원`;
}

// 예산 구간 태그 뱃지 계산
function getBudgetTier(budget) {
  const b = Number(budget) || 0;
  if (b < 50000000) return { label: '5천만 미만', color: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
  if (b < 100000000) return { label: '5천만~1억', color: 'bg-teal-100 text-teal-800 border-teal-300' };
  if (b < 300000000) return { label: '1억~3억', color: 'bg-blue-100 text-blue-800 border-blue-300' };
  if (b < 500000000) return { label: '3억~5억', color: 'bg-amber-100 text-amber-800 border-amber-300' };
  if (b < 1000000000) return { label: '5억~10억', color: 'bg-indigo-100 text-indigo-800 border-indigo-300' };
  return { label: '10억 이상', color: 'bg-purple-100 text-purple-800 border-purple-300' };
}

const CATEGORY_COLORS = {
  '시스템/SW구축': { bg: 'bg-blue-100', text: 'text-blue-700', hex: '#3b82f6' },
  'DB/데이터구축': { bg: 'bg-emerald-100', text: 'text-emerald-700', hex: '#10b981' },
  '디지털트윈/융합': { bg: 'bg-purple-100', text: 'text-purple-700', hex: '#8b5cf6' },
  '유지보수/운영': { bg: 'bg-amber-100', text: 'text-amber-700', hex: '#f59e0b' },
  '기획/연구/ISP': { bg: 'bg-slate-100', text: 'text-slate-700', hex: '#64748b' },
  '기타': { bg: 'bg-gray-100', text: 'text-gray-700', hex: '#9ca3af' }
};

// 1. 초기 데이터 로드
async function initApp() {
  try {
    const infoRes = await fetch('/api/info');
    if (infoRes.ok) serverInfo = await infoRes.json();

    const projRes = await fetch('/api/projects?limit=1000');
    if (projRes.ok) {
      const pData = await projRes.json();
      allProjects = pData.data || [];
    }

    const anaRes = await fetch('/api/analytics');
    if (anaRes.ok) {
      const aData = await anaRes.json();
      analyticsData = aData.data || null;
    }

    // 3개년 계속사업 데이터 병렬 로드
    fetch('/api/recurring').then(r => r.json()).then(rData => {
      if (rData.success) {
        recurringData = rData;
        recurringFilteredFamilies = rData.data || [];
      }
    }).catch(err => console.error('계속사업 데이터 사전 로드 오류:', err));

    const badge = document.getElementById('badge-total-count');
    if (badge && analyticsData?.under500M) {
      badge.innerText = `전체 ${analyticsData.under500M.totalCount}건`;
    }

    const pastCountBadge = document.getElementById('badge-past-count');
    if (pastCountBadge) {
      pastCountBadge.innerText = allProjects.length;
    }
    const yearAllBadge = document.getElementById('badge-year-all-count');
    if (yearAllBadge) yearAllBadge.innerText = allProjects.length;
    const year26Badge = document.getElementById('badge-year-2026-count');
    if (year26Badge) year26Badge.innerText = allProjects.filter(p => p.year === 2026).length;
    const year25Badge = document.getElementById('badge-year-2025-count');
    if (year25Badge) year25Badge.innerText = allProjects.filter(p => p.year === 2025).length;
    const year24Badge = document.getElementById('badge-year-2024-count');
    if (year24Badge) year24Badge.innerText = allProjects.filter(p => p.year === 2024).length;

    await fetchLiveBids();
    renderDashboard();
    renderProjectsList();
    renderAnalyticsDeepDive();
    setViewMode(viewMode, false);

  } catch (err) {
    console.error('초기화 실패:', err);
  }
}

// 2. 탭 전환 (탭 노출 후 차트 리렌더링 보장)
function switchTab(tabId) {
  currentTab = tabId;

  document.querySelectorAll('.tab-content').forEach(el => {
    el.classList.add('hidden');
    el.classList.remove('active');
  });
  const activeContent = document.getElementById(`tab-${tabId}`);
  if (activeContent) {
    activeContent.classList.remove('hidden');
    activeContent.classList.add('active');
  }

  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.remove('active', 'font-semibold');
    btn.classList.add('font-medium');
  });
  const desktopBtn = document.getElementById(`desktop-tab-${tabId}`);
  if (desktopBtn) {
    desktopBtn.classList.add('active', 'font-semibold');
    desktopBtn.classList.remove('font-medium');
  }

  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    btn.classList.remove('active', 'text-[#1543a3]');
    btn.classList.add('text-[#6c757d]');
    const span = btn.querySelector('span');
    if (span) {
      span.classList.remove('font-bold');
      span.classList.add('font-medium');
    }
  });
  const mobileBtn = document.getElementById(`mobile-tab-${tabId}`);
  if (mobileBtn) {
    mobileBtn.classList.add('active', 'text-[#1543a3]');
    mobileBtn.classList.remove('text-[#6c757d]');
    const span = mobileBtn.querySelector('span');
    if (span) {
      span.classList.add('font-bold');
      span.classList.remove('font-medium');
    }
  }

  // 탭 전환 시 화면 크기가 잡힌 후 차트를 확실하게 새로 그리기
  setTimeout(() => {
    if (tabId === 'analytics') {
      renderAnalyticsDeepDive();
    } else if (tabId === 'dashboard') {
      renderDashboard();
    } else if (tabId === 'recurring') {
      renderRecurringPage();
    }
  }, 60);

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 3. 10억 미만 중점 대시보드 렌더링 & 연도 전환
function setDashboardYear(year) {
  currentDashboardYear = year;
  document.querySelectorAll('.dashboard-year-btn').forEach(btn => {
    btn.classList.remove('active', 'bg-white', 'text-slate-900', 'shadow-sm', 'border', 'border-slate-200/60', 'font-bold');
    btn.classList.add('text-slate-600', 'font-medium');
  });
  const activeBtn = document.getElementById(`btn-year-${year}`);
  if (activeBtn) {
    activeBtn.classList.add('active', 'bg-white', 'text-slate-900', 'shadow-sm', 'border', 'border-slate-200/60', 'font-bold');
    activeBtn.classList.remove('text-slate-600', 'font-medium');
  }
  const badge = document.getElementById('dashboard-scope-badge');
  if (badge) {
    if (year === 'all') badge.innerText = '전체 3개년 통합 (2024~2026)';
    else if (year === '2026') badge.innerText = '2026년 단일 연도 (109건)';
    else if (year === '2025') badge.innerText = '2025년 단일 연도 (156건)';
    else if (year === '2024') badge.innerText = '2024년 단일 연도 (154건)';
  }
  const titleEl = document.getElementById('chart-monthly-title');
  if (titleEl) {
    titleEl.innerText = year === 'all'
      ? '전체 발주 추이 (1월 ~ 12월 시즌별 3개년 집계)'
      : `전체 발주 추이 (${year}년 1월 ~ 12월)`;
  }
  renderDashboard();
}

function renderDashboard() {
  if (!analyticsData) return;
  const curScope = currentDashboardYear || 'all';
  const curData = (analyticsData.byYear && analyticsData.byYear[curScope]) ? analyticsData.byYear[curScope] : analyticsData;
  const u = curData.under500M;
  const s = curData.summary;
  if (!u || !s) return;

  document.getElementById('kpi-under500-count').innerText = u.totalCount.toLocaleString();
  document.getElementById('kpi-under500-ratio').innerText = `전체 ${s.totalCount}건 중 ${u.countRatio}% 점유`;
  document.getElementById('kpi-under500-budget').innerText = (u.totalBudget / 100000000).toFixed(1);
  document.getElementById('kpi-under500-raw-budget').innerText = `총 ${u.totalBudget.toLocaleString()} 원`;
  document.getElementById('kpi-under500-avg').innerText = (u.avgBudget / 100000000).toFixed(2);
  document.getElementById('kpi-under100-count').innerText = u.under100Count.toLocaleString();
  document.getElementById('kpi-under50-detail').innerText = `5천만 미만 초소액: ${u.under50Count}건`;

  renderUnder500BucketsCards(u.buckets);
  renderUnder500MonthlyChart(curData, curScope);
  renderUnder500CategoriesChart(u.categories);
  renderUnder500TopAgenciesChart(u.topAgencies);
  renderUnder500ContractsChart(u.contractMethods);
  renderHighlightUnder500Projects(curScope);
}

function renderUnder500BucketsCards(buckets) {
  const container = document.getElementById('under500-buckets-grid');
  if (!container || !buckets) return;

  const bgStyles = [
    { border: 'border-emerald-200', bg: 'bg-emerald-50/50', badge: 'bg-emerald-100 text-emerald-800' },
    { border: 'border-teal-200', bg: 'bg-teal-50/50', badge: 'bg-teal-100 text-teal-800' },
    { border: 'border-blue-200', bg: 'bg-blue-50/50', badge: 'bg-blue-100 text-blue-800' },
    { border: 'border-amber-200', bg: 'bg-amber-50/50', badge: 'bg-amber-100 text-amber-800' },
    { border: 'border-indigo-200', bg: 'bg-indigo-50/50', badge: 'bg-indigo-100 text-indigo-800' },
    { border: 'border-purple-200', bg: 'bg-purple-50/50', badge: 'bg-purple-100 text-purple-800' }
  ];

  container.innerHTML = buckets.map((b, idx) => {
    const st = bgStyles[idx] || bgStyles[0];
    const avg = b.count > 0 ? (b.budget / b.count / 100000000).toFixed(2) : '0';
    return `
 <div onclick="filterBudgetRange('${b.label}')" class="p-4 rounded border ${st.border} ${st.bg} hover:border-[#1543a3] transition-colors cursor-pointer flex flex-col justify-between">
 <div>
 <div class="flex items-center justify-between mb-2">
 <span class="px-2 py-0.5 text-xs font-bold rounded-md ${st.badge}">${b.label}</span>
 <span class="text-xs text-slate-400 font-medium">클릭 시 필터</span>
 </div>
 <div class="text-2xl font-extrabold text-slate-900 mb-1">${b.count} <span class="text-xs font-normal text-slate-500">건</span></div>
 <p class="text-xs text-slate-500 mb-2">${b.desc}</p>
 </div>
 <div class="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs">
 <span class="text-slate-400">총 예산</span>
 <span class="font-bold text-slate-800">${(b.budget / 100000000).toFixed(1)}억 (평균 ${avg}억)</span>
 </div>
 </div>
 `;
  }).join('');
}

function renderUnder500MonthlyChart(curData, curScope = 'all') {
  const ctx = document.getElementById('chart-under500-monthly')?.getContext('2d');
  const dataToUse = curData || ((analyticsData?.byYear && analyticsData.byYear[curScope]) ? analyticsData.byYear[curScope] : analyticsData);
  if (!ctx || !dataToUse || !dataToUse.monthly) return;

  if (chartInstances['under500Monthly']) chartInstances['under500Monthly'].destroy();

  const labels = dataToUse.monthly.map(m => m.label);
  const counts = dataToUse.monthly.map(m => m.under500Count || 0);
  const budgets = dataToUse.monthly.map(m => ((m.under500Budget || 0) / 100000000).toFixed(1));

  chartInstances['under500Monthly'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'line',
          label: '전체 예산(억원)',
          data: budgets,
          borderColor: '#10b981',
          backgroundColor: '#10b981',
          borderWidth: 3,
          tension: 0.3,
          yAxisID: 'y1',
          pointRadius: 4
        },
        {
          type: 'bar',
          label: '전체 공고건수',
          data: counts,
          backgroundColor: '#f59e0b',
          borderRadius: 6,
          yAxisID: 'y',
          maxBarThickness: 32
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (ctx.dataset.type === 'line') return ` 예산: ${ctx.parsed.y} 억 원`;
              const m = dataToUse.monthly[ctx.dataIndex];
              if (curScope === 'all' && m && typeof m.y2026Count === 'number') {
                return ` 3개년 합계: ${ctx.parsed.y} 건 (26년:${m.y2026Count}건, 25년:${m.y2025Count}건, 24년:${m.y2024Count}건)`;
              }
              return ` 건수: ${ctx.parsed.y} 건`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          position: 'left',
          title: { display: true, text: '건수', font: { size: 10 } },
          grid: { color: '#f1f5f9' },
          beginAtZero: true
        },
        y1: {
          position: 'right',
          title: { display: true, text: '억원', font: { size: 10 } },
          grid: { drawOnChartArea: false },
          beginAtZero: true
        }
      }
    }
  });
}

function renderUnder500CategoriesChart(cats) {
  const ctx = document.getElementById('chart-under500-categories')?.getContext('2d');
  if (!ctx || !cats) return;

  if (chartInstances['under500Cats']) chartInstances['under500Cats'].destroy();

  const labels = cats.map(c => c.category);
  const counts = cats.map(c => c.count);
  const bgColors = cats.map(c => CATEGORY_COLORS[c.category]?.hex || '#9ca3af');

  chartInstances['under500Cats'] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: counts,
        backgroundColor: bgColors,
        borderWidth: 2,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${ctx.parsed}건 (${(cats[ctx.dataIndex].budget / 100000000).toFixed(1)}억원)`
          }
        }
      }
    }
  });

  const legendList = document.getElementById('under500-category-legend-list');
  if (legendList) {
    legendList.innerHTML = cats.map(c => `
 <div class="flex items-center justify-between p-1 rounded hover:bg-slate-50">
 <div class="flex items-center space-x-1 truncate">
 <span class="w-2 h-2 rounded-full shrink-0" style="background-color: ${CATEGORY_COLORS[c.category]?.hex || '#999'}"></span>
 <span class="truncate text-slate-700 font-medium">${c.category}</span>
 </div>
 <span class="text-slate-500 font-bold ml-1">${c.count}건</span>
 </div>
 `).join('');
  }
}

function renderUnder500TopAgenciesChart(agencies) {
  const ctx = document.getElementById('chart-under500-top-agencies')?.getContext('2d');
  if (!ctx || !agencies) return;

  if (chartInstances['under500Agencies']) chartInstances['under500Agencies'].destroy();

  const top = agencies.slice(0, 8);
  const labels = top.map(a => a.agency);
  const counts = top.map(a => a.count);

  chartInstances['under500Agencies'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: counts,
        backgroundColor: '#3b82f6',
        borderRadius: 6,
        maxBarThickness: 18
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.parsed.x} 건 발주 (예산 ${(top[ctx.dataIndex].budget / 100000000).toFixed(1)}억원)`
          }
        }
      },
      scales: {
        x: { grid: { color: '#f1f5f9' }, beginAtZero: true },
        y: { grid: { display: false } }
      }
    }
  });
}

function renderUnder500ContractsChart(contracts) {
  const ctx = document.getElementById('chart-under500-contracts')?.getContext('2d');
  if (!ctx || !contracts) return;

  if (chartInstances['under500Contracts']) chartInstances['under500Contracts'].destroy();

  const labels = contracts.map(c => c.method);
  const counts = contracts.map(c => c.count);

  chartInstances['under500Contracts'] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: counts,
        backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6'],
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '60%',
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${ctx.parsed}건 (${contracts[ctx.dataIndex].ratio}%)`
          }
        }
      }
    }
  });
}

// ============================================================================
// 당사 보유 업등록·면허 기반 과거 제한경쟁 사업 분석 컨트롤러
// (출처: 업등록 및 코드_261125.xlsx)
// ============================================================================
let currentRestrictedLicenseFilter = 'all'; // 'all', 'survey', 'direct', 'sw', 'research'
let currentRestrictedPage = 1;
const RESTRICTED_PAGE_SIZE = 6;
let cachedDashboardScope = 'all';

function renderHighlightUnder500Projects(curScope) {
  if (curScope !== undefined) cachedDashboardScope = curScope;
  renderRestrictedProjects(cachedDashboardScope);
}

function filterRestrictedByLicense(cat) {
  currentRestrictedLicenseFilter = cat;
  currentRestrictedPage = 1;

  const btnIds = [
    { id: 'all', key: 'all' },
    { id: 'survey', key: 'survey' },
    { id: 'direct', key: 'direct' },
    { id: 'sw', key: 'sw' },
    { id: 'research', key: 'research' }
  ];

  btnIds.forEach(item => {
    const btn = document.getElementById(`rf-btn-${item.id}`);
    if (btn) {
      if (item.key === cat) {
        btn.className = 'rf-filter-btn px-3 py-1.5 rounded font-bold bg-[#1543a3] text-white whitespace-nowrap shadow-xs';
      } else {
        btn.className = 'rf-filter-btn px-3 py-1.5 rounded font-medium bg-white text-[#495057] hover:bg-[#f8f9fa] border border-[#ced4da] whitespace-nowrap transition-all';
      }
    }
  });

  renderRestrictedProjects(cachedDashboardScope);
}

function prevRestrictedPage() {
  if (currentRestrictedPage > 1) {
    currentRestrictedPage--;
    renderRestrictedProjects(cachedDashboardScope);
  }
}

function nextRestrictedPage() {
  currentRestrictedPage++;
  renderRestrictedProjects(cachedDashboardScope);
}

function filterProjectsByRestricted() {
  switchTab('projects');
  filterContractMethod('제한경쟁');
}

function renderRestrictedProjects(curScope = 'all') {
  const container = document.getElementById('highlight-under500-grid');
  if (!container) return;

  // 1. Base list: past restricted competition projects (all budgets)
  let list = allProjects.filter(p => (p.cntrctCnclsMthdNm && p.cntrctCnclsMthdNm.includes('제한')));

  // 2. Year filter based on Dashboard scope
  if (curScope && curScope !== 'all') {
    const yr = Number(curScope);
    list = list.filter(p => p.year === yr);
  }

  // 3. Update category counts for filter buttons
  const cntAll = list.length;
  const cntSurvey = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '측량업')).length;
  const cntDirect = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '직생')).length;
  const cntSw = list.filter(p => (p.matchedLicenses || []).some(l => l.category === 'SW')).length;
  const cntResearch = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '학술연구')).length;

  const elCntAll = document.getElementById('rf-cnt-all');
  if (elCntAll) elCntAll.innerText = cntAll;
  const elCntSurvey = document.getElementById('rf-cnt-survey');
  if (elCntSurvey) elCntSurvey.innerText = cntSurvey;
  const elCntDirect = document.getElementById('rf-cnt-direct');
  if (elCntDirect) elCntDirect.innerText = cntDirect;
  const elCntSw = document.getElementById('rf-cnt-sw');
  if (elCntSw) elCntSw.innerText = cntSw;
  const elCntResearch = document.getElementById('rf-cnt-research');
  if (elCntResearch) elCntResearch.innerText = cntResearch;

  const badgeCount = document.getElementById('badge-restricted-count');
  if (badgeCount) {
    badgeCount.innerText = `총 ${cntAll}건 매칭 (${curScope === 'all' ? '3개년 종합 전체' : curScope + '년 전체'})`;
  }

  // 4. Apply selected license filter
  let filtered = list;
  if (currentRestrictedLicenseFilter === 'survey') {
    filtered = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '측량업'));
  } else if (currentRestrictedLicenseFilter === 'direct') {
    filtered = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '직생'));
  } else if (currentRestrictedLicenseFilter === 'sw') {
    filtered = list.filter(p => (p.matchedLicenses || []).some(l => l.category === 'SW'));
  } else if (currentRestrictedLicenseFilter === 'research') {
    filtered = list.filter(p => (p.matchedLicenses || []).some(l => l.category === '학술연구'));
  }

  // 5. Pagination
  const total = filtered.length;
  const totalPages = Math.ceil(total / RESTRICTED_PAGE_SIZE) || 1;
  if (currentRestrictedPage > totalPages) currentRestrictedPage = totalPages;
  if (currentRestrictedPage < 1) currentRestrictedPage = 1;

  const startIndex = (currentRestrictedPage - 1) * RESTRICTED_PAGE_SIZE;
  const pageItems = filtered.slice(startIndex, startIndex + RESTRICTED_PAGE_SIZE);

  // Update page info & prev/next buttons
  const pageInfoEl = document.getElementById('rf-page-info');
  if (pageInfoEl) {
    const endCount = Math.min(startIndex + pageItems.length, total);
    pageInfoEl.innerText = total > 0 ? `총 ${total}건 중 ${startIndex + 1} ~ ${endCount}건 표시 (페이지 ${currentRestrictedPage}/${totalPages})` : '매칭된 사업이 없습니다.';
  }

  const btnPrev = document.getElementById('btn-rf-prev');
  if (btnPrev) btnPrev.disabled = (currentRestrictedPage <= 1);
  const btnNext = document.getElementById('btn-rf-next');
  if (btnNext) btnNext.disabled = (currentRestrictedPage >= totalPages);

  if (pageItems.length === 0) {
    container.innerHTML = `<div class="col-span-1 md:col-span-3 py-10 text-center text-xs text-[#868e96] bg-[#f8f9fa] rounded border border-dashed border-[#ced4da]">선택하신 면허 조건에 해당하는 제한경쟁 사업 내역이 없습니다.</div>`;
    return;
  }

  // 6. Render Card Grid
  container.innerHTML = pageItems.map(p => {
    const tier = getBudgetTier(p.assignBdgtAmt);
    const color = CATEGORY_COLORS[p.category] || CATEGORY_COLORS['기타'];
    const yearBadge = p.year ? `<span class="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#f1f3f5] text-[#495057] border border-[#ced4da]">${p.year}년</span>` : '';

    const licenseTags = (p.matchedLicenses || []).map(l => {
      let colorClass = 'bg-[#f1f3f5] text-[#495057] border-[#ced4da]';
      if (l.category === '측량업') colorClass = 'bg-[#eef4ff] text-[#1543a3] border-[#cfdfff]';
      else if (l.category === '직생') colorClass = 'bg-[#e8f7f0] text-[#087f5b] border-[#c3fae8]';
      else if (l.category === 'SW') colorClass = 'bg-[#f3f0ff] text-[#6741d9] border-[#e5dbff]';
      else if (l.category === '학술연구') colorClass = 'bg-[#fff9db] text-[#f08c00] border-[#ffe066]';
      return `<span class="px-1.5 py-0.5 text-[10px] font-semibold rounded border ${colorClass} whitespace-nowrap" title="${l.fullName || l.name}">[${l.category} ${l.code.slice(0, 4)}] ${l.name}</span>`;
    }).join(' ');

    const winnerInfo = p.succBidCorp ? `<span class="font-bold text-[#212529]">${p.succBidCorp}</span>${p.bidRate ? ` <span class="text-[11px] text-[#6c757d]">(${p.bidRate}%)</span>` : ''}` : '<span class="text-[#868e96]">개찰 완료</span>';

    return `
      <div onclick="openDetailModalById('${p.bidNtceNo}')"
        class="gov-card p-4 hover:border-[#1543a3] transition-all cursor-pointer flex flex-col justify-between border border-[#e5e8eb] hover:shadow-xs group">
        <div>
          <div class="flex items-center justify-between gap-1 mb-2">
            <div class="flex items-center space-x-1.5 flex-wrap gap-y-1">
              ${yearBadge}
              <span class="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]">
                제한경쟁
              </span>
              <span class="px-1.5 py-0.5 text-[10px] font-bold rounded border ${tier.color}">
                ${tier.label}
              </span>
            </div>
            <span class="px-2 py-0.5 text-[10px] font-medium rounded ${color.bg} ${color.text} shrink-0">
              ${p.category}
            </span>
          </div>
          <h4 class="font-bold text-[#191f28] text-sm mb-1.5 line-clamp-2 group-hover:text-[#1543a3] transition-colors leading-snug">
            ${p.bidNtceNm}
          </h4>
          <p class="text-xs text-[#6c757d] mb-2.5 flex items-center justify-between">
            <span class="truncate mr-2">${p.dminsttNm || p.ntceInsttNm}</span>
            <span class="text-[11px] text-[#868e96] shrink-0">${p.workType || '용역'}</span>
          </p>
          <div class="flex flex-wrap gap-1 mb-3">
            ${licenseTags}
          </div>
        </div>
        <div class="pt-2.5 border-t border-[#f1f3f5] flex items-center justify-between text-xs">
          <div>
            <span class="text-[#868e96] block text-[10px]">수주기업(낙찰)</span>
            ${winnerInfo}
          </div>
          <div class="text-right">
            <span class="text-[#868e96] block text-[10px]">배정예산</span>
            <span class="text-sm font-extrabold text-[#1543a3] whitespace-nowrap">${formatMoney(p.assignBdgtAmt)}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// 3-2. 구간별 심층분석 연도 전환
function setAnalyticsYear(year) {
  currentAnalyticsYear = year;
  document.querySelectorAll('.analytics-year-btn').forEach(btn => {
    btn.classList.remove('active', 'bg-white', 'text-[#1543a3]', 'shadow-xs', 'font-bold');
    btn.classList.add('text-[#495057]', 'font-medium');
  });
  const activeBtn = document.getElementById(`btn-ana-year-${year}`);
  if (activeBtn) {
    activeBtn.classList.add('active', 'bg-white', 'text-[#1543a3]', 'shadow-xs', 'font-bold');
    activeBtn.classList.remove('text-[#495057]', 'font-medium');
  }
  const badge = document.getElementById('analytics-scope-badge');
  if (badge) {
    if (year === 'all') badge.innerText = '3개년 종합 (2024~2026년 419건 / 1,978.2억원)';
    else if (year === '2026') badge.innerText = '2026년 실측 (109건 / 473.2억원)';
    else if (year === '2025') badge.innerText = '2025년 실측 (156건 / 760.1억원)';
    else if (year === '2024') badge.innerText = '2024년 실측 (154건 / 744.9억원)';
  }
  renderAnalyticsDeepDive();
}

function renderAnalyticsYearlyTrendChart() {
  const ctx = document.getElementById('chart-analytics-yearly-trend')?.getContext('2d');
  if (!ctx || !analyticsData || !analyticsData.yearly) return;

  if (chartInstances['anaYearlyTrend']) chartInstances['anaYearlyTrend'].destroy();

  const years = ['2024', '2025', '2026'];
  const counts = years.map(yr => {
    const item = analyticsData.yearly.find(y => String(y.year) === yr);
    return item ? item.under500Count : 0;
  });
  const budgets = years.map(yr => {
    const item = analyticsData.yearly.find(y => String(y.year) === yr);
    return item ? Number((item.under500Budget / 100000000).toFixed(1)) : 0;
  });

  chartInstances['anaYearlyTrend'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['2024년', '2025년', '2026년'],
      datasets: [
        {
          type: 'line',
          label: '전체 합산 예산 (억원)',
          data: budgets,
          borderColor: '#10b981',
          backgroundColor: '#10b981',
          borderWidth: 3,
          tension: 0.2,
          yAxisID: 'y1',
          pointRadius: 6,
          pointBackgroundColor: '#10b981'
        },
        {
          type: 'bar',
          label: '전체 공고 건수 (건)',
          data: counts,
          backgroundColor: '#1543a3',
          borderRadius: 6,
          yAxisID: 'y',
          maxBarThickness: 50
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => ctx.dataset.type === 'line' ? ` 총 예산: ${ctx.parsed.y} 억 원` : ` 공고 건수: ${ctx.parsed.y} 건`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          position: 'left',
          title: { display: true, text: '건수 (건)', font: { size: 10 } },
          grid: { color: '#f1f5f9' },
          beginAtZero: true
        },
        y1: {
          position: 'right',
          title: { display: true, text: '예산 (억원)', font: { size: 10 } },
          grid: { drawOnChartArea: false },
          beginAtZero: true
        }
      }
    }
  });
}

// 4. 구간별 심층 분석 페이지 차트 렌더링 (Deep Dive)
function renderAnalyticsDeepDive() {
  if (!analyticsData) return;
  const curScope = currentAnalyticsYear || 'all';
  const curData = (analyticsData.byYear && analyticsData.byYear[curScope]) ? analyticsData.byYear[curScope] : analyticsData;
  const u = curData.under500M || analyticsData.under500M;
  if (!u) return;
  const buckets = u.buckets || [];

  // 0) 3개년 연도별 추이 비교 차트 렌더링
  renderAnalyticsYearlyTrendChart();

  // 1) 4대 구간별 종합 비교 차트 (chart-tier-comparison)
  const ctxTier = document.getElementById('chart-tier-comparison')?.getContext('2d');
  if (ctxTier && buckets.length > 0) {
    if (chartInstances['tierComp']) chartInstances['tierComp'].destroy();

    const labels = buckets.map(b => b.label);
    const counts = buckets.map(b => b.count);
    const budgets = buckets.map(b => ((b.budget || 0) / 100000000).toFixed(1));

    chartInstances['tierComp'] = new Chart(ctxTier, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'line',
            label: '합산 예산 (억원)',
            data: budgets,
            borderColor: '#10b981',
            backgroundColor: '#10b981',
            borderWidth: 3,
            tension: 0.3,
            yAxisID: 'y1',
            pointRadius: 5
          },
          {
            type: 'bar',
            label: '공고 건수 (건)',
            data: counts,
            backgroundColor: ['#6ee7b7', '#2dd4bf', '#60a5fa', '#f59e0b', '#6366f1', '#a855f7'],
            borderRadius: 8,
            yAxisID: 'y',
            maxBarThickness: 45
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ctx.dataset.type === 'line' ? ` 총 예산: ${ctx.parsed.y} 억 원` : ` 공고 건수: ${ctx.parsed.y} 건`
            }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            position: 'left',
            title: { display: true, text: '건수', font: { size: 10 } },
            grid: { color: '#f1f5f9' },
            beginAtZero: true
          },
          y1: {
            position: 'right',
            title: { display: true, text: '억원', font: { size: 10 } },
            grid: { drawOnChartArea: false },
            beginAtZero: true
          }
        }
      }
    });
  }

  // 2) 10억 미만 계약 방식 차트 (chart-contract-methods)
  const ctxContract = document.getElementById('chart-contract-methods')?.getContext('2d');
  if (ctxContract && u.contractMethods) {
    if (chartInstances['deepContract']) chartInstances['deepContract'].destroy();

    const cms = u.contractMethods;
    const labels = cms.map(c => c.method);
    const counts = cms.map(c => c.count);

    chartInstances['deepContract'] = new Chart(ctxContract, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data: counts,
          backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6'],
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${ctx.parsed}건 (${cms[ctx.dataIndex].ratio}%)`
            }
          }
        }
      }
    });

    const cmList = document.getElementById('contract-methods-list');
    if (cmList) {
      cmList.innerHTML = cms.map(c => `
 <div class="flex justify-between py-1 border-b border-slate-50 text-xs">
 <span class="text-slate-600 font-medium">${c.method}</span>
 <span class="text-slate-900 font-bold">${c.count}건 (${c.ratio}%) · ${(c.budget / 100000000).toFixed(1)}억</span>
 </div>
 `).join('');
    }
  }

  // 3) 10억 미만 수요기관 분포 차트 (chart-org-types)
  const ctxOrg = document.getElementById('chart-org-types')?.getContext('2d');
  const orgs = curData.orgTypes || analyticsData.orgTypes || [];
  if (ctxOrg && orgs.length > 0) {
    if (chartInstances['deepOrg']) chartInstances['deepOrg'].destroy();

    // orgs already resolved
    chartInstances['deepOrg'] = new Chart(ctxOrg, {
      type: 'doughnut',
      data: {
        labels: orgs.map(o => o.orgType),
        datasets: [{
          data: orgs.map(o => o.count),
          backgroundColor: ['#3b82f6', '#10b981', '#8b5cf6', '#94a3b8'],
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${ctx.parsed}건 (${(orgs[ctx.dataIndex].budget / 100000000).toFixed(1)}억원)`
            }
          }
        }
      }
    });

    const orgList = document.getElementById('org-types-list');
    if (orgList) {
      orgList.innerHTML = orgs.map(o => `
 <div class="flex justify-between py-1 border-b border-slate-50 text-xs">
 <span class="text-slate-600 font-medium">${o.orgType}</span>
 <span class="text-slate-800 font-bold">${o.count}건 (${(o.budget / 100000000).toFixed(1)}억원)</span>
 </div>
 `).join('');
    }
  }

  // 4) 10억 미만 최다 발주 지자체 순위 차트 (chart-analytics-agencies)
  const ctxAgencies = document.getElementById('chart-analytics-agencies')?.getContext('2d');
  if (ctxAgencies && u.topAgencies) {
    if (chartInstances['deepAgencies']) chartInstances['deepAgencies'].destroy();

    const top10 = u.topAgencies.slice(0, 10);
    const labels = top10.map(a => a.agency);
    const counts = top10.map(a => a.count);

    chartInstances['deepAgencies'] = new Chart(ctxAgencies, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data: counts,
          backgroundColor: '#f59e0b',
          borderRadius: 6,
          maxBarThickness: 20
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.parsed.x}건 발주 (총 예산 ${(top10[ctx.dataIndex].budget / 100000000).toFixed(1)}억 원)`
            }
          }
        },
        scales: {
          x: { grid: { color: '#f1f5f9' }, beginAtZero: true, ticks: { stepSize: 1 } },
          y: { grid: { display: false } }
        }
      }
    });
  }

  // 5) 빈출 키워드 클라우드
  const themesCloud = document.getElementById('themes-cloud-container');
  const themesList = curData.topThemes || analyticsData.topThemes || [];
  if (themesCloud && themesList.length > 0) {
    themesCloud.innerHTML = themesList.map(th => `
 <button onclick="searchTheme('${th.theme}')" class="px-3 py-1.5 rounded-xl border border-slate-200/60 bg-amber-50/50 hover:bg-amber-100 hover:border-amber-400 text-xs font-semibold text-slate-800 flex items-center space-x-1.5">
 <span>#${th.theme}</span>
 <span class="text-[10px] bg-white px-1.5 py-0.2 rounded-full font-mono text-amber-700">${th.count}</span>
 </button>
 `).join('');
  }

  // 6) 수주 기업 현황 테이블 (10억 미만 중점 분석)
  const winnersList = u.allWinners || curData.winStats?.allWinners || u.topWinners || curData.winStats?.topWinners || analyticsData.under500M?.allWinners || analyticsData.under500M?.topWinners || [];
  winnerTableState.data = winnersList;
  winnerTableState.page = 1;
  renderAnalyticsWinnersTable();
}

// ==========================================
// 10억 미만 주요 수주 기업 전수 테이블 관리 상태 및 함수
// ==========================================
let winnerTableState = {
  page: 1,
  pageSize: 15,
  searchQuery: '',
  excludePublic: true,
  data: []
};

function toggleWinnerPublicFilter() {
  winnerTableState.excludePublic = !winnerTableState.excludePublic;
  winnerTableState.page = 1;
  const labelEl = document.getElementById('winner-filter-label');
  const indEl = document.getElementById('winner-filter-indicator');
  if (labelEl && indEl) {
    if (winnerTableState.excludePublic) {
      labelEl.innerText = '공공기관 제외 (민간기업만)';
      indEl.className = 'inline-block w-2 h-2 rounded-full bg-[#00835f]';
    } else {
      labelEl.innerText = '공공기관 포함 (전체 표시)';
      indEl.className = 'inline-block w-2 h-2 rounded-full bg-[#1543a3]';
    }
  }
  renderAnalyticsWinnersTable();
}

function handleWinnerSearch(val) {
  winnerTableState.searchQuery = (val || '').trim().toLowerCase();
  winnerTableState.page = 1;
  renderAnalyticsWinnersTable();
}

function changeWinnersPageSize(val) {
  if (val === 'all') {
    winnerTableState.pageSize = 999999;
  } else {
    winnerTableState.pageSize = parseInt(val, 10) || 15;
  }
  winnerTableState.page = 1;
  renderAnalyticsWinnersTable();
}

function setWinnersPage(p) {
  winnerTableState.page = p;
  renderAnalyticsWinnersTable();
}

function searchWinnerInProjects(corpName) {
  if (!corpName) return;

  // 1. 사업 목록 탭으로 전환
  switchTab('projects');

  // 2. 과거 수주/개찰 실적 데이터가 포함되도록 projectViewSource를 'all'로 전환
  setProjectViewSource('all');

  // 3. 전체 예산 구간으로 조회
  filterBudgetRange('전체');

  // 4. 연도 필터는 3개년 전체 조회를 위해 'all'로 설정 및 칩 활성화
  filterProjectYear('all');

  // 5. 카테고리 필터 초기화
  filterCategory('전체');

  // 6. 북마크 및 실시간 퀵필터 초기화
  currentFilters.bookmarkOnly = false;
  currentLiveQuickFilter = 'all';

  // 7. 검색어 설정 및 입력창 동기화
  currentFilters.q = corpName;
  const sInput = document.getElementById('input-search') || searchInput;
  if (sInput) {
    sInput.value = corpName;
  }
  document.getElementById('btn-clear-search')?.classList.remove('hidden');

  // 8. 1페이지로 리셋 및 목록 재렌더링
  pagination.page = 1;
  renderProjectsList();

  // 9. 상단 검색 영역으로 부드럽게 스크롤
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function downloadWinnersCsv() {
  if (!winnerTableState.data || winnerTableState.data.length === 0) {
    alert('다운로드할 수주 기업 데이터가 없습니다.');
    return;
  }
  let list = winnerTableState.data;
  if (winnerTableState.excludePublic) {
    list = list.filter(w => !w.isPublic);
  }
  if (winnerTableState.searchQuery) {
    list = list.filter(w => (w.winner || '').toLowerCase().includes(winnerTableState.searchQuery));
  }

  const csvRows = [];
  csvRows.push(['순위', '기업명', '구분', '수주건수', '총수주금액(원)', '전체 수주건수', '전체 총수주금액(원)'].join(','));

  list.forEach((w, idx) => {
    const underCount = w.under500Count !== undefined ? w.under500Count : w.count;
    const underAmount = w.under500TotalWon !== undefined ? w.under500TotalWon : w.totalWon;
    const corpType = w.isPublic ? '공공기관/연구원' : '민간기업';
    const row = [
      idx + 1,
      `"${(w.winner || '').replace(/"/g, '""')}"`,
      `"${corpType}"`,
      underCount,
      underAmount,
      w.count || underCount,
      w.totalWon || underAmount
    ];
    csvRows.push(row.join(','));
  });

  const blob = new Blob(["\uFEFF" + csvRows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `전체_사업_주요수주기업_실적목록_${winnerTableState.excludePublic ? '민간기업' : '전체'}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ==========================================
// 10억 미만 수주 기업별 인라인 사업 목록 확장 로직
// ==========================================
const winnerExpandedRows = {};

function toggleWinnerProjectsInline(idx, corpName, underCount, filterMode = 'all') {
  const expandRow = document.getElementById(`winner-expand-row-${idx}`);
  const contentEl = document.getElementById(`winner-expand-content-${idx}`);
  const btnEl = document.getElementById(`btn-expand-winner-${idx}`);
  const arrowEl = document.getElementById(`winner-expand-arrow-${idx}`);
  if (!expandRow || !contentEl) return;

  const isCurrentlyOpen = !expandRow.classList.contains('hidden');

  // 같은 필터 모드에서 열려있는데 다시 누른 경우 -> 접기
  if (isCurrentlyOpen && winnerExpandedRows[idx]?.mode === filterMode) {
    expandRow.classList.add('hidden');
    delete winnerExpandedRows[idx];
    if (btnEl) {
      btnEl.innerHTML = `<span>수주사업 보기 (${underCount}건)</span><span class="text-[9px]">▼</span>`;
      btnEl.className = 'text-[11px] px-2.5 py-1 border border-[#1543a3] text-[#1543a3] hover:bg-[#1543a3] hover:text-white rounded transition-colors font-medium flex items-center justify-center gap-1 mx-auto bg-white';
    }
    if (arrowEl) arrowEl.innerText = '▼';
    return;
  }

  // 열기 또는 필터 모드 전환
  expandRow.classList.remove('hidden');
  winnerExpandedRows[idx] = { corpName, underCount, mode: filterMode };

  if (btnEl) {
    btnEl.innerHTML = `<span>목록 접기</span><span class="text-[9px]">▲</span>`;
    btnEl.className = 'text-[11px] px-2.5 py-1 border border-[#4e5968] bg-[#4e5968] text-white rounded transition-colors font-medium flex items-center justify-center gap-1 mx-auto';
  }
  if (arrowEl) arrowEl.innerText = '▲';

  // 해당 기업의 수주 사업 검색 (allProjects + liveBidsData)
  const normQ = corpName.toLowerCase().trim();
  const cleanQ = normQ.replace(/주식회사|\(주\)|\s+/g, '');

  const allPool = [
    ...(allProjects || []).map(p => ({ ...p, isLiveNotice: false })),
    ...(liveBidsData || []).map(b => ({ ...b, isLiveNotice: true }))
  ];

  const matchedProjects = allPool.filter(p => {
    if (p.succBidCorp) {
      const corp = p.succBidCorp.toLowerCase();
      if (corp.includes(normQ)) return true;
      if (cleanQ.length >= 2 && corp.replace(/주식회사|\(주\)|\s+/g, '').includes(cleanQ)) return true;
    }
    if (p.bidStatusLabel && p.bidStatusLabel.toLowerCase().includes(normQ)) return true;
    return false;
  }).sort((a, b) => new Date(b.bidNtceDt) - new Date(a.bidNtceDt));

  const under500Projects = matchedProjects.filter(p => (p.assignBdgtAmt || p.bsnsBdgtAmt || 0) < 1000000000);
  const displayList = filterMode === 'all' ? matchedProjects : under500Projects;
  const currentTotalAmount = displayList.reduce((acc, p) => acc + (p.assignBdgtAmt || p.bsnsBdgtAmt || 0), 0);
  const safeCorpAttr = corpName.replace(/"/g, '&quot;');

  contentEl.innerHTML = `
    <div class="bg-white p-3.5 sm:p-4 rounded-lg border border-[#cfdfff] shadow-xs space-y-3">
      <!-- 서브 헤더 -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between pb-2.5 border-b border-[#e5e8eb] gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-bold text-sm text-[#191f28] flex items-center gap-1.5 break-keep">
            <span class="inline-block w-2.5 h-2.5 rounded-full bg-[#1543a3] shrink-0"></span>
            ${corpName} 수주 실적 상세 내역
          </span>
          <span class="text-xs px-2.5 py-0.5 rounded font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] shrink-0 whitespace-nowrap">
            ${filterMode === 'all' ? '전체 사업' : '10억 미만 실적'}: ${displayList.length}건 (${formatMoney(currentTotalAmount)})
          </span>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <!-- 10억 미만 vs 전체 토글 (다른 구간 실적이 있는 경우) -->
          ${matchedProjects.length > under500Projects.length ? `
            <div class="inline-flex rounded border border-[#ced4da] p-0.5 bg-[#f8f9fa] text-xs shrink-0">
              <button type="button" onclick="toggleWinnerProjectsInline(${idx}, '${safeCorpAttr}', ${underCount}, 'under500')" class="px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${filterMode === 'under500' ? 'bg-[#1543a3] text-white font-bold' : 'text-[#4e5968] hover:text-[#191f28]'}">
                10억 미만 (${under500Projects.length}건)
              </button>
              <button type="button" onclick="toggleWinnerProjectsInline(${idx}, '${safeCorpAttr}', ${underCount}, 'all')" class="px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${filterMode === 'all' ? 'bg-[#1543a3] text-white font-bold' : 'text-[#4e5968] hover:text-[#191f28]'}">
                전체 실적 (${matchedProjects.length}건)
              </button>
            </div>
          ` : ''}

          <!-- 사업목록 메뉴 이동 버튼 -->
          <button type="button" onclick="searchWinnerInProjects('${safeCorpAttr}')" class="text-xs px-2.5 py-1 border border-[#ced4da] rounded hover:border-[#1543a3] hover:text-[#1543a3] text-[#4e5968] bg-white transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap" title="사업 목록 메뉴에서 필터링하여 보기">
            <span>사업목록 메뉴에서 열기</span>
            <span class="text-[10px]">↗</span>
          </button>

          <!-- 닫기 버튼 -->
          <button type="button" onclick="toggleWinnerProjectsInline(${idx}, '${safeCorpAttr}', ${underCount}, '${filterMode}')" class="text-xs px-2 py-1 text-[#8b95a1] hover:text-[#191f28] rounded border border-transparent hover:border-[#ced4da] shrink-0 whitespace-nowrap">
            닫기 ✕
          </button>
        </div>
      </div>

      <!-- 서브 테이블 -->
      <div class="overflow-x-auto no-scrollbar">
        <table class="min-w-[720px] text-xs">
          <thead>
            <tr class="bg-[#f8fafc] text-[#4e5968] border-b border-[#e5e8eb]">
              <th class="py-2 px-3 text-center w-16 whitespace-nowrap">연도</th>
              <th class="py-2 px-3 text-left w-28 whitespace-nowrap">공고번호</th>
              <th class="py-2 px-3 text-left whitespace-nowrap">사업명 / 공고명</th>
              <th class="py-2 px-3 text-left w-40 whitespace-nowrap">수요기관 (지자체)</th>
              <th class="py-2 px-3 text-center w-24 whitespace-nowrap">계약방법</th>
              <th class="py-2 px-3 text-right w-28 whitespace-nowrap">배정예산</th>
              <th class="py-2 px-3 text-center w-24 whitespace-nowrap">예산구간</th>
              <th class="py-2 px-3 text-center w-16 whitespace-nowrap">상세</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[#e5e8eb]">
            ${displayList.length === 0 ? `
              <tr>
                <td colspan="8" class="py-6 text-center text-[#8b95a1]">해당 조건의 수주 사업 내역이 없습니다.</td>
              </tr>
            ` : displayList.map(p => {
    const tier = getBudgetTier(p.assignBdgtAmt);
    const budgetVal = p.assignBdgtAmt || p.bsnsBdgtAmt || 0;
    const yearText = p.year ? `${p.year}년` : (p.bidNtceDt ? `${p.bidNtceDt.substring(0, 4)}년` : '실적');
    const safeNo = p.bidNtceNo || '';
    return `
                <tr class="hover:bg-[#f1f5f9] transition-colors">
                  <td class="py-2.5 px-3 text-center font-semibold text-[#4e5968]">${yearText}</td>
                  <td class="py-2.5 px-3 font-mono text-[11px] text-[#64748b]">${safeNo}</td>
                  <td class="py-2.5 px-3 font-medium text-[#191f28]">
                    <button type="button" onclick="openDetailModalById('${safeNo}')" class="hover:text-[#1543a3] hover:underline text-left line-clamp-1 font-semibold" title="${p.bidNtceNm}">
                      ${p.bidNtceNm}
                    </button>
                  </td>
                  <td class="py-2.5 px-3 text-[#4e5968] truncate max-w-[160px]" title="${p.dminsttNm || p.ntceInsttNm}">
                    ${p.dminsttNm || p.ntceInsttNm || '-'}
                  </td>
                  <td class="py-2.5 px-3 text-center text-[#64748b] text-[11px] whitespace-nowrap">
                    ${p.cntrctCnclsMthdNm || p.noticeType || '일반경쟁'}
                  </td>
                  <td class="py-2.5 px-3 text-right font-bold text-[#1543a3] whitespace-nowrap">
                    ${formatMoney(budgetVal)}
                  </td>
                  <td class="py-2.5 px-3 text-center whitespace-nowrap">
                    <span class="px-1.5 py-0.5 text-[10px] font-semibold rounded border ${tier.color} whitespace-nowrap">
                      ${tier.label}
                    </span>
                  </td>
                  <td class="py-2.5 px-3 text-center">
                    <button type="button" onclick="openDetailModalById('${safeNo}')" class="px-2 py-0.5 text-[11px] font-medium bg-[#f1f5f9] hover:bg-[#e2e8f0] text-[#334155] rounded border border-[#cbd5e1] transition-colors">
                      보기
                    </button>
                  </td>
                </tr>
              `;
  }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderAnalyticsWinnersTable() {
  const winTbody = document.getElementById('analytics-winners-body');
  if (!winTbody) return;

  const allData = winnerTableState.data || [];

  // 1. 공공기관 필터 적용
  let filtered = winnerTableState.excludePublic
    ? allData.filter(w => !w.isPublic)
    : allData;

  // 2. 검색어 필터 적용
  if (winnerTableState.searchQuery) {
    filtered = filtered.filter(w => (w.winner || '').toLowerCase().includes(winnerTableState.searchQuery));
  }

  // 상단 뱃지 갱신
  const totalBadge = document.getElementById('winners-total-badge');
  if (totalBadge) {
    const pubCount = allData.filter(w => w.isPublic).length;
    const privCount = allData.length - pubCount;
    if (winnerTableState.excludePublic) {
      totalBadge.innerText = `민간 ${privCount}개사 전수`;
      totalBadge.className = 'text-xs px-2.5 py-0.5 rounded font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]';
    } else {
      totalBadge.innerText = `전체 ${allData.length}개사 (민간 ${privCount} + 공공 ${pubCount})`;
      totalBadge.className = 'text-xs px-2.5 py-0.5 rounded font-semibold bg-[#f8f9fa] text-[#4e5968] border border-[#ced4da]';
    }
  }

  const totalItems = filtered.length;
  const pageSize = winnerTableState.pageSize;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (winnerTableState.page > totalPages) {
    winnerTableState.page = totalPages;
  }
  const page = winnerTableState.page;
  const startIdx = (page - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);
  const pagedList = filtered.slice(startIdx, endIdx);

  // 상단 페이지 정보
  const pageInfoEl = document.getElementById('winners-page-info');
  if (pageInfoEl) {
    if (pageSize >= 999999) {
      pageInfoEl.innerText = `전체보기 (총 ${totalItems}개사)`;
    } else {
      pageInfoEl.innerText = `${page} / ${totalPages} 페이지 (총 ${totalItems}개사)`;
    }
  }

  // 하단 요약 문구
  const summaryTextEl = document.getElementById('winners-summary-text');
  if (summaryTextEl) {
    if (totalItems === 0) {
      summaryTextEl.innerText = '검색된 기업이 없습니다.';
    } else if (pageSize >= 999999) {
      summaryTextEl.innerText = `전체 ${totalItems}개 기업 목록 표시 중`;
    } else {
      summaryTextEl.innerText = `총 ${totalItems}개 기업 중 ${startIdx + 1} ~ ${endIdx}번째 표시`;
    }
  }

  if (pagedList.length === 0) {
    winTbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-8 text-center text-[#8b95a1]">
          ${winnerTableState.searchQuery ? `'${winnerTableState.searchQuery}'에 일치하는 기업이 없습니다.` : '수주 기업 데이터가 없습니다.'}
        </td>
      </tr>
    `;
    renderWinnersPagination(0, 1, 15);
    return;
  }

  winTbody.innerHTML = pagedList.map((w, idx) => {
    const globalRank = startIdx + idx + 1;
    const underCount = w.under500Count !== undefined ? w.under500Count : w.count;
    const underAmount = w.under500TotalWon !== undefined ? w.under500TotalWon : w.totalWon;
    const hasOtherTiers = w.count && w.count > underCount;
    const isPublic = !!w.isPublic;
    const safeWinner = (w.winner || '').replace(/"/g, '&quot;');

    const isExpanded = !!winnerExpandedRows[idx];
    const expandMode = winnerExpandedRows[idx]?.mode || 'under500';

    return `
      <tr id="winner-row-${idx}" class="hover:bg-[#f8f9fa] transition-colors border-b border-[#e5e8eb]">
        <td class="py-2.5 px-3 font-semibold text-[#8b95a1] font-mono text-center whitespace-nowrap">${globalRank}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">
          <button type="button" onclick="toggleWinnerProjectsInline(${idx}, '${safeWinner}', ${underCount})" class="font-bold text-[#191f28] hover:text-[#1543a3] hover:underline text-left transition-colors flex items-center gap-1.5 whitespace-nowrap" title="클릭하여 수주 사업 목록 펼치기">
            <span>${w.winner}</span>
            <span id="winner-expand-arrow-${idx}" class="text-[10px] text-[#8b95a1] font-bold">${isExpanded ? '▲' : '▼'}</span>
          </button>
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          ${isPublic
        ? `<span class="inline-block px-2 py-0.5 text-[11px] font-semibold bg-[#f3f4f6] text-[#4b5563] rounded border border-[#e5e7eb] whitespace-nowrap">공공기관</span>`
        : `<span class="inline-block px-2 py-0.5 text-[11px] font-semibold bg-[#e6f6f1] text-[#00835f] rounded border border-[#b2e7d7] whitespace-nowrap">민간기업</span>`
      }
        </td>
        <td class="py-2.5 px-3 text-center text-[#191f28] font-semibold whitespace-nowrap">${underCount} 건</td>
        <td class="py-2.5 px-3 text-right whitespace-nowrap">
          <span class="font-bold text-[#1543a3] whitespace-nowrap">${formatMoney(underAmount)}</span>
        </td>
        <td class="py-2.5 px-3 text-right whitespace-nowrap">
          ${hasOtherTiers ? `
            <span class="text-xs text-[#4e5968] font-medium whitespace-nowrap">${w.count}건 / ${formatMoney(w.totalWon)}</span>
          ` : `
            <span class="text-xs text-[#8b95a1] whitespace-nowrap">전 구간 동일</span>
          `}
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <button type="button" id="btn-expand-winner-${idx}" onclick="toggleWinnerProjectsInline(${idx}, '${safeWinner}', ${underCount})" class="text-[11px] px-2.5 py-1 border ${isExpanded ? 'border-[#4e5968] bg-[#4e5968] text-white' : 'border-[#1543a3] text-[#1543a3] bg-white hover:bg-[#1543a3] hover:text-white'} rounded transition-colors font-medium flex items-center justify-center gap-1 mx-auto whitespace-nowrap">
            <span>${isExpanded ? '목록 접기' : `수주사업 보기 (${underCount}건)`}</span>
            <span class="text-[9px]">${isExpanded ? '▲' : '▼'}</span>
          </button>
        </td>
      </tr>
      <tr id="winner-expand-row-${idx}" class="${isExpanded ? '' : 'hidden'} bg-[#f8fafc] border-b-2 border-[#1543a3]/30">
        <td colspan="7" class="p-3 sm:p-4">
          <div id="winner-expand-content-${idx}">
            <!-- 동적 인라인 사업 목록 삽입 영역 -->
          </div>
        </td>
      </tr>
    `;
  }).join('');

  renderWinnersPagination(totalItems, page, pageSize);
}

function renderWinnersPagination(totalItems, currentPage, pageSize) {
  const container = document.getElementById('winners-page-buttons');
  if (!container) return;
  if (pageSize >= 999999 || totalItems <= pageSize) {
    container.innerHTML = '';
    return;
  }

  const totalPages = Math.ceil(totalItems / pageSize);
  let html = '';

  // 이전 버튼
  html += `
    <button type="button" onclick="setWinnersPage(${Math.max(1, currentPage - 1)})" ${currentPage === 1 ? 'disabled class="px-2 py-1 border border-[#e5e8eb] rounded text-[#8b95a1] bg-[#f8f9fa] cursor-not-allowed"' : 'class="px-2 py-1 border border-[#ced4da] rounded text-[#333d4b] hover:bg-[#f8f9fa]"'}>
      이전
    </button>
  `;

  // 페이지 번호 (최대 5개 표시)
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + 4);
  if (endPage - startPage < 4) {
    startPage = Math.max(1, endPage - 4);
  }

  for (let p = startPage; p <= endPage; p++) {
    if (p === currentPage) {
      html += `<button type="button" class="px-2.5 py-1 font-bold text-white bg-[#1543a3] rounded border border-[#1543a3]">${p}</button>`;
    } else {
      html += `<button type="button" onclick="setWinnersPage(${p})" class="px-2.5 py-1 text-[#333d4b] hover:bg-[#f8f9fa] rounded border border-[#ced4da]">${p}</button>`;
    }
  }

  // 다음 버튼
  html += `
    <button type="button" onclick="setWinnersPage(${Math.min(totalPages, currentPage + 1)})" ${currentPage === totalPages ? 'disabled class="px-2 py-1 border border-[#e5e8eb] rounded text-[#8b95a1] bg-[#f8f9fa] cursor-not-allowed"' : 'class="px-2 py-1 border border-[#ced4da] rounded text-[#333d4b] hover:bg-[#f8f9fa]"'}>
      다음
    </button>
  `;

  container.innerHTML = html;
}

function searchTheme(theme) {
  if (!theme) return;
  switchTab('projects');
  setProjectViewSource('all');
  filterCategory('전체');
  currentFilters.bookmarkOnly = false;
  currentLiveQuickFilter = 'all';

  const sInput = document.getElementById('input-search') || searchInput;
  if (sInput) sInput.value = theme;
  currentFilters.q = theme;
  document.getElementById('btn-clear-search')?.classList.remove('hidden');
  pagination.page = 1;
  renderProjectsList();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 5. 사업 목록 렌더링 & 필터링
function getFilteredProjects() {
  let list = [];

  if (projectViewSource === 'live' || projectViewSource === 'closed') {
    const basePool = projectViewSource === 'closed'
      ? liveBidsData.filter(b => isBidClosed(b))
      : liveBidsData.filter(b => !isBidClosed(b));
    list = basePool.map(b => normalizeBid({ ...b, isLiveNotice: true }));
    if (currentLiveKeywordFilter && currentLiveKeywordFilter !== 'all') {
      const kwLower = currentLiveKeywordFilter.toLowerCase();
      list = list.filter(b => {
        if (Array.isArray(b.searchKeywords) && b.searchKeywords.some(k => k.toLowerCase() === kwLower)) return true;
        const t = b.bidNtceNm || '';
        if (currentLiveKeywordFilter === '디지털트윈') return /디지털\s*트윈/i.test(t);
        return t.toLowerCase().includes(kwLower);
      });
    }
    if (currentLiveEligibilityFilter && currentLiveEligibilityFilter !== 'all') {
      if (currentLiveEligibilityFilter === 'eligible') {
        list = list.filter(b => b.companyEligibility?.status === 'eligible');
      } else if (currentLiveEligibilityFilter === 'eligible_nationwide') {
        list = list.filter(b => b.companyEligibility?.status === 'eligible' && b.companyEligibility.regionStatus === 'ok_nationwide');
      } else if (currentLiveEligibilityFilter === 'eligible_gyeonggi') {
        list = list.filter(b => b.companyEligibility?.status === 'eligible' && (b.companyEligibility.regionStatus === 'ok_sido' || b.companyEligibility.regionStatus === 'ok_sigungu'));
      } else if (currentLiveEligibilityFilter === 'partial_joint') {
        list = list.filter(b => b.companyEligibility?.status === 'partial_joint');
      } else if (currentLiveEligibilityFilter === 'check_doc') {
        list = list.filter(b => b.companyEligibility?.status === 'check_doc');
      } else if (currentLiveEligibilityFilter === 'ineligible') {
        list = list.filter(b => b.companyEligibility?.status === 'ineligible');
      }
    }
    if (currentLiveRegionFilter && currentLiveRegionFilter !== 'all') {
      if (currentLiveRegionFilter === 'nationwide') {
        list = list.filter(b => !Array.isArray(b.prtcptPsblRgns) || b.prtcptPsblRgns.length === 0);
      } else if (currentLiveRegionFilter === 'restricted') {
        list = list.filter(b => Array.isArray(b.prtcptPsblRgns) && b.prtcptPsblRgns.length > 0);
      } else if (currentLiveRegionFilter.startsWith('sido:')) {
        const targetSido = currentLiveRegionFilter.slice(5);
        list = list.filter(b => Array.isArray(b.prtcptPsblRgns) && b.prtcptPsblRgns.some(r => extractSidoName(r) === targetSido));
      }
    }
    if (currentLiveQuickFilter === 'dday3') {
      list = list.filter(b => typeof b.dday === 'number' && b.dday >= 0 && b.dday <= 3);
    } else if (currentLiveQuickFilter === 'small') {
      list = list.filter(b => (b.assignBdgtAmt || 0) < 50000000);
    } else if (currentLiveQuickFilter === 'single_corp') {
      list = list.filter(b => (b.assignBdgtAmt || 0) >= 100000000 && (b.assignBdgtAmt || 0) <= 300000000);
    } else if (currentLiveQuickFilter === 'matched') {
      list = list.filter(b => b.crossMatch && b.crossMatch.matched);
    }
  } else if (projectViewSource === 'past') {
    list = allProjects.map(p => normalizeBid({ ...p, isLiveNotice: false }));
  } else {
    // all
    list = [
      ...liveBidsData.map(b => normalizeBid({ ...b, isLiveNotice: true })),
      ...allProjects.map(p => normalizeBid({ ...p, isLiveNotice: false }))
    ];
  }

  const bRange = currentFilters.budgetRange;
  if (bRange === '10억 미만' || bRange === '5억 미만') list = list.filter(p => (p.assignBdgtAmt || 0) < 1000000000);
  else if (bRange === '5천만 미만') list = list.filter(p => (p.assignBdgtAmt || 0) < 50000000);
  else if (bRange === '5천만 ~ 1억') list = list.filter(p => p.assignBdgtAmt >= 50000000 && p.assignBdgtAmt < 100000000);
  else if (bRange === '1억 ~ 3억') list = list.filter(p => p.assignBdgtAmt >= 100000000 && p.assignBdgtAmt < 300000000);
  else if (bRange === '3억 ~ 5억') list = list.filter(p => p.assignBdgtAmt >= 300000000 && p.assignBdgtAmt < 500000000);
  else if (bRange === '5억 ~ 10억') list = list.filter(p => p.assignBdgtAmt >= 500000000 && p.assignBdgtAmt < 1000000000);
  else if (bRange === '10억 이상') list = list.filter(p => p.assignBdgtAmt >= 1000000000);

  if (currentFilters.q) {
    const q = currentFilters.q.toLowerCase().trim();
    const qNoSpace = q.replace(/\s+/g, '');
    const cleanQ = q.replace(/주식회사|\(주\)|\s+/g, '');
    const matchStr = (val) => {
      if (!val) return false;
      const str = String(val).toLowerCase();
      if (str.includes(q)) return true;
      if (qNoSpace.length >= 2 && str.replace(/\s+/g, '').includes(qNoSpace)) return true;
      return false;
    };
    list = list.filter(p => {
      if (matchStr(p.bidNtceNm)) return true;
      if (matchStr(p.dminsttNm)) return true;
      if (matchStr(p.ntceInsttNm)) return true;
      if (matchStr(p.bidNtceNo)) return true;
      if (matchStr(p.awardMethod)) return true;
      if (matchStr(p.cntrctCnclsMthdNm)) return true;
      if (p.succBidCorp) {
        const corp = p.succBidCorp.toLowerCase();
        if (corp.includes(q)) return true;
        if (cleanQ.length >= 2 && corp.replace(/주식회사|\(주\)|\s+/g, '').includes(cleanQ)) return true;
      }
      if (matchStr(p.bidStatusLabel)) return true;
      if (p.crossMatch) {
        if (matchStr(p.crossMatch.matchedCorp)) return true;
        if (Array.isArray(p.crossMatch.history) && p.crossMatch.history.some(h => matchStr(h.corp) || matchStr(h.text))) return true;
      }
      if (Array.isArray(p.keyThemes) && p.keyThemes.some(th => matchStr(th))) return true;
      if (Array.isArray(p.prtcptPsblRgns) && p.prtcptPsblRgns.some(r => matchStr(r))) return true;
      if (Array.isArray(p.licenseLimits) && p.licenseLimits.some(l => matchStr(l.rawName))) return true;
      if (Array.isArray(p.docDirectProducts) && p.docDirectProducts.some(d => matchStr(d.code) || matchStr(d.name))) return true;
      return false;
    });
  }

  if (currentFilters.category !== '전체') {
    list = list.filter(p => p.category === currentFilters.category);
  }

  if (currentFilters.year && currentFilters.year !== 'all' && currentFilters.year !== '전체') {
    const yr = Number(currentFilters.year);
    list = list.filter(p => p.isLiveNotice || p.year === yr);
  }


  if (currentFilters.stage && currentFilters.stage !== '전체') {
    list = list.filter(p => (p.stageType || '본공고') === currentFilters.stage);
  }

  if (currentFilters.contractMethod && currentFilters.contractMethod !== '전체') {
    list = list.filter(p => {
      const mthd = (p.cntrctCnclsMthdNm || p.noticeType || '').toLowerCase();
      if (currentFilters.contractMethod === '제한경쟁') return mthd.includes('제한');
      if (currentFilters.contractMethod === '수의계약') return mthd.includes('수의');
      if (currentFilters.contractMethod === '일반/협상') return mthd.includes('일반') || mthd.includes('협상');
      return true;
    });
  }

  if (currentFilters.bookmarkOnly) {
    list = list.filter(p => bookmarks.has(p.bidNtceNo));
  }

  const sort = currentFilters.sort;
  if (sort === 'budget_desc') list.sort((a, b) => (b.assignBdgtAmt || 0) - (a.assignBdgtAmt || 0));
  else if (sort === 'budget_asc') list.sort((a, b) => (a.assignBdgtAmt || 0) - (b.assignBdgtAmt || 0));
  else if (sort === 'date_asc') list.sort((a, b) => new Date(a.bidNtceDt) - new Date(b.bidNtceDt));
  else if (sort === 'dday_asc') {
    list.sort((a, b) => {
      const dayA = typeof a.dday === 'number' && a.dday >= 0 ? a.dday : (a.isLiveNotice ? 99 : 999);
      const dayB = typeof b.dday === 'number' && b.dday >= 0 ? b.dday : (b.isLiveNotice ? 99 : 999);
      return dayA - dayB;
    });
  } else {
    list.sort((a, b) => new Date(b.bidNtceDt) - new Date(a.bidNtceDt));
  }

  return list;
}

function renderProjectsList() {
  const filtered = getFilteredProjects();
  const totalFilteredCount = filtered.length;
  const totalFilteredBudget = filtered.reduce((acc, cur) => acc + (Number(cur.assignBdgtAmt) || 0), 0);

  document.getElementById('search-filtered-count').innerText = totalFilteredCount.toLocaleString();
  document.getElementById('search-filtered-budget').innerText = formatMoney(totalFilteredBudget);
  updateActiveFiltersSummary(totalFilteredCount);

  const emptyState = document.getElementById('empty-state');
  const tableContainer = document.getElementById('table-view-container');
  const cardContainer = document.getElementById('card-view-container');
  const paginationControls = document.getElementById('pagination-controls');

  if (totalFilteredCount === 0) {
    emptyState.classList.remove('hidden');
    tableContainer.classList.add('hidden');
    cardContainer.classList.add('hidden');
    paginationControls.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  if (viewMode === 'card') {
    tableContainer.classList.add('hidden');
    cardContainer.classList.remove('hidden');
  } else {
    cardContainer.classList.add('hidden');
    tableContainer.classList.remove('hidden');
  }
  paginationControls.classList.remove('hidden');

  const totalPages = Math.ceil(totalFilteredCount / pagination.limit) || 1;
  if (pagination.page > totalPages) pagination.page = totalPages;
  const startIdx = (pagination.page - 1) * pagination.limit;
  const pageItems = filtered.slice(startIdx, startIdx + pagination.limit);

  document.getElementById('page-indicator').innerText = `${pagination.page} / ${totalPages} 페이지 (총 ${totalFilteredCount}건)`;
  document.getElementById('btn-prev-page').disabled = pagination.page <= 1;
  document.getElementById('btn-next-page').disabled = pagination.page >= totalPages;

  const tbody = document.getElementById('projects-table-body');
  tbody.innerHTML = pageItems.map(p => {
    const isBookmarked = bookmarks.has(p.bidNtceNo);
    const tier = getBudgetTier(p.assignBdgtAmt);
    const color = CATEGORY_COLORS[p.category] || CATEGORY_COLORS['기타'];

    const closedFlag = p.isLiveNotice && isBidClosed(p);
    let statusBadge = '';
    if (p.isLiveNotice) {
      if (closedFlag) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-200 text-slate-700 border border-slate-300">${p.ddayText || (p.stageType === '사전규격' ? '의견마감' : '마감')}</span>`;
      } else if (typeof p.dday === 'number' && p.dday <= 1 && p.dday >= 0) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-800 border border-rose-300 animate-pulse">${p.ddayText}</span>`;
      } else if (typeof p.dday === 'number' && p.dday <= 3 && p.dday >= 0) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-50 text-rose-700 border border-rose-200">${p.ddayText}</span>`;
      } else {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-cyan-100 text-cyan-800 border border-cyan-300">${p.ddayText}</span>`;
      }
    } else {
      statusBadge = p.isSuccessBidded
        ? `<span class="px-2 py-0.5 text-[10px] font-medium bg-emerald-100 text-emerald-700 rounded-full">낙찰완료</span>`
        : `<span class="px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded-full">개찰완료</span>`;
    }

    // 공고 단계 배지 (본공고 vs 사전규격)
    const amendedBadge = (p.stageType !== '사전규격' && p.ntceKindNm && p.ntceKindNm.includes('변경'))
      ? `<span class="px-1 py-0.5 rounded font-bold text-[9px] bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap" title="${p.chgNtceRsn || '변경공고 (최신 차수)'}">변경</span>`
      : '';
    const stageBadge = (p.stageType === '사전규격')
      ? `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#fff4e6] text-[#d9480f] border border-[#ffd8a8] whitespace-nowrap">사전규격</span>`
      : (p.stageType === '재공고'
        ? `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#f3f0ff] text-[#6741d9] border border-[#d0bfff] whitespace-nowrap">재공고</span>${amendedBadge}`
        : `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap">본공고</span>${amendedBadge}`);

    const livePill = p.isLiveNotice
      ? ((p.isPreSpec || p.stageType === '사전규격')
        ? ''
        : (closedFlag
          ? `<span class="px-1.5 py-0.5 rounded bg-slate-500 text-white font-bold text-[9px] whitespace-nowrap">마감</span>`
          : `<span class="px-1.5 py-0.5 rounded bg-cyan-600 text-white font-bold text-[9px] whitespace-nowrap">접수중</span>`))
      : `<span class="px-1.5 py-0.5 rounded bg-slate-600 text-white font-bold text-[9px] whitespace-nowrap">${p.year ? p.year + '년' : '실적'}</span>`;

    const matchPill = p.crossMatch && p.crossMatch.matched
      ? `<span class="ml-1 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-bold text-[9px]" title="전년도 수주사: ${p.crossMatch.incumbentCompany}">전년: ${p.crossMatch.incumbentCompany ? p.crossMatch.incumbentCompany.slice(0, 6) : '전년매칭'}</span>`
      : '';
    const winnerBadge = p.succBidCorp
      ? `<span class="ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[#e6f6f1] text-[#00835f] border border-[#b2e7d7]">수주: ${p.succBidCorp}</span>`
      : '';

    // 입찰자격 요약 박스 (실시간: 조달청 공식 OpenAPI 원천 데이터 / 과거 실적: 공고서참조)
    const restrictedBox = renderLiveQualificationBox(p, false);

    return `
 <tr class="hover:bg-[#f4f8fe] transition-colors cursor-pointer" onclick="openDetailModalById('${p.bidNtceNo}')">
 <td class="py-3 px-4 text-center" onclick="event.stopPropagation()">
 <button onclick="toggleBookmark('${p.bidNtceNo}', event)" class="text-slate-300 hover:text-amber-500 transition-colors">
 <svg class="w-4 h-4 ${isBookmarked ? 'fill-amber-400 text-amber-400' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"/></svg>
 </button>
 </td>
 <td class="py-3 px-4 whitespace-nowrap">
 <div class="flex items-center space-x-1 mb-1">
 ${stageBadge}
 ${livePill}
 </div>
 <div class="font-mono text-xs text-slate-600 font-bold">${p.bidNtceNo}</div>
 <span class="text-[11px] text-slate-400">${p.bidNtceDt ? p.bidNtceDt.substring(0, 10) : ''}</span>
 </td>
 <td class="py-3 px-4">
 <div class="flex items-center space-x-1.5 mb-1 flex-wrap gap-y-1">
 <span class="px-1.5 py-0.2 text-[10px] font-bold rounded border ${tier.color}">${tier.label}</span>
 <span class="font-bold text-slate-800 hover:text-amber-600 transition-colors line-clamp-1">${p.bidNtceNm}</span>
 ${matchPill} ${winnerBadge}
 </div>
 ${restrictedBox}
 <div class="flex items-center space-x-1.5">
 ${(p.keyThemes || []).slice(0, 3).map(th => `<span class="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">${th}</span>`).join('')}
 ${p.bidClseDt ? `<span class="text-[10px] text-rose-500 font-medium">${p.stageType === '사전규격' ? '의견마감' : '마감'}: ${p.bidClseDt.substring(5, 16)}</span>` : ''}
 </div>
 </td>
 <td class="py-3 px-4 whitespace-nowrap">
 <span class="text-slate-800 font-bold block">${p.dminsttNm || p.ntceInsttNm}</span>
 <span class="text-[11px] text-slate-400">${p.orgType}</span>
 </td>
 <td class="py-3 px-4 whitespace-nowrap">
 <span class="text-xs text-slate-800 font-bold block">${p.cntrctCnclsMthdNm || p.noticeType}</span>
 <span class="text-[10px] text-[#1543a3] font-semibold block truncate max-w-[140px]" title="낙찰방법: ${p.awardMethod || '-'}">${formatAwardMethodShort(p.awardMethod, p.stageType === '사전규격')}</span>
 <span class="inline-block mt-0.5 px-1.5 py-0.2 text-[10px] font-semibold rounded ${color.bg} ${color.text}">${p.category}</span>
 </td>
 <td class="py-3 px-4 text-right whitespace-nowrap">
 <span class="font-bold text-[#1543a3] text-sm">${formatMoney(p.assignBdgtAmt)}</span>
 </td>
 <td class="py-3 px-4 text-center whitespace-nowrap">
 ${statusBadge}
 </td>
 </tr>
 `;
  }).join('');

  cardContainer.innerHTML = pageItems.map(p => {
    const isBookmarked = bookmarks.has(p.bidNtceNo);
    const tier = getBudgetTier(p.assignBdgtAmt);
    const color = CATEGORY_COLORS[p.category] || CATEGORY_COLORS['기타'];

    const closedFlag = p.isLiveNotice && isBidClosed(p);
    let statusBadge = '';
    if (p.isLiveNotice) {
      if (closedFlag) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-200 text-slate-700 border border-slate-300">${p.ddayText || (p.stageType === '사전규격' ? '의견마감' : '마감')}</span>`;
      } else if (typeof p.dday === 'number' && p.dday <= 1 && p.dday >= 0) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-800 border border-rose-300 animate-pulse">${p.ddayText}</span>`;
      } else if (typeof p.dday === 'number' && p.dday <= 3 && p.dday >= 0) {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-50 text-rose-700 border border-rose-200">${p.ddayText}</span>`;
      } else {
        statusBadge = `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-cyan-100 text-cyan-800 border border-cyan-300">${p.ddayText}</span>`;
      }
    } else {
      statusBadge = p.isSuccessBidded
        ? `<span class="px-2 py-0.5 text-xs font-semibold bg-emerald-100 text-emerald-700 rounded-full">낙찰완료</span>`
        : `<span class="px-2 py-0.5 text-xs font-semibold bg-slate-100 text-slate-600 rounded-full">개찰완료</span>`;
    }

    const amendedBadge = (p.stageType !== '사전규격' && p.ntceKindNm && p.ntceKindNm.includes('변경'))
      ? `<span class="px-1 py-0.5 rounded font-bold text-[9px] bg-[#fff9db] text-[#d97706] border border-[#ffe066] whitespace-nowrap" title="${p.chgNtceRsn || '변경공고 (최신 차수)'}">변경</span>`
      : '';
    const stageBadge = (p.stageType === '사전규격')
      ? `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#fff4e6] text-[#d9480f] border border-[#ffd8a8] whitespace-nowrap">사전규격</span>`
      : (p.stageType === '재공고'
        ? `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#f3f0ff] text-[#6741d9] border border-[#d0bfff] whitespace-nowrap">재공고</span>${amendedBadge}`
        : `<span class="px-1.5 py-0.5 rounded font-bold text-[9px] bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap">본공고</span>${amendedBadge}`);

    const livePill = p.isLiveNotice
      ? ((p.isPreSpec || p.stageType === '사전규격')
        ? ''
        : (closedFlag
          ? `<span class="px-1.5 py-0.5 rounded bg-slate-500 text-white font-bold text-[10px] whitespace-nowrap">마감</span>`
          : `<span class="px-1.5 py-0.5 rounded bg-cyan-600 text-white font-bold text-[10px] whitespace-nowrap">접수중</span>`))
      : `<span class="px-1.5 py-0.5 rounded bg-slate-600 text-white font-bold text-[10px] whitespace-nowrap">${p.year ? p.year + '년 실적' : '과거 실적'}</span>`;

    const matchBox = (p.isLiveNotice && p.crossMatch && p.crossMatch.matched)
      ? `<div class="mt-2 p-2 bg-indigo-50 border border-indigo-200/80 rounded-xl text-[11px] text-indigo-900 leading-snug">
        <span class="font-bold">전년도 수주:</span> ${p.crossMatch.incumbentCompany} 
        ${p.crossMatch.recommendedBid ? `<span class="text-emerald-700 font-bold ml-1">(실측 추천 ${formatMoney(p.crossMatch.recommendedBid)})</span>` : ''}
      </div>`
      : (p.isLiveNotice && p.crossMatch && !p.crossMatch.matched)
        ? `<div class="mt-2 p-2 bg-blue-50/70 border border-blue-200/60 rounded-xl text-[11px] text-blue-900 leading-snug">
        <span class="font-bold">신규 진입 기회:</span> 기존 고착 사업자 없음 (과거 이력 무)
      </div>`
        : '';

    // 모바일 입찰자격 요약 박스 (실시간: 조달청 공식 OpenAPI 원천 데이터 / 과거 실적: 공고서참조)
    const restrictedCardBox = renderLiveQualificationBox(p, true);

    return `
 <div onclick="openDetailModalById('${p.bidNtceNo}')" class="gov-card p-4 transition-all cursor-pointer flex flex-col justify-between ${p.isLiveNotice ? 'border-t-2 border-t-[#1543a3]' : ''}">
 <div>
 <div class="flex items-center justify-between mb-2">
 <div class="flex items-center space-x-1.5 flex-wrap gap-1">
 ${stageBadge}
 ${livePill}
 <span class="px-2 py-0.5 text-[10px] font-bold rounded-md border ${tier.color}">${tier.label}</span>
 <span class="px-1.5 py-0.5 text-[10px] font-semibold rounded ${color.bg} ${color.text}">${p.category}</span>
 </div>
 <button onclick="toggleBookmark('${p.bidNtceNo}', event)" class="p-1 text-slate-300 hover:text-amber-500">
 <svg class="w-5 h-5 ${isBookmarked ? 'fill-amber-400 text-amber-400' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"/></svg>
 </button>
 </div>

 <h4 class="font-bold text-slate-900 text-sm mb-1.5 leading-snug line-clamp-2 hover:text-amber-600 transition-colors">
 ${p.bidNtceNm}
 </h4>

 <div class="text-xs text-slate-500 mb-2 flex items-center space-x-1.5 flex-wrap">
 <span class="font-bold text-slate-700">${p.dminsttNm || p.ntceInsttNm}</span>
 <span class="text-slate-300">·</span>
 <span class="text-slate-600 font-semibold">${p.cntrctCnclsMthdNm || p.noticeType}</span>
 <span class="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff]" title="낙찰방법: ${p.awardMethod || '-'}">${formatAwardMethodShort(p.awardMethod, p.stageType === '사전규격')}</span>
 ${p.bidClseDt ? `<span class="text-rose-500 text-[11px] font-semibold">${p.stageType === '사전규격' ? '의견마감' : '마감'}: ${p.bidClseDt.substring(5, 16)}</span>` : ''}
 </div>

 ${restrictedCardBox}
 ${matchBox}
 </div>

 <div class="pt-2 border-t border-slate-100 flex items-center justify-between mt-2">
 <span class="text-xs text-slate-400">배정예산</span>
 <span class="text-sm font-bold text-[#1543a3]">${formatMoney(p.assignBdgtAmt)}</span>
 </div>
 </div>
 `;
  }).join('');
}

function filterProjectYear(year) {
  currentFilters.year = year;
  document.querySelectorAll('.filter-year-chip').forEach(btn => {
    const isTarget = btn.getAttribute('data-year') === year;
    btn.classList.toggle('active', isTarget);
    if (isTarget) {
      btn.classList.add('border-indigo-300', 'text-indigo-900', 'bg-indigo-100', 'font-bold');
      btn.classList.remove('border-slate-200', 'text-slate-700');
    } else {
      btn.classList.remove('border-indigo-300', 'text-indigo-900', 'bg-indigo-100', 'font-bold');
      btn.classList.add('border-slate-200', 'text-slate-700');
    }
  });
  pagination.page = 1;
  renderProjectsList();
}

function filterBudgetRange(bRange) {
  currentFilters.budgetRange = bRange;
  document.querySelectorAll('.filter-budget-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-budget') === bRange);
    if (btn.getAttribute('data-budget') === bRange) {
      btn.classList.add('bg-amber-200/80', 'text-amber-900', 'font-bold');
    } else {
      btn.classList.remove('bg-amber-200/80', 'text-amber-900', 'font-bold');
    }
  });
  pagination.page = 1;
  renderProjectsList();
}

function toggleUnder500MOnly() {
  const btn = document.getElementById('btn-toggle-under500-banner');
  const txtEl = document.getElementById('banner-toggle-text');
  if (currentFilters.budgetRange === '전체') {
    filterBudgetRange('10억 미만');
    if (txtEl) txtEl.innerText = '10억 미만 필터 적용 중 (해제)';
    if (btn) btn.className = 'px-3 py-1 bg-[#1543a3] hover:bg-[#0f3282] text-white font-semibold rounded text-xs transition-colors shrink-0 whitespace-nowrap';
    if (typeof setRecurringBudgetMode === 'function') setRecurringBudgetMode('under500');
  } else {
    filterBudgetRange('전체');
    if (txtEl) txtEl.innerText = '전체 예산 조회 중';
    if (btn) btn.className = 'px-3 py-1 bg-white hover:bg-[#eef4ff] text-[#1543a3] border border-[#1543a3] font-semibold rounded text-xs transition-colors shrink-0 whitespace-nowrap';
    if (typeof setRecurringBudgetMode === 'function') setRecurringBudgetMode('all');
  }
}


function filterStage(stage) {
  currentFilters.stage = stage;
  document.querySelectorAll('.filter-stage-chip').forEach(btn => {
    const isTarget = btn.getAttribute('data-stage') === stage;
    btn.classList.toggle('active', isTarget);
    btn.classList.toggle('font-semibold', isTarget);
  });
  pagination.page = 1;
  syncTopLiveToggleStyles();
  renderProjectsList();
}

function filterContractMethod(mthd) {
  currentFilters.contractMethod = mthd;
  document.querySelectorAll('.filter-contract-chip').forEach(btn => {
    const isTarget = btn.getAttribute('data-contract') === mthd;
    btn.classList.toggle('active', isTarget);
    btn.classList.toggle('font-semibold', isTarget);
  });
  pagination.page = 1;
  renderProjectsList();
}

function filterCategory(cat) {
  currentFilters.category = cat;
  document.querySelectorAll('.filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-cat') === cat);
  });
  pagination.page = 1;
  renderProjectsList();
}

function toggleBookmarkOnly() {
  currentFilters.bookmarkOnly = !currentFilters.bookmarkOnly;
  const btn = document.getElementById('btn-filter-bookmark');
  if (btn) {
    if (currentFilters.bookmarkOnly) {
      btn.classList.add('bg-amber-500', 'text-white', 'border-amber-500');
      btn.classList.remove('bg-amber-50', 'text-amber-700');
    } else {
      btn.classList.remove('bg-amber-500', 'text-white', 'border-amber-500');
      btn.classList.add('bg-amber-50', 'text-amber-700');
    }
  }
  pagination.page = 1;
  renderProjectsList();
}

function applyFilters() {
  currentFilters.sort = document.getElementById('select-sort')?.value || 'date_desc';
  pagination.page = 1;
  renderProjectsList();
}

function setViewMode(mode, rerender = true) {
  viewMode = mode;
  const tableContainer = document.getElementById('table-view-container');
  const cardContainer = document.getElementById('card-view-container');
  const btnTable = document.getElementById('btn-view-table');
  const btnCard = document.getElementById('btn-view-card');

  if (mode === 'card') {
    tableContainer.classList.add('hidden');
    cardContainer.classList.remove('hidden');
    btnCard?.classList.add('bg-white', 'shadow-sm', 'text-slate-800');
    btnTable?.classList.remove('bg-white', 'shadow-sm', 'text-slate-800');
  } else {
    cardContainer.classList.add('hidden');
    tableContainer.classList.remove('hidden');
    btnTable?.classList.add('bg-white', 'shadow-sm', 'text-slate-800');
    btnCard?.classList.remove('bg-white', 'shadow-sm', 'text-slate-800');
  }
}

// 검색어 Debounce
const searchInput = document.getElementById('input-search');
let searchTimeout = null;
if (searchInput) {
  const triggerSearch = (val, immediate = false) => {
    document.getElementById('btn-clear-search')?.classList.toggle('hidden', val.length === 0);
    clearTimeout(searchTimeout);
    if (immediate) {
      currentFilters.q = val;
      pagination.page = 1;
      renderProjectsList();
      return;
    }
    searchTimeout = setTimeout(() => {
      currentFilters.q = val;
      pagination.page = 1;
      renderProjectsList();
    }, 200);
  };
  searchInput.addEventListener('input', (e) => triggerSearch(e.target.value, false));
  searchInput.addEventListener('compositionend', (e) => triggerSearch(e.target.value, true));
}

function clearSearch() {
  if (searchInput) searchInput.value = '';
  document.getElementById('btn-clear-search')?.classList.add('hidden');
  currentFilters.q = '';
  pagination.page = 1;
  renderProjectsList();
}

function resetAllFilters() {
  if (document.getElementById('select-sort')) {
    document.getElementById('select-sort').value = 'date_desc';
    currentFilters.sort = 'date_desc';
  }
  if (typeof resetAllAdvancedFilters === 'function') {
    resetAllAdvancedFilters();
    return;
  }
  clearSearch();
  filterCategory('전체');
  filterBudgetRange('전체');
  if (currentFilters.bookmarkOnly) toggleBookmarkOnly();
  applyFilters();
}

function changePage(delta) {
  pagination.page += delta;
  renderProjectsList();
  document.getElementById('projects-container')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 북마크
function toggleBookmark(bidNtceNo, e) {
  if (e) e.stopPropagation();
  if (bookmarks.has(bidNtceNo)) bookmarks.delete(bidNtceNo);
  else bookmarks.add(bidNtceNo);

  localStorage.setItem('koneps_spatial_bookmarks', JSON.stringify(Array.from(bookmarks)));
  renderProjectsList();
  if (selectedProject && selectedProject.bidNtceNo === bidNtceNo) updateModalBookmarkBtn();
}

function toggleCurrentBookmark() {
  if (!selectedProject) return;
  toggleBookmark(selectedProject.bidNtceNo);
}

function updateModalBookmarkBtn() {
  if (!selectedProject) return;
  const isBookmarked = bookmarks.has(selectedProject.bidNtceNo);
  const textEl = document.getElementById('modal-bookmark-text');
  if (textEl) textEl.innerText = isBookmarked ? '관심 해제' : '관심 등록';
}

// 상세 모달
function openDetailModalById(bidNtceNo) {
  let p = liveBidsData.find(item => item.bidNtceNo === bidNtceNo);
  if (p) {
    openDetailModal({ ...p, isLiveNotice: true });
    return;
  }
  p = allProjects.find(item => item.bidNtceNo === bidNtceNo);
  if (p) openDetailModal({ ...p, isLiveNotice: false });
}

function openDetailModal(rawP) {
  const p = normalizeBid(rawP);
  selectedProject = p;
  const modal = document.getElementById('modal-project-detail');
  if (!modal) return;

  const tier = getBudgetTier(p.assignBdgtAmt);
  const color = CATEGORY_COLORS[p.category] || CATEGORY_COLORS['기타'];

  document.getElementById('modal-title').innerText = p.bidNtceNm;

  const stageEl = document.getElementById('modal-stage-badge');
  if (stageEl) {
    stageEl.innerText = p.stageType || '본공고';
    stageEl.className = (p.stageType === '사전규격')
      ? 'px-2 py-0.5 text-xs font-bold rounded bg-[#fff4e6] text-[#d9480f] border border-[#ffd8a8] whitespace-nowrap shrink-0'
      : (p.stageType === '재공고'
        ? 'px-2 py-0.5 text-xs font-bold rounded bg-[#f3f0ff] text-[#6741d9] border border-[#d0bfff] whitespace-nowrap shrink-0'
        : 'px-2 py-0.5 text-xs font-bold rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] whitespace-nowrap shrink-0');
  }

  document.getElementById('modal-tier-badge').innerText = tier.label;
  document.getElementById('modal-tier-badge').className = `px-2 py-0.5 text-xs font-bold rounded-full ${tier.color}`;
  document.getElementById('modal-category-badge').innerText = p.category;
  document.getElementById('modal-category-badge').className = `px-2 py-0.5 text-xs font-semibold rounded-full ${color.bg} ${color.text}`;
  document.getElementById('modal-contract-badge').innerText = p.cntrctCnclsMthdNm || '일반경쟁';

  document.getElementById('modal-budget').innerText = `${formatMoney(p.assignBdgtAmt)} (${formatRawWon(p.assignBdgtAmt)})`;
  document.getElementById('modal-presmpt').innerText = formatRawWon(p.presmptPrce);
  document.getElementById('modal-dminstt').innerText = p.dminsttNm || p.ntceInsttNm;
  document.getElementById('modal-ntceinstt').innerText = p.ntceInsttNm;
  document.getElementById('modal-bidno').innerText = `${p.bidNtceNo}-${p.bidNtceOrd}`;
  document.getElementById('modal-contract').innerText = p.cntrctCnclsMthdNm || p.noticeType || '-';
  const awardEl = document.getElementById('modal-award-method');
  if (awardEl) awardEl.innerText = p.awardMethod || (p.stageType === '사전규격' ? '본공고 시 확정' : '-');
  const noticeLbl = document.getElementById('modal-noticedt-label');
  const closeLbl = document.getElementById('modal-closedt-label');
  if (noticeLbl) noticeLbl.innerText = p.stageType === '사전규격' ? '사전규격 접수일시' : '입찰공고일시';
  if (closeLbl) closeLbl.innerText = p.stageType === '사전규격' ? '의견등록마감일시' : '입찰마감일시';
  document.getElementById('modal-noticedt').innerText = p.bidNtceDt || '-';
  document.getElementById('modal-closedt').innerText = p.bidClseDt || '-';
  document.getElementById('modal-summary').innerText = p.summary || '상세 과업 내용은 나라장터 공고문을 참조하십시오.';

  const winnerBox = document.getElementById('modal-winner-box');
  const crossBox = document.getElementById('modal-cross-analysis-box');

  if (p.isLiveNotice) {
    if (winnerBox) winnerBox.classList.add('hidden');
    if (crossBox) {
      crossBox.classList.remove('hidden');
      const cm = p.crossMatch || {};
      const recPriceEl = document.getElementById('modal-cross-recommended-price');
      const recRateEl = document.getElementById('modal-cross-avg-rate');

      const incumbentEl = document.getElementById('modal-cross-incumbent');
      if (cm.matched && cm.incumbentCompany && cm.incumbentCompany !== '기존 고착 사업자 없음 (신규 기회)') {
        incumbentEl.innerText = cm.incumbentCompany;
        incumbentEl.className = 'text-slate-900 font-extrabold text-xs sm:text-sm';
      } else {
        incumbentEl.innerText = '기존 고착 사업자 없음 (신규 기회)';
        incumbentEl.className = 'text-blue-700 font-bold text-xs sm:text-sm';
      }

      if (cm.matched && cm.recommendedBid && cm.avgBidRate) {
        recPriceEl.innerText = formatMoney(cm.recommendedBid);
        recPriceEl.className = 'text-emerald-700 font-bold text-xs sm:text-sm';
        recRateEl.innerText = `(실측 ${cm.rateType || '낙찰률'} ${cm.avgBidRate}%)`;
      } else if (cm.matched) {
        recPriceEl.innerText = '협상계약 (원가/과업 기준 산정)';
        recPriceEl.className = 'text-slate-600 font-semibold text-xs';
        recRateEl.innerText = '(과거 수주 이력 참조)';
      } else {
        // 기존 고착 사업자나 과거 실적이 없는 경우 가짜 데이터 완전 배제
        recPriceEl.innerText = '해당 없음 (신규 사업)';
        recPriceEl.className = 'text-slate-500 font-semibold text-xs';
        recRateEl.innerText = '(과거 투찰 데이터 없음)';
      }
      const histEl = document.getElementById('modal-cross-history');
      if (histEl) {
        histEl.innerHTML = (cm.pastWinners && cm.pastWinners.length > 0)
          ? cm.pastWinners.map(w => `<div class="flex items-center space-x-1.5"><span class="w-1.5 h-1.5 rounded-full bg-indigo-500"></span><span>${w}</span></div>`).join('')
          : '<span class="text-slate-400">직전 3개년 동일 명칭 수주 이력 없음 (신규 진입 최적)</span>';
      }
      document.getElementById('modal-cross-advice').innerText = cm.strategicAdvice || '기존 사업자 기득권이 없어 적극 응찰을 추천합니다.';
      const matchBadge = document.getElementById('modal-cross-match-badge');
      if (matchBadge) {
        matchBadge.className = cm.matched
          ? 'px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300'
          : 'px-2 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 text-blue-800 border border-blue-300';
        matchBadge.innerText = cm.matched ? '과거 실적 연계 완료' : '신규 기회 사업';
      }
    }
  } else {
    if (crossBox) crossBox.classList.add('hidden');
    if (p.isSuccessBidded && p.succBidCorp) {
      winnerBox.classList.remove('hidden');
      document.getElementById('modal-winner-corp').innerText = p.succBidCorp;
      document.getElementById('modal-winner-amt').innerText = formatMoney(p.succBidAmt);
    } else {
      winnerBox.classList.add('hidden');
    }
  }

  const licBox = document.getElementById('modal-licenses-box');
  const licContainer = document.getElementById('modal-licenses');
  if (licBox && licContainer) {
    if (p.isLiveNotice) {
      licBox.classList.remove('hidden');
      licContainer.innerHTML = renderDetailQualificationTable(p);
    } else if ((p.cntrctCnclsMthdNm && p.cntrctCnclsMthdNm.includes('제한')) || (p.noticeType && p.noticeType.includes('제한'))) {
      licBox.classList.remove('hidden');
      licContainer.innerHTML = `
        <div class="w-full p-3 bg-[#f8f9fa] border border-[#ced4da] rounded text-xs space-y-2">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 bg-white rounded border border-[#e5e8eb] text-xs">
            <div><span class="font-bold text-[#495057]">업종제한:</span> <span class="text-[#1543a3] font-bold">공고서참조</span></div>
            <div><span class="font-bold text-[#087f5b]">필요직생:</span> <span class="text-[#087f5b] font-bold">공고서참조</span></div>
          </div>
          <p class="text-[11px] text-[#6c757d]">※ 과거 계약완료 실적은 상단 첨부서류 또는 나라장터 공고문 원문에서 상세 참가자격을 확인하시기 바랍니다.</p>
        </div>
      `;
    } else {
      licBox.classList.add('hidden');
    }
  }

  const themesContainer = document.getElementById('modal-themes');
  if (themesContainer) {
    themesContainer.innerHTML = (p.keyThemes || []).map(th => `
 <span class="px-2 py-1 text-xs bg-slate-100 text-slate-700 rounded-md font-medium">#${th}</span>
 `).join('');
  }

  const linkEl = document.getElementById('modal-link-koneps');
  if (linkEl) {
    // 8081 포트 제거 및 차세대 나라장터 딥링크 적용
    let targetUrl = `https://www.g2b.go.kr#PNPE027_01?bidPbancNo=${p.bidNtceNo}&bidPbancOrd=${p.bidNtceOrd || '000'}`;
    if (p.bidNtceDtlUrl && !p.bidNtceDtlUrl.includes(':8081')) {
      targetUrl = p.bidNtceDtlUrl;
    }
    linkEl.href = targetUrl;
  }

  updateModalBookmarkBtn();
  loadModalAttachments(p.bidNtceNo, p.bidNtceOrd, p);
  modal.classList.remove('hidden');
  setTimeout(() => modal.classList.add('modal-open'), 10);
  document.body.style.overflow = 'hidden';
}

// 공고번호 원클릭 복사
function copyBidNo() {
  if (!selectedProject) return;
  const no = selectedProject.bidNtceNo;
  navigator.clipboard.writeText(no).then(() => {
    const textEl = document.getElementById('btn-copy-bidno-text');
    if (textEl) {
      textEl.innerText = '복사 완료!';
      setTimeout(() => { textEl.innerText = '복사'; }, 1500);
    }
    showToast(`공고번호 [${no}]가 클립보드에 복사되었습니다.`);
  }).catch(() => {
    prompt('공고번호를 복사하세요:', no);
  });
}

function closeDetailModal(e) {
  const modal = document.getElementById('modal-project-detail');
  if (!modal) return;
  modal.classList.remove('modal-open');
  setTimeout(() => {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
  }, 200);
}

// 6. 엑셀 내보내기
function exportToExcel() {
  const filtered = getFilteredProjects();
  if (filtered.length === 0) {
    alert('내보낼 데이터가 없습니다.');
    return;
  }

  const exportData = filtered.map(p => ({
    '공고번호': `${p.bidNtceNo}-${p.bidNtceOrd}`,
    '공고명': p.bidNtceNm,
    '예산구간': getBudgetTier(p.assignBdgtAmt).label,
    '수요기관': p.dminsttNm || p.ntceInsttNm,
    '공고기관': p.ntceInsttNm,
    '사업분류': p.category,
    '배정예산(원)': p.assignBdgtAmt,
    '계약체결방법': p.cntrctCnclsMthdNm,
    '공고일시': p.bidNtceDt,
    '마감일시': p.bidClseDt,
    '낙찰여부': p.isSuccessBidded ? '낙찰완료' : '진행중',
    '수주업체': p.succBidCorp || '',
    '나라장터URL': p.bidNtceDtlUrl
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, '공간정보사업_전체_2026');

  const filename = `나라장터_공간정보사업_전체_${new Date().toISOString().substring(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, filename);
}

// 7. 엑셀 파일 업로드
function handleDragOver(e) { e.preventDefault(); e.stopPropagation(); }
function handleFileDrop(e) {
  e.preventDefault(); e.stopPropagation();
  const files = e.dataTransfer?.files;
  if (files && files.length > 0) processUploadedFile(files[0]);
}
function handleFileSelect(e) {
  const files = e.target.files;
  if (files && files.length > 0) processUploadedFile(files[0]);
}

function processUploadedFile(file) {
  const statusEl = document.getElementById('file-upload-status');
  if (statusEl) statusEl.innerText = `파일 처리 중: ${file.name}...`;

  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json(firstSheet);

      const parsedProjects = rawJson.map((row, idx) => {
        const title = row['공고명'] || row['입찰공고명'] || `공간정보 사업 ${idx + 1}`;
        const budget = Number(row['배정예산'] || row['배정예산(원)'] || row['추정금액'] || 0);
        return {
          bidNtceNo: String(row['공고번호'] || Date.now() + idx),
          bidNtceOrd: "00",
          bidNtceNm: title,
          ntceInsttNm: row['공고기관'] || '지자체',
          dminsttNm: row['수요기관'] || '지자체',
          orgType: '지자체',
          category: '시스템/SW구축',
          assignBdgtAmt: budget,
          presmptPrce: Math.round(budget / 1.1),
          cntrctCnclsMthdNm: row['계약방법'] || '협상에 의한 계약',
          bidNtceDt: '2026-01-01 10:00:00',
          bidClseDt: '2026-01-31 17:00:00',
          bidNtceDtlUrl: 'https://www.g2b.go.kr',
          isSuccessBidded: false,
          succBidAmt: null,
          succBidCorp: null,
          keyThemes: ['공간정보'],
          summary: `${title} 엑셀 수기 업로드`
        };
      });

      const uploadRes = await fetch('/api/projects/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedProjects)
      });
      const resData = await uploadRes.json();
      if (resData.success) {
        if (statusEl) statusEl.innerText = `성공! ${parsedProjects.length}건이 등록되었습니다.`;
        setTimeout(() => location.reload(), 1000);
      }
    } catch (err) {
      if (statusEl) statusEl.innerText = `오류: ${err.message}`;
    }
  };
  reader.readAsArrayBuffer(file);
}

async function resetDefaultDataset() {
  if (!confirm('조달청 나라장터 공식 3개년(2024~2026년) 실측 투찰·계약 데이터셋(총 419건, 전 구간)으로 복원하시겠습니까?')) return;
  try {
    const res = await fetch('/api/projects/reset', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      alert(data.message);
      location.reload();
    }
  } catch (err) {
    alert('리셋 실패: ' + err.message);
  }
}

// 모바일 QR 모달 (배포 주소 https://yesltdev.onrender.com/ 우선 반영)
function openQrModal() {
  const modal = document.getElementById('modal-qr');
  if (!modal) return;
  const mobileUrl = 'https://yesltdev.onrender.com/';

  document.getElementById('qr-url-text').innerText = mobileUrl;
  const qrImg = document.getElementById('qr-code-img');
  if (qrImg) qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(mobileUrl)}`;

  modal.classList.remove('hidden');
  setTimeout(() => modal.classList.add('modal-open'), 10);
  document.body.style.overflow = 'hidden';
}

function closeQrModal() {
  const modal = document.getElementById('modal-qr');
  if (!modal) return;
  modal.classList.remove('modal-open');
  setTimeout(() => {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
  }, 200);
}

// 플로팅 토스트 알림창
function showToast(msg) {
  let toast = document.getElementById('app-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'app-toast';
    toast.className = 'fixed top-20 left-1/2 transform -translate-x-1/2 z-50 bg-slate-900/95 text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 pointer-events-none transition-all duration-300 opacity-0 whitespace-pre-line text-center';
    document.body.appendChild(toast);
  }
  toast.innerText = msg;
  toast.classList.remove('opacity-0');
  toast.classList.add('opacity-100');

  setTimeout(() => {
    toast.classList.remove('opacity-100');
    toast.classList.add('opacity-0');
  }, 3500);
}

// 나라장터 바로가기 (공고명 자동 복사 후 나라장터 새창 열기)
function openKonepsWithClipboard() {
  if (!selectedProject) return;
  const title = selectedProject.bidNtceNm;

  navigator.clipboard.writeText(title).then(() => {
    showToast(`공고명이 클립보드에 복사되었습니다.\n"${title}"\n나라장터 검색창에 붙여넣기(Ctrl+V)하세요.`);
  }).catch(() => {
    showToast(`나라장터로 이동합니다. 검색어: "${title}"`);
  });

  setTimeout(() => {
    window.open('https://www.g2b.go.kr', '_blank');
  }, 400);
}

// 구글/포털에서 공고문 원문 검색
function openPortalSearch() {
  if (!selectedProject) return;
  const q = encodeURIComponent(`site:g2b.go.kr "${selectedProject.bidNtceNm}"`);
  window.open(`https://www.google.com/search?q=${q}`, '_blank');
}

window.addEventListener('resize', () => {
  if (window.innerWidth < 768 && viewMode !== 'card') {
    setViewMode('card', false);
  }
});

document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

// ============================================================================
// 과거 3개년(2024~2026) 계속사업 심층분석 & 2027 수주 공략 기능 모듈
// ============================================================================

let currentRecurringBudgetMode = 'all'; // 'all' (전체 48건) or 'under500' (10억 미만 41건)

async function fetchRecurringDataIfNeeded() {
  if (!recurringData) {
    try {
      const res = await fetch('/api/recurring');
      if (res.ok) {
        recurringData = await res.json();
        recurringFilteredFamilies = recurringData.data || [];
      }
    } catch (err) {
      console.error('계속사업 데이터 로드 실패:', err);
    }
  }
}

async function renderRecurringPage() {
  await fetchRecurringDataIfNeeded();
  if (!recurringData) return;

  const summary = recurringData.summary || {};

  // KPI 요소 업데이트
  updateRecurringKpis();

  // 차트 렌더링
  renderRecurringTrendChart(summary.yearlyTrend);
  renderRecurringMarketChart(summary.topWinners);

  // 리스트 렌더링
  applyRecurringFilters();
}

function setRecurringBudgetMode(mode) {
  currentRecurringBudgetMode = mode;

  const btnUnder500 = document.getElementById('btn-rec-mode-under500');
  const btnAll = document.getElementById('btn-rec-mode-all');
  const tierEl = document.getElementById('rec-select-tier');
  const badgeEl = document.getElementById('rec-current-mode-badge');

  const activeClass = 'py-2 px-2.5 rounded text-[11px] sm:text-xs font-bold transition-all shadow-xs bg-[#1543a3] text-white whitespace-nowrap text-center';
  const inactiveClass = 'py-2 px-2.5 rounded text-[11px] sm:text-xs font-medium text-[#495057] hover:text-[#212529] transition-all whitespace-nowrap text-center';

  const allFam = recurringData?.data || [];
  const u10Cnt = allFam.length > 0 ? allFam.filter(f => f.isUnder1000M ?? f.isUnder500M).length : 41;
  const allCnt = allFam.length > 0 ? allFam.length : 48;

  if (mode === 'under500') {
    if (btnUnder500) btnUnder500.className = activeClass;
    if (btnAll) btnAll.className = inactiveClass;
    if (tierEl && (tierEl.value === '전체' || tierEl.value === '10억 이상')) {
      tierEl.value = '10억 미만';
    }
    if (badgeEl) {
      badgeEl.className = 'text-xs px-2.5 py-1 rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto';
      badgeEl.innerHTML = `현재: <strong>10억 미만 계속사업 (${u10Cnt}건)</strong> 표시 중`;
    }
  } else {
    if (btnUnder500) btnUnder500.className = inactiveClass;
    if (btnAll) btnAll.className = activeClass;
    if (tierEl && tierEl.value === '10억 미만') {
      tierEl.value = '전체';
    }
    if (badgeEl) {
      badgeEl.className = 'text-xs px-2.5 py-1 rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto';
      badgeEl.innerHTML = `현재: <strong>전체 계속사업 (${allCnt}건)</strong> 표시 중`;
    }
  }

  updateRecurringKpis();
  applyRecurringFilters();
}

function onRecurringTierChange() {
  const tierEl = document.getElementById('rec-select-tier');
  if (!tierEl) return;
  const val = tierEl.value;

  if (val === '10억 미만') {
    currentRecurringBudgetMode = 'under500';
  } else if (val === '전체' || val === '10억 이상') {
    currentRecurringBudgetMode = 'all';
  }

  const btnUnder500 = document.getElementById('btn-rec-mode-under500');
  const btnAll = document.getElementById('btn-rec-mode-all');
  const badgeEl = document.getElementById('rec-current-mode-badge');
  const allFam = recurringData?.data || [];
  const u10Cnt = allFam.length > 0 ? allFam.filter(f => f.isUnder1000M ?? f.isUnder500M).length : 41;
  const allCnt = allFam.length > 0 ? allFam.length : 48;

  const activeClass = 'py-2 px-2.5 rounded text-[11px] sm:text-xs font-bold transition-all shadow-xs bg-[#1543a3] text-white whitespace-nowrap text-center';
  const inactiveClass = 'py-2 px-2.5 rounded text-[11px] sm:text-xs font-medium text-[#495057] hover:text-[#212529] transition-all whitespace-nowrap text-center';

  if (currentRecurringBudgetMode === 'under500') {
    if (btnUnder500) btnUnder500.className = activeClass;
    if (btnAll) btnAll.className = inactiveClass;
    if (badgeEl) {
      badgeEl.className = 'text-xs px-2.5 py-1 rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto';
      badgeEl.innerHTML = `현재: <strong>10억 미만 계속사업 (${u10Cnt}건)</strong> 표시 중`;
    }
  } else {
    if (btnUnder500) btnUnder500.className = inactiveClass;
    if (btnAll) btnAll.className = activeClass;
    if (badgeEl) {
      badgeEl.className = 'text-xs px-2.5 py-1 rounded bg-[#eef4ff] text-[#1543a3] border border-[#cfdfff] font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto';
      badgeEl.innerHTML = `현재: <strong>전체 계속사업 (${allCnt}건)</strong> 표시 중`;
    }
  }

  updateRecurringKpis();
  applyRecurringFilters();
}

function updateRecurringKpis() {
  if (!recurringData || !recurringData.data) return;
  const allFamilies = recurringData.data;
  const under10Families = allFamilies.filter(f => f.isUnder1000M ?? f.isUnder500M);
  const over10Count = allFamilies.length - under10Families.length;
  const btnU10Span = document.getElementById('rec-btn-under500-count');
  if (btnU10Span) btnU10Span.innerText = under10Families.length;
  const btnAllSpan = document.getElementById('rec-btn-all-count');
  if (btnAllSpan) btnAllSpan.innerText = allFamilies.length;
  const targetFamilies = (currentRecurringBudgetMode === 'under500')
    ? under10Families
    : allFamilies;

  const totalCount = targetFamilies.length;
  const total3YrSum = targetFamilies.reduce((s, f) => s + (f.total3YrBudget || 0), 0);
  const total2026Sum = targetFamilies.reduce((s, f) => {
    const y26 = f.history && f.history[2] ? f.history[2].budget : 0;
    return s + (y26 || 0);
  }, 0);
  const churnCount = targetFamilies.filter(f => f.winnerChangeCount > 0).length;
  const churnRatio = totalCount > 0 ? ((churnCount / totalCount) * 100).toFixed(1) : 0;
  const earlyCount = targetFamilies.filter(f =>
    f.expectedNextNoticeDate.startsWith('2027.01') ||
    f.expectedNextNoticeDate.startsWith('2027.02') ||
    f.expectedNextNoticeDate.startsWith('2027.03')
  ).length;

  const countEl = document.getElementById('kpi-rec-total-count');
  if (countEl) countEl.innerText = totalCount;

  const scopeDescEl = document.getElementById('kpi-rec-scope-desc');
  if (scopeDescEl) {
    scopeDescEl.innerText = (currentRecurringBudgetMode === 'under500')
      ? `10억 미만 ${under10Families.length}건 (중소·중대형 타깃)`
      : `전체 ${allFamilies.length}건 (10억미만 ${under10Families.length}건 + 10억이상 ${over10Count}건)`;
  }

  const budgetEl = document.getElementById('kpi-rec-total-budget');
  if (budgetEl) budgetEl.innerText = (total3YrSum / 100000000).toFixed(1);

  const budget2026El = document.getElementById('kpi-rec-2026-budget');
  if (budget2026El) budget2026El.innerText = `2026년 당해 ${(total2026Sum / 100000000).toFixed(1)}억 원`;

  const churnCountEl = document.getElementById('kpi-rec-churn-count');
  if (churnCountEl) churnCountEl.innerText = churnCount;

  const churnRatioEl = document.getElementById('kpi-rec-churn-ratio');
  if (churnRatioEl) churnRatioEl.innerText = `전체의 ${churnRatio}% (수주 진입 유망)`;

  const earlyEl = document.getElementById('kpi-rec-early2027-count');
  if (earlyEl) earlyEl.innerText = earlyCount;

  // 퀵 필터 칩 뱃지 카운트 업데이트
  const bAll = document.getElementById('badge-rec-all-count');
  if (bAll) bAll.innerText = totalCount;
  const bChurn = document.getElementById('badge-rec-churn-count');
  if (bChurn) bChurn.innerText = churnCount;
  const bLocked = document.getElementById('badge-rec-locked-count');
  if (bLocked) bLocked.innerText = targetFamilies.filter(f => f.isIncumbentLocked).length;
  const bGrowth = document.getElementById('badge-rec-growth-count');
  if (bGrowth) bGrowth.innerText = targetFamilies.filter(f => f.budgetGrowthRate >= 10.0).length;
  const bEarly = document.getElementById('badge-rec-early-count');
  if (bEarly) bEarly.innerText = earlyCount;
}

function renderRecurringTrendChart(yearlyTrend) {
  const ctx = document.getElementById('chart-recurring-trend')?.getContext('2d');
  if (!ctx || !yearlyTrend) return;

  if (chartInstances['recTrend']) chartInstances['recTrend'].destroy();

  const labels = yearlyTrend.map(y => `${y.year}년`);
  const budgets = yearlyTrend.map(y => Number((y.totalBudget / 100000000).toFixed(1)));

  chartInstances['recTrend'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'line',
          label: '예산 성장선 (억원)',
          data: budgets,
          borderColor: '#10b981',
          borderWidth: 3,
          pointBackgroundColor: '#059669',
          pointRadius: 6,
          pointHoverRadius: 8,
          tension: 0.3,
          yAxisID: 'y'
        },
        {
          type: 'bar',
          label: '3개년 계속사업 총 예산 (억원)',
          data: budgets,
          backgroundColor: ['#cbd5e1', '#94a3b8', '#059669'],
          borderRadius: 8,
          maxBarThickness: 45,
          yAxisID: 'y'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { font: { size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y} 억 원`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          position: 'left',
          title: { display: true, text: '총 예산(억원)', font: { size: 10 } },
          grid: { color: '#f1f5f9' },
          beginAtZero: true,
          suggestedMax: 100
        }
      }
    }
  });
}

function renderRecurringMarketChart(topWinners) {
  const ctx = document.getElementById('chart-recurring-market')?.getContext('2d');
  if (!ctx || !topWinners) return;

  if (chartInstances['recMarket']) chartInstances['recMarket'].destroy();

  const sliced = topWinners.slice(0, 6);
  const labels = sliced.map(w => w.name.replace('(주)', '').replace('주식회사', ''));
  const budgets = sliced.map(w => Number((w.total2026Budget / 100000000).toFixed(1)));
  const counts = sliced.map(w => w.projectCount);

  chartInstances['recMarket'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: '2026 수주규모 (억원)',
        data: budgets,
        backgroundColor: [
          '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#10b981', '#f59e0b'
        ],
        borderRadius: 6,
        maxBarThickness: 28
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => ` 2026 수주액: ${ctx.parsed.x} 억원 (${counts[ctx.dataIndex]}건)`
          }
        }
      },
      scales: {
        x: {
          grid: { color: '#f1f5f9' },
          title: { display: true, text: '수주금액 (억원)', font: { size: 10 } },
          beginAtZero: true
        },
        y: {
          grid: { display: false },
          ticks: { font: { size: 11, weight: 'bold' } }
        }
      }
    }
  });
}

function setRecurringQuickFilter(type) {
  currentRecurringQuickFilter = type;

  // 칩 버튼 스타일 업데이트
  document.querySelectorAll('.rec-filter-btn').forEach(btn => {
    btn.classList.remove('bg-slate-900', 'text-white');
    btn.classList.add('bg-slate-100', 'text-slate-700');
  });

  const activeBtn = document.getElementById(`rec-filter-${type}`);
  if (activeBtn) {
    activeBtn.classList.add('bg-slate-900', 'text-white');
    activeBtn.classList.remove('bg-slate-100', 'text-slate-700');
  }

  applyRecurringFilters();
}

function applyRecurringFilters() {
  if (!recurringData || !recurringData.data) return;

  let families = [...recurringData.data];

  // 0. 예산 구간 필터 (기본: 전체)
  const tierEl = document.getElementById('rec-select-tier');
  const tierVal = tierEl ? tierEl.value : '전체';

  if (tierVal === '10억 미만' || tierVal === '5억 미만') {
    families = families.filter(f => f.isUnder1000M ?? f.isUnder500M);
  } else if (tierVal === '10억 이상') {
    families = families.filter(f => !(f.isUnder1000M ?? f.isUnder500M));
  } else if (tierVal !== '전체') {
    families = families.filter(f => f.budgetTier === tierVal);
  } else {
    if (currentRecurringBudgetMode === 'under500') {
      families = families.filter(f => f.isUnder1000M ?? f.isUnder500M);
    }
  }

  // 1. 빠른 필터
  if (currentRecurringQuickFilter === 'churn') {
    families = families.filter(f => f.winnerChangeCount > 0);
  } else if (currentRecurringQuickFilter === 'locked') {
    families = families.filter(f => f.isIncumbentLocked);
  } else if (currentRecurringQuickFilter === 'high_growth') {
    families = families.filter(f => f.budgetGrowthRate >= 10.0);
  } else if (currentRecurringQuickFilter === 'early_2027') {
    families = families.filter(f =>
      f.expectedNextNoticeDate.startsWith('2027.01') ||
      f.expectedNextNoticeDate.startsWith('2027.02') ||
      f.expectedNextNoticeDate.startsWith('2027.03')
    );
  }

  // 2. 카테고리 필터
  const catEl = document.getElementById('rec-select-category');
  if (catEl && catEl.value !== '전체') {
    families = families.filter(f => f.category === catEl.value);
  }

  // 3. 검색어 필터
  const searchEl = document.getElementById('rec-search-input');
  if (searchEl && searchEl.value.trim()) {
    const q = searchEl.value.toLowerCase().trim();
    families = families.filter(f =>
      (f.familyName && f.familyName.toLowerCase().includes(q)) ||
      (f.agency && f.agency.toLowerCase().includes(q)) ||
      (f.incumbentCompany && f.incumbentCompany.toLowerCase().includes(q)) ||
      (f.strategicAction && f.strategicAction.toLowerCase().includes(q))
    );
  }

  // 4. 정렬
  const sortEl = document.getElementById('rec-select-sort');
  const sortVal = sortEl ? sortEl.value : 'growth_desc';
  if (sortVal === 'budget_desc') {
    families.sort((a, b) => b.total3YrBudget - a.total3YrBudget);
  } else if (sortVal === 'budget_asc') {
    families.sort((a, b) => a.total3YrBudget - b.total3YrBudget);
  } else if (sortVal === 'next_date') {
    families.sort((a, b) => a.expectedNextNoticeDate.localeCompare(b.expectedNextNoticeDate));
  } else {
    families.sort((a, b) => b.budgetGrowthRate - a.budgetGrowthRate);
  }

  recurringFilteredFamilies = families;

  const countEl = document.getElementById('rec-filtered-count');
  if (countEl) countEl.innerText = families.length;

  renderRecurringFamiliesList(families);
}

function renderRecurringFamiliesList(families) {
  const container = document.getElementById('recurring-families-container');
  if (!container) return;

  if (families.length === 0) {
    container.innerHTML = `
 <div class="bg-white rounded-2xl p-12 text-center border border-slate-100 shadow-sm">
 <div class="w-12 h-12 mx-auto mb-3 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400">
 <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
 </div>
 <p class="text-sm font-bold text-slate-700">조건에 일치하는 계속사업이 없습니다.</p>
 <p class="text-xs text-slate-400 mt-1">검색어나 필터 조건을 재설정해 보세요.</p>
 </div>
 `;
    return;
  }

  container.innerHTML = families.map(f => {
    // 뱃지 상태 판단
    let statusBadgeHtml = '';
    if (f.riskOpportunityLevel === '실제 낙찰 확인 사업') {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 flex items-center space-x-1 shadow-2xs">
 <svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
 <span>실제 개찰 낙찰 (${f.incumbentCompany})</span>
 </span>
 `;
    } else if (f.riskOpportunityLevel === '입찰 진행 중 사업') {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-50 text-blue-800 border border-blue-200 flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-blue-600 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
 <span>2027년도 조기발주 접수중</span>
 </span>
 `;
    } else if (f.winnerChangeCount > 0) {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
 <span>사업자 교체 (${f.winnerChangeCount}회) · 수주기회 유망</span>
 </span>
 `;
    } else if (f.budgetGrowthRate >= 12.0) {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"/></svg>
 <span>전년대비 증액 (+${f.budgetGrowthRate}%)</span>
 </span>
 `;
    } else if (f.budgetGrowthRate <= -12.0) {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-bold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-rose-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"/></svg>
 <span>전년대비 감액 (${f.budgetGrowthRate}%)</span>
 </span>
 `;
    } else {
      statusBadgeHtml = `
 <span class="px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-100 text-slate-600 border border-slate-200 flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
 <span>연례 계속사업</span>
 </span>
 `;
    }

    const catBadge = CATEGORY_COLORS[f.category] || { bg: 'bg-slate-100', text: 'text-slate-700' };

    const y24 = f.history[0];
    const y25 = f.history[1];
    const y26 = f.history[2];

    const isWinnerChanged25 = (y25.winnerCorp !== y24.winnerCorp);
    const isWinnerChanged26 = (y26.winnerCorp !== y25.winnerCorp);

    return `
 <div class="gov-card p-4 sm:p-5 space-y-4">
 <!-- 상단 헤더: 기관명, 카테고리, 상태 뱃지, 타이틀 -->
 <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
 <div class="space-y-1.5">
 <div class="flex flex-wrap items-center gap-1.5">
 <span class="px-2 py-0.5 text-[11px] font-bold rounded bg-slate-800 text-white font-mono">${f.familyId}</span>
 <span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center space-x-1">
 <svg class="w-3 h-3 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
 <span>조달청 3개년 실측 투찰·계약</span>
 </span>
 <span class="px-2.5 py-0.5 text-xs font-bold rounded-lg bg-slate-100 text-slate-800">${f.agency}</span>
 <span class="px-2.5 py-0.5 text-xs font-semibold rounded-lg ${catBadge.bg} ${catBadge.text}">${f.category}</span>
 ${(f.isUnder1000M ?? f.isUnder500M) ? '<span class="px-2 py-0.5 text-xs font-bold rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">10억 미만</span>' : '<span class="px-2 py-0.5 text-xs font-medium rounded-lg bg-slate-100 text-slate-700">10억 이상</span>'}
 ${statusBadgeHtml}
 </div>
 <h3 class="text-base sm:text-lg font-bold text-slate-900 leading-snug break-keep">${f.familyName}</h3>
 </div>

 <!-- 2027년 재발주 일정 뱃지 -->
 <div class="shrink-0 flex sm:flex-col items-center sm:items-end justify-between bg-purple-50 sm:bg-transparent p-2.5 sm:p-0 rounded-xl border border-purple-100 sm:border-0">
 <div class="text-[11px] text-purple-700 font-semibold flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
 <span>차기 재발주 예상</span>
 </div>
 <div class="text-sm font-extrabold text-purple-900 mt-0.5">
 ${f.expectedNextNoticeDate}
 <span class="text-xs text-purple-600 font-medium">(${formatMoney(f.expected2027Budget)} 추정)</span>
 </div>
 </div>
 </div>

 <!-- 3개년 수주 이력 타임라인 (2024 ~ 2026) -->
 <div class="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50/70 p-3.5 rounded-2xl border border-slate-100">
 <!-- 2024년 -->
 <div class="bg-white p-3 rounded border border-[#ced4da] space-y-2">
 <div class="flex items-center justify-between text-xs font-bold text-slate-500 pb-1.5 border-b border-slate-100">
 <div class="flex items-center space-x-1">
 ${y24.isRealSource
        ? '<span class="px-2 py-0.5 bg-slate-700 text-white font-bold rounded text-[10px]">2024년 실측</span>'
        : '<span class="px-2 py-0.5 bg-slate-100 text-slate-500 font-medium rounded text-[10px]">2024년 (선행없음)</span>'}
 </div>
 <span class="text-[11px] text-slate-400 font-mono">${y24.noticeDate}</span>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">배정예산</span>
 <span class="text-sm font-bold ${y24.budget ? 'text-slate-900' : 'text-slate-400'}">${y24.budget ? formatMoney(y24.budget) : '-'}</span>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">수주기업</span>
 <span class="text-xs font-bold ${y24.isRealSource ? 'text-slate-800' : 'text-slate-400'}">${y24.winnerCorp}</span>
 </div>
 <div class="flex justify-between items-center text-[10px] text-slate-400 pt-1">
 <span>투찰률: <strong class="text-slate-700 font-semibold">${y24.bidRate ? y24.bidRate + '%' : '-'}</strong></span>
 <span class="font-mono text-slate-400 text-[10px]">${y24.noticeNo}</span>
 </div>
 </div>

 <!-- 2025년 -->
 <div class="bg-white p-3 rounded border ${isWinnerChanged25 ? 'border-[#00835f]' : 'border-[#ced4da]'} space-y-2">
 <div class="flex items-center justify-between text-xs font-bold text-slate-500 pb-1.5 border-b border-slate-100">
 <div class="flex items-center space-x-1">
 ${y25.isRealSource
        ? '<span class="px-2 py-0.5 bg-slate-700 text-white font-bold rounded text-[10px]">2025년 실측</span>'
        : '<span class="px-2 py-0.5 bg-slate-100 text-slate-500 font-medium rounded text-[10px]">2025년 (선행없음)</span>'}
 </div>
 <span class="text-[11px] text-slate-400 font-mono">${y25.noticeDate}</span>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">배정예산</span>
 <span class="text-sm font-bold ${y25.budget ? 'text-slate-900' : 'text-slate-400'}">${y25.budget ? formatMoney(y25.budget) : '-'}</span>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">수주기업</span>
 <div class="flex items-center space-x-1">
 ${isWinnerChanged25 && y25.isRealSource ? '<span class="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1 py-0.2 rounded">교체</span>' : ''}
 <span class="text-xs font-bold ${isWinnerChanged25 && y25.isRealSource ? 'text-emerald-700 font-extrabold' : (y25.isRealSource ? 'text-slate-800' : 'text-slate-400')}">${y25.winnerCorp}</span>
 </div>
 </div>
 <div class="flex justify-between items-center text-[10px] text-slate-400 pt-1">
 <span>투찰률: <strong class="text-slate-700 font-semibold">${y25.bidRate ? y25.bidRate + '%' : '-'}</strong></span>
 <span class="font-mono text-slate-400 text-[10px]">${y25.noticeNo}</span>
 </div>
 </div>

 <!-- 2026년 -->
 <div class="bg-white p-3 rounded border border-[#1543a3] space-y-2">
 <div class="flex items-center justify-between text-xs font-bold text-slate-500 pb-1.5 border-b border-slate-100">
 <div class="flex items-center space-x-1">
 <span class="px-2 py-0.5 bg-emerald-600 text-white font-bold rounded text-[10px]">2026년 실측</span>
 </div>
 <span class="text-[11px] text-slate-500 font-mono font-medium">${y26.noticeDate}</span>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">배정예산</span>
 <div class="flex items-baseline space-x-1">
 <span class="text-sm font-extrabold text-amber-700">${formatMoney(y26.budget)}</span>
 ${f.budgetGrowthRate > 0
        ? `<span class="text-[10px] font-bold text-emerald-600">(▲+${f.budgetGrowthRate}%)</span>`
        : f.budgetGrowthRate < 0
          ? `<span class="text-[10px] font-bold text-rose-600">(▼${Math.abs(f.budgetGrowthRate)}%)</span>`
          : `<span class="text-[10px] font-medium text-slate-400">(-)</span>`
      }
 </div>
 </div>
 <div class="flex justify-between items-baseline">
 <span class="text-[11px] text-slate-400">수주기업</span>
 <div class="flex items-center space-x-1">
 ${isWinnerChanged26 ? '<span class="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1 py-0.2 rounded">교체</span>' : ''}
 <span class="text-xs font-extrabold ${isWinnerChanged26 ? 'text-emerald-700' : 'text-slate-900'}">${y26.winnerCorp}</span>
 </div>
 </div>
 <div class="flex justify-between items-center text-[10px] text-slate-400 pt-1">
 <span>투찰률: <strong class="text-slate-800 font-bold">${y26.bidRate ? y26.bidRate + '%' : '-'}</strong></span>
 <span class="font-mono text-emerald-700 font-bold bg-emerald-50 px-1 rounded">${y26.noticeNo}</span>
 </div>
 </div>
 </div>

 <!-- 하단: 수주 공략 가이드 & 빠른 액션 버튼 -->
 <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
 <div class="flex items-start space-x-2 text-xs text-slate-700 bg-amber-50/60 p-3 rounded-xl border border-amber-200/60 flex-1">
 
 <div class="leading-relaxed break-keep">
 <strong class="font-bold text-amber-900">수주 공략 제언:</strong> ${f.strategicAction}
 </div>
 </div>

 <div class="shrink-0 flex items-center space-x-2">
 <button onclick="copyTextToClipboard('${y26.noticeNm}')" class="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-700 shadow-2xs transition-colors flex items-center space-x-1">
 <svg class="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3"/></svg>
 <span>공고명 복사</span>
 </button>
 <button onclick="openRecurringKoneps('${y26.noticeNm}')" class="px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl shadow-sm transition-all flex items-center space-x-1">
 <span>나라장터 검색</span>
 <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
 </button>
 </div>
 </div>
 </div>
 `;
  }).join('');
}

function copyTextToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    showToast(`클립보드에 복사되었습니다.\n"${text}"`);
  }).catch(() => {
    showToast(`복사 완료: "${text}"`);
  });
}

function openRecurringKoneps(title) {
  navigator.clipboard.writeText(title).then(() => {
    showToast(`공고명이 클립보드에 복사되었습니다.\n나라장터 검색창에 붙여넣기(Ctrl+V)하세요.`);
  }).catch(() => { });
  setTimeout(() => {
    window.open('https://www.g2b.go.kr', '_blank');
  }, 350);
}

// 계속사업 3개년 데이터 CSV 다운로드
function exportRecurringToExcel() {
  if (!recurringFilteredFamilies || recurringFilteredFamilies.length === 0) {
    showToast('다운로드할 계속사업 데이터가 없습니다.');
    return;
  }

  const headers = [
    '계속사업ID', '계속사업명', '수요기관', '기관유형', '카테고리', '예산구간',
    '2024예산(원)', '2024수주사', '2024낙찰률(%)',
    '2025예산(원)', '2025수주사', '2025낙찰률(%)',
    '2026예산(원)', '2026수주사', '2026낙찰률(%)',
    '3개년누적예산(원)', '예산증가율(%)', '사업자교체횟수', '독점여부',
    '2027예상발주월', '2027추정예산(원)', '수주공략제언'
  ];

  const rows = recurringFilteredFamilies.map(f => {
    const y24 = f.history[0];
    const y25 = f.history[1];
    const y26 = f.history[2];
    return [
      `"${f.familyId}"`,
      `"${(f.familyName || '').replace(/"/g, '""')}"`,
      `"${(f.agency || '').replace(/"/g, '""')}"`,
      `"${f.orgType}"`,
      `"${f.category}"`,
      `"${f.budgetTier}"`,
      y24.budget,
      `"${y24.winnerCorp}"`,
      y24.bidRate,
      y25.budget,
      `"${y25.winnerCorp}"`,
      y25.bidRate,
      y26.budget,
      `"${y26.winnerCorp}"`,
      y26.bidRate,
      f.total3YrBudget,
      f.budgetGrowthRate,
      f.winnerChangeCount,
      f.isIncumbentLocked ? '3년독점' : '사업자교체',
      `"${f.expectedNextNoticeDate}"`,
      f.expected2027Budget,
      `"${(f.strategicAction || '').replace(/"/g, '""')}"`
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `2024_2026_공간정보_계속사업_분석_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast('3개년 계속사업 분석 엑셀(CSV) 파일이 다운로드되었습니다.');
}


// ============================================================================
// 실시간 입찰공고 & 과거 수주 실적 통합 관제 모듈
// ============================================================================

let liveSyncPollTimer = null;
let liveSyncPollAttempts = 0;

function updateRefreshBtnSyncState(isSyncing, lastUpdatedAt = null) {
  const btn = document.getElementById('btn-refresh-live-now');
  if (!btn) return;
  if (isSyncing) {
    btn.innerHTML = `<svg class="w-3 h-3 animate-spin mr-1" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg><span>최신 공고 동기화 중...</span>`;
    btn.title = '조달청 OpenAPI에서 최신 공고·입찰자격을 수집 중입니다. 완료 시 자동으로 화면이 갱신됩니다.';
  } else {
    let timeSuffix = '';
    if (lastUpdatedAt) {
      const dt = new Date(lastUpdatedAt);
      if (!isNaN(dt.getTime())) {
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        timeSuffix = ` (${hh}:${mm})`;
      }
    }
    btn.innerHTML = `<svg class="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg><span>실시간 즉시 갱신${timeSuffix}</span>`;
    btn.title = lastUpdatedAt ? `최종 조달청 동기화: ${new Date(lastUpdatedAt).toLocaleString('ko-KR')}` : '조달청 실시간 공고 즉시 갱신';
  }
}

function scheduleLiveSyncPoll() {
  if (liveSyncPollTimer) return;
  liveSyncPollAttempts = 0;
  const poll = async () => {
    liveSyncPollAttempts++;
    try {
      const res = await fetch('/api/bids/live', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const stillSyncing = Boolean(data.syncStatus?.isSyncing);
        liveBidsData = (data.data || []).map(normalizeBid);
        if (data.summary?.companyLicenses) {
          renderCompanyLicenseDrawer(data.summary.companyLicenses, data.summary.companyDirectProducts);
        }
        updateLiveModeBadgesAndStrip();
        renderProjectsList();
        if (!stillSyncing) {
          clearTimeout(liveSyncPollTimer);
          liveSyncPollTimer = null;
          updateRefreshBtnSyncState(false, data.syncStatus?.lastUpdatedAt);
          if (typeof showToast === 'function') {
            showToast('최신 조달청 공고·자격 정보가 자동 반영되었습니다.');
          }
          return;
        }
      }
    } catch { }
    if (liveSyncPollAttempts >= 18) {
      liveSyncPollTimer = null;
      updateRefreshBtnSyncState(false);
      return;
    }
    liveSyncPollTimer = setTimeout(poll, 3000);
  };
  liveSyncPollTimer = setTimeout(poll, 3000);
}

async function fetchLiveBids(force = false) {
  try {
    const url = `/api/bids/live${force ? '?force=true' : ''}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      liveBidsData = (data.data || []).map(normalizeBid);
      const summary = data.summary || {};

      if (summary.companyLicenses) {
        renderCompanyLicenseDrawer(summary.companyLicenses, summary.companyDirectProducts);
      }
      updateLiveModeBadgesAndStrip();

      const isSyncing = Boolean(data.syncStatus?.isSyncing);
      updateRefreshBtnSyncState(isSyncing, data.syncStatus?.lastUpdatedAt);
      if (isSyncing && !force) {
        scheduleLiveSyncPoll();
      } else if (!isSyncing && liveSyncPollTimer) {
        clearTimeout(liveSyncPollTimer);
        liveSyncPollTimer = null;
      }
    }
  } catch (err) {
    console.error('실시간 공고 로드 실패:', err);
  }
}

function isBidClosed(b) {
  if (!b) return false;
  if (typeof b.isClosed === 'boolean') return b.isClosed;
  const eff = b.effectiveCloseDt || b.bidClseDt || b.opengDt || '';
  if (!eff) return false;
  const dt = new Date(String(eff).replace(' ', 'T'));
  if (isNaN(dt.getTime())) return false;
  return dt < new Date();
}

function updateLiveModeBadgesAndStrip() {
  const activePool = liveBidsData.filter(b => !isBidClosed(b));
  const closedPool = liveBidsData.filter(b => isBidClosed(b));
  const pastUnder500Count = allProjects.length;

  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.innerText = v; };
  // 상단 4단 모드 전환 배지 (접수중 / 마감 / 계약완료 / 전체 통합)
  setTxt('badge-live-count', activePool.length);
  setTxt('badge-closed-count', closedPool.length);
  setTxt('badge-past-count', pastUnder500Count);
  setTxt('badge-all-combined-count', liveBidsData.length + pastUnder500Count);

  // 현재 선택 모드(접수중 vs 마감)에 맞는 집계 대상 풀 결정
  const isClosedMode = projectViewSource === 'closed';
  const pool = isClosedMode ? closedPool : activePool;

  const totalBudget = pool.reduce((s, b) => s + (Number(b.assignBdgtAmt) || 0), 0);
  const avgBudget = pool.length > 0 ? (totalBudget / pool.length / 100000000).toFixed(1) : '0.0';
  const dday3Count = pool.filter(b => typeof b.dday === 'number' && b.dday >= 0 && b.dday <= 3).length;
  const smallCount = pool.filter(b => (Number(b.assignBdgtAmt) || 0) < 50000000).length;

  const es = {
    total: pool.length,
    eligible: pool.filter(b => b.companyEligibility?.status === 'eligible').length,
    eligibleNationwide: pool.filter(b => b.companyEligibility?.status === 'eligible' && !b.companyEligibility.hasRegionLimit).length,
    eligibleGyeonggi: pool.filter(b => b.companyEligibility?.status === 'eligible' && (b.companyEligibility.regionStatus === 'ok_sido' || b.companyEligibility.regionStatus === 'ok_sigungu')).length,
    partialJoint: pool.filter(b => b.companyEligibility?.status === 'partial_joint').length,
    checkDoc: pool.filter(b => b.companyEligibility?.status === 'check_doc').length,
    ineligible: pool.filter(b => b.companyEligibility?.status === 'ineligible').length
  };
  const ss = {
    total: pool.length,
    mainCount: pool.filter(b => b.stageType === '본공고').length,
    reNoticeCount: pool.filter(b => b.stageType === '재공고').length,
    preSpecCount: pool.filter(b => b.stageType === '사전규격').length
  };

  // 요약 스트립 업데이트 (접수중 vs 마감 문구 동적 전환)
  setTxt('strip-live-title', isClosedMode ? '접수 마감 전체 공고 (누적)' : '현재 접수중 전체 공고');
  setTxt('strip-live-count', pool.length);
  setTxt('strip-live-budget', (totalBudget / 100000000).toFixed(1));
  setTxt('strip-live-avg-label', `평균 ${avgBudget}억 / 공고`);
  if (isClosedMode) {
    setTxt('strip-live-dday3-label', '자사 지원가능했던 공고');
    setTxt('strip-live-dday3', es.eligible);
    setTxt('strip-live-dday3-sub', '마감 공고 중 자사 요건 충족 건');
  } else {
    setTxt('strip-live-dday3-label', '3일 이내 마감 임박');
    setTxt('strip-live-dday3', dday3Count);
    setTxt('strip-live-dday3-sub', '제안서 제출 서둘러야 할 공고');
  }
  setTxt('strip-live-small', smallCount);

  // 퀵 칩 카운트 업데이트
  setTxt('badge-live-pill-all', pool.length);
  setTxt('badge-live-pill-dday3', dday3Count);
  setTxt('badge-live-pill-small', smallCount);
  setTxt('badge-live-pill-single', pool.filter(b => (b.assignBdgtAmt || 0) >= 100000000 && (b.assignBdgtAmt || 0) <= 300000000).length);
  setTxt('badge-live-pill-matched', pool.filter(b => b.crossMatch && b.crossMatch.matched).length);

  // 검색 키워드별 칩 카운트 업데이트
  setTxt('badge-live-kw-all', pool.length);
  LIVE_SEARCH_KEYWORDS.forEach(kw => {
    const el = document.getElementById(`badge-live-kw-${kw}`);
    if (el) {
      const kwLower = kw.toLowerCase();
      el.innerText = pool.filter(b => {
        if (Array.isArray(b.searchKeywords) && b.searchKeywords.some(k => k.toLowerCase() === kwLower)) return true;
        const t = b.bidNtceNm || '';
        if (kw === '디지털트윈') return /디지털\s*트윈/i.test(t);
        return t.toLowerCase().includes(kwLower);
      }).length;
    }
  });

  // 자사 대조 & 공고단계 배지 업데이트
  setTxt('badge-elig-all', es.total);
  setTxt('badge-elig-eligible', es.eligible);
  setTxt('badge-elig-prespec', ss.preSpecCount);
  setTxt('badge-stage-all', ss.total);
  setTxt('badge-stage-main', ss.mainCount);
  setTxt('badge-stage-renotice', ss.reNoticeCount);
  setTxt('badge-stage-prespec', ss.preSpecCount);
  setTxt('badge-elig-chip-all', es.total);
  setTxt('badge-elig-chip-eligible', es.eligible);
  setTxt('badge-elig-chip-eligible-nat', es.eligibleNationwide);
  setTxt('badge-elig-chip-eligible-gg', es.eligibleGyeonggi);
  setTxt('badge-elig-chip-partial', es.partialJoint);
  setTxt('badge-elig-chip-checkdoc', es.checkDoc);
  setTxt('badge-elig-chip-ineligible', es.ineligible);

  // 지역제한 필터 카운트 및 시·도 드롭다운 업데이트
  const restrictedCount = pool.filter(b => Array.isArray(b.prtcptPsblRgns) && b.prtcptPsblRgns.length > 0).length;
  setTxt('badge-live-rgn-all', pool.length);
  setTxt('badge-live-rgn-nationwide', pool.length - restrictedCount);
  setTxt('badge-live-rgn-restricted', restrictedCount);

  const sidoMap = {};
  pool.forEach(b => {
    const sidos = Array.from(new Set((b.prtcptPsblRgns || []).map(extractSidoName).filter(Boolean)));
    sidos.forEach(s => { sidoMap[s] = (sidoMap[s] || 0) + 1; });
  });
  const rgnSelect = document.getElementById('select-live-region');
  if (rgnSelect) {
    const prevVal = rgnSelect.value;
    const sortedSidos = Object.entries(sidoMap).sort((a, b) => b[1] - a[1]);
    rgnSelect.innerHTML = '<option value="all">시·도 지역 선택 (전체)</option>' +
      sortedSidos.map(([s, cnt]) => `<option value="sido:${s}">${s} (${cnt}건)</option>`).join('');
    if (prevVal && Array.from(rgnSelect.options).some(o => o.value === prevVal)) {
      rgnSelect.value = prevVal;
    }
  }
}

async function refreshLiveBidsNow() {
  const btn = document.getElementById('btn-refresh-live-now');
  if (btn) {
    updateRefreshBtnSyncState(true);
    btn.disabled = true;
  }
  await fetchLiveBids(true);
  renderProjectsList();
  if (btn) {
    btn.disabled = false;
  }
  if (typeof showToast === 'function') {
    showToast('조달청 최신 실시간 공고로 갱신되었습니다.');
  }
}

function setProjectViewSource(source) {
  projectViewSource = source;

  const btnLive = document.getElementById('btn-project-mode-live');
  const btnClosed = document.getElementById('btn-project-mode-closed');
  const btnPast = document.getElementById('btn-project-mode-past');
  const btnAll = document.getElementById('btn-project-mode-all');
  const liveStrip = document.getElementById('live-bids-summary-strip');
  const liveChips = document.getElementById('live-quick-filters');
  const liveKwChips = document.getElementById('live-keyword-filters');
  const liveRgnChips = document.getElementById('live-region-filters');
  const liveEligBar = document.getElementById('live-eligibility-bar');
  const liveEligDetailBlock = document.getElementById('live-elig-detail-block');
  const yearFilterRow = document.getElementById('project-year-filters');

  // 버튼 스타일 초기화
  const activeClass = 'py-2 px-1 sm:px-3 rounded text-[11px] sm:text-xs font-bold transition-all shadow-xs bg-[#1543a3] text-white text-center whitespace-nowrap';
  const activeClosedClass = 'py-2 px-1 sm:px-3 rounded text-[11px] sm:text-xs font-bold transition-all shadow-xs bg-[#495057] text-white text-center whitespace-nowrap';
  const inactiveClass = 'py-2 px-1 sm:px-3 rounded text-[11px] sm:text-xs font-medium text-[#495057] hover:text-[#212529] transition-all text-center whitespace-nowrap';

  if (btnLive) btnLive.className = source === 'live' ? activeClass : inactiveClass;
  if (btnClosed) btnClosed.className = source === 'closed' ? activeClosedClass : inactiveClass;
  if (btnPast) btnPast.className = source === 'past' ? activeClass : inactiveClass;
  if (btnAll) btnAll.className = source === 'all' ? activeClass : inactiveClass;

  if (source === 'live' || source === 'closed') {
    if (liveStrip) liveStrip.classList.remove('hidden');
    if (liveChips) liveChips.classList.remove('hidden');
    if (liveKwChips) liveKwChips.classList.remove('hidden');
    if (liveRgnChips) liveRgnChips.classList.remove('hidden');
    if (liveEligBar) liveEligBar.classList.remove('hidden');
    if (liveEligDetailBlock) liveEligDetailBlock.classList.remove('hidden');
    if (yearFilterRow) yearFilterRow.classList.add('hidden');
    // 마감 탭 전환 시 D-3 마감임박 퀵필터가 걸려있으면 전체로 복귀
    if (source === 'closed' && currentLiveQuickFilter === 'dday3') {
      currentLiveQuickFilter = 'all';
    }
    updateLiveModeBadgesAndStrip();
  } else if (source === 'past') {
    if (liveStrip) liveStrip.classList.add('hidden');
    if (liveChips) liveChips.classList.add('hidden');
    if (liveKwChips) liveKwChips.classList.add('hidden');
    if (liveRgnChips) liveRgnChips.classList.add('hidden');
    if (liveEligBar) liveEligBar.classList.add('hidden');
    if (liveEligDetailBlock) liveEligDetailBlock.classList.add('hidden');
    if (yearFilterRow) yearFilterRow.classList.remove('hidden');
  } else {
    if (liveStrip) liveStrip.classList.remove('hidden');
    if (liveChips) liveChips.classList.remove('hidden');
    if (liveKwChips) liveKwChips.classList.add('hidden');
    if (liveRgnChips) liveRgnChips.classList.add('hidden');
    if (liveEligBar) liveEligBar.classList.add('hidden');
    if (liveEligDetailBlock) liveEligDetailBlock.classList.add('hidden');
    if (yearFilterRow) yearFilterRow.classList.remove('hidden');
    updateLiveModeBadgesAndStrip();
  }

  pagination.page = 1;
  renderProjectsList();
}

function syncTopLiveToggleStyles() {
  const btnAll = document.getElementById('btn-elig-main-all');
  const btnElig = document.getElementById('btn-elig-main-eligible');
  const btnPre = document.getElementById('btn-elig-main-prespec');
  if (!btnAll || !btnElig) return;

  const isPreSpec = currentFilters.stage === '사전규격';
  const isEligibleGroup = !isPreSpec && (
    currentLiveEligibilityFilter === 'eligible' ||
    currentLiveEligibilityFilter === 'eligible_nationwide' ||
    currentLiveEligibilityFilter === 'eligible_gyeonggi'
  );
  const isAllActive = !isPreSpec && currentLiveEligibilityFilter === 'all';

  const baseCls = 'px-2 sm:px-3 py-1.5 rounded text-[11px] sm:text-xs transition-all whitespace-nowrap text-center';
  btnAll.className = isAllActive
    ? `${baseCls} font-bold bg-[#1543a3] text-white`
    : `${baseCls} font-medium text-[#495057] hover:bg-white`;
  btnElig.className = isEligibleGroup
    ? `${baseCls} font-bold bg-[#00835f] text-white`
    : `${baseCls} font-semibold text-[#00835f] hover:bg-white`;
  if (btnPre) {
    btnPre.className = isPreSpec
      ? `${baseCls} font-bold bg-[#d9480f] text-white`
      : `${baseCls} font-semibold text-[#d9480f] hover:bg-white`;
  }
}

function selectTopLiveMode(mode) {
  if (mode === 'prespec') {
    currentFilters.stage = '사전규격';
    document.querySelectorAll('.filter-stage-chip').forEach(btn => {
      const isTarget = btn.getAttribute('data-stage') === '사전규격';
      btn.classList.toggle('active', isTarget);
      btn.classList.toggle('font-semibold', isTarget);
    });
    setLiveEligibilityFilter('all');
    return;
  }
  if (currentFilters.stage === '사전규격') {
    currentFilters.stage = '전체';
    document.querySelectorAll('.filter-stage-chip').forEach(btn => {
      const isTarget = btn.getAttribute('data-stage') === '전체';
      btn.classList.toggle('active', isTarget);
      btn.classList.toggle('font-semibold', isTarget);
    });
  }
  setLiveEligibilityFilter(mode === 'eligible' ? 'eligible' : 'all');
}

function setLiveEligibilityFilter(mode) {
  currentLiveEligibilityFilter = mode;

  if (currentFilters.stage === '사전규격' && mode !== 'all' && mode !== 'check_doc') {
    currentFilters.stage = '전체';
    document.querySelectorAll('.filter-stage-chip').forEach(btn => {
      const isTarget = btn.getAttribute('data-stage') === '전체';
      btn.classList.toggle('active', isTarget);
      btn.classList.toggle('font-semibold', isTarget);
    });
  }

  // 상단 3단 메인 토글(전체 | 지원가능 | 사전규격) 스타일 갱신
  syncTopLiveToggleStyles();

  // 세부 상태 칩 스타일 갱신
  document.querySelectorAll('.elig-chip').forEach(btn => {
    const m = btn.getAttribute('data-elig-mode');
    const isAct = m === mode;
    btn.classList.toggle('active', isAct);
    if (isAct) {
      if (m === 'eligible' || m === 'eligible_nationwide' || m === 'eligible_gyeonggi') {
        btn.className = 'elig-chip active shrink-0 px-2.5 py-1 rounded text-[11px] font-bold border border-[#00835f] bg-[#00835f] text-white';
      } else if (m === 'ineligible') {
        btn.className = 'elig-chip active shrink-0 px-2.5 py-1 rounded text-[11px] font-bold border border-[#c92a2a] bg-[#c92a2a] text-white';
      } else if (m === 'partial_joint') {
        btn.className = 'elig-chip active shrink-0 px-2.5 py-1 rounded text-[11px] font-bold border border-[#d97706] bg-[#d97706] text-white';
      } else {
        btn.className = 'elig-chip active shrink-0 px-2.5 py-1 rounded text-[11px] font-semibold border border-[#1543a3] bg-[#eef4ff] text-[#1543a3]';
      }
    } else {
      if (m === 'eligible') {
        btn.className = 'elig-chip shrink-0 px-2.5 py-1 rounded text-[11px] border border-[#b2e7d7] bg-[#e6f6f1] text-[#00835f] font-semibold';
      } else {
        btn.className = 'elig-chip shrink-0 px-2.5 py-1 rounded text-[11px] border border-[#dee2e6] bg-white text-[#495057]';
      }
    }
  });

  pagination.page = 1;
  renderProjectsList();
}

function setLiveRegionFilter(mode) {
  currentLiveRegionFilter = mode;
  const sel = document.getElementById('select-live-region');
  if (sel && !mode.startsWith('sido:')) sel.value = 'all';
  document.querySelectorAll('.live-rgn-chip').forEach(btn => {
    const isAct = btn.getAttribute('data-live-rgn') === mode;
    btn.classList.toggle('active', isAct);
    if (isAct) {
      btn.className = 'live-rgn-chip active shrink-0 px-2.5 py-1 rounded text-xs font-semibold border border-[#1543a3] bg-[#eef4ff] text-[#1543a3]';
    } else {
      btn.className = 'live-rgn-chip shrink-0 px-2.5 py-1 rounded text-xs border border-[#dee2e6] bg-white text-[#495057]';
    }
  });
  pagination.page = 1;
  renderProjectsList();
}

function setLiveRegionSelect(val) {
  if (!val || val === 'all') {
    setLiveRegionFilter('all');
    return;
  }
  currentLiveRegionFilter = val;
  document.querySelectorAll('.live-rgn-chip').forEach(btn => {
    btn.classList.remove('active');
    btn.className = 'live-rgn-chip shrink-0 px-2.5 py-1 rounded text-xs border border-[#dee2e6] bg-white text-[#495057]';
  });
  pagination.page = 1;
  renderProjectsList();
}

function setLiveKeywordFilter(kw) {
  currentLiveKeywordFilter = kw;
  document.querySelectorAll('.live-kw-chip').forEach(btn => {
    const isAct = btn.getAttribute('data-live-kw') === kw;
    btn.classList.toggle('active', isAct);
    if (isAct) {
      btn.className = 'live-kw-chip active shrink-0 px-2.5 py-1 rounded text-xs font-semibold border border-[#1543a3] bg-[#eef4ff] text-[#1543a3]';
    } else {
      btn.className = 'live-kw-chip shrink-0 px-2.5 py-1 rounded text-xs border border-[#dee2e6] bg-white text-[#495057]';
    }
  });
  pagination.page = 1;
  renderProjectsList();
}

function setLiveQuickFilter(filter) {
  currentLiveQuickFilter = filter;
  document.querySelectorAll('.live-chip').forEach(btn => {
    const isAct = btn.getAttribute('data-live-filter') === filter;
    btn.classList.toggle('active', isAct);
    if (isAct) {
      btn.className = 'live-chip active shrink-0 px-3 py-1 rounded-full border border-cyan-300 text-cyan-900 bg-cyan-100 font-bold';
    } else {
      btn.className = 'live-chip shrink-0 px-3 py-1 rounded-full border border-slate-200 text-slate-700';
    }
  });
  pagination.page = 1;
  renderProjectsList();
}

function openOpenApiKeyModal() {
  const modal = document.getElementById('modal-openapi-key');
  if (!modal) return;
  const savedKey = localStorage.getItem('koneps_openapi_key') || '';
  const keyInput = document.getElementById('input-openapi-servicekey');
  if (keyInput) keyInput.value = savedKey;
  modal.classList.remove('hidden');
  setTimeout(() => modal.classList.add('modal-open'), 10);
}

function closeOpenApiKeyModal(event) {
  if (event && event.target !== event.currentTarget) return;
  const modal = document.getElementById('modal-openapi-key');
  if (!modal) return;
  modal.classList.remove('modal-open');
  setTimeout(() => modal.classList.add('hidden'), 200);
}

async function executeOpenApiRefresh() {
  const keyInput = document.getElementById('input-openapi-servicekey');
  const serviceKey = keyInput ? keyInput.value.trim() : '';

  if (serviceKey) {
    localStorage.setItem('koneps_openapi_key', serviceKey);
  }

  const statusEl = document.getElementById('openapi-refresh-status');
  const btn = document.getElementById('btn-submit-openapi-refresh');
  if (statusEl) {
    statusEl.innerText = serviceKey
      ? '⏳ 입력된 인증키로 나라장터 조달청 서버에서 최신 공간정보 공고를 수신하는 중입니다...'
      : '⏳ 서버 환경변수 기본 인증키로 나라장터 조달청 서버에서 최신 공간정보 공고를 수신하는 중입니다...';
    statusEl.classList.remove('hidden');
  }
  if (btn) btn.disabled = true;

  try {
    const res = await fetch('/api/bids/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceKey: serviceKey || undefined,
        keyword: document.getElementById('input-openapi-keyword')?.value || '공간정보,도로대장,GIS,지하시설물,항공사진,위성영상,측량,드론,BIM,디지털트윈,국토이용,지형도면,기준점,위치탐사,지하공간,지하정보,부동산종합공부',
        maxPages: parseInt(document.getElementById('select-openapi-pages')?.value || '3', 10)
      })
    });
    const result = await res.json();
    if (result.success) {
      if (statusEl) statusEl.innerText = result.message;
      await fetchLiveBids();
      renderProjectsList();
      setTimeout(() => closeOpenApiKeyModal(), 1200);
    } else {
      if (statusEl) statusEl.innerText = `오류: ${result.message}`;
    }
  } catch (err) {
    if (statusEl) statusEl.innerText = `통신 실패: ${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function restoreDefaultLiveBids() {
  await fetchLiveBids();
  renderProjectsList();
  closeOpenApiKeyModal();
}


// =========================================================================
// [조달청 02 OpenAPI 연계] 실시간 첨부파일 및 공동도급 정보 로더
// =========================================================================
async function loadModalAttachments(noticeNo, ord = '000', projectObj = null) {
  const atchList = document.getElementById('modal-atch-list');
  const atchBadge = document.getElementById('modal-atch-status-badge');
  const jointBox = document.getElementById('modal-joint-contract-box');
  const jointText = document.getElementById('modal-joint-contract-text');

  if (!atchList) return;

  atchList.innerHTML = '<div class="text-slate-400 text-xs italic">조달청 02 첨부파일을 조회 중입니다...</div>';
  if (atchBadge) {
    atchBadge.className = 'px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-100 text-slate-600 border border-slate-300';
    atchBadge.innerText = '조회중...';
  }
  if (jointBox) jointBox.classList.add('hidden');

  // 사전규격 공고는 API 응답의 specDocFiles(규격서 첨부파일 1~5)를 즉시 표출
  if (projectObj && (projectObj.isPreSpec || projectObj.stageType === '사전규격')) {
    const specFiles = Array.isArray(projectObj.specDocFiles) ? projectObj.specDocFiles : [];
    if (specFiles.length > 0) {
      if (atchBadge) {
        atchBadge.className = 'px-2 py-0.5 text-[10px] font-bold rounded-full bg-[#fff4e6] text-[#d9480f] border border-[#ffd8a8]';
        atchBadge.innerText = `사전규격서 ${specFiles.length}건 확인`;
      }
      atchList.innerHTML = specFiles.map(f => `
       <div class="flex items-center justify-between p-2 rounded-xl bg-white border border-[#ffd8a8] hover:border-[#d9480f] transition-colors shadow-2xs">
         <div class="flex items-center space-x-2 truncate mr-2">
           <span class="px-1.5 py-0.5 text-[10px] font-bold rounded border bg-[#fff4e6] text-[#d9480f] border-[#ffd8a8] shrink-0">사전규격서</span>
           <span class="truncate text-xs font-medium text-slate-800" title="${f.realFileName || f.fileName}">${f.realFileName || f.fileName}</span>
         </div>
         <a href="${f.fileUrl}" target="_blank" download class="px-3 py-1.5 text-xs font-bold bg-[#d9480f] hover:bg-[#b53a0a] text-white rounded transition-colors shrink-0 flex items-center space-x-1">
           <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
           <span>다운로드</span>
         </a>
       </div>
     `).join('');
    } else {
      if (atchBadge) {
        atchBadge.className = 'px-2 py-0.5 text-[10px] font-medium rounded-full bg-slate-100 text-slate-500 border border-slate-200';
        atchBadge.innerText = '규격서 미첨부';
      }
      atchList.innerHTML = '<div class="text-xs text-slate-500 p-2.5 bg-white rounded border border-slate-200">등록된 사전규격 첨부파일이 없습니다. 나라장터 사전규격 화면에서 원문을 확인하세요.</div>';
    }
    return;
  }

  const cleanNo = (noticeNo || '').split('-')[0];
  const cleanOrd = (ord || '000').split('-').pop();

  try {
    // 1. 첨부파일 조회
    const resAtch = await fetch(`/api/bids/attachments?bidNtceNo=${cleanNo}&bidNtceOrd=${cleanOrd}`);
    if (resAtch.ok) {
      const atchData = await resAtch.json();
      const files = atchData.data || [];

      if (files.length > 0) {
        if (atchBadge) {
          atchBadge.className = 'px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300';
          atchBadge.innerText = `${files.length}건 첨부서류 확인`;
        }

        atchList.innerHTML = files.map(f => {
          const isDoc = (f.docType || '').includes('과업') || (f.fileName || '').includes('과업') || (f.fileName || '').includes('규격');
          const isNotice = (f.docType || '').includes('공고') || (f.fileName || '').includes('공고');
          const badgeColor = isDoc
            ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
            : (isNotice ? 'bg-cyan-100 text-cyan-700 border-cyan-200' : 'bg-slate-100 text-slate-700 border-slate-200');

          return `
 <div class="flex items-center justify-between p-2 rounded-xl bg-white border border-cyan-100 hover:border-cyan-300 transition-colors shadow-2xs">
 <div class="flex items-center space-x-2 truncate mr-2">
 <span class="px-1.5 py-0.5 text-[10px] font-bold rounded border ${badgeColor} shrink-0">${f.docType}</span>
 <span class="truncate text-xs font-medium text-slate-800" title="${f.fileName}">${f.fileName}</span>
 </div>
 <a href="${f.fileUrl}" target="_blank" download class="px-2.5 py-1 text-[11px] font-bold bg-[#1543a3] hover:bg-[#0f3282] text-white rounded transition-colors shrink-0 flex items-center space-x-1 font-bold text-xs px-3 py-1.5">
 <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
 <span>다운로드</span>
 </a>
 </div>
 `;
        }).join('');
      } else {
        if (atchBadge) {
          atchBadge.className = 'px-2 py-0.5 text-[10px] font-medium rounded-full bg-slate-100 text-slate-500 border border-slate-200';
          atchBadge.innerText = '별도첨부 없음';
        }
        atchList.innerHTML = `
 <div class="text-xs text-slate-500 p-2.5 bg-white/70 rounded-xl border border-slate-100 flex items-center justify-between">
 <span>나라장터 본문 공고문 또는 전자서명 첨부파일 참조</span>
 <a href="https://www.g2b.go.kr" target="_blank" class="text-cyan-700 underline font-semibold text-[11px]">나라장터 원문보기</a>
 </div>
 `;
      }
    }

    // 2. 공동도급/가산지역 정보 조회
    const resJoint = await fetch(`/api/bids/joint-contract?bidNtceNo=${cleanNo}&bidNtceOrd=${cleanOrd}`);
    if (resJoint.ok) {
      const jointData = await resJoint.json();
      const joints = jointData.jointContract || [];
      const incentives = jointData.incentiveRegion || [];

      let infoParts = [];
      if (joints.length > 0) {
        joints.forEach(j => {
          if (j.dutyRgnNm || j.dutyRate) {
            infoParts.push(`의무지역: ${j.dutyRgnNm || '해당지역'} (비율: ${j.dutyRate || '-'}%)`);
          }
        });
      }
      if (incentives.length > 0) {
        incentives.forEach(inc => {
          if (inc.incentiveRgnNm) {
            infoParts.push(`가산지역: ${inc.incentiveRgnNm}`);
          }
        });
      }

      if (infoParts.length > 0 && jointBox && jointText) {
        jointBox.classList.remove('hidden');
        jointText.innerText = infoParts.join(' | ');
      }
    }
  } catch (err) {
    console.error('loadModalAttachments error:', err);
    if (atchList) {
      atchList.innerHTML = '<div class="text-slate-400 text-xs italic">첨부서류 정보를 불러오지 못했습니다.</div>';
    }
  }
}
