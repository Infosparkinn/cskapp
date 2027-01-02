import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  Monitor,
  Book,
  Cpu,
  Armchair,
  Briefcase,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Search,
  Building,
  Filter,
  Edit3,
  Trash2,
  X,
  Save,
  Download,
  MapPin,
  Hash,
  User
} from 'lucide-react';
import { dbService, getTodayDate, downloadCSV } from '../../services/db';
import type { BranchId, InventoryItem } from '../../types';

type InventoryCategory = InventoryItem['category'];
type InventoryCondition = InventoryItem['condition'];

const CATEGORY_OPTIONS: { value: InventoryCategory; label: string }[] = [
  { value: 'pc_hardware', label: 'Lab Computers & Hardware' },
  { value: 'books_kits', label: 'Student Kits & Books' },
  { value: 'electronics', label: 'Projectors, Switches & Routers' },
  { value: 'furniture', label: 'Furniture & Lab Desks' },
  { value: 'office_supplies', label: 'Office Supplies & Misc' }
];

const CONDITION_OPTIONS: { value: InventoryCondition; label: string }[] = [
  { value: 'working', label: 'Working / Active' },
  { value: 'maintenance', label: 'Under Maintenance' },
  { value: 'scrap', label: 'Scrap / Retired' }
];

function getCategoryLabel(cat: InventoryCategory): string {
  return CATEGORY_OPTIONS.find(o => o.value === cat)?.label || cat;
}

function getCategoryIcon(cat: InventoryCategory) {
  switch (cat) {
    case 'pc_hardware':
      return <Monitor className="w-6 h-6" />;
    case 'books_kits':
      return <Book className="w-6 h-6" />;
    case 'electronics':
      return <Cpu className="w-6 h-6" />;
    case 'furniture':
      return <Armchair className="w-6 h-6" />;
    default:
      return <Briefcase className="w-6 h-6" />;
  }
}

function getConditionBadge(condition: InventoryCondition) {
  if (condition === 'working') {
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }
  if (condition === 'maintenance') {
    return 'bg-amber-100 text-amber-800 border-amber-200';
  }
  return 'bg-rose-100 text-rose-800 border-rose-200';
}

interface AssetFormState {
  id?: string;
  itemName: string;
  branchId: BranchId;
  category: InventoryCategory;
  location: string;
  serialNumber: string;
  quantity: number;
  availableQuantity: number;
  maintenanceQuantity: number;
  condition: InventoryCondition;
  purchaseDate: string;
  assignedTo: string;
  notes: string;
}

export const IMSManager: React.FC = () => {
  const branches = dbService.getBranches();
  const [selectedBranch, setSelectedBranch] = useState<BranchId | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<InventoryCategory | 'all'>('all');
  const [selectedCondition, setSelectedCondition] = useState<InventoryCondition | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dbVersion, setDbVersion] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Add / Edit Modal State
  const [showModal, setShowModal] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formState, setFormState] = useState<AssetFormState>({
    itemName: '',
    branchId: branches[0]?.id || 'dadagapatty',
    category: 'pc_hardware',
    location: '',
    serialNumber: '',
    quantity: 1,
    availableQuantity: 1,
    maintenanceQuantity: 0,
    condition: 'working',
    purchaseDate: getTodayDate(),
    assignedTo: '',
    notes: ''
  });

  useEffect(() => {
    const handleDbChange = () => setDbVersion(v => v + 1);
    window.addEventListener('educenter-db-change', handleDbChange);
    return () => window.removeEventListener('educenter-db-change', handleDbChange);
  }, []);

  const allItems = useMemo(
    () => dbService.getInventory(selectedBranch, selectedCategory, searchQuery),
    [selectedBranch, selectedCategory, searchQuery, dbVersion]
  );

  const filteredItems = useMemo(() => {
    if (selectedCondition === 'all') return allItems;
    return allItems.filter(i => i.condition === selectedCondition);
  }, [allItems, selectedCondition]);

  // Dynamic KPIs
  const totalManagedPCs = filteredItems
    .filter(i => i.category === 'pc_hardware')
    .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  const totalStock = filteredItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  const totalInService = filteredItems.reduce((sum, i) => sum + (Number(i.availableQuantity) || 0), 0);
  const totalMaintenance = filteredItems.reduce((sum, i) => sum + (Number(i.maintenanceQuantity) || 0), 0);

  const openAddModal = () => {
    setFormError(null);
    setFormState({
      itemName: '',
      branchId: selectedBranch !== 'all' ? selectedBranch : (branches[0]?.id || 'dadagapatty'),
      category: selectedCategory !== 'all' ? selectedCategory : 'pc_hardware',
      location: '',
      serialNumber: '',
      quantity: 1,
      availableQuantity: 1,
      maintenanceQuantity: 0,
      condition: 'working',
      purchaseDate: getTodayDate(),
      assignedTo: '',
      notes: ''
    });
    setShowModal(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setFormError(null);
    setFormState({
      id: item.id,
      itemName: item.itemName,
      branchId: item.branchId,
      category: item.category,
      location: item.location || '',
      serialNumber: item.serialNumber || '',
      quantity: item.quantity,
      availableQuantity: item.availableQuantity,
      maintenanceQuantity: item.maintenanceQuantity || 0,
      condition: item.condition,
      purchaseDate: item.purchaseDate || '',
      assignedTo: item.assignedTo || '',
      notes: item.notes || ''
    });
    setShowModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formState.itemName.trim()) {
      setFormError('Please enter the asset / item name.');
      return;
    }

    const total = Math.max(0, Number(formState.quantity) || 0);
    const inService = Math.max(0, Number(formState.availableQuantity) || 0);
    const maintenance = Math.max(0, Number(formState.maintenanceQuantity) || 0);

    if (inService + maintenance > total) {
      setFormError(`In Service (${inService}) + Maintenance (${maintenance}) cannot exceed Total Stock (${total}).`);
      return;
    }

    dbService.saveInventoryItem({
      id: formState.id,
      itemName: formState.itemName.trim(),
      branchId: formState.branchId,
      category: formState.category,
      location: formState.location.trim() || undefined,
      serialNumber: formState.serialNumber.trim() || undefined,
      quantity: total,
      availableQuantity: inService,
      maintenanceQuantity: maintenance,
      condition: formState.condition,
      purchaseDate: formState.purchaseDate || undefined,
      assignedTo: formState.assignedTo.trim() || undefined,
      notes: formState.notes.trim() || undefined
    });

    setShowModal(false);
    setStatusMessage(
      formState.id
        ? `Updated asset "${formState.itemName.trim()}".`
        : `Added new asset "${formState.itemName.trim()}".`
    );
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleDelete = (item: InventoryItem) => {
    if (!window.confirm(`Delete asset "${item.itemName}" from the register?`)) return;
    dbService.deleteInventoryItem(item.id);
    setStatusMessage(`Deleted asset "${item.itemName}".`);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleExportCSV = () => {
    const headers = [
      'Asset ID',
      'Asset Name',
      'Branch / Campus',
      'Category',
      'Location / Room',
      'Serial / Tag No.',
      'Total Stock',
      'In Service',
      'Maintenance',
      'Condition',
      'Purchase Date',
      'Assigned To',
      'Notes'
    ];
    const rows = filteredItems.map(item => {
      const br = branches.find(b => b.id === item.branchId);
      return [
        item.id,
        item.itemName,
        br ? br.fullName : item.branchId,
        getCategoryLabel(item.category),
        item.location || '',
        item.serialNumber || '',
        item.quantity,
        item.availableQuantity,
        item.maintenanceQuantity || 0,
        item.condition,
        item.purchaseDate || '',
        item.assignedTo || '',
        item.notes || ''
      ];
    });
    downloadCSV(`csk-ims-inventory-${selectedBranch}-${getTodayDate()}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-gradient-to-r from-teal-950 via-slate-900 to-slate-950 text-white p-5 sm:p-6 rounded-3xl shadow-xl">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-teal-500/30 text-teal-200 font-extrabold text-[10px] tracking-wide uppercase border border-teal-400/30">
              IMS Inventory &amp; Assets
            </span>
            <span className="text-xs text-teal-200/80">• Lab Hardware &amp; Study Kits</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Campus Lab Infrastructure &amp; Materials
          </h2>
          <p className="text-xs text-teal-200/80 mt-1 max-w-2xl">
            Maintain asset registers for computer systems, servers, network switches, student welcome bags, and textbooks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/10">
            <span className="text-[10px] font-bold text-teal-300 uppercase block">Total Managed Lab PCs</span>
            <span className="text-xl font-black text-white">{totalManagedPCs} Systems</span>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-3 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white rounded-2xl text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Asset
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* KPI Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-400">Asset Items</p>
          <p className="text-xl font-black text-slate-900 mt-0.5">{filteredItems.length}</p>
        </div>
        <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-400">Total Stock</p>
          <p className="text-xl font-black text-blue-700 mt-0.5">{totalStock}</p>
        </div>
        <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-emerald-600">In Service</p>
          <p className="text-xl font-black text-emerald-700 mt-0.5">{totalInService}</p>
        </div>
        <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-amber-700">Maintenance</p>
          <p className="text-xl font-black text-amber-800 mt-0.5">{totalMaintenance}</p>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative w-full sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search asset, room, serial..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500 text-xs"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
            <Building className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value as BranchId | 'all')}
              className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
            >
              <option value="all">All Salem Campuses</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.name} ({b.location})</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as InventoryCategory | 'all')}
              className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
            >
              <option value="all">All Categories</option>
              {CATEGORY_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>

          <select
            value={selectedCondition}
            onChange={(e) => setSelectedCondition(e.target.value as InventoryCondition | 'all')}
            className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl font-bold text-slate-800 focus:outline-hidden cursor-pointer"
          >
            <option value="all">All Conditions</option>
            {CONDITION_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end lg:self-auto">
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Add Asset
          </button>
        </div>
      </div>

      {/* Asset Grid List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-3">
          <Package className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">No assets match your filter.</p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-extrabold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add First Asset
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map(item => {
            const branch = branches.find(b => b.id === item.branchId);
            const maintQty = item.maintenanceQuantity || 0;

            return (
              <div
                key={item.id}
                className="bg-white p-5 rounded-3xl border border-slate-100 shadow-xs hover:border-teal-200 transition-all space-y-3 text-xs flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="p-3 rounded-2xl bg-teal-50 text-teal-700 shrink-0">
                        {getCategoryIcon(item.category)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {getCategoryLabel(item.category)}
                          </span>
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${getConditionBadge(item.condition)}`}>
                            {item.condition}
                          </span>
                        </div>
                        <h4 className="font-black text-slate-900 text-sm leading-snug break-words">
                          {item.itemName}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 flex-wrap">
                          <MapPin className="w-3 h-3 text-teal-600 shrink-0" />
                          <span>{item.location || 'Main Campus'}</span>
                          <span>•</span>
                          <span className="font-semibold text-slate-700">
                            {branch ? `${branch.name} (${branch.location})` : item.branchId}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Edit & Delete Buttons */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="Edit asset"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl cursor-pointer transition-colors"
                        title="Delete asset"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {(item.serialNumber || item.assignedTo || item.purchaseDate) && (
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                      {item.serialNumber && (
                        <span className="inline-flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200 font-mono">
                          <Hash className="w-2.5 h-2.5" /> {item.serialNumber}
                        </span>
                      )}
                      {item.assignedTo && (
                        <span className="inline-flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200">
                          <User className="w-2.5 h-2.5" /> {item.assignedTo}
                        </span>
                      )}
                      {item.purchaseDate && (
                        <span className="bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200 font-mono">
                          Purchased: {item.purchaseDate}
                        </span>
                      )}
                    </div>
                  )}

                  {item.notes && (
                    <p className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-xl border border-slate-100">
                      {item.notes}
                    </p>
                  )}
                </div>

                {/* Stock Summary Boxes */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="text-[10px] text-slate-400 block font-bold">Total Stock</span>
                    <span className="font-mono font-black text-slate-900 text-sm">{item.quantity}</span>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-100">
                    <span className="text-[10px] text-emerald-600 block font-bold">In Service</span>
                    <span className="font-mono font-black text-emerald-700 text-sm">{item.availableQuantity}</span>
                  </div>
                  <div className="p-2 rounded-xl bg-amber-50 border border-amber-100">
                    <span className="text-[10px] text-amber-700 block font-bold">Maintenance</span>
                    <span className="font-mono font-black text-amber-800 text-sm">{maintQty}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD / EDIT ASSET MODAL */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full">
                  <Package className="w-3 h-3" /> IMS Asset Register
                </span>
                <h3 className="font-black text-slate-900 text-lg mt-1">
                  {formState.id ? 'Edit Asset / Inventory Item' : 'Add New Asset / Inventory Item'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Asset / Item Name *</label>
                <input
                  type="text"
                  required
                  value={formState.itemName}
                  onChange={(e) => setFormState(prev => ({ ...prev, itemName: e.target.value }))}
                  placeholder="e.g., Dell i5 Coding PC, Student Welcome Bags, Cisco Switch"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Campus / Branch *</label>
                  <select
                    value={formState.branchId}
                    onChange={(e) => setFormState(prev => ({ ...prev, branchId: e.target.value as BranchId }))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-semibold outline-hidden focus:ring-2 focus:ring-teal-500"
                  >
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>{b.name} ({b.location})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState(prev => ({ ...prev, category: e.target.value as InventoryCategory }))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-semibold outline-hidden focus:ring-2 focus:ring-teal-500"
                  >
                    {CATEGORY_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quantities */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Total Stock *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={formState.quantity}
                    onChange={(e) => {
                      const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                      setFormState(prev => ({
                        ...prev,
                        quantity: val,
                        availableQuantity: Math.min(prev.availableQuantity, val)
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-black text-slate-900 text-center outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-emerald-700 mb-1">In Service *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={formState.availableQuantity}
                    onChange={(e) =>
                      setFormState(prev => ({
                        ...prev,
                        availableQuantity: Math.max(0, parseInt(e.target.value, 10) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 border border-emerald-200 rounded-xl font-black text-emerald-700 text-center bg-emerald-50/40 outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-amber-700 mb-1">Maintenance</label>
                  <input
                    type="number"
                    min="0"
                    value={formState.maintenanceQuantity}
                    onChange={(e) =>
                      setFormState(prev => ({
                        ...prev,
                        maintenanceQuantity: Math.max(0, parseInt(e.target.value, 10) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 border border-amber-200 rounded-xl font-black text-amber-800 text-center bg-amber-50/40 outline-hidden focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Location / Lab / Room</label>
                  <input
                    type="text"
                    value={formState.location}
                    onChange={(e) => setFormState(prev => ({ ...prev, location: e.target.value }))}
                    placeholder="e.g., Lab 1, Server Rack, Store Room"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Condition</label>
                  <select
                    value={formState.condition}
                    onChange={(e) => setFormState(prev => ({ ...prev, condition: e.target.value as InventoryCondition }))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-semibold outline-hidden focus:ring-2 focus:ring-teal-500"
                  >
                    {CONDITION_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Serial / Tag No.</label>
                  <input
                    type="text"
                    value={formState.serialNumber}
                    onChange={(e) => setFormState(prev => ({ ...prev, serialNumber: e.target.value }))}
                    placeholder="Optional"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Assigned To</label>
                  <input
                    type="text"
                    value={formState.assignedTo}
                    onChange={(e) => setFormState(prev => ({ ...prev, assignedTo: e.target.value }))}
                    placeholder="e.g., Anand / Lab 1"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={formState.purchaseDate}
                    onChange={(e) => setFormState(prev => ({ ...prev, purchaseDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={formState.notes}
                  onChange={(e) => setFormState(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Warranty, vendor details, or maintenance notes..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-teal-500 resize-none"
                />
              </div>

              {formError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {formState.id ? 'Save Changes' : 'Add Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
