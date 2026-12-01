/**
 * 자사 보유 업등록 코드(10종) + 직접생산확인증명서(2종) + 본사 소재지(경기도) 기반
 * 조달청 입찰 지원 가능 여부 정밀 판정 엔진
 * 출처: 업등록 밎 코드_261125.xlsx & 자사 본사(경기도)
 */

const COMPANY_PROFILE = {
  headquartersSido: '경기도',
  headquartersSigungu: '', // 필요 시 특정 시·군 지정 가능
  headquartersLabel: '경기도'
};

const COMPANY_LICENSES = [
  // 측량업 (5종)
  { category: '측량업', code: '5021', name: '측량업(측지측량업)', shortName: '측지측량업' },
  { category: '측량업', code: '5027', name: '측량업(기타-공간영상도화업)', shortName: '공간영상도화업' },
  { category: '측량업', code: '5028', name: '측량업(기타-영상처리업)', shortName: '영상처리업' },
  { category: '측량업', code: '5029', name: '측량업(기타-수치지도제작업)', shortName: '수치지도제작업' },
  { category: '측량업', code: '5031', name: '측량업(기타-지하시설물측량업)', shortName: '지하시설물측량업' },
  // 학술·연구용역 (1종)
  { category: '학술연구', code: '1169', name: '학술.연구용역', shortName: '학술·연구용역' },
  // 소프트웨어사업자 (4종)
  { category: 'SW사업자', code: '1468', name: '컴퓨터관련 서비스사업', shortName: '컴퓨터관련서비스' },
  { category: 'SW사업자', code: '1426', name: '패키지소프트웨어 개발·공급사업', shortName: '패키지SW개발' },
  { category: 'SW사업자', code: '1469', name: '디지털콘텐츠 개발서비스사업', shortName: '디지털콘텐츠개발' },
  { category: 'SW사업자', code: '1470', name: '데이터베이스 제작 및 검색서비스사업', shortName: 'DB제작·검색' }
];

const COMPANY_DIRECT_PRODUCTS = [
  { category: '직접생산확인', code: '8115169901', name: '공간정보DB구축서비스', shortName: '공간정보DB구축' },
  { category: '직접생산확인', code: '8111159901', name: '정보시스템개발서비스', shortName: '정보시스템개발' }
];

const COMPANY_LICENSE_CODE_SET = new Set(COMPANY_LICENSES.map(l => l.code));

function extractPermittedCodes(permittedStr) {
  if (!permittedStr) return [];
  const matches = String(permittedStr).match(/\/(\d{4})/g) || [];
  return matches.map(m => m.slice(1));
}

function isJointContractAllowed(bid) {
  const jointMthd = String(bid?.cmmnSpldmdMethdNm || '');
  return Boolean(jointMthd) && !jointMthd.includes('불허') && !jointMthd.includes('(없음)');
}

/**
 * 자사 본사(경기도) 기준 지역제한 충족 판정
 */
function evaluateRegionForCompany(bid) {
  const rgns = Array.isArray(bid?.prtcptPsblRgns) ? bid.prtcptPsblRgns.map(r => String(r).trim()).filter(Boolean) : [];
  if (rgns.length === 0) {
    return {
      status: 'ok_nationwide',
      ok: true,
      label: '전국 (제한없음)',
      shortLabel: '전국',
      regions: []
    };
  }

  const sido = COMPANY_PROFILE.headquartersSido; // '경기도'
  const sigungu = COMPANY_PROFILE.headquartersSigungu;

  // 1. 참가가능지역에 '경기도' 광역 전체가 포함된 경우 -> 100% 충족
  if (rgns.some(r => r === sido)) {
    return {
      status: 'ok_sido',
      ok: true,
      label: `${sido} 본사 충족`,
      shortLabel: sido,
      regions: rgns
    };
  }

  // 2. '경기도 ○○시/군' 등 기초 지자체 단위 제한이 포함된 경우
  const sameSidoSubRgns = rgns.filter(r => r.startsWith(sido + ' '));
  if (sameSidoSubRgns.length > 0) {
    if (sigungu && sameSidoSubRgns.some(r => r.includes(sigungu))) {
      return {
        status: 'ok_sigungu',
        ok: true,
        label: `${sido} ${sigungu} 본사 충족`,
        shortLabel: sameSidoSubRgns[0],
        regions: rgns
      };
    }
    return {
      status: 'check_sigungu',
      ok: false,
      label: `경기도 시·군 제한 (${sameSidoSubRgns.join(', ')})`,
      shortLabel: sameSidoSubRgns[0],
      regions: rgns
    };
  }

  // 3. 타 시·도 지역제한 (경상북도, 전북특별자치도, 강원특별자치도 등)
  const jointAllowed = isJointContractAllowed(bid);
  const memberRgnRestricted = bid?.cmmnSpldmdCorpRgnLmtYn === 'Y';
  const rgnSummary = rgns.length > 2 ? `${rgns[0]} 외 ${rgns.length - 1}곳` : rgns.join(', ');

  if (jointAllowed && !memberRgnRestricted) {
    return {
      status: 'other_region_joint',
      ok: false,
      label: `타지역 제한 (${rgnSummary}) · 공동수급 검토`,
      shortLabel: rgnSummary,
      regions: rgns
    };
  }

  return {
    status: 'blocked_region',
    ok: false,
    label: `타지역 제한 (${rgnSummary})`,
    shortLabel: rgnSummary,
    regions: rgns
  };
}

/**
 * 조달청 공식 입찰자격(업종제한 + 참가가능지역)과
 * 자사 보유 업종코드 10종 + 자사 본사(경기도) 정밀 대조
 */
function evaluateCompanyEligibility(bid) {
  const licList = Array.isArray(bid?.licenseLimits) ? bid.licenseLimits : [];
  const groups = (bid?.licenseLimitGroups && typeof bid.licenseLimitGroups === 'object') ? bid.licenseLimitGroups : {};
  const grpKeys = Object.keys(groups).sort((a, b) => Number(a) - Number(b));
  const hasRegionLimit = Array.isArray(bid?.prtcptPsblRgns) && bid.prtcptPsblRgns.length > 0;
  const needsDirectProdCheck = bid?.prdctClsfcLmtYn === 'Y';
  const jointAllowed = isJointContractAllowed(bid);
  const jointMthd = String(bid?.cmmnSpldmdMethdNm || '');

  // 1단계: 지역제한 판정 (경기도 본사 기준)
  const regionEval = evaluateRegionForCompany(bid);

  // 2단계: 업종코드 판정 (그룹 내 AND / 그룹 간 OR / 허용업종 대체)
  let licStatus = 'check_doc'; // 'ok' | 'partial' | 'none' | 'check_doc'
  let satisfiedGroupNo = null;
  let matchedCodes = [];
  let missingCodes = [];
  let totalReq = 0;

  if (licList.length > 0) {
    const groupResults = (grpKeys.length > 0 ? grpKeys : ['1']).map(gk => {
      const items = grpKeys.length > 0 ? (groups[gk] || []) : licList;
      const matched = [];
      const missing = [];

      items.forEach(item => {
        const code = String(item.code || '').trim();
        const shortName = item.shortName || item.name || item.rawName || '';
        const permCodes = extractPermittedCodes(item.permitted);

        if (code && COMPANY_LICENSE_CODE_SET.has(code)) {
          matched.push({ code, name: shortName, rawName: item.rawName, viaCode: code, isSubstitute: false });
        } else {
          const hitPerm = permCodes.find(pc => COMPANY_LICENSE_CODE_SET.has(pc));
          if (hitPerm) {
            matched.push({ code, name: shortName, rawName: item.rawName, viaCode: hitPerm, isSubstitute: true });
          } else {
            missing.push({ code, name: shortName, rawName: item.rawName });
          }
        }
      });

      return {
        grpNo: gk,
        total: items.length,
        matched,
        missing,
        ok: items.length > 0 && missing.length === 0
      };
    });

    const satisfied = groupResults.find(g => g.ok);
    if (satisfied) {
      licStatus = 'ok';
      satisfiedGroupNo = satisfied.grpNo;
      matchedCodes = satisfied.matched;
      missingCodes = [];
      totalReq = satisfied.total;
    } else {
      groupResults.sort((a, b) => (a.missing.length - b.missing.length) || (b.matched.length - a.matched.length));
      const best = groupResults[0];
      licStatus = best.matched.length > 0 ? 'partial' : 'none';
      matchedCodes = best.matched;
      missingCodes = best.missing;
      totalReq = best.total;
    }
  }

  // 3단계: 업종 + 지역 통합 최종 판정
  const baseMeta = {
    satisfiedGroupNo,
    matchedCodes,
    missingCodes,
    hasRegionLimit,
    needsDirectProdCheck,
    regionStatus: regionEval.status,
    regionLabel: regionEval.label,
    companySido: COMPANY_PROFILE.headquartersSido
  };

  // (A) 타지역 제한 + 공동수급 불가 -> 업종과 무관하게 즉시 지원 불가
  if (regionEval.status === 'blocked_region') {
    const licNote = licStatus === 'ok'
      ? '업종은 충족하나 '
      : (missingCodes.length > 0 ? `미보유 업종(${missingCodes.map(m => `[${m.code}] ${m.name}`).join(', ')}) 및 ` : '');
    return {
      ...baseMeta,
      status: 'ineligible',
      ineligibleType: 'region',
      label: '지원 불가',
      reason: `${licNote}타지역 투찰제한(${regionEval.shortLabel} · 자사 본사 경기도 · 공동수급불허)`
    };
  }

  // (B) 업종 100% 충족
  if (licStatus === 'ok') {
    const subNote = matchedCodes.some(m => m.isSubstitute) ? ' (허용대체 포함)' : '';
    const dpNote = needsDirectProdCheck ? ' · 직생(세부품명) 공고서 확인' : '';

    if (regionEval.ok) {
      // 전국 또는 경기도 전역 -> 확실한 지원 가능!
      const rgnTag = regionEval.status === 'ok_sido' ? '경기도 본사 충족' : '전국(제한없음)';
      return {
        ...baseMeta,
        status: 'eligible',
        ineligibleType: null,
        label: '지원 가능',
        reason: `업종 ${totalReq}/${totalReq} 충족${subNote} + ${rgnTag}${dpNote}`
      };
    }

    if (regionEval.status === 'check_sigungu') {
      // 경기도 내 시·군 제한 (예: 경기도 이천시, 경기도 여주시)
      return {
        ...baseMeta,
        status: 'check_doc',
        ineligibleType: null,
        label: '시·군 확인',
        reason: `업종 ${totalReq}/${totalReq} 충족 · ${regionEval.label} (당사 본사 시·군 일치 시 지원 가능)${dpNote}`
      };
    }

    if (regionEval.status === 'other_region_joint') {
      return {
        ...baseMeta,
        status: 'partial_joint',
        ineligibleType: null,
        label: '공동수급 검토',
        reason: `업종 ${totalReq}/${totalReq} 충족 · 타지역 제한(${regionEval.shortLabel})이나 공동수급(${jointMthd}) 허용`
      };
    }
  }

  // (C) 전산 업종코드 미등록 (공고서 확인 필요)
  if (licStatus === 'check_doc') {
    if (regionEval.ok) {
      const rgnTag = regionEval.status === 'ok_sido' ? '경기도 본사 충족' : '전국(제한없음)';
      return {
        ...baseMeta,
        status: 'check_doc',
        ineligibleType: null,
        label: '공고서 확인',
        reason: `${rgnTag} · 전산 업종코드 미등록 (첨부 공고문 제4조 입찰참가자격 확인 필요)`
      };
    }
    if (regionEval.status === 'check_sigungu') {
      return {
        ...baseMeta,
        status: 'check_doc',
        ineligibleType: null,
        label: '공고서·시군 확인',
        reason: `${regionEval.label} · 전산 업종코드 미등록 (시·군 소재지 및 공고문 제4조 확인 필요)`
      };
    }
    if (regionEval.status === 'other_region_joint') {
      return {
        ...baseMeta,
        status: 'partial_joint',
        ineligibleType: null,
        label: '공동수급 검토',
        reason: `타지역 제한(${regionEval.shortLabel}) · 공동수급(${jointMthd}) 및 공고문 업종요건 확인 필요`
      };
    }
  }

  // (D) 업종 일부 보유 + 공동수급 허용 + 지역 가능
  if (licStatus === 'partial' && jointAllowed && (regionEval.ok || regionEval.status === 'other_region_joint')) {
    const rgnWarn = regionEval.status === 'other_region_joint' ? ` · 타지역(${regionEval.shortLabel})` : '';
    return {
      ...baseMeta,
      status: 'partial_joint',
      ineligibleType: null,
      label: '공동수급 검토',
      reason: `업종 ${matchedCodes.length}/${totalReq} 보유 · 부족(${missingCodes.map(m => `[${m.code}] ${m.name}`).join(', ')}) — 공동수급(${jointMthd}) 검토${rgnWarn}`
    };
  }

  // (E) 미보유 필수 업종 포함 -> 지원 불가
  return {
    ...baseMeta,
    status: 'ineligible',
    ineligibleType: 'license',
    label: '지원 불가',
    reason: `미보유 필수 업종: ${missingCodes.map(m => m.code ? `[${m.code}] ${m.name}` : m.name).join(', ')}`
  };
}

module.exports = {
  COMPANY_PROFILE,
  COMPANY_LICENSES,
  COMPANY_DIRECT_PRODUCTS,
  COMPANY_LICENSE_CODE_SET,
  evaluateRegionForCompany,
  evaluateCompanyEligibility
};
