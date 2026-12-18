import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '../../lib/dataApi';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { dispatchNotification, recordActivityLog } from '../../lib/audit';
import { downloadSpreadsheet } from '../../lib/exportUtils';
import { useAuth } from '../../context/AuthContext';
import {
  type FinancialTransaction,
  formatCurrency,
  hasModuleWritePermission,
  UserRole,
} from '../../types';
import { CategoryBreakdownChart, FinancialTrendChart } from '../Charts';

export function FinanceModule() {
  const { profile } = useAuth();
  const canManageFinance = hasModuleWritePermission(profile, 'finance');
  const canDeleteFinance =
    profile?.role === UserRole.PRINCIPAL || profile?.role === UserRole.ADVISER;

  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [fundFilter, setFundFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [carouselIdx, setCarouselIdx] = useState(0);

  // Add transaction modal
  const [modalOpen, setModalOpen] = useState(false);
  const [txTitle, setTxTitle] = useState('');
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('Institutional Grant');
  const [txFund, setTxFund] = useState('General Operating Fund');
  const [txRef, setTxRef] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txDesc, setTxDesc] = useState('');
  const [txHighlight, setTxHighlight] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadTransactions = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'transactions'), orderBy('date', 'desc'), limit(120)),
      );
      setTransactions(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FinancialTransaction, 'id'>) })),
      );
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, 'transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTransactions();
  }, []);

  const funds = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.fundName))).filter(Boolean),
    [transactions],
  );

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (fundFilter !== 'all' && t.fundName !== fundFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.referenceNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [transactions, typeFilter, fundFilter, search]);

  const summary = useMemo(() => {
    const income = transactions
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + t.amount, 0);
    const expense = transactions
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    return {
      income,
      expense,
      balance: income - expense,
      count: transactions.length,
    };
  }, [transactions]);

  const highlights = useMemo(() => {
    const flagged = transactions.filter((t) => t.isHighlight);
    return flagged.length > 0 ? flagged : transactions.slice(0, 4);
  }, [transactions]);

  const monthlyData = useMemo(() => {
    const map = new Map<string, { income: number; expense: number }>();
    for (const tx of transactions) {
      const month = (tx.date || '').slice(0, 7) || '2026-12';
      const curr = map.get(month) || { income: 0, expense: 0 };
      if (tx.type === 'income') curr.income += tx.amount;
      else curr.expense += tx.amount;
      map.set(month, curr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([label, vals]) => ({ label, ...vals }));
  }, [transactions]);

  const expenseCategories = useMemo(() => {
    const colors = ['#B45309', '#1E3A8A', '#334155', '#0F766E', '#6D28D9'];
    const map = new Map<string, number>();
    for (const tx of transactions.filter((t) => t.type === 'expense')) {
      map.set(tx.category, (map.get(tx.category) || 0) + tx.amount);
    }
    return Array.from(map.entries()).map(([label, value], i) => ({
      label,
      value,
      color: colors[i % colors.length],
    }));
  }, [transactions]);

  const handleRecordTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const numericAmount = Number(txAmount);
    if (!txTitle.trim() || Number.isNaN(numericAmount) || numericAmount <= 0) return;

    setSaving(true);
    try {
      const id = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const refNum =
        txRef.trim() || `FIN-${new Date().getFullYear()}-${String(transactions.length + 101)}`;
      await setDoc(doc(db, 'transactions', id), {
        title: txTitle.trim().slice(0, 180),
        type: txType,
        amount: numericAmount,
        category: txCategory.trim().slice(0, 80),
        fundName: txFund.trim().slice(0, 80),
        referenceNumber: refNum.slice(0, 60),
        description: txDesc.trim().slice(0, 1000),
        date: txDate,
        recordedBy: profile.uid,
        recordedByName: profile.displayName,
        status: 'verified',
        isHighlight: txHighlight,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await dispatchNotification(profile.uid, {
        title: `Financial Ledger Update (${txType === 'income' ? 'Income' : 'Expense'})`,
        message: `${txTitle.trim()} — ${formatCurrency(numericAmount)} recorded under ${txFund}.`,
        category: 'finance',
        targetRoles: [UserRole.PRINCIPAL, UserRole.ADVISER, UserRole.ORG_ADMIN, UserRole.OFFICER],
        linkModule: 'finance',
      });
      await recordActivityLog(
        profile,
        'RECORD_TRANSACTION',
        'finance',
        id,
        `Recorded ${txType} of ${formatCurrency(numericAmount)}: ${txTitle.trim()}`,
      );

      setModalOpen(false);
      setTxTitle('');
      setTxAmount('');
      setTxRef('');
      setTxDesc('');
      await loadTransactions();
    } catch (error) {
      handleDataApiError(error, OperationType.CREATE, 'transactions');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleHighlight = async (tx: FinancialTransaction) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'transactions', tx.id), {
        isHighlight: !tx.isHighlight,
        updatedAt: serverTimestamp(),
      });
      await loadTransactions();
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const handleDeleteTx = async (tx: FinancialTransaction) => {
    if (!profile) return;
    try {
      await deleteDoc(doc(db, 'transactions', tx.id));
      await recordActivityLog(
        profile,
        'DELETE_TRANSACTION',
        'finance',
        tx.id,
        `Removed ledger entry ${tx.referenceNumber}: ${tx.title}`,
      );
      await loadTransactions();
    } catch (error) {
      handleDataApiError(error, OperationType.DELETE, `transactions/${tx.id}`);
    }
  };

  const handleExport = (format: 'csv' | 'tsv') => {
    downloadSpreadsheet(
      `luminaries-financial-ledger.${format}`,
      ['Date', 'Reference', 'Title', 'Type', 'Fund', 'Category', 'Amount', 'Status', 'Recorded By'],
      filtered.map((t) => [
        t.date,
        t.referenceNumber,
        t.title,
        t.type,
        t.fundName,
        t.category,
        t.type === 'income' ? t.amount : -t.amount,
        t.status,
        t.recordedByName,
      ]),
      format,
    );
  };

  return (
    <div className="space-y-6">
      {/* Highlights Carousel + Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-slate-900 text-white rounded-xl p-6 border border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium tracking-wider uppercase text-amber-400">
              Financial Highlights Carousel
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous highlight"
                onClick={() =>
                  setCarouselIdx((i) => (highlights.length ? (i - 1 + highlights.length) % highlights.length : 0))
                }
                className="p-1.5 rounded border border-slate-700 hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next highlight"
                onClick={() =>
                  setCarouselIdx((i) => (highlights.length ? (i + 1) % highlights.length : 0))
                }
                className="p-1.5 rounded border border-slate-700 hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {highlights[carouselIdx] ? (
            <div className="py-2">
              <p className="text-xs font-mono tabular-nums text-slate-400">
                {highlights[carouselIdx].referenceNumber} · {highlights[carouselIdx].fundName}
              </p>
              <h3 className="text-xl font-serif font-medium text-white mt-1">
                {highlights[carouselIdx].title}
              </h3>
              <p className="font-mono tabular-nums text-3xl font-semibold text-amber-300 mt-3">
                {highlights[carouselIdx].type === 'income' ? '+' : '-'}
                {formatCurrency(highlights[carouselIdx].amount)}
              </p>
              <p className="text-xs text-slate-300 mt-2">{highlights[carouselIdx].description}</p>
            </div>
          ) : (
            <p className="text-sm text-slate-400 py-6">No highlighted transactions yet.</p>
          )}

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span>
              {highlights.length ? `${carouselIdx + 1} / ${highlights.length}` : '0 / 0'}
            </span>
            <span>{highlights[carouselIdx]?.date || ''}</span>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between">
            <p className="text-xs text-slate-500">Available Organization Balance</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 my-3">
              {formatCurrency(summary.balance)}
            </p>
            <p className="text-xs text-slate-500">{summary.count} audited entries</p>
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between">
            <p className="text-xs text-slate-500">Total Recorded Income</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 my-3">
              +{formatCurrency(summary.income)}
            </p>
            <p className="text-xs text-slate-500">Grants, dues & patronage</p>
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between">
            <p className="text-xs text-slate-500">Total Disbursements</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-amber-800 my-3">
              -{formatCurrency(summary.expense)}
            </p>
            <p className="text-xs text-slate-500">Events, supplies & operations</p>
          </div>

          <div className="sm:col-span-3 bg-white border border-stone-200 rounded-xl p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Expenditure by Category
            </h4>
            <CategoryBreakdownChart slices={expenseCategories} />
          </div>
        </div>
      </div>

      {/* Trend Chart */}
      <div className="bg-white border border-stone-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-4">
          Cashflow Comparison Over Time
        </h3>
        <FinancialTrendChart data={monthlyData} />
      </div>

      {/* Ledger Toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, category, ref..."
              className="pl-9 pr-3.5 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4] w-56"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
            {(['all', 'income', 'expense'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize ${
                  typeFilter === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <select
            value={fundFilter}
            onChange={(e) => setFundFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="all">All Funds</option>
            {funds.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('tsv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-stone-200 hover:bg-stone-50 rounded-lg"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Google Sheets TSV
          </button>
          {canManageFinance && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Record Transaction
            </button>
          )}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-[#F8F7F4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Date & Ref</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Fund & Category</th>
                <th className="py-3 px-4 text-right">Amount</th>
                {canManageFinance && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Loading financial ledger...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No financial records match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F8F7F4]/60">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                      <p>{tx.date}</p>
                      <p className="text-slate-400">{tx.referenceNumber}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{tx.title}</p>
                      <p className="text-xs text-slate-500 line-clamp-1">{tx.description}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="font-medium text-slate-800">{tx.fundName}</p>
                      <p>{tx.category}</p>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        tx.type === 'income' ? 'text-emerald-700' : 'text-amber-800'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount)}
                    </td>
                    {canManageFinance && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleToggleHighlight(tx)}
                            title="Toggle Highlights Carousel"
                            className={`p-1.5 rounded border ${
                              tx.isHighlight
                                ? 'border-amber-300 bg-amber-50 text-amber-700'
                                : 'border-stone-200 text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteFinance && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTx(tx)}
                              aria-label="Delete transaction"
                              className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-serif font-semibold text-slate-900 mb-4">
              Record Financial Entry
            </h3>
            <form onSubmit={handleRecordTransaction} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as 'income' | 'expense')}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value="income">Income</option>
                    <option value="expense">Expense</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount (USD)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Title</label>
                <input
                  type="text"
                  required
                  value={txTitle}
                  onChange={(e) => setTxTitle(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fund Account</label>
                  <input
                    type="text"
                    required
                    value={txFund}
                    onChange={(e) => setTxFund(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    required
                    value={txCategory}
                    onChange={(e) => setTxCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reference No.</label>
                  <input
                    type="text"
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Audit Notes</label>
                <textarea
                  rows={2}
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={txHighlight}
                  onChange={(e) => setTxHighlight(e.target.checked)}
                />
                Feature in Financial Highlights Carousel
              </label>
              <div className="flex justify-end gap-3 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg"
                >
                  {saving ? 'Recording...' : 'Save Ledger Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
