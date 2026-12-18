import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from '../../lib/dataApi';
import { CheckCircle2, Lock, Plus, Trash2, Vote, X } from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { dispatchNotification, recordActivityLog } from '../../lib/audit';
import { useAuth } from '../../context/AuthContext';
import {
  type BallotRecord,
  formatTimestamp,
  hasModuleWritePermission,
  isLeadershipRole,
  type PollItem,
  type PollOption,
  type PollTally,
  ROLE_LABELS,
  UserRole,
} from '../../types';
import { PollResultsChart } from '../Charts';

const VOTING_ROLES: Exclude<UserRole, UserRole.PENDING>[] = [
  UserRole.PRINCIPAL,
  UserRole.ADVISER,
  UserRole.ORG_ADMIN,
  UserRole.OFFICER,
  UserRole.MEMBER,
];

export function VotingModule() {
  const { profile, orgSettings } = useAuth();
  const canManagePolls = hasModuleWritePermission(profile, 'voting');
  const canAuditBallots = isLeadershipRole(profile?.role);

  const [polls, setPolls] = useState<PollItem[]>([]);
  const [talliesByPoll, setTalliesByPoll] = useState<Record<string, PollTally[]>>({});
  const [myBallots, setMyBallots] = useState<Record<string, BallotRecord>>({});
  const [selectedChoice, setSelectedChoice] = useState<Record<string, string>>({});
  const [auditPollId, setAuditPollId] = useState<string | null>(null);
  const [auditBallots, setAuditBallots] = useState<BallotRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submittingPollId, setSubmittingPollId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed'>('all');

  // Create Poll modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [pollTitle, setPollTitle] = useState('');
  const [pollDesc, setPollDesc] = useState('');
  const [pollCategory, setPollCategory] = useState('Governance');
  const [startAt, setStartAt] = useState(new Date().toISOString().slice(0, 10));
  const [endAt, setEndAt] = useState(
    new Date(Date.now() + orgSettings.defaultPollDurationDays * 86400000).toISOString().slice(0, 10),
  );
  const [eligibleRoles, setEligibleRoles] = useState<Exclude<UserRole, UserRole.PENDING>[]>(VOTING_ROLES);
  const [optionInputs, setOptionInputs] = useState<string[]>(['', '']);
  const [creating, setCreating] = useState(false);
  const [voteError, setVoteError] = useState('');

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadPolls = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'polls'), limit(30)));
      const loadedPolls = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PollItem, 'id'>) }));

      // Automatically close expired polls if authorized manager is viewing
      for (const p of loadedPolls) {
        if (p.status === 'active' && p.endAt && p.endAt < todayStr && canManagePolls) {
          await updateDoc(doc(db, 'polls', p.id), {
            status: 'closed',
            updatedAt: serverTimestamp(),
          });
          p.status = 'closed';
        }
      }

      setPolls(loadedPolls);

      const tallyMap: Record<string, PollTally[]> = {};
      const ballotMap: Record<string, BallotRecord> = {};

      await Promise.all(
        loadedPolls.map(async (poll) => {
          const [tallySnap, myBallotSnap] = await Promise.all([
            getDocs(query(collection(db, 'polls', poll.id, 'tallies'), limit(20))),
            getDoc(doc(db, 'polls', poll.id, 'ballots', profile.uid)),
          ]);
          tallyMap[poll.id] = tallySnap.docs.map((t) => t.data() as PollTally);
          if (myBallotSnap.exists()) {
            ballotMap[poll.id] = {
              id: myBallotSnap.id,
              ...(myBallotSnap.data() as Omit<BallotRecord, 'id'>),
            };
          }
        }),
      );

      setTalliesByPoll(tallyMap);
      setMyBallots(ballotMap);
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, 'polls');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPolls();
  }, [profile?.uid]);

  const filteredPolls = useMemo(() => {
    return polls.filter((p) => {
      const effectiveStatus = p.endAt && p.endAt < todayStr ? 'closed' : p.status;
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) return false;
      return true;
    });
  }, [polls, statusFilter, todayStr]);

  const handleCastBallot = async (poll: PollItem) => {
    if (!profile) return;
    setVoteError('');
    const optionId = selectedChoice[poll.id];
    const opt = poll.options.find((o) => o.id === optionId);
    if (!opt) {
      setVoteError('Please select a ballot option before submitting.');
      return;
    }
    if (poll.status !== 'active' || (poll.endAt && poll.endAt < todayStr)) {
      setVoteError('This poll has closed and is no longer accepting ballots.');
      return;
    }
    if (!poll.eligibleRoles.includes(profile.role as Exclude<UserRole, UserRole.PENDING>)) {
      setVoteError('Your current organizational role is not eligible for this poll.');
      return;
    }

    setSubmittingPollId(poll.id);
    try {
      const batch = writeBatch(db);
      const ballotRef = doc(db, 'polls', poll.id, 'ballots', profile.uid);
      const pollRef = doc(db, 'polls', poll.id);
      const tallyRef = doc(db, 'polls', poll.id, 'tallies', opt.id);

      batch.set(ballotRef, {
        voterUid: profile.uid,
        voterName: profile.displayName,
        optionId: opt.id,
        optionLabel: opt.label,
        castAt: serverTimestamp(),
      });
      batch.update(pollRef, {
        totalVotes: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(tallyRef, {
        count: increment(1),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await recordActivityLog(
        profile,
        'CAST_BALLOT',
        'voting',
        poll.id,
        `Submitted verified ballot in "${poll.title}"`,
      );
      await loadPolls();
    } catch (error) {
      handleDataApiError(error, OperationType.WRITE, `polls/${poll.id}/ballots/${profile.uid}`);
    } finally {
      setSubmittingPollId(null);
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanOptions: PollOption[] = optionInputs
      .map((label, idx) => ({
        id: `opt_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim().slice(0, 200),
        description: '',
      }))
      .filter((o) => o.label.length > 0);

    if (!pollTitle.trim() || cleanOptions.length < 2) {
      setVoteError('Provide a poll title and at least two non-empty options.');
      return;
    }

    setCreating(true);
    setVoteError('');
    try {
      const pollId = `poll_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'polls', pollId), {
        title: pollTitle.trim().slice(0, 200),
        description: pollDesc.trim().slice(0, 2000),
        category: pollCategory,
        status: 'active',
        eligibleRoles,
        options: cleanOptions,
        startAt,
        endAt,
        totalVotes: 0,
        createdBy: profile.uid,
        createdByName: profile.displayName,
        createdAt: now,
        updatedAt: now,
      });

      for (const opt of cleanOptions) {
        batch.set(doc(db, 'polls', pollId, 'tallies', opt.id), {
          optionId: opt.id,
          label: opt.label,
          count: 0,
          updatedAt: now,
        });
      }

      await batch.commit();
      await dispatchNotification(profile.uid, {
        title: `New Poll Open: ${pollTitle.trim()}`,
        message: `Voting is open through ${endAt}. Cast your ballot in the Voting & Polling module.`,
        category: 'voting',
        targetRoles: eligibleRoles,
        linkModule: 'voting',
      });
      await recordActivityLog(
        profile,
        'CREATE_POLL',
        'voting',
        pollId,
        `Created poll "${pollTitle.trim()}" (${cleanOptions.length} options)`,
      );

      setCreateOpen(false);
      setPollTitle('');
      setPollDesc('');
      setOptionInputs(['', '']);
      await loadPolls();
    } catch (error) {
      handleDataApiError(error, OperationType.CREATE, 'polls');
    } finally {
      setCreating(false);
    }
  };

  const handleClosePollNow = async (poll: PollItem) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'polls', poll.id), {
        status: poll.status === 'active' ? 'closed' : 'active',
        updatedAt: serverTimestamp(),
      });
      await recordActivityLog(
        profile,
        poll.status === 'active' ? 'CLOSE_POLL' : 'REOPEN_POLL',
        'voting',
        poll.id,
        `${poll.status === 'active' ? 'Closed' : 'Reopened'} poll "${poll.title}"`,
      );
      await loadPolls();
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `polls/${poll.id}`);
    }
  };

  const openAuditHistory = async (pollId: string) => {
    setAuditPollId(pollId);
    try {
      const snap = await getDocs(
        query(collection(db, 'polls', pollId, 'ballots'), orderBy('castAt', 'desc'), limit(100)),
      );
      setAuditBallots(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BallotRecord, 'id'>) })),
      );
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, `polls/${pollId}/ballots`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-lg self-start">
          {(['all', 'active', 'closed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {st === 'all' ? 'All Polls' : st}
            </button>
          ))}
        </div>

        {canManagePolls && (
          <button
            type="button"
            onClick={() => {
              setVoteError('');
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Poll / Election
          </button>
        )}
      </div>

      {voteError && (
        <div className="p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
          {voteError}
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center bg-white border border-stone-200 rounded-xl text-sm text-slate-500">
          Loading polls and ballot tallies...
        </div>
      ) : filteredPolls.length === 0 ? (
        <div className="p-12 text-center bg-white border border-stone-200 rounded-xl">
          <Vote className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-600">No organizational polls found.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredPolls.map((poll) => {
            const isExpired = Boolean(poll.endAt && poll.endAt < todayStr);
            const effectiveClosed = poll.status !== 'active' || isExpired;
            const userBallot = myBallots[poll.id];
            const isEligible =
              profile &&
              poll.eligibleRoles.includes(profile.role as Exclude<UserRole, UserRole.PENDING>);
            const tallies = talliesByPoll[poll.id] || [];
            const chartData = poll.options.map((o) => {
              const found = tallies.find((t) => t.optionId === o.id);
              return {
                optionId: o.id,
                label: o.label,
                count: found?.count ?? 0,
              };
            });

            return (
              <div key={poll.id} className="bg-white border border-stone-200 rounded-xl p-6">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-5 border-b border-stone-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
                      <span
                        className={`font-semibold uppercase tracking-wide ${
                          effectiveClosed ? 'text-slate-500' : 'text-emerald-700'
                        }`}
                      >
                        {effectiveClosed ? 'Closed' : 'Active Ballot'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{poll.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {poll.startAt} to {poll.endAt}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{poll.totalVotes} Total Votes</span>
                    </div>
                    <h3 className="text-xl font-serif font-semibold text-slate-900">
                      {poll.title}
                    </h3>
                    {poll.description && (
                      <p className="text-sm text-slate-600 mt-1 max-w-3xl">{poll.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canAuditBallots && (
                      <button
                        type="button"
                        onClick={() => void openAuditHistory(poll.id)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg"
                      >
                        Audit Ballot Log
                      </button>
                    )}
                    {canManagePolls && (
                      <button
                        type="button"
                        onClick={() => void handleClosePollNow(poll)}
                        className="px-3 py-1.5 text-xs font-medium text-amber-800 border border-amber-200 hover:bg-amber-50 rounded-lg"
                      >
                        {poll.status === 'active' ? 'Close Poll' : 'Reopen Poll'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
                  {/* Voting Booth */}
                  <div className="lg:col-span-6 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Official Ballot
                    </h4>

                    {userBallot ? (
                      <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-3">
                        <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">Your ballot is recorded and sealed.</p>
                          <p className="text-xs mt-1">
                            Selection: <strong>{userBallot.optionLabel}</strong> · Duplicate voting is blocked.
                          </p>
                        </div>
                      </div>
                    ) : effectiveClosed ? (
                      <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 text-xs text-slate-600 flex items-center gap-2.5">
                        <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>Voting period has concluded. Final tallies are displayed alongside.</span>
                      </div>
                    ) : !isEligible ? (
                      <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 text-xs text-slate-600 flex items-center gap-2.5">
                        <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>
                          Restricted to:{' '}
                          {poll.eligibleRoles.map((r) => ROLE_LABELS[r]).join(', ')}.
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {poll.options.map((opt) => {
                          const selected = selectedChoice[poll.id] === opt.id;
                          return (
                            <label
                              key={opt.id}
                              className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                                selected
                                  ? 'border-[#1E3A8A] bg-[#1E3A8A]/5'
                                  : 'border-stone-200 hover:border-slate-300'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`poll_${poll.id}`}
                                checked={selected}
                                onChange={() =>
                                  setSelectedChoice((prev) => ({ ...prev, [poll.id]: opt.id }))
                                }
                                className="mt-1 accent-[#1E3A8A]"
                              />
                              <span className="text-sm font-medium text-slate-900">{opt.label}</span>
                            </label>
                          );
                        })}
                        <button
                          type="button"
                          disabled={submittingPollId === poll.id || !selectedChoice[poll.id]}
                          onClick={() => void handleCastBallot(poll)}
                          className="mt-2 px-5 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                        >
                          {submittingPollId === poll.id ? 'Recording Ballot...' : 'Submit Official Ballot'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Results Visualization */}
                  <div className="lg:col-span-6">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
                      Live Tally & Distribution
                    </h4>
                    <PollResultsChart items={chartData} totalVotes={poll.totalVotes} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Poll Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-xl w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-serif font-semibold text-slate-900 mb-4">
              Launch Organizational Poll
            </h3>

            <form onSubmit={handleCreatePoll} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Poll Question / Motion Title</label>
                <input
                  type="text"
                  required
                  value={pollTitle}
                  onChange={(e) => setPollTitle(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Context / Resolution Details</label>
                <textarea
                  rows={2}
                  value={pollDesc}
                  onChange={(e) => setPollDesc(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={pollCategory}
                    onChange={(e) => setPollCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Closing Date</label>
                  <input
                    type="date"
                    required
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">Eligible Voter Roles</label>
                <div className="flex flex-wrap gap-2">
                  {VOTING_ROLES.map((r) => {
                    const active = eligibleRoles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setEligibleRoles((prev) =>
                            prev.includes(r)
                              ? prev.length > 1
                                ? prev.filter((x) => x !== r)
                                : prev
                              : [...prev, r],
                          )
                        }
                        className={`px-3 py-1.5 text-xs rounded-lg border ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-stone-200'
                        }`}
                      >
                        {ROLE_LABELS[r]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Ballot Choices (min 2)</label>
                  {optionInputs.length < 10 && (
                    <button
                      type="button"
                      onClick={() => setOptionInputs((prev) => [...prev, ''])}
                      className="text-xs font-medium text-[#1E3A8A] hover:underline"
                    >
                      + Add Option
                    </button>
                  )}
                </div>
                {optionInputs.map((val, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={val}
                      onChange={(e) =>
                        setOptionInputs((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                      }
                      placeholder={`Choice ${idx + 1}`}
                      className="flex-1 px-3 py-2 text-sm border border-stone-200 rounded-lg"
                    />
                    {optionInputs.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setOptionInputs((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg"
                >
                  {creating ? 'Publishing Poll...' : 'Launch Poll'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit Ballot History Modal */}
      {auditPollId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-6 relative max-h-[85vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setAuditPollId(null)}
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-lg font-serif font-semibold text-slate-900 mb-3">
              Auditable Ballot Ledger
            </h3>
            {auditBallots.length === 0 ? (
              <p className="text-sm text-slate-500 py-6">No ballots recorded for this poll yet.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {auditBallots.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between text-xs gap-3">
                    <div>
                      <p className="font-medium text-slate-900">{b.voterName}</p>
                      <p className="text-slate-500">Voted: {b.optionLabel}</p>
                    </div>
                    <span className="font-mono text-slate-400">{formatTimestamp(b.castAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
