export enum UserRole {
  PRINCIPAL = 'principal',
  ADVISER = 'adviser',
  ORG_ADMIN = 'org_admin',
  OFFICER = 'officer',
  MEMBER = 'member',
  PENDING = 'pending',
}

export enum MembershipStatus {
  ACTIVE = 'active',
  PENDING = 'pending',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

export type OfficerPermission =
  | 'announcements'
  | 'members'
  | 'voting'
  | 'finance'
  | 'inventory'
  | 'settings'
  | 'website';

export type WorkspaceModule =
  | 'overview'
  | 'announcements'
  | 'membership'
  | 'voting'
  | 'finance'
  | 'inventory'
  | 'notifications'
  | 'settings'
  | 'website';

export interface UserProfile {
  uid: string;
  username: string;
  authVersion: number;
  displayName: string;
  role: UserRole;
  membershipStatus: MembershipStatus;
  officerPosition: string;
  officerPermissions: OfficerPermission[];
  department: string;
  yearLevel: string;
  phone: string;
  bio: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectoryMember {
  id: string;
  fullName: string;
  role: Exclude<UserRole, UserRole.PENDING>;
  officerPosition: string;
  department: string;
  yearLevel: string;
  bio: string;
  membershipStatus: 'active' | 'inactive';
  joinedTerm: string;
  isFeaturedOfficer: boolean;
  avatarUrl: string;
  sortOrder?: number;
  updatedAt?: unknown;
}

export type DisplayFontOption =
  | 'Crimson Pro'
  | 'Playfair Display'
  | 'Cormorant Garamond'
  | 'Fraunces'
  | 'Bodoni Moda'
  | 'Cinzel'
  | 'Plus Jakarta Sans';

export type BodyFontOption =
  | 'Atkinson Hyperlegible'
  | 'Plus Jakarta Sans'
  | 'DM Sans'
  | 'Manrope'
  | 'Public Sans'
  | 'Source Serif 4'
  | 'Lora';

export type ThemePresetOption = 'emerald' | 'alabaster' | 'ivory' | 'oxford' | 'obsidian';
export type CornerStyleOption = 'sharp' | 'refined' | 'soft';
export type TypeScaleOption = 'compact' | 'standard' | 'editorial';
export type ThreeDModelStyleOption = 'gear_crest' | 'torch_crest' | 'astrolabe' | 'monument';
export type ThreeDMetalFinishOption = 'antique_brass' | 'brushed_gold' | 'platinum' | 'oxford_bronze';

export interface ThemeCustomization {
  displayFont: DisplayFontOption;
  bodyFont: BodyFontOption;
  themePreset: ThemePresetOption;
  accentColor: string;
  cornerStyle: CornerStyleOption;
  typeScale: TypeScaleOption;
  enable3DShowcase: boolean;
  threeDModelStyle: ThreeDModelStyleOption;
  threeDMetalFinish: ThreeDMetalFinishOption;
  threeDModelUrl: string;
  enableCard3DTilt: boolean;
  showShowcaseSection: boolean;
  showDirectorySection: boolean;
  showAnnouncementsSection: boolean;
  showStoriesSection: boolean;
  showDocumentsSection: boolean;
  showFinancialHighlightsSection: boolean;
}

export interface OrganizationSettings extends ThemeCustomization {
  organizationName: string;
  institutionSubtitle: string;
  heroGreeting: string;
  tagline: string;
  mission: string;
  vision: string;
  aboutSummary: string;
  history: string;
  coreValues: string;
  showcaseDescription: string;
  newsDescription: string;
  heroImageUrl: string;
  coverPhotoUrl: string;
  logoUrl: string;
  contactEmail: string;
  contactPhone: string;
  officeLocation: string;
  officeHours: string;
  academicTerm: string;
  allowPublicRegistration: boolean;
  defaultPollDurationDays: number;
  announcementCategories: string[];
  seeded: boolean;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  type: 'announcement' | 'memorandum';
  memoNumber: string;
  category: string;
  targetRoles: Exclude<UserRole, UserRole.PENDING>[];
  visibility: 'public' | 'internal';
  status: 'published' | 'archived' | 'draft';
  publishedAt: string;
  imageUrl?: string;
  featured?: boolean;
  sortOrder?: number;
  authorId: string;
  authorName: string;
  authorRole: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityRecord {
  id: string;
  title: string;
  description: string;
  category: string;
  date: string;
  location: string;
  impactMetric: string;
  status: 'upcoming' | 'completed';
  visibility: 'public' | 'internal';
  imageUrl: string;
  featured?: boolean;
  sortOrder?: number;
  leadOfficer: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PollOption {
  id: string;
  label: string;
  description: string;
}

export interface PollItem {
  id: string;
  title: string;
  description: string;
  category: string;
  status: 'active' | 'closed' | 'draft';
  eligibleRoles: Exclude<UserRole, UserRole.PENDING>[];
  options: PollOption[];
  startAt: string;
  endAt: string;
  totalVotes: number;
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PollTally {
  optionId: string;
  label: string;
  count: number;
  updatedAt?: unknown;
}

export interface BallotRecord {
  id: string;
  voterUid: string;
  voterName: string;
  optionId: string;
  optionLabel: string;
  castAt?: unknown;
}

export interface FinancialTransaction {
  id: string;
  title: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  fundName: string;
  referenceNumber: string;
  description: string;
  date: string;
  recordedBy: string;
  recordedByName: string;
  status: 'verified' | 'pending';
  isHighlight: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  minThreshold: number;
  location: string;
  condition: 'new' | 'good' | 'fair' | 'maintenance';
  notes: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryMovement {
  id: string;
  itemId: string;
  itemName: string;
  sku: string;
  type: 'incoming' | 'released' | 'adjustment';
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  recipientOrSource: string;
  notes: string;
  recordedBy: string;
  recordedByName: string;
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: 'announcement' | 'memorandum' | 'membership' | 'voting' | 'finance' | 'inventory' | 'system';
  targetRoles: UserRole[];
  targetUid: string;
  linkModule: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface ActivityLogItem {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  module: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface ContactMessageItem {
  id: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  status: 'unread' | 'reviewed';
  createdAt?: unknown;
}

export type WebsiteSettings = Pick<
  OrganizationSettings,
  | 'organizationName'
  | 'institutionSubtitle'
  | 'heroGreeting'
  | 'tagline'
  | 'mission'
  | 'vision'
  | 'aboutSummary'
  | 'history'
  | 'coreValues'
  | 'showcaseDescription'
  | 'newsDescription'
  | 'heroImageUrl'
  | 'coverPhotoUrl'
  | 'logoUrl'
  | 'contactEmail'
  | 'contactPhone'
  | 'officeLocation'
  | 'officeHours'
  | 'academicTerm'
  | 'announcementCategories'
  | 'displayFont'
  | 'bodyFont'
  | 'themePreset'
  | 'accentColor'
  | 'cornerStyle'
  | 'typeScale'
  | 'enable3DShowcase'
  | 'threeDModelStyle'
  | 'threeDMetalFinish'
  | 'threeDModelUrl'
  | 'enableCard3DTilt'
  | 'showShowcaseSection'
  | 'showDirectorySection'
  | 'showAnnouncementsSection'
  | 'showStoriesSection'
  | 'showDocumentsSection'
  | 'showFinancialHighlightsSection'
>;

export interface WebsiteStory {
  id: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  coverImageUrl: string;
  publishedAt: string;
  status: 'draft' | 'published';
  featured: boolean;
}

export interface WebsiteDocument {
  id: string;
  title: string;
  description: string;
  category: string;
  url: string;
  visibility: 'public' | 'hidden';
}

export interface WebsiteFinancialHighlight {
  id: string;
  title: string;
  description: string;
  amount: number;
  period: string;
  visible: boolean;
}

export interface WebsiteNavigationItem {
  id: string;
  label: string;
  href: string;
  visible: boolean;
}

export interface WebsiteContent {
  settings: WebsiteSettings;
  activities: ActivityRecord[];
  announcements: AnnouncementItem[];
  directory: DirectoryMember[];
  stories: WebsiteStory[];
  documents: WebsiteDocument[];
  financialHighlights: WebsiteFinancialHighlight[];
  navigation: WebsiteNavigationItem[];
  footerText: string;
}

export interface WebsiteContentVersion {
  id: string;
  publishedAt: string;
  publishedBy: string;
  content: WebsiteContent;
}

export interface WebsiteManagementState {
  draft: WebsiteContent | null;
  published: WebsiteContentVersion | null;
  history: Omit<WebsiteContentVersion, 'content'>[];
}

export interface PublicWebsiteContent {
  stories: WebsiteStory[];
  documents: WebsiteDocument[];
  financialHighlights: WebsiteFinancialHighlight[];
  navigation: WebsiteNavigationItem[];
  footerText: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.PRINCIPAL]: 'School Administrator / Principal',
  [UserRole.ADVISER]: 'Organization Adviser',
  [UserRole.ORG_ADMIN]: 'Organization Administrator',
  [UserRole.OFFICER]: 'Executive Officer',
  [UserRole.MEMBER]: 'Active Member',
  [UserRole.PENDING]: 'Pending Applicant',
};

export const OFFICER_PERMISSION_LABELS: Record<OfficerPermission, string> = {
  announcements: 'Announcements & Memoranda',
  members: 'Membership & Directory',
  voting: 'Voting & Polling',
  finance: 'Financial Ledger',
  inventory: 'Inventory & Supplies',
  settings: 'Organization Settings',
  website: 'Website Management',
};

export function isLeadershipRole(role?: UserRole | null): boolean {
  return role === UserRole.PRINCIPAL || role === UserRole.ADVISER || role === UserRole.ORG_ADMIN;
}

export function isApprovedMemberProfile(profile?: UserProfile | null): boolean {
  if (!profile) return false;
  return (
    profile.membershipStatus === MembershipStatus.ACTIVE &&
    profile.role !== UserRole.PENDING
  );
}

export function hasModuleWritePermission(
  profile: UserProfile | null | undefined,
  perm: OfficerPermission,
): boolean {
  if (!profile || profile.membershipStatus !== MembershipStatus.ACTIVE) return false;
  if (isLeadershipRole(profile.role)) return true;
  if (profile.role === UserRole.OFFICER) {
    return profile.officerPermissions.includes(perm);
  }
  return false;
}

export function hasWebsiteManagementPermission(
  profile: UserProfile | null | undefined,
): boolean {
  if (!profile || profile.membershipStatus !== MembershipStatus.ACTIVE) return false;
  if (profile.role === UserRole.PRINCIPAL || profile.role === UserRole.ORG_ADMIN) return true;
  return profile.role === UserRole.ADVISER && profile.officerPermissions.includes('website');
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'string') return ts;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Recent';
}
