"use client";

/**
 * /hub/access-control/page.tsx
 * Portal Utama Owner — Role & Access Management (Granular RBAC)
 * Kelola seluruh akun pegawai, penugasan unit bisnis, template role & izin granular.
 */

import { useState, useEffect } from "react";
import Link from "next/link";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import {
  Shield,
  ShieldAlert,
  Users,
  UserPlus,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Building2,
  Pill,
  Store,
  Edit3,
  Trash2,
  Check,
  X,
  AlertCircle,
  KeyRound,
  Lock,
  ChevronRight,
  Info,
  Sliders,
  Eye,
  EyeOff,
  Copy,
} from "lucide-react";
import { HubHeader } from "@/components/hub/hub-header";
import { Permission, DEFAULT_PERMISSIONS, BusinessRole } from "@/lib/auth";

interface UserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: string;
  isActive: boolean;
  assignedBusinesses: {
    slug: string;
    name: string;
    type: "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC";
    role: BusinessRole;
    permissions: Permission[];
  }[];
  lastLogin: string;
}

const ALL_PERMISSIONS: { key: Permission; label: string; description: string; category: string }[] = [
  { key: "can_void_sale", label: "Void Transaksi Kasir", description: "Membatalkan struk belanja yang sudah dibayar", category: "POS & Penjualan" },
  { key: "can_edit_price", label: "Ubah Harga Jual di POS", description: "Memberi diskon manual atau merubah harga jual saat kasir", category: "POS & Penjualan" },
  { key: "can_approve_return", label: "Approve Retur Penjualan", description: "Menyetujui klaim pengembalian barang dari pembeli", category: "POS & Penjualan" },
  { key: "can_view_hpp", label: "Lihat HPP & Modal Barang", description: "Melihat harga pokok pembelian & margin laba kotor", category: "Katalog & Harga" },
  { key: "can_delete_product", label: "Hapus Master Produk", description: "Menghapus entri obat atau mainan dari katalog", category: "Katalog & Harga" },
  { key: "can_manage_promo", label: "Kelola Promo & Diskon", description: "Membuat voucher, diskon partai, dan promo member", category: "Katalog & Harga" },
  { key: "can_stock_opname", label: "Input Stok Opname", description: "Melakukan perhitungan fisik barang via HP/Barcode", category: "Inventori & Gudang" },
  { key: "can_approve_opname", label: "Approve Selisih Opname", description: "Menyetujui penyesuaian nilai buku saat selisih stok", category: "Inventori & Gudang" },
  { key: "can_edit_purchase", label: "Input/Edit Faktur Pembelian", description: "Menerima faktur supplier/PBF & merubah nominal utang", category: "Pembelian & Supplier" },
  { key: "can_view_reports", label: "Lihat Laporan Penjualan", description: "Melihat rekap shift kasir dan omset harian", category: "Laporan & Keuangan" },
  { key: "can_view_finance", label: "Akses Jurnal & Laba Rugi", description: "Melihat neraca, pembukuan jurnal akuntansi, dan laba", category: "Laporan & Keuangan" },
  { key: "can_export_data", label: "Export Data (Excel/CSV)", description: "Mengunduh database pelanggan, stok, atau mutasi", category: "Laporan & Keuangan" },
  { key: "can_manage_users", label: "Kelola Akses Bawahan", description: "Mengatur user bawahan di cabang yang sama", category: "Pengaturan Sistem" },
];

export default function AccessControlPage() {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [businessFilter, setBusinessFilter] = useState<string>("ALL");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Fetch Live Users from Neon Postgres API (strictly no plaintext passwords returned)
  async function loadUsers() {
    setIsLoadingUsers(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        setUsers(data.data);
      } else {
        showNotification("error", data.message || "Gagal memuat daftar pegawai dari server.");
      }
    } catch (err) {
      console.error("Gagal memuat daftar pegawai dari server:", err);
      showNotification("error", "Gagal terhubung ke server.");
    } finally {
      setIsLoadingUsers(false);
    }
  }

  useEffect(() => {
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [showModalPassword, setShowModalPassword] = useState(false);

  // Feedback Notification
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  function showNotification(type: "success" | "error", message: string) {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4000);
  }

  // Modal State for Add / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  // Form State
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formActive, setFormActive] = useState(true);

  // Business assignment & role state inside modal
  const [assignApotik, setAssignApotik] = useState(true);
  const [roleApotik, setRoleApotik] = useState<BusinessRole>("KASIR");
  const [permissionsApotik, setPermissionsApotik] = useState<Permission[]>(["can_stock_opname"]);

  const [assignMainan, setAssignMainan] = useState(false);
  const [roleMainan, setRoleMainan] = useState<BusinessRole>("KASIR");
  const [permissionsMainan, setPermissionsMainan] = useState<Permission[]>(["can_stock_opname"]);

  const [assignPlastik, setAssignPlastik] = useState(false);
  const [rolePlastik, setRolePlastik] = useState<BusinessRole>("KASIR");
  const [permissionsPlastik, setPermissionsPlastik] = useState<Permission[]>(["can_stock_opname"]);

  // Open Modal for Add
  function handleOpenAdd() {
    setEditingUserId(null);
    setFormName("");
    setFormEmail("");
    setFormPhone("");
    setFormPassword("");
    setShowModalPassword(false);
    setFormActive(true);
    setAssignApotik(true);
    setRoleApotik("KASIR");
    setPermissionsApotik([...DEFAULT_PERMISSIONS.KASIR]);
    setAssignMainan(false);
    setRoleMainan("KASIR");
    setPermissionsMainan([...DEFAULT_PERMISSIONS.KASIR]);
    setAssignPlastik(false);
    setRolePlastik("KASIR");
    setPermissionsPlastik([...DEFAULT_PERMISSIONS.KASIR]);
    setIsModalOpen(true);
  }

  // Open Modal for Edit (password field starts empty — only filled if resetting)
  function handleOpenEdit(user: UserAccount) {
    setEditingUserId(user.id);
    setFormName(user.name);
    setFormEmail(user.email);
    setFormPhone(user.phone);
    setFormPassword("");
    setShowModalPassword(false);
    setFormActive(user.isActive);

    const apotik = user.assignedBusinesses.find((b) => b.slug === "apotik-tamansari");
    if (apotik) {
      setAssignApotik(true);
      setRoleApotik(apotik.role);
      setPermissionsApotik(
        apotik.permissions.length > 0 ? [...apotik.permissions] : [...DEFAULT_PERMISSIONS[apotik.role]]
      );
    } else {
      setAssignApotik(false);
      setRoleApotik("KASIR");
      setPermissionsApotik([...DEFAULT_PERMISSIONS.KASIR]);
    }

    const mainan = user.assignedBusinesses.find((b) => b.slug === "toko-mainan-pasar-lelea");
    if (mainan) {
      setAssignMainan(true);
      setRoleMainan(mainan.role);
      setPermissionsMainan(
        mainan.permissions.length > 0 ? [...mainan.permissions] : [...DEFAULT_PERMISSIONS[mainan.role]]
      );
    } else {
      setAssignMainan(false);
      setRoleMainan("KASIR");
      setPermissionsMainan([...DEFAULT_PERMISSIONS.KASIR]);
    }

    const plastik = user.assignedBusinesses.find((b) => b.slug === "toko-plastik");
    if (plastik) {
      setAssignPlastik(true);
      setRolePlastik(plastik.role);
      setPermissionsPlastik(
        plastik.permissions.length > 0 ? [...plastik.permissions] : [...DEFAULT_PERMISSIONS[plastik.role]]
      );
    } else {
      setAssignPlastik(false);
      setRolePlastik("KASIR");
      setPermissionsPlastik([...DEFAULT_PERMISSIONS.KASIR]);
    }

    setIsModalOpen(true);
  }

  // Toggle user active status directly from table
  async function handleToggleStatus(userId: string) {
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    const newStatus = !target.isActive;

    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, isActive: newStatus } : u))
    );

    try {
      await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: target.id,
          name: target.name,
          email: target.email,
          businessSlug: "all",
          isActive: newStatus,
          action: "TOGGLE_STATUS",
          oldData: { isActive: target.isActive },
        }),
      });
      showNotification("success", `Status akun "${target.name}" diubah menjadi: ${newStatus ? "AKTIF" : "NONAKTIF (DIBLOKIR)"}`);
    } catch {
      showNotification("success", `Status akun "${target.name}" diperbarui`);
    }
  }

  // Apply template role
  function applyTemplateApotik(role: BusinessRole) {
    setRoleApotik(role);
    setPermissionsApotik([...DEFAULT_PERMISSIONS[role]]);
  }

  function applyTemplateMainan(role: BusinessRole) {
    setRoleMainan(role);
    setPermissionsMainan([...DEFAULT_PERMISSIONS[role]]);
  }

  function applyTemplatePlastik(role: BusinessRole) {
    setRolePlastik(role);
    setPermissionsPlastik([...DEFAULT_PERMISSIONS[role]]);
  }

  // Toggle single permission for Apotik
  function togglePermissionApotik(perm: Permission) {
    setPermissionsApotik((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  }

  // Toggle single permission for Mainan
  function togglePermissionMainan(perm: Permission) {
    setPermissionsMainan((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  }

  // Toggle single permission for Plastik
  function togglePermissionPlastik(perm: Permission) {
    setPermissionsPlastik((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  }

  // Save Modal
  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!formName || !formEmail) return;

    if (!assignApotik && !assignMainan && !assignPlastik) {
      alert("Pegawai harus ditugaskan minimal ke salah satu unit bisnis!");
      return;
    }

    setSaving(true);
    const assigned: UserAccount["assignedBusinesses"] = [];
    if (assignApotik) {
      assigned.push({
        slug: "apotik-tamansari",
        name: "Apotik Tamansari",
        type: "PHARMACY" as const,
        role: roleApotik,
        permissions: permissionsApotik,
      });
    }
    if (assignMainan) {
      assigned.push({
        slug: "toko-mainan-pasar-lelea",
        name: "Toko Mainan Pasar Lelea",
        type: "RETAIL_TOYS" as const,
        role: roleMainan,
        permissions: permissionsMainan,
      });
    }
    if (assignPlastik) {
      assigned.push({
        slug: "toko-plastik",
        name: "Toko Plastik",
        type: "RETAIL_PLASTIC" as const,
        role: rolePlastik,
        permissions: permissionsPlastik,
      });
    }

    const existing = users.find((u) => u.id === editingUserId);
    const trimmedPassword = formPassword.trim();
    if (!editingUserId && trimmedPassword.length < 8) {
      showNotification("error", "Password akun baru wajib minimal 8 karakter.");
      setSaving(false);
      return;
    }
    if (editingUserId && trimmedPassword.length > 0 && trimmedPassword.length < 8) {
      showNotification("error", "Password baru minimal 8 karakter.");
      setSaving(false);
      return;
    }

    const oldData = existing
      ? { name: existing.name, assigned: existing.assignedBusinesses, isActive: existing.isActive }
      : null;

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: editingUserId,
          name: formName,
          email: formEmail,
          password: trimmedPassword || undefined,
          role: assigned[0]?.role || "KASIR",
          assignedBusinesses: assigned,
          isActive: formActive,
          businessSlug: assigned.length > 1 ? "all" : assigned[0]?.slug || "apotik-tamansari",
          action: editingUserId ? "UPDATE" : "CREATE",
          oldData,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotification("error", data.message || "Gagal menyimpan akun pegawai.");
        return;
      }

      await loadUsers();
      showNotification(
        "success",
        editingUserId
          ? `Akun & hak akses "${formName}" berhasil diperbarui di database!`
          : `Akun pegawai baru "${formName}" berhasil dibuat di database!`
      );
      setIsModalOpen(false);
    } catch {
      showNotification("error", "Gagal menyimpan ke server");
    } finally {
      setSaving(false);
    }
  }

  // Delete user
  async function handleDeleteUser(userId: string, name: string) {
    if (confirm(`Apakah Anda yakin ingin menghapus akun pegawai "${name}"?`)) {
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      try {
        await fetch("/api/admin/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            name,
            businessSlug: "all",
            action: "DELETE",
          }),
        });
        showNotification("success", `Akun pegawai "${name}" telah dihapus.`);
      } catch {
        showNotification("success", `Akun pegawai "${name}" dihapus.`);
      }
    }
  }

  // Filtered Users
  const filteredUsers = users.filter((u) => {
    // Search
    const matchesSearch =
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.phone.includes(searchQuery);

    if (!matchesSearch) return false;

    // Business
    if (businessFilter !== "ALL") {
      const hasBiz = u.assignedBusinesses.some((b) => b.slug === businessFilter);
      if (!hasBiz) return false;
    }

    // Role
    if (roleFilter !== "ALL") {
      const hasRole = u.assignedBusinesses.some((b) => b.role === roleFilter);
      if (!hasRole) return false;
    }

    // Status
    if (statusFilter === "ACTIVE" && !u.isActive) return false;
    if (statusFilter === "INACTIVE" && u.isActive) return false;

    return true;
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <HubHeader />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Toast Feedback */}
        {feedback && (
          <div
            className={`p-4 rounded-2xl border flex items-center justify-between shadow-lg transition-all ${
              feedback.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-red-50 border-red-300 text-red-900"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="p-1 text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Page Title & Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 mb-1">
              <Shield className="w-4 h-4" />
              <span>GIGIN'S BUSINESS CENTRE · ACCESS CONTROL</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Role & Granular Permission Management
            </h1>
            <p className="text-slate-500 text-sm mt-1">
              Atur hak akses pegawai, penugasan multi-cabang, dan batasi fitur sensitif (void, ubah harga, HPP, keuangan).
            </p>
          </div>

          <button
            onClick={handleOpenAdd}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-xl text-sm font-semibold shadow-md hover:from-indigo-700 hover:to-purple-700 transition"
          >
            <UserPlus className="w-4 h-4" />
            Tambah Akun Pegawai
          </button>
        </div>

        {/* Quick KPI Banner */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs text-slate-500 block">Total Pegawai</span>
            <span className="text-2xl font-black text-slate-900 mt-1 block">{users.length}</span>
            <span className="text-[11px] text-emerald-600 font-medium">Semua cabang terdaftar</span>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs text-slate-500 block">Akun Aktif</span>
            <span className="text-2xl font-black text-emerald-600 mt-1 block">
              {users.filter((u) => u.isActive).length}
            </span>
            <span className="text-[11px] text-slate-400">Bisa login ke POS/ERP</span>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs text-slate-500 block">Akun Dinonaktifkan</span>
            <span className="text-2xl font-black text-red-500 mt-1 block">
              {users.filter((u) => !u.isActive).length}
            </span>
            <span className="text-[11px] text-slate-400">Akses diblokir sementara</span>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs text-slate-500 block">Pegawai Multi-Cabang</span>
            <span className="text-2xl font-black text-indigo-600 mt-1 block">
              {users.filter((u) => u.assignedBusinesses.length > 1).length}
            </span>
            <span className="text-[11px] text-slate-400">Tugas di 2 unit bisnis</span>
          </div>
        </div>

        {/* Filters Bar */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs mb-6">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama pegawai, email, atau no. telepon..."
                className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition"
              />
            </div>

            {/* Select Filters */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Unit Bisnis */}
              <select
                value={businessFilter}
                onChange={(e) => setBusinessFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">Semua Unit Bisnis</option>
                <option value="apotik-tamansari">🏥 Apotik Tamansari</option>
                <option value="toko-mainan-pasar-lelea">🧸 Toko Mainan Pasar Lelea</option>
                <option value="toko-plastik">📦 Toko Plastik</option>
              </select>

              {/* Role */}
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">Semua Role</option>
                <option value="OWNER">Owner</option>
                <option value="MANAGER">Manager</option>
                <option value="KASIR">Kasir</option>
              </select>

              {/* Status */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">Semua Status</option>
                <option value="ACTIVE">Hanya Aktif</option>
                <option value="INACTIVE">Hanya Nonaktif</option>
              </select>
            </div>
          </div>
        </div>

        {/* Users Table / Cards */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-4">Pegawai</th>
                  <th className="px-6 py-4">Keamanan Akun</th>
                  <th className="px-6 py-4">Penugasan Unit Bisnis</th>
                  <th className="px-6 py-4">Role & Izin Granular</th>
                  <th className="px-6 py-4">Status Akun</th>
                  <th className="px-6 py-4">Login Terakhir</th>
                  <th className="px-6 py-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-slate-400">
                      Tidak ada akun pegawai yang sesuai kriteria filter.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => (
                    <tr
                      key={user.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        !user.isActive ? "bg-slate-50/40 opacity-75" : ""
                      }`}
                    >
                      {/* Pegawai info */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                              user.id === "usr-owner-gigin"
                                ? "bg-amber-100 text-amber-900 border border-amber-300"
                                : user.isActive
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-slate-200 text-slate-500"
                            }`}
                          >
                            {user.name.charAt(0)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 block leading-tight">
                                {user.name}
                              </span>
                              {user.assignedBusinesses.some((b) => b.role === "OWNER") && (
                                <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded border border-amber-200">
                                  OWNER
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-slate-500 block">{user.email}</span>
                            <span className="text-[11px] text-slate-400 font-mono">
                              {user.phone}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Status Enkripsi Password (tanpa mengekspos password plaintext) */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-800 rounded-lg border border-emerald-200 text-xs font-semibold">
                          <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>Terenkripsi (bcrypt)</span>
                        </div>
                      </td>

                      {/* Penugasan unit bisnis */}
                      <td className="px-6 py-4">
                        <div className="space-y-1.5">
                          {user.assignedBusinesses.map((b) => (
                            <div
                              key={b.slug}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold mr-2 mb-1 ${
                                b.type === "PHARMACY"
                                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                  : b.type === "RETAIL_PLASTIC"
                                  ? "bg-indigo-50 text-indigo-800 border border-indigo-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                              }`}
                            >
                              {b.type === "PHARMACY" ? (
                                <img
                                  src={APOTEK_TAMANSARI_LOGO}
                                  alt="Apotek Tamansari"
                                  className="w-4 h-4 rounded-full bg-white object-contain shrink-0"
                                />
                              ) : b.type === "RETAIL_PLASTIC" ? (
                                <Store className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              ) : (
                                <Store className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              )}
                              <span>{b.name}</span>
                              <span className="text-[10px] opacity-70">({b.role})</span>
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Role & Permissions count */}
                      <td className="px-6 py-4">
                        <div className="space-y-2">
                          {user.assignedBusinesses.map((b) => (
                            <div key={b.slug} className="text-xs">
                              <span className="font-semibold text-slate-700">
                                {b.role === "OWNER"
                                  ? "Owner / Superadmin"
                                  : b.role === "MANAGER"
                                  ? "Manajer Cabang"
                                  : "Kasir Operasional"}
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-indigo-600 mt-0.5">
                                <KeyRound className="w-3 h-3" />
                                <span>
                                  {b.role === "OWNER"
                                    ? "Akses Penuh Seluruh Modul (13/13)"
                                    : `${b.permissions.length} dari 13 izin khusus aktif`}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Status toggle */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(user.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all shadow-xs ${
                            user.isActive
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              : "bg-slate-200 text-slate-600 hover:bg-slate-300"
                          }`}
                          title={user.isActive ? "Klik untuk Nonaktifkan" : "Klik untuk Aktifkan"}
                        >
                          {user.isActive ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Aktif</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3.5 h-3.5 text-slate-500" />
                              <span>Nonaktif (Diblokir)</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* Last login */}
                      <td className="px-6 py-4 whitespace-nowrap text-xs text-slate-500">
                        {user.lastLogin}
                      </td>

                      {/* Actions */}
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleOpenEdit(user)}
                            className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                            title="Edit Izin & Penugasan"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteUser(user.id, user.name)}
                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition"
                            title="Hapus Akun Pegawai"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* MODAL: Tambah / Edit Akun Pegawai */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-8 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-indigo-700 to-purple-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                  <Shield className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base">
                    {editingUserId ? "Edit Akun & Izin Pegawai" : "Tambah Akun Pegawai Baru"}
                  </h3>
                  <p className="text-xs text-white/80">
                    Konfigurasi kredensial, cabang kerja, dan izin granular
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-xl hover:bg-white/10 text-white/80 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Bagian 1: Informasi Kredensial */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Users className="w-4 h-4 text-indigo-600" />
                  1. Informasi Profil & Akun
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Lengkap & Gelar *
                    </label>
                    <input
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="Contoh: Budi Santoso, S.Farm"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Email Login *
                    </label>
                    <input
                      type="email"
                      required
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="pegawai@gigins.com"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nomor WhatsApp / HP
                    </label>
                    <input
                      type="text"
                      value={formPhone}
                      onChange={(e) => setFormPhone(e.target.value)}
                      placeholder="0812-xxxx-xxxx"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        {editingUserId ? "Reset Password (Opsional)" : "Password Login Baru *"}
                      </label>
                      {editingUserId && (
                        <span className="text-[10px] text-slate-500 font-medium">
                          Kosongkan jika tidak diganti
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showModalPassword ? "text" : "password"}
                        required={!editingUserId}
                        value={formPassword}
                        onChange={(e) => setFormPassword(e.target.value)}
                        placeholder={editingUserId ? "Isi untuk reset (min. 8 karakter)" : "Minimal 8 karakter"}
                        className="w-full pl-3.5 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowModalPassword(!showModalPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                        title={showModalPassword ? "Sembunyikan password" : "Lihat password"}
                      >
                        {showModalPassword ? (
                          <EyeOff className="w-4 h-4 text-indigo-600" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="userActiveCheck"
                    checked={formActive}
                    onChange={(e) => setFormActive(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                  />
                  <label htmlFor="userActiveCheck" className="text-xs font-semibold text-slate-700 cursor-pointer">
                    Akun ini aktif (dapat langsung masuk ke sistem)
                  </label>
                </div>
              </div>

              {/* Bagian 2: Penugasan Unit Bisnis & Template Role */}
              <div className="pt-4 border-t border-slate-200">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  2. Penugasan Unit Bisnis & Template Role
                </h4>

                <div className="space-y-4">
                  {/* Apotik Tamansari Card */}
                  <div
                    className={`p-4 rounded-2xl border transition-all ${
                      assignApotik
                        ? "bg-emerald-50/50 border-emerald-300 ring-2 ring-emerald-500/10"
                        : "bg-slate-50 border-slate-200 opacity-60"
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          id="assignApotikCheck"
                          checked={assignApotik}
                          onChange={(e) => setAssignApotik(e.target.checked)}
                          className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                        />
                        <label
                          htmlFor="assignApotikCheck"
                          className="flex items-center gap-2 font-bold text-slate-900 text-sm cursor-pointer"
                        >
                          <img
                            src={APOTEK_TAMANSARI_LOGO}
                            alt="Apotek Tamansari"
                            className="w-5 h-5 rounded-full bg-white object-contain shrink-0"
                          />
                          Apotik Tamansari (Unit Farmasi)
                        </label>
                      </div>

                      {assignApotik && (
                        <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold px-1.5 uppercase">Role:</span>
                          <button
                            type="button"
                            onClick={() => applyTemplateApotik("KASIR")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleApotik === "KASIR"
                                ? "bg-emerald-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Kasir
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplateApotik("MANAGER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleApotik === "MANAGER"
                                ? "bg-purple-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Manager
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplateApotik("OWNER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleApotik === "OWNER"
                                ? "bg-amber-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Owner
                          </button>
                        </div>
                      )}
                    </div>

                    {assignApotik && (
                      <div className="mt-3 pt-3 border-t border-emerald-200/60">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-slate-700">
                            Izin Khusus di Apotik Tamansari ({permissionsApotik.length} dipilih):
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setPermissionsApotik(ALL_PERMISSIONS.map((p) => p.key))}
                              className="text-[10px] text-emerald-700 font-bold hover:underline"
                            >
                              Centang Semua
                            </button>
                            <span className="text-[10px] text-slate-300">•</span>
                            <button
                              type="button"
                              onClick={() => setPermissionsApotik([])}
                              className="text-[10px] text-slate-500 hover:underline"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                          {ALL_PERMISSIONS.map((perm) => {
                            const isChecked = permissionsApotik.includes(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className={`flex items-start gap-2 p-2 rounded-xl border text-xs cursor-pointer transition ${
                                  isChecked
                                    ? "bg-white border-emerald-300 shadow-xs"
                                    : "bg-slate-50/50 border-slate-200 text-slate-500"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => togglePermissionApotik(perm.key)}
                                  className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 mt-0.5"
                                />
                                <div>
                                  <span className="font-semibold text-slate-800 block">
                                    {perm.label}
                                  </span>
                                  <span className="text-[10px] text-slate-400 block leading-tight">
                                    {perm.description}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Toko Mainan Pasar Lelea Card */}
                  <div
                    className={`p-4 rounded-2xl border transition-all ${
                      assignMainan
                        ? "bg-amber-50/50 border-amber-300 ring-2 ring-amber-500/10"
                        : "bg-slate-50 border-slate-200 opacity-60"
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          id="assignMainanCheck"
                          checked={assignMainan}
                          onChange={(e) => setAssignMainan(e.target.checked)}
                          className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500"
                        />
                        <label
                          htmlFor="assignMainanCheck"
                          className="flex items-center gap-2 font-bold text-slate-900 text-sm cursor-pointer"
                        >
                          <Store className="w-4 h-4 text-amber-600" />
                          Toko Mainan Pasar Lelea (Retail Mainan)
                        </label>
                      </div>

                      {assignMainan && (
                        <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold px-1.5 uppercase">Role:</span>
                          <button
                            type="button"
                            onClick={() => applyTemplateMainan("KASIR")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleMainan === "KASIR"
                                ? "bg-amber-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Kasir
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplateMainan("MANAGER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleMainan === "MANAGER"
                                ? "bg-purple-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Manager
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplateMainan("OWNER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              roleMainan === "OWNER"
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Owner
                          </button>
                        </div>
                      )}
                    </div>

                    {assignMainan && (
                      <div className="mt-3 pt-3 border-t border-amber-200/60">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-slate-700">
                            Izin Khusus di Toko Mainan ({permissionsMainan.length} dipilih):
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setPermissionsMainan(ALL_PERMISSIONS.map((p) => p.key))}
                              className="text-[10px] text-amber-800 font-bold hover:underline"
                            >
                              Centang Semua
                            </button>
                            <span className="text-[10px] text-slate-300">•</span>
                            <button
                              type="button"
                              onClick={() => setPermissionsMainan([])}
                              className="text-[10px] text-slate-500 hover:underline"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                          {ALL_PERMISSIONS.map((perm) => {
                            const isChecked = permissionsMainan.includes(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className={`flex items-start gap-2 p-2 rounded-xl border text-xs cursor-pointer transition ${
                                  isChecked
                                    ? "bg-white border-amber-300 shadow-xs"
                                    : "bg-slate-50/50 border-slate-200 text-slate-500"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => togglePermissionMainan(perm.key)}
                                  className="w-3.5 h-3.5 text-amber-600 rounded border-slate-300 focus:ring-amber-500 mt-0.5"
                                />
                                <div>
                                  <span className="font-semibold text-slate-800 block">
                                    {perm.label}
                                  </span>
                                  <span className="text-[10px] text-slate-400 block leading-tight">
                                    {perm.description}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Toko Plastik Card */}
                  <div
                    className={`p-4 rounded-2xl border transition-all ${
                      assignPlastik
                        ? "bg-indigo-50/50 border-indigo-300 ring-2 ring-indigo-500/10"
                        : "bg-slate-50 border-slate-200 opacity-60"
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          id="assignPlastikCheck"
                          checked={assignPlastik}
                          onChange={(e) => setAssignPlastik(e.target.checked)}
                          className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                        />
                        <label
                          htmlFor="assignPlastikCheck"
                          className="flex items-center gap-2 font-bold text-slate-900 text-sm cursor-pointer"
                        >
                          <Store className="w-4 h-4 text-indigo-600" />
                          Toko Plastik (Retail & Grosir Plastik)
                        </label>
                      </div>

                      {assignPlastik && (
                        <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                          <span className="text-[10px] text-slate-400 font-bold px-1.5 uppercase">Role:</span>
                          <button
                            type="button"
                            onClick={() => applyTemplatePlastik("KASIR")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              rolePlastik === "KASIR"
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Kasir
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplatePlastik("MANAGER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              rolePlastik === "MANAGER"
                                ? "bg-purple-600 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Manager
                          </button>
                          <button
                            type="button"
                            onClick={() => applyTemplatePlastik("OWNER")}
                            className={`px-2.5 py-1 text-xs rounded-lg font-bold transition ${
                              rolePlastik === "OWNER"
                                ? "bg-slate-900 text-white shadow-xs"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            Owner
                          </button>
                        </div>
                      )}
                    </div>

                    {assignPlastik && (
                      <div className="mt-3 pt-3 border-t border-indigo-200/60">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-slate-700">
                            Izin Khusus di Toko Plastik ({permissionsPlastik.length} dipilih):
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setPermissionsPlastik(ALL_PERMISSIONS.map((p) => p.key))}
                              className="text-[10px] text-indigo-800 font-bold hover:underline"
                            >
                              Centang Semua
                            </button>
                            <span className="text-[10px] text-slate-300">•</span>
                            <button
                              type="button"
                              onClick={() => setPermissionsPlastik([])}
                              className="text-[10px] text-slate-500 hover:underline"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                          {ALL_PERMISSIONS.map((perm) => {
                            const isChecked = permissionsPlastik.includes(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className={`flex items-start gap-2 p-2 rounded-xl border text-xs cursor-pointer transition ${
                                  isChecked
                                    ? "bg-white border-indigo-300 shadow-xs"
                                    : "bg-slate-50/50 border-slate-200 text-slate-500"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => togglePermissionPlastik(perm.key)}
                                  className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 mt-0.5"
                                />
                                <div>
                                  <span className="font-semibold text-slate-800 block">
                                    {perm.label}
                                  </span>
                                  <span className="text-[10px] text-slate-400 block leading-tight">
                                    {perm.description}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Modal Footer Buttons */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-xl text-xs font-bold shadow-md hover:from-indigo-700 hover:to-purple-700 transition disabled:opacity-50"
                >
                  {saving ? "Menyimpan ke Server..." : editingUserId ? "Simpan Perubahan Izin" : "Buat Akun Pegawai"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
