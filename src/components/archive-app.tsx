"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, Layers, LayoutDashboard, Menu, Moon, ScrollText, Search, Settings2, Sun, Tv, X } from "lucide-react";
import { initStore, useDemoStore } from "@/lib/demo-store";
import { switchTheme } from "@/lib/theme-transition";
import { SearchPalette } from "./search-palette";

const navigation = [
  { id: "dashboard", label: "Dashboard", short: "Home", icon: LayoutDashboard },
  { id: "anime", label: "Anime library", short: "Anime", icon: Tv },
  { id: "manga", label: "Manga library", short: "Manga", icon: BookOpen },
  { id: "manhwa", label: "Manhwa library", short: "Manhwa", icon: Layers },
  { id: "manhua", label: "Manhua library", short: "Manhua", icon: ScrollText },
  { id: "statistics", label: "Statistics", short: "Stats", icon: BarChart3 },
  { id: "settings", label: "Settings", short: "Settings", icon: Settings2 },
];

export function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/dashboard";
  const segments = pathname.split("/").filter(Boolean);
  const section = segments[0] ?? "dashboard";
  const [menu, setMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { reduceMotion, compact, theme } = useDemoStore();
  const resolvedTheme = theme === "light" || (theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches) ? "light" : "dark";

  useEffect(() => { void initStore(); }, []);

  useEffect(() => {
    const root = document.documentElement;
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: light)") : null;
    const apply = () => {
      const resolved = theme === "system" ? (media?.matches ? "light" : "dark") : theme;
      root.dataset.theme = resolved;
    };
    apply();
    if (theme === "system" && media?.addEventListener) {
      media.addEventListener("change", apply);
      return () => media.removeEventListener("change", apply);
    }
  }, [theme]);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing)) {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const label = navigation.find(item => item.id === section)?.label ?? (section === "title" ? "Title details" : "Not found");
  const index = navigation.findIndex(item => item.id === section) + 1 || 8;
  return <div className={`app ${section === "dashboard" ? "is-home" : ""} ${reduceMotion ? "reduce-motion" : ""} ${compact ? "compact" : ""}`}>
    <button className={`drawer-veil ${menu ? "is-open" : ""}`} aria-label="Close navigation" aria-hidden={!menu} tabIndex={menu ? 0 : -1} onClick={() => setMenu(false)}/>
    <aside className={`drawer ${menu ? "is-open" : ""}`} aria-label="Navigation" aria-hidden={!menu} inert={!menu}>
      <div className="drawer-top"><span className="meta-label">Index</span><button className="icon-btn" aria-label="Close navigation" onClick={() => setMenu(false)}><X size={20}/></button></div>
      <nav className="drawer-nav">{navigation.map((item, position) => <Link key={item.id} href={`/${item.id}`} className={`drawer-link ${section === item.id ? "is-active" : ""}`} onClick={() => setMenu(false)}><span className="drawer-num mono">{position + 1}</span>{item.label}</Link>)}</nav>
      <div className="drawer-foot meta-label">Panel × Pixel — Personal archive</div>
    </aside>
    <aside className="side">
      <Link href="/dashboard" className="side-brand" aria-label="Panel × Pixel home">
        <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M5 7h23v27H5z" fill="none" stroke="currentColor" strokeWidth="2.5"/><path d="M12 3h23v27h-4M10 14h13M10 19h9" fill="none" stroke="currentColor" strokeWidth="2.5"/></svg></span>
        <span className="side-brand-text"><span>Panel</span><span><b>×</b> Pixel</span></span>
      </Link>
      <nav className="side-nav" aria-label="Main navigation">
        {navigation.map(({ id: navId, label: navLabel, short, icon: Icon }) => <Link key={navId} href={`/${navId}`} className={`side-link ${section === navId ? "is-active" : ""}`} aria-current={section === navId ? "page" : undefined} title={navLabel}><Icon size={18} strokeWidth={1.5}/><span>{short}</span></Link>)}
      </nav>
      <div className="side-foot"><span className="side-dot" aria-hidden="true"/><span className="side-avatar">P</span></div>
    </aside>
    <div className="shell">
      <header className="topbar">
        <button className="icon-btn mobile-menu" aria-label={menu ? "Close navigation" : "Open navigation"} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
        <div className="crumb"><span className="meta-label">Archive</span><span className="crumb-slash">/</span><span className="meta-label crumb-current">{label}</span></div>
        <div className="top-actions">
          <button type="button" className="icon-btn" aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={(event) => switchTheme(resolvedTheme === "dark" ? "light" : "dark", event.currentTarget)}>
            {resolvedTheme === "dark" ? <Sun size={18} strokeWidth={1.5}/> : <Moon size={18} strokeWidth={1.5}/>}
          </button>
          <button type="button" className="search-trigger" aria-label="Search titles and pages" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}><Search size={16}/><span className="search-trigger-label">Search</span><kbd>Ctrl K</kbd></button>
          <span className="demo-indicator" title="Demo with sample titles. Changes stay in this tab until you reload. Reloading resets the demo."><i aria-hidden="true"/>Demo<span className="demo-indicator-detail"> · resets on reload</span></span>
        </div>
      </header>
      <main className={`page page-${section} ${compact ? "is-compact" : ""}`}>
        {children}
      </main>
      <footer className="site-foot"><span className="meta-label">Panel × Pixel — Vol. {index}</span><span className="meta-label">This session only</span></footer>
    </div>
    <SearchPalette open={searchOpen} onOpenChange={setSearchOpen}/>
  </div>;
}
