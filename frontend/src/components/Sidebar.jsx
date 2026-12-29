import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ShieldCheck,
  LayoutDashboard,
  FileSpreadsheet,
  FileBarChart,
  Webhook,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";

const menuItems = [
  {
    label: "Dashboard",
    path: "/dashboard",
    icon: LayoutDashboard,
    matches: (path) => path === "/dashboard",
  },
  {
    label: "UCC Upload",
    path: "/ucc-upload",
    icon: FileSpreadsheet,
    matches: (path) =>
      path === "/ucc-upload" ||
      path.startsWith("/ucc/numbers/") ||
      path.startsWith("/ucc/resolved/"),
  },
  {
    label: "UCC Report",
    path: "/ucc-report",
    icon: FileBarChart,
    matches: (path) =>
      path === "/ucc-report" || path.startsWith("/ucc/report/"),
  },
  {
    label: "Webhook",
    path: "/webhook",
    icon: Webhook,
    matches: (path) => path === "/webhook",
  },
];

function getPageTitle(path) {
  if (path.startsWith("/ucc/numbers/")) return "Complaint Numbers";
  if (path.startsWith("/ucc/resolved/")) return "Resolved Complaints";
  if (path.startsWith("/ucc/report/complaints")) return "UCC Complaints";
  return menuItems.find((item) => item.matches(path))?.label || "Dashboard";
}

function Sidebar({ user, onLogout }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);
  const mobileButtonRef = useRef(null);
  const location = useLocation();

  const username = String(user?.username || "User");
  const role = String(user?.role || "User").replace(/_/g, " ");
  const initial = username.charAt(0).toUpperCase();
  const pageTitle = getPageTitle(location.pathname);

  // Close menus when navigating, including browser back/forward.
  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key !== "Escape") return;

      if (profileOpen) {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      } else if (mobileOpen) {
        setMobileOpen(false);
        mobileButtonRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [profileOpen, mobileOpen]);

  function handleLogout() {
    setProfileOpen(false);
    setMobileOpen(false);
    onLogout();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
        />
      )}

      {/* Shared sidebar */}
      <aside
        id="ucc-navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col
          border-r border-slate-800 bg-[#101c31] text-white
          transition-[width,transform,visibility] duration-200
          motion-reduce:transition-none lg:visible lg:translate-x-0
          ${mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full"}
          ${collapsed ? "lg:w-[72px]" : "lg:w-60"}`}
      >
        {/* Brand and collapse */}
        <div
          className={`flex h-[68px] shrink-0 items-center gap-3 border-b
            border-white/10 px-4
            ${collapsed ? "lg:justify-center lg:px-2" : ""}`}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <ShieldCheck size={22} strokeWidth={1.8} />
          </div>

          <div className={`min-w-0 flex-1 ${collapsed ? "lg:hidden" : ""}`}>
            <p className="truncate text-[17px] font-semibold tracking-tight">
              UCC Desk
            </p>
            <p className="truncate text-[11px] text-slate-400">
              Management Portal
            </p>
          </div>

          {!collapsed && (
            <button
              type="button"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              aria-controls="ucc-navigation"
              aria-expanded={true}
              onClick={() => setCollapsed(true)}
              className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md
                text-slate-400 hover:bg-white/10 hover:text-white
                focus-visible:outline-2 focus-visible:outline-blue-400 lg:flex"
            >
              <ChevronLeft size={18} />
            </button>
          )}

          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() => {
              setMobileOpen(false);
              mobileButtonRef.current?.focus();
            }}
            className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-white/10
              hover:text-white lg:hidden"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation */}
        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto px-3 py-5"
        >
          <p
            className={`mb-3 px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400
            ${collapsed ? "lg:hidden" : ""}`}
          >
            Workspace
          </p>

          <div className="space-y-1.5">
            {menuItems.map(({ label, path, icon: Icon, matches }) => {
              const active = matches(location.pathname);

              return (
                <NavLink
                  key={path}
                  to={path}
                  title={collapsed ? label : undefined}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`relative flex min-h-11 items-center gap-3 rounded-lg
                    px-3 text-sm transition-colors
                    focus-visible:outline-2 focus-visible:outline-blue-400
                    ${collapsed ? "lg:justify-center lg:px-0" : ""}
                    ${
                      active
                        ? "bg-blue-600 text-white font-medium shadow-sm"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                >
                  <Icon size={19} strokeWidth={1.8} className="shrink-0" />
                  <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                    {label}
                  </span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      </aside>

      {/* Header and routed page */}
      <div
        className={`min-w-0 transition-[margin] duration-200 motion-reduce:transition-none
        ${collapsed ? "lg:ml-[72px]" : "lg:ml-60"}`}
      >
        <header
          className="sticky top-0 z-20 flex h-[68px] items-center justify-between
          gap-3 border-b border-slate-200 bg-white px-3 sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              ref={mobileButtonRef}
              type="button"
              aria-label="Open sidebar"
              aria-controls="ucc-navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg
                text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu size={21} />
            </button>

            {collapsed && (
              <button
                type="button"
                title="Expand sidebar"
                aria-label="Expand sidebar"
                aria-controls="ucc-navigation"
                aria-expanded={false}
                onClick={() => setCollapsed(false)}
                className="hidden h-9 w-9 shrink-0 items-center justify-center
                  rounded-lg border border-slate-200 text-slate-600
                  hover:bg-slate-100 lg:flex"
              >
                <ChevronRight size={20} />
              </button>
            )}

            <div className="min-w-0">
              <p className="hidden text-[11px] text-slate-500 sm:block">
                Workspace
              </p>
              <h1 className="truncate text-sm font-semibold text-slate-800 sm:text-base">
                {pageTitle}
              </h1>
            </div>
          </div>

          {/* Top-right profile */}
          <div ref={profileRef} className="relative min-w-0 shrink-0">
            <button
              ref={profileButtonRef}
              type="button"
              aria-label="Profile and logout"
              aria-expanded={profileOpen}
              aria-controls="ucc-profile"
              onClick={() => setProfileOpen((previous) => !previous)}
              className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left
                transition-colors focus-visible:outline-2 focus-visible:outline-blue-600
                ${profileOpen ? "bg-slate-100" : "hover:bg-slate-50"}`}
            >
              <div className="hidden min-w-0 sm:block">
                <p className="text-[11px] text-slate-500">Hi 👋 Welcome</p>
                <p className="max-w-[144px] truncate text-sm font-medium text-slate-800">
                  {username}
                </p>
              </div>

              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center
                rounded-full bg-blue-100 text-sm font-semibold text-blue-800"
              >
                {initial}
              </div>

              <ChevronDown
                size={15}
                className={`shrink-0 text-slate-400 transition-transform
                  ${profileOpen ? "rotate-180" : ""}`}
              />
            </button>

            {profileOpen && (
              <div
                id="ucc-profile"
                className="absolute right-0 top-full z-50 mt-2 w-60
                  max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl
                  border border-slate-200 bg-white shadow-lg"
              >
                <div className="flex items-center gap-3 border-b border-slate-100 p-4">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center
                    rounded-full bg-blue-100 text-sm font-semibold text-blue-800"
                  >
                    {initial}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 sm:hidden">
                      Hi 👋 Welcome
                    </p>
                    <p className="truncate text-sm font-medium">{username}</p>
                    <p className="mt-0.5 text-xs capitalize text-slate-500">
                      {role}
                    </p>
                  </div>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5
                      text-sm font-medium text-red-700 hover:bg-red-50
                      focus-visible:outline-2 focus-visible:outline-red-500"
                  >
                    <LogOut size={17} />
                    Logout
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export default Sidebar;
