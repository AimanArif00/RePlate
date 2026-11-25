import { useState, type ReactNode } from 'react';
import { LogOut, Menu, ShoppingBag, X } from 'lucide-react';
import type { Profile } from '../../types/replate';

export interface RoleNavItem {
  label: string;
  path: string;
  icon: ReactNode;
  badge?: number;
}

interface RoleShellProps {
  roleLabel: string;
  breadcrumb: string;
  user: Profile;
  currentPath: string;
  navItems: RoleNavItem[];
  cartCount?: number;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function RoleShell({
  roleLabel,
  breadcrumb,
  user,
  currentPath,
  navItems,
  cartCount,
  onNavigate,
  onLogout,
  children,
}: RoleShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleNav = (path: string) => {
    setSidebarOpen(false);
    onNavigate(path);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#667653] text-white">
      <div>
        <div className="border-b border-white/15 px-5 py-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/');
            }}
            className="font-[var(--font-display)] text-lg font-bold tracking-tight text-white whitespace-nowrap"
          >
            RePlate Campus
          </a>
          <p className="mt-0.5 text-xs font-medium text-[#E8DCC8]">{roleLabel}</p>
        </div>

        <nav aria-label={`${roleLabel} navigation`} className="space-y-1 p-3">
          {navItems.map((item) => {
            const active =
              currentPath === item.path ||
              (item.path !== '/student' &&
                item.path !== '/vendor' &&
                item.path !== '/admin' &&
                currentPath.startsWith(item.path));
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNav(item.path)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                  active
                    ? 'bg-[#F9F6EF] font-semibold text-[#292D25] shadow-xs'
                    : 'font-medium text-[#F9F6EF]/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={active ? 'text-[#667653]' : 'text-[#E8DCC8]'}>{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                      active ? 'bg-[#667653] text-white' : 'bg-[#E8DCC8] text-[#292D25]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/15 p-4">
        <div className="mb-3">
          <p className="truncate text-sm font-semibold text-white">{user.full_name}</p>
          <p className="truncate text-xs text-[#E8DCC8]/90">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F9F6EF]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#556344] bg-[#667653] lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="flex w-64 flex-col bg-[#667653] shadow-xl">
            <div className="flex justify-end bg-[#667653] p-2">
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close sidebar"
                className="rounded-lg p-1.5 text-white hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{sidebarContent}</div>
          </div>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            onClick={() => setSidebarOpen(false)}
            className="flex-1 bg-[#292D25]/40"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E6E1D8] bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation sidebar"
              className="rounded-lg border border-[#E6E1D8] bg-[#F9F6EF] p-2 text-[#292D25] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="truncate text-sm font-semibold text-[#292D25]">{breadcrumb}</p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user.role === 'student' && typeof cartCount === 'number' && (
              <button
                type="button"
                onClick={() => handleNav('/student/cart')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#667653] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#556344] transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                Cart ({cartCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => handleNav('/browse')}
              className="rounded-lg border border-[#795548]/35 bg-white px-3.5 py-2 text-xs font-semibold text-[#795548] hover:bg-[#F9F6EF] transition-colors whitespace-nowrap shrink-0"
            >
              Marketplace
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
