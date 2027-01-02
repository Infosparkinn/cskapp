import type { Branch, BranchId } from '../types';
import { BRANCHES } from './db';

export type InstituteBrand = 'csk' | 'infospark';

export interface PortalContext {
  isStudentPortal: boolean;
  brand: InstituteBrand | null;
  branchId: BranchId | null;
}

export interface BrandMeta {
  id: InstituteBrand;
  name: string;
  shortName: string;
  subtitle: string;
  city: string;
  defaultBranchId: BranchId;
  branchIds: BranchId[];
  branches: Branch[];
  headOfficeAddress: string;
  phone: string;
  logoFallbackPath: string;
  portalTitle: string;
}

export const PUBLIC_APP_BASE_URL = 'https://infosparkinn.github.io/cskapp/';

const CSK_BRANCH_IDS: BranchId[] = ['dadagapatty', 'kondalampatty', 'ammapet'];
const INFOSPARK_BRANCH_IDS: BranchId[] = ['new_bus_stand'];

export function getBrandFromBranchId(branchId?: BranchId | null): InstituteBrand {
  if (branchId === 'new_bus_stand') return 'infospark';
  return 'csk';
}

export function getBranchesForBrand(brand: InstituteBrand): Branch[] {
  const ids = brand === 'infospark' ? INFOSPARK_BRANCH_IDS : CSK_BRANCH_IDS;
  return BRANCHES.filter(b => ids.includes(b.id));
}

export function getBrandMeta(brand: InstituteBrand, branchId?: BranchId | null): BrandMeta {
  const branches = getBranchesForBrand(brand);
  const specificBranch = branchId ? branches.find(b => b.id === branchId) : undefined;
  const primaryBranch = specificBranch || branches[0];

  if (brand === 'infospark') {
    return {
      id: 'infospark',
      name: 'InfoSpark Innovation Pvt Ltd',
      shortName: 'InfoSpark Innovation',
      subtitle: 'Software Training, AI & Corporate Internships',
      city: 'Salem, Tamil Nadu',
      defaultBranchId: 'new_bus_stand',
      branchIds: INFOSPARK_BRANCH_IDS,
      branches,
      headOfficeAddress: primaryBranch?.address || 'Opp. New Bus Stand, Meyyanur, Salem - 636004, Tamil Nadu',
      phone: primaryBranch?.phone || '+91 94432 11004',
      logoFallbackPath: './infospark-logo.jpg',
      portalTitle: 'InfoSpark Innovation — Student Portal'
    };
  }

  return {
    id: 'csk',
    name: 'CSK Academy',
    shortName: 'CSK Academy',
    subtitle: 'Software Training & Skill Development Institute',
    city: 'Salem, Tamil Nadu',
    defaultBranchId: specificBranch?.id || 'dadagapatty',
    branchIds: CSK_BRANCH_IDS,
    branches,
    headOfficeAddress: primaryBranch?.address || 'No.405, Henry Wolsey Bakery Upstairs, Trichy Main Road, Dadagapatti, Salem-636006, Tamil Nadu',
    phone: primaryBranch?.phone || '+91 94432 11001',
    logoFallbackPath: './logo.png',
    portalTitle: 'CSK Academy — Student Portal'
  };
}

function parseBranchParam(raw: string | null): BranchId | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'dadagapatty' || v === 'csk-ddg' || v === 'ddg') return 'dadagapatty';
  if (v === 'kondalampatty' || v === 'csk-knd' || v === 'knd') return 'kondalampatty';
  if (v === 'ammapet' || v === 'csk-amp' || v === 'amp') return 'ammapet';
  if (v === 'new_bus_stand' || v === 'inf-nbs' || v === 'nbs' || v === 'infospark') return 'new_bus_stand';
  return null;
}

function parseBrandParam(raw: string | null): InstituteBrand | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'infospark' || v === 'info' || v === 'isp' || v === 'inf') return 'infospark';
  if (v === 'csk' || v === 'cskacademy' || v === 'csk_academy') return 'csk';
  return null;
}

/**
 * Resolves Student Portal & Institute Brand from any supported URL shape:
 *   - ?portal=student&brand=csk | infospark
 *   - ?portal=student&branch=dadagapatty | kondalampatty | ammapet | new_bus_stand
 *   - #/student/csk | #/student/infospark | #/student
 *   - /cskapp/student/csk | /cskapp/student/infospark | /cskapp/student
 */
export function getPortalContextFromLocation(
  pathname: string = '',
  search: string = '',
  hash: string = ''
): PortalContext {
  const pathLower = (pathname || '').toLowerCase();
  const hashLower = (hash || '').toLowerCase();
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const portalParam = (params.get('portal') || params.get('role') || '').trim().toLowerCase();
  const branchParam = parseBranchParam(params.get('branch') || params.get('campus'));
  const brandParam = parseBrandParam(params.get('brand') || params.get('institute') || params.get('org'));

  const isStudentPath =
    pathLower.includes('/student') ||
    hashLower.includes('/student') ||
    hashLower === '#student';

  const isStudentPortal = portalParam === 'student' || isStudentPath;

  let brand: InstituteBrand | null = brandParam;
  let branchId: BranchId | null = branchParam;

  if (!brand && branchId) {
    brand = getBrandFromBranchId(branchId);
  }

  if (!brand) {
    if (pathLower.includes('/infospark') || hashLower.includes('infospark')) {
      brand = 'infospark';
      if (!branchId) branchId = 'new_bus_stand';
    } else if (pathLower.includes('/csk-student') || pathLower.includes('/student/csk') || hashLower.includes('/student/csk') || hashLower === '#csk') {
      brand = 'csk';
    }
  }

  if (brand === 'infospark' && !branchId) {
    branchId = 'new_bus_stand';
  }

  return {
    isStudentPortal,
    brand,
    branchId
  };
}

export function readCurrentPortalContext(): PortalContext {
  if (typeof window === 'undefined') {
    return { isStudentPortal: false, brand: null, branchId: null };
  }
  return getPortalContextFromLocation(
    window.location.pathname,
    window.location.search,
    window.location.hash
  );
}

export function getStudentPortalUrls(baseUrl: string = PUBLIC_APP_BASE_URL) {
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return {
    csk: `${cleanBase}?portal=student&brand=csk`,
    infospark: `${cleanBase}?portal=student&brand=infospark`,
    generic: `${cleanBase}?portal=student`,
    dadagapatty: `${cleanBase}?portal=student&branch=dadagapatty`,
    kondalampatty: `${cleanBase}?portal=student&branch=kondalampatty`,
    ammapet: `${cleanBase}?portal=student&branch=ammapet`,
    newBusStand: `${cleanBase}?portal=student&branch=new_bus_stand`,
    main: cleanBase
  };
}

export function buildMainLoginUrl(): string {
  if (typeof window === 'undefined') return PUBLIC_APP_BASE_URL;
  return `${window.location.origin}${window.location.pathname}`;
}

export function getBrandForLoggedInUser(
  role?: string | null,
  branchId?: BranchId | null
): BrandMeta | null {
  if (role !== 'student') return null;
  const brand = getBrandFromBranchId(branchId);
  return getBrandMeta(brand, branchId);
}
