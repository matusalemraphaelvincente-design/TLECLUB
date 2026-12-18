import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canManageWebsite,
  canReadCollection,
  canReadDocument,
  validatePath,
  validateVoteBatch,
  validateWrite,
  type ApiSession,
} from './dataApi';

const member: ApiSession = {
  uid: 'member-1',
  username: 'member',
  authVersion: 0,
  isAdmin: false,
  profile: {
    role: 'member',
    membershipStatus: 'active',
    officerPermissions: [],
    displayName: 'Member One',
  },
};

test('data API rejects access to credential and session collections', () => {
  assert.throws(() => validatePath('authCredentials/admin', true));
  assert.equal(canReadCollection(member, ['authSessions'], []), false);
});

test('ordinary members cannot list private user profiles or read another profile', () => {
  assert.equal(canReadCollection(member, ['users'], []), false);
  assert.equal(canReadDocument(member, ['users', 'member-2'], { role: 'member' }), false);
});

test('membership managers cannot read pending requests reserved for the configured administrator', () => {
  const memberManager: ApiSession = {
    ...member,
    profile: {
      ...member.profile,
      role: 'officer',
      officerPermissions: ['members'],
    },
  };
  assert.equal(
    canReadDocument(memberManager, ['users', 'applicant-1'], { membershipStatus: 'pending' }),
    false,
  );
  assert.equal(
    canReadDocument(memberManager, ['users', 'member-2'], { membershipStatus: 'active' }),
    true,
  );
});

test('self-service profile creation cannot grant approval or administrator rights', () => {
  const applicantSession = { ...member, profile: null };
  assert.throws(() =>
    validateWrite(
      applicantSession,
      {
        operation: 'set',
        path: 'users/member-1',
        data: {
          uid: 'member-1',
          username: 'member',
          authVersion: 0,
          displayName: 'Member One',
          role: 'principal',
          membershipStatus: 'active',
          officerPosition: '',
          officerPermissions: [],
          department: 'Engineering',
          yearLevel: 'First year',
          phone: '',
          bio: '',
        },
      },
      ['users', 'member-1'],
      undefined,
    ),
  );
});

test('member-management permission cannot be used to promote the manager themself', () => {
  const memberManager: ApiSession = {
    ...member,
    profile: {
      ...member.profile,
      role: 'officer',
      officerPermissions: ['members'],
    },
  };
  assert.throws(() =>
    validateWrite(
      memberManager,
      {
        operation: 'update',
        path: 'users/member-1',
        data: { role: 'org_admin', membershipStatus: 'active' },
      },
      ['users', 'member-1'],
      memberManager.profile || undefined,
    ),
  );
});

test('ordinary members can only create their own notification receipts', () => {
  assert.doesNotThrow(() =>
    validateWrite(
      member,
      {
        operation: 'set',
        path: 'users/member-1/readNotifications/notif-1',
        data: { notificationId: 'notif-1', readAt: { __op: 'serverTimestamp' } },
      },
      ['users', 'member-1', 'readNotifications', 'notif-1'],
      undefined,
    ),
  );
  assert.throws(() =>
    validateWrite(
      member,
      {
        operation: 'set',
        path: 'users/member-2/readNotifications/notif-1',
        data: { notificationId: 'notif-1', readAt: { __op: 'serverTimestamp' } },
      },
      ['users', 'member-2', 'readNotifications', 'notif-1'],
      undefined,
    ),
  );
});

test('voting requires one atomic ballot, poll increment, and selected tally increment', () => {
  const operations = [
    {
      operation: 'set' as const,
      path: 'polls/poll-1/ballots/member-1',
      data: { voterUid: member.uid, optionId: 'option-1' },
    },
    {
      operation: 'update' as const,
      path: 'polls/poll-1',
      data: { totalVotes: { __op: 'increment', amount: 1 } },
    },
    {
      operation: 'update' as const,
      path: 'polls/poll-1/tallies/option-1',
      data: { count: { __op: 'increment', amount: 1 } },
    },
  ];
  assert.equal(validateVoteBatch(member, operations), true);
  assert.throws(() =>
    validateVoteBatch(member, [
      { ...operations[0], path: 'polls/poll-1/ballots/member-2' },
      operations[1],
      operations[2],
    ]),
  );
});

test('only approved website administrators or explicitly permitted advisers receive website access', () => {
  const principalSession: ApiSession = {
    ...member,
    uid: 'principal-1',
    isAdmin: true,
    profile: { ...member.profile, role: 'principal', membershipStatus: 'active' },
  };
  const adviser: ApiSession = {
    ...member,
    profile: { ...member.profile, role: 'adviser', membershipStatus: 'active' },
  };
  const permittedAdviser: ApiSession = {
    ...adviser,
    profile: { ...adviser.profile, officerPermissions: ['website'] },
  };
  const organizationAdmin: ApiSession = {
    ...member,
    profile: { ...member.profile, role: 'org_admin', membershipStatus: 'active' },
  };
  assert.equal(canManageWebsite(principalSession), true);
  assert.equal(canManageWebsite(permittedAdviser), true);
  assert.equal(canManageWebsite(adviser), false);
  assert.equal(canManageWebsite(organizationAdmin), true);
  assert.equal(canManageWebsite(member), false);
});

test('only the configured administrator can grant website access to an adviser', () => {
  const principalSession: ApiSession = {
    ...member,
    uid: 'principal-1',
    isAdmin: true,
    profile: { ...member.profile, role: 'principal', membershipStatus: 'active' },
  };
  assert.doesNotThrow(() =>
    validateWrite(
      principalSession,
      {
        operation: 'update',
        path: 'users/adviser-1',
        data: {
          role: 'adviser',
          officerPermissions: ['announcements', 'members', 'voting', 'finance', 'inventory', 'settings', 'website'],
        },
      },
      ['users', 'adviser-1'],
      { role: 'adviser', membershipStatus: 'active' },
    ),
  );
  assert.throws(() =>
    validateWrite(
      member,
      {
        operation: 'update',
        path: 'users/adviser-1',
        data: { officerPermissions: ['website'] },
      },
      ['users', 'adviser-1'],
      { role: 'adviser', membershipStatus: 'active' },
    ),
  );
});

test('generic data writes cannot bypass website drafts, even for an authenticated member manager', () => {
  const memberManager: ApiSession = {
    ...member,
    profile: { ...member.profile, role: 'officer', officerPermissions: ['announcements', 'members'] },
  };
  for (const [path, data] of [
    ['announcements/notice-1', { title: 'Updated notice' }],
    ['activities/activity-1', { title: 'Updated showcase' }],
    ['directory/member-1', { avatarUrl: '/photos/new.png' }],
    ['settings/organization', { heroGreeting: 'A new greeting', updatedBy: memberManager.uid }],
  ] as const) {
    assert.throws(() =>
      validateWrite(
        memberManager,
        { operation: 'update', path, data },
        path.split('/'),
        {},
      ),
    );
  }
});

test('principal website changes cannot bypass draft publication through organization settings', () => {
  const principalSession: ApiSession = {
    ...member,
    uid: 'principal-1',
    isAdmin: true,
    profile: { ...member.profile, role: 'principal', membershipStatus: 'active' },
  };
  assert.throws(() =>
    validateWrite(
      principalSession,
      {
        operation: 'update',
        path: 'settings/organization',
        data: {
          heroGreeting: 'Unpublished bypass attempt',
          updatedBy: principalSession.uid,
        },
      },
      ['settings', 'organization'],
      {},
    ),
  );
  assert.doesNotThrow(() =>
    validateWrite(
      principalSession,
      {
        operation: 'update',
        path: 'settings/organization',
        data: {
          defaultPollDurationDays: 14,
          updatedBy: principalSession.uid,
        },
      },
      ['settings', 'organization'],
      {},
    ),
  );
});

test('public website collections never expose draft or hidden records', () => {
  const approvedMember = { ...member };
  assert.equal(
    canReadDocument(member, ['websiteStories', 'story-1'], {
      status: 'draft',
      visibility: 'hidden',
    }),
    false,
  );
  assert.equal(
    canReadDocument(member, ['websiteStories', 'story-2'], {
      status: 'published',
      visibility: 'public',
      publishedAt: `${new Date().getUTCFullYear() - 1}-01-01`,
    }),
    true,
  );
  assert.equal(
    canReadDocument(member, ['publicDocuments', 'bylaws'], { visibility: 'hidden' }),
    false,
  );
  assert.equal(
    canReadDocument(member, ['financialHighlights', 'ledger-1'], { visible: false }),
    false,
  );
  assert.equal(
    canReadDocument(approvedMember, ['announcements', 'notice-1'], {
      visibility: 'public',
      status: 'draft',
    }),
    false,
  );
  assert.equal(
    canReadDocument(approvedMember, ['announcements', 'notice-2'], {
      visibility: 'public',
      status: 'published',
      publishedAt: '2099-12-31',
    }),
    false,
  );
  assert.equal(
    canReadDocument(approvedMember, ['activities', 'activity-1'], {
      visibility: 'internal',
    }),
    false,
  );
});

test('only website managers can read unpublished website-facing records', () => {
  const principalSession: ApiSession = {
    ...member,
    uid: 'principal-1',
    isAdmin: true,
    profile: { ...member.profile, role: 'principal', membershipStatus: 'active' },
  };
  assert.equal(
    canReadDocument(member, ['announcements', 'notice-1'], {
      visibility: 'public',
      status: 'draft',
    }),
    false,
  );
  assert.equal(
    canReadDocument(principalSession, ['announcements', 'notice-1'], {
      visibility: 'internal',
      status: 'draft',
    }),
    true,
  );
  assert.equal(
    canReadDocument(member, ['directory', 'inactive-member'], {
      membershipStatus: 'inactive',
    }),
    false,
  );
  assert.equal(
    canReadDocument(member, ['directory', 'active-member'], {
      membershipStatus: 'active',
    }),
    true,
  );
  assert.equal(
    canReadDocument(principalSession, ['directory', 'inactive-member'], {
      membershipStatus: 'inactive',
    }),
    true,
  );
});
