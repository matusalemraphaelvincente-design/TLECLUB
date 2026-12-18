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
  writeBatch,
} from '../../lib/dataApi';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { dispatchNotification, recordActivityLog } from '../../lib/audit';
import { downloadSpreadsheet } from '../../lib/exportUtils';
import { useAuth } from '../../context/AuthContext';
import {
  formatTimestamp,
  hasModuleWritePermission,
  type InventoryItem,
  type InventoryMovement,
  isLeadershipRole,
  UserRole,
} from '../../types';

export function InventoryModule() {
  const { profile } = useAuth();
  const canManage = hasModuleWritePermission(profile, 'inventory');
  const canDelete = isLeadershipRole(profile?.role);

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showLowOnly, setShowLowOnly] = useState(false);

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Technical Equipment');
  const [quantity, setQuantity] = useState('0');
  const [unit, setUnit] = useState('pieces');
  const [minThreshold, setMinThreshold] = useState('5');
  const [location, setLocation] = useState('Founders Hall Supply Room');
  const [condition, setCondition] = useState<InventoryItem['condition']>('good');
  const [notes, setNotes] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Movement modal (Incoming / Release)
  const [moveItem, setMoveItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<'incoming' | 'released'>('incoming');
  const [moveQty, setMoveQty] = useState('1');
  const [moveParty, setMoveParty] = useState('');
  const [moveNotes, setMoveNotes] = useState('');
  const [moveError, setMoveError] = useState('');
  const [savingMove, setSavingMove] = useState(false);

  const loadInventory = async () => {
    setLoading(true);
    try {
      const [invSnap, movSnap] = await Promise.all([
        getDocs(query(collection(db, 'inventory'), limit(100))),
        getDocs(query(collection(db, 'inventoryMovements'), orderBy('createdAt', 'desc'), limit(50))),
      ]);
      setItems(invSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) })));
      setMovements(
        movSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryMovement, 'id'>) })),
      );
    } catch (error) {
      handleDataApiError(error, OperationType.LIST, 'inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInventory();
  }, []);

  const lowStockItems = useMemo(
    () => items.filter((i) => i.quantity <= i.minThreshold),
    [items],
  );

  const filteredItems = useMemo(() => {
    return items.filter((i) => {
      if (showLowOnly && i.quantity > i.minThreshold) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          i.name.toLowerCase().includes(q) ||
          i.sku.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, showLowOnly, search]);

  const openCreateItem = () => {
    setEditingItem(null);
    setSku(`LUM-${String(items.length + 101)}`);
    setName('');
    setCategory('Technical Equipment');
    setQuantity('10');
    setUnit('units');
    setMinThreshold('5');
    setLocation('Founders Hall Supply Room');
    setCondition('new');
    setNotes('');
    setItemModalOpen(true);
  };

  const openEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setSku(item.sku);
    setName(item.name);
    setCategory(item.category);
    setQuantity(String(item.quantity));
    setUnit(item.unit);
    setMinThreshold(String(item.minThreshold));
    setLocation(item.location);
    setCondition(item.condition);
    setNotes(item.notes);
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !name.trim() || !sku.trim()) return;
    setSavingItem(true);
    try {
      const qtyNum = Math.max(0, Number(quantity) || 0);
      const minNum = Math.max(0, Number(minThreshold) || 0);
      if (editingItem) {
        await updateDoc(doc(db, 'inventory', editingItem.id), {
          sku: sku.trim().slice(0, 40),
          name: name.trim().slice(0, 160),
          category: category.trim().slice(0, 80),
          quantity: qtyNum,
          unit: unit.trim().slice(0, 40),
          minThreshold: minNum,
          location: location.trim().slice(0, 160),
          condition,
          notes: notes.trim().slice(0, 600),
          updatedBy: profile.uid,
          updatedAt: serverTimestamp(),
        });
        await recordActivityLog(
          profile,
          'UPDATE_INVENTORY',
          'inventory',
          editingItem.id,
          `Updated inventory item ${sku}: ${name}`,
        );
      } else {
        const id = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'inventory', id), {
          sku: sku.trim().slice(0, 40),
          name: name.trim().slice(0, 160),
          category: category.trim().slice(0, 80),
          quantity: qtyNum,
          unit: unit.trim().slice(0, 40),
          minThreshold: minNum,
          location: location.trim().slice(0, 160),
          condition,
          notes: notes.trim().slice(0, 600),
          updatedBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await recordActivityLog(
          profile,
          'ADD_INVENTORY',
          'inventory',
          id,
          `Added inventory item ${sku}: ${name} (${qtyNum} ${unit})`,
        );
      }
      setItemModalOpen(false);
      await loadInventory();
    } catch (error) {
      handleDataApiError(error, editingItem ? OperationType.UPDATE : OperationType.CREATE, 'inventory');
    } finally {
      setSavingItem(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !moveItem) return;
    setMoveError('');
    const delta = Math.floor(Number(moveQty) || 0);
    if (delta <= 0) {
      setMoveError('Quantity must be greater than zero.');
      return;
    }
    if (moveType === 'released' && delta > moveItem.quantity) {
      setMoveError(`Cannot release ${delta} ${moveItem.unit}; only ${moveItem.quantity} available.`);
      return;
    }

    setSavingMove(true);
    try {
      const nextQty = moveType === 'incoming' ? moveItem.quantity + delta : moveItem.quantity - delta;
      const moveId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'inventory', moveItem.id), {
        quantity: nextQty,
        updatedBy: profile.uid,
        updatedAt: now,
      });

      batch.set(doc(db, 'inventoryMovements', moveId), {
        itemId: moveItem.id,
        itemName: moveItem.name,
        sku: moveItem.sku,
        type: moveType,
        quantityDelta: moveType === 'incoming' ? delta : -delta,
        previousQuantity: moveItem.quantity,
        newQuantity: nextQty,
        recipientOrSource: moveParty.trim().slice(0, 160) || 'Organizational Operations',
        notes: moveNotes.trim().slice(0, 500),
        recordedBy: profile.uid,
        recordedByName: profile.displayName,
        createdAt: now,
      });

      await batch.commit();

      if (nextQty <= moveItem.minThreshold) {
        await dispatchNotification(profile.uid, {
          title: `Low Stock Alert: ${moveItem.name}`,
          message: `Remaining quantity is ${nextQty} ${moveItem.unit} (minimum threshold: ${moveItem.minThreshold}).`,
          category: 'inventory',
          targetRoles: [UserRole.PRINCIPAL, UserRole.ADVISER, UserRole.ORG_ADMIN, UserRole.OFFICER],
          linkModule: 'inventory',
        });
      }

      await recordActivityLog(
        profile,
        moveType === 'incoming' ? 'INVENTORY_INCOMING' : 'INVENTORY_RELEASED',
        'inventory',
        moveItem.id,
        `${moveType === 'incoming' ? 'Received' : 'Released'} ${delta} ${moveItem.unit} of ${moveItem.name}`,
      );

      setMoveItem(null);
      setMoveParty('');
      setMoveNotes('');
      await loadInventory();
    } catch (error) {
      handleDataApiError(error, OperationType.WRITE, 'inventoryMovements');
    } finally {
      setSavingMove(false);
    }
  };

  const handleDeleteItem = async (item: InventoryItem) => {
    if (!profile) return;
    try {
      await deleteDoc(doc(db, 'inventory', item.id));
      await recordActivityLog(
        profile,
        'DELETE_INVENTORY',
        'inventory',
        item.id,
        `Deleted inventory item ${item.sku}: ${item.name}`,
      );
      await loadInventory();
    } catch (error) {
      handleDataApiError(error, OperationType.DELETE, `inventory/${item.id}`);
    }
  };

  const handleExport = (format: 'csv' | 'tsv') => {
    downloadSpreadsheet(
      `luminaries-inventory.${format}`,
      ['SKU', 'Item Name', 'Category', 'Available Qty', 'Unit', 'Min Threshold', 'Location', 'Condition'],
      filteredItems.map((i) => [
        i.sku,
        i.name,
        i.category,
        i.quantity,
        i.unit,
        i.minThreshold,
        i.location,
        i.condition,
      ]),
      format,
    );
  };

  return (
    <div className="space-y-6">
      {/* Low Stock Banner */}
      {lowStockItems.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900">
              <p className="font-semibold">
                {lowStockItems.length} inventory {lowStockItems.length === 1 ? 'item is' : 'items are'} at or below minimum stock threshold
              </p>
              <p className="mt-0.5">
                {lowStockItems.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowLowOnly((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium text-amber-900 border border-amber-300 bg-white rounded-lg whitespace-nowrap self-start sm:self-auto"
          >
            {showLowOnly ? 'Show All Stock' : 'Filter Low Stock'}
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, item, category..."
              className="pl-9 pr-3.5 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4] w-64"
            />
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredItems.length} items tracked
          </span>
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
          {canManage && (
            <button
              type="button"
              onClick={openCreateItem}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Inventory Item
            </button>
          )}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-[#F8F7F4] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">SKU & Item</th>
                <th className="py-3 px-4">Category & Location</th>
                <th className="py-3 px-4 text-right">Available</th>
                <th className="py-3 px-4">Condition</th>
                {canManage && <th className="py-3 px-4 text-right">Operations</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Loading inventory registry...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No inventory items found.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isLow = item.quantity <= item.minThreshold;
                  return (
                    <tr key={item.id} className="hover:bg-[#F8F7F4]/60">
                      <td className="py-3 px-4">
                        <p className="font-mono text-xs text-slate-500">{item.sku}</p>
                        <p className="font-medium text-slate-900">{item.name}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <p className="font-medium text-slate-800">{item.category}</p>
                        <p>{item.location}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span
                          className={`font-semibold ${isLow ? 'text-amber-800' : 'text-slate-900'}`}
                        >
                          {item.quantity} {item.unit}
                        </span>
                        <p className="text-[11px] text-slate-400">
                          Min: {item.minThreshold}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-600">
                        {item.condition}
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setMoveItem(item);
                                setMoveType('incoming');
                                setMoveQty('1');
                                setMoveError('');
                              }}
                              title="Record Incoming Supply"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 rounded-lg"
                            >
                              <ArrowDownToLine className="w-3.5 h-3.5" />
                              In
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMoveItem(item);
                                setMoveType('released');
                                setMoveQty('1');
                                setMoveError('');
                              }}
                              title="Release Item"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-900 border border-amber-200 bg-amber-50/50 hover:bg-amber-50 rounded-lg"
                            >
                              <ArrowUpFromLine className="w-3.5 h-3.5" />
                              Out
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditItem(item)}
                              aria-label="Edit item"
                              className="p-1.5 text-slate-600 border border-stone-200 hover:bg-stone-50 rounded-lg"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteItem(item)}
                                aria-label="Delete item"
                                className="p-1.5 text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Movement History */}
      <div className="bg-white border border-stone-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-4">
          Recent Inventory Movements
        </h3>
        {movements.length === 0 ? (
          <p className="text-sm text-slate-500">No incoming or release movements logged yet.</p>
        ) : (
          <div className="divide-y divide-stone-100">
            {movements.slice(0, 10).map((m) => (
              <div
                key={m.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {m.itemName} <span className="font-mono text-slate-400">({m.sku})</span>
                  </p>
                  <p className="text-slate-500">
                    {m.type === 'incoming' ? 'Received from' : 'Released to'}: {m.recipientOrSource} · By{' '}
                    {m.recordedByName}
                  </p>
                </div>
                <div className="text-left sm:text-right font-mono tabular-nums">
                  <span
                    className={
                      m.quantityDelta > 0 ? 'text-emerald-700 font-semibold' : 'text-amber-800 font-semibold'
                    }
                  >
                    {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </span>
                  <span className="text-slate-400 ml-2">
                    ({m.previousQuantity} → {m.newQuantity}) · {formatTimestamp(m.createdAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-serif font-semibold text-slate-900 mb-4">
              {editingItem ? 'Edit Inventory Record' : 'Add Inventory Item'}
            </h3>
            <form onSubmit={handleSaveItem} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU Code</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Item Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min Alert</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Storage Location</label>
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Condition</label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as InventoryItem['condition'])}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white"
                  >
                    <option value="new">New</option>
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                    <option value="maintenance">Maintenance</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 text-xs text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg"
                >
                  {savingItem ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Incoming / Release Movement Modal */}
      {moveItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-md w-full p-6 relative">
            <button
              type="button"
              onClick={() => setMoveItem(null)}
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="text-lg font-serif font-semibold text-slate-900 mb-1">
              {moveType === 'incoming' ? 'Record Incoming Supply' : 'Release Inventory Item'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {moveItem.name} · Current stock:{' '}
              <span className="font-mono font-semibold text-slate-800">
                {moveItem.quantity} {moveItem.unit}
              </span>
            </p>
            {moveError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">
                {moveError}
              </p>
            )}
            <form onSubmit={handleRecordMovement} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity ({moveItem.unit})</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {moveType === 'incoming' ? 'Supplier / Source' : 'Recipient / Committee'}
                </label>
                <input
                  type="text"
                  required
                  value={moveParty}
                  onChange={(e) => setMoveParty(e.target.value)}
                  placeholder={moveType === 'incoming' ? 'University Procurement' : 'Research Committee'}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={moveNotes}
                  onChange={(e) => setMoveNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMoveItem(null)}
                  className="px-4 py-2 text-xs text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMove}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg"
                >
                  {savingMove ? 'Updating...' : 'Confirm Movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
