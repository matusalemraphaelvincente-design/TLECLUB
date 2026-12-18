import {
  db,
  doc,
  handleDataApiError,
  OperationType,
  publishWebsiteDraft,
  saveWebsiteDraft,
  serverTimestamp,
  setDoc,
  writeBatch,
} from './dataApi';
import {
  type OrganizationSettings,
  type WebsiteContent,
} from '../types';

export const ORGANIZATION_LOGO = '/assets/aistudio/Luminaries_final__1__587f7bfa.png';
export const HERO_COVER_PHOTO = '/assets/aistudio/Ahor_363cede1.png';
export const HERO_IMAGE = HERO_COVER_PHOTO;
export const DEFAULT_ORG_SETTINGS: OrganizationSettings = {
  organizationName: 'The Luminaries',
  institutionSubtitle: 'School of Saint Matthias, Inc. — Tumauini, Isabela',
  heroGreeting: 'Welcome, Matthiasians',
  tagline: 'Driven by Skill. Defined by Leadership.',
  mission:
    'To cultivate disciplined scholars, ethical student leaders, and technical innovators through collaborative governance, transparent stewardship, and community-centered academic initiatives.',
  vision:
    'An empowered academic fellowship recognized for principled leadership, measurable civic impact, and institutional excellence across every graduating cohort.',
  aboutSummary:
    'A public window into The Luminaries — browse our accomplishments, officers, announcements and news freely. Sign in only when you are ready to participate.',
  history: '',
  coreValues: '',
  showcaseDescription: 'Activities, featured programs, and verified accomplishments.',
  newsDescription: 'Official announcements and public memoranda from the Secretariat.',
  heroImageUrl: HERO_IMAGE,
  coverPhotoUrl: HERO_COVER_PHOTO,
  logoUrl: '',
  contactEmail: 'secretariat@theluminaries.edu',
  contactPhone: '+63 (78) 284-9100',
  officeLocation: 'School of Saint Matthias, Inc. — Tumauini, Isabela',
  officeHours: 'Monday to Friday · 8:00 AM – 5:00 PM',
  academicTerm: 'Academic Year 2026–2027',
  allowPublicRegistration: true,
  defaultPollDurationDays: 7,
  announcementCategories: ['General', 'Governance', 'Academic', 'Events', 'Finance', 'Operations'],
  displayFont: 'Crimson Pro',
  bodyFont: 'Atkinson Hyperlegible',
  themePreset: 'emerald',
  accentColor: '#059669',
  cornerStyle: 'refined',
  typeScale: 'standard',
  enable3DShowcase: true,
  threeDModelStyle: 'gear_crest',
  threeDMetalFinish: 'brushed_gold',
  threeDModelUrl: '',
  enableCard3DTilt: true,
  showShowcaseSection: true,
  showDirectorySection: true,
  showAnnouncementsSection: true,
  showStoriesSection: false,
  showDocumentsSection: false,
  showFinancialHighlightsSection: false,
  seeded: false,
  updatedBy: 'system',
};

export async function seedOrganizationWorkspace(actorUid: string, actorName: string): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  // 1. Initial Active Poll + Tallies
  const pollId = 'poll_spring_focus_2027';
  const pollOptions = [
    { id: 'opt_research', label: 'Interdisciplinary Research Grant Expansion', description: 'Allocate 40% of discretionary surplus to student research prototypes.' },
    { id: 'opt_mentorship', label: 'Freshman Scholar Mentorship Academy', description: 'Fund peer-tutoring fellowships and study hall resources.' },
    { id: 'opt_outreach', label: 'Regional Civic Leadership Summit', description: 'Host partner schools for an annual leadership & debate forum.' },
  ];

  batch.set(doc(db, 'polls', pollId), {
    title: 'Spring 2027 Strategic Initiative Allocation',
    description: 'Select the flagship priority initiative to receive primary council funding for the upcoming semester.',
    category: 'Governance',
    status: 'active',
    eligibleRoles: ['principal', 'adviser', 'org_admin', 'officer', 'member'],
    options: pollOptions,
    startAt: '2026-12-10',
    endAt: '2027-02-15',
    totalVotes: 0,
    createdBy: actorUid,
    createdByName: actorName,
    createdAt: now,
    updatedAt: now,
  });

  for (const opt of pollOptions) {
    batch.set(doc(db, 'polls', pollId, 'tallies', opt.id), {
      optionId: opt.id,
      label: opt.label,
      count: 0,
      updatedAt: now,
    });
  }

  // 2. Financial Transactions (4 entries)
  const sampleTransactions = [
    {
      id: 'tx_2026_01',
      title: 'Annual Institutional Endowment & Charter Grant',
      type: 'income',
      amount: 12500,
      category: 'Institutional Grant',
      fundName: 'General Operating Fund',
      referenceNumber: 'FIN-2026-101',
      description: 'Approved annual university allocation for leadership symposia and scholar fellowships.',
      date: '2026-09-15',
      status: 'verified',
      isHighlight: true,
    },
    {
      id: 'tx_2026_02',
      title: 'Academic Leadership Symposium Venue & Print Materials',
      type: 'expense',
      amount: 2450,
      category: 'Events & Symposia',
      fundName: 'General Operating Fund',
      referenceNumber: 'FIN-2026-102',
      description: 'Printed colloquium programs, badge credentials, and auditorium audio support.',
      date: '2026-10-16',
      status: 'verified',
      isHighlight: true,
    },
    {
      id: 'tx_2026_03',
      title: 'Alumni Patronage Scholarship Contribution',
      type: 'income',
      amount: 4200,
      category: 'Patronage & Dues',
      fundName: 'Innovation & Research Reserve',
      referenceNumber: 'FIN-2026-103',
      description: 'Alumni cohort contribution earmarked for Applied Systems prototype kits.',
      date: '2026-11-04',
      status: 'verified',
      isHighlight: true,
    },
    {
      id: 'tx_2026_04',
      title: 'Laboratory Instrumentation Calibration & Components',
      type: 'expense',
      amount: 1380,
      category: 'Equipment & Supplies',
      fundName: 'Innovation & Research Reserve',
      referenceNumber: 'FIN-2026-104',
      description: 'Microcontroller kits, digital multimeters, and safety eyewear for research cohorts.',
      date: '2026-11-20',
      status: 'verified',
      isHighlight: false,
    },
  ];

  for (const tx of sampleTransactions) {
    const { id, ...rest } = tx;
    batch.set(doc(db, 'transactions', id), {
      ...rest,
      recordedBy: actorUid,
      recordedByName: actorName,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 3. Inventory Items (4 entries, including 1 low-stock item to showcase alerts)
  const sampleInventory = [
    {
      id: 'inv_badges_01',
      sku: 'LUM-CRD-01',
      name: 'Official Brass Lapel Medallions',
      category: 'Ceremonial',
      quantity: 48,
      unit: 'pieces',
      minThreshold: 20,
      location: 'Founders Hall Cabinet A2',
      condition: 'new',
      notes: 'Reserved for Spring Convocation inductees.',
    },
    {
      id: 'inv_kits_02',
      sku: 'LUM-LAB-04',
      name: 'Embedded Instrumentation Prototyping Kits',
      category: 'Technical Equipment',
      quantity: 6,
      unit: 'kits',
      minThreshold: 10,
      location: 'Applied Innovation Workshop Locker 3',
      condition: 'good',
      notes: 'Below threshold — reorder scheduled before Spring Lab cohort.',
    },
    {
      id: 'inv_folio_03',
      sku: 'LUM-PRT-09',
      name: 'Archival Linen Memorandum Folios',
      category: 'Stationery',
      quantity: 120,
      unit: 'folders',
      minThreshold: 35,
      location: 'Secretariat Supply Shelf B1',
      condition: 'new',
      notes: 'Embossed institutional seal folders for official resolutions.',
    },
    {
      id: 'inv_audio_04',
      sku: 'LUM-AV-02',
      name: 'Wireless Lectern Condenser Microphones',
      category: 'Audio / Visual',
      quantity: 4,
      unit: 'units',
      minThreshold: 2,
      location: 'Secretariat Media Case 1',
      condition: 'good',
      notes: 'Inspected monthly prior to assemblies.',
    },
  ];

  for (const item of sampleInventory) {
    const { id, ...rest } = item;
    batch.set(doc(db, 'inventory', id), {
      ...rest,
      updatedBy: actorUid,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 4. Initial Welcome Notification & Audit Log
  batch.set(doc(db, 'notifications', 'notif_welcome_2026'), {
    title: 'THE LUMINARIES Workspace Initialized',
    message:
      'Official organizational records, directory showcase, active poll, financial ledger, and inventory registry are now live.',
    category: 'system',
    targetRoles: ['principal', 'adviser', 'org_admin', 'officer', 'member'],
    targetUid: '',
    linkModule: 'overview',
    createdBy: actorUid,
    createdAt: now,
  });

  batch.set(doc(db, 'activityLogs', 'log_init_workspace'), {
    actorUid,
    actorName,
    actorRole: 'principal',
    action: 'INITIALIZE_WORKSPACE',
    module: 'settings',
    targetId: 'organization',
    summary: 'Initialized official organizational workspace baseline records.',
    createdAt: now,
  });

  try {
    await batch.commit();
    const {
      allowPublicRegistration: _allowPublicRegistration,
      defaultPollDurationDays: _defaultPollDurationDays,
      seeded: _seeded,
      updatedBy: _updatedBy,
      ...websiteSettings
    } = DEFAULT_ORG_SETTINGS;
    const websiteContent: WebsiteContent = {
      settings: websiteSettings,
      activities: [],
      announcements: [],
      directory: [],
      stories: [],
      documents: [],
      financialHighlights: [],
      navigation: [
        { id: 'home', label: 'Home', href: '#top', visible: true },
        { id: 'about', label: 'About', href: '#about', visible: true },
        { id: 'directory', label: 'Officers', href: '#directory', visible: true },
        { id: 'announcements', label: 'News', href: '#announcements', visible: true },
        { id: 'showcase', label: 'Explore', href: '#showcase', visible: true },
        { id: 'governance', label: 'Constitution & Bylaws', href: '#constitution-bylaws', visible: true },
        { id: 'contact', label: 'Contact', href: '#contact', visible: true },
      ],
      footerText: `© ${new Date().getFullYear()} ${DEFAULT_ORG_SETTINGS.organizationName}. All rights reserved.`,
    };
    await saveWebsiteDraft(websiteContent);
    await publishWebsiteDraft();
    await setDoc(doc(db, 'settings', 'organization'), {
      seeded: true,
      updatedAt: serverTimestamp(),
      updatedBy: actorUid,
    }, { merge: true });
  } catch (error) {
    handleDataApiError(error, OperationType.WRITE, 'workspace_seed_batch');
    throw error;
  }
}
