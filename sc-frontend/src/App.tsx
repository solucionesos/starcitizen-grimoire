import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  NavLink,
  Link,
  Navigate,
  useLocation,
} from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import {
  BookOpen,
  ChevronDown,
  Compass,
  Flame,
  Home as HomeIcon,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import logo from './assets/logo.png';
import { getCouncilUsers, getVersion } from './api/client';
import { TERMINOLOGY, type TermEntry } from './constants/terminology';
import { AbyssalToastProvider } from './components/AbyssalToast';
import CharacterPortrait from './components/CharacterPortrait';
import DualLabel from './components/DualLabel';
import Home from './pages/Home';
import Breadcrumbs from './components/Breadcrumbs';
import { AltarProvider } from './context/AltarContext';
import { useAltar } from './context/useAltar';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { AuthModal } from './components/AuthModal';
import Footer from './components/Footer';

// Code-splitting diferido por ruta para reducir el bundle inicial
const Recipes = lazy(() => import('./pages/Recipes'));
const Resources = lazy(() => import('./pages/Resources'));
const Lore = lazy(() => import('./pages/Lore'));
const StarMap = lazy(() => import('./pages/StarMap'));
const Rituales = lazy(() => import('./pages/Rituales'));
const LectitioDivinitatus = lazy(() => import('./pages/LectitioDivinitatus'));
const ResourceDetail = lazy(() => import('./pages/ResourceDetail'));
const LocationDetail = lazy(() => import('./pages/LocationDetail'));
const Wikelo = lazy(() => import('./pages/Wikelo'));
const Datavelo = lazy(() => import('./pages/Datavelo'));
const Bovedas = lazy(() => import('./pages/Bovedas'));
const Altar = lazy(() => import('./pages/Altar'));
const Edictos = lazy(() => import('./pages/Edictos'));
const Conclave = lazy(() => import('./pages/Conclave'));
const BrotherProfile = lazy(() => import('./pages/BrotherProfile'));
const Hermandad = lazy(() => import('./pages/Hermandad'));
const ConcilioAdmin = lazy(() => import('./pages/ConcilioAdmin'));
const CodexIndex = lazy(() => import('./pages/CodexIndex'));
const CodexMandates = lazy(() => import('./pages/CodexMandates'));
const CodexShips = lazy(() => import('./pages/CodexShips'));
const CodexWeapons = lazy(() => import('./pages/CodexWeapons'));
const CodexComponents = lazy(() => import('./pages/CodexComponents'));

type DropdownId = 'orden' | 'codice' | 'operaciones' | 'user';

interface NavGroupItem {
  to: string;
  term: TermEntry;
}

const ORDEN_ITEMS: readonly NavGroupItem[] = [
  { to: '/hermandad', term: TERMINOLOGY.hermandad },
  { to: '/edictos', term: TERMINOLOGY.edictos },
  { to: '/edictos?tab=equipos', term: TERMINOLOGY.escuadras },
  { to: '/conclave', term: TERMINOLOGY.conclave },
  { to: '/divinitatus', term: TERMINOLOGY.divinitatus },
];

const CODICE_ITEMS: readonly NavGroupItem[] = [
  { to: '/codice', term: TERMINOLOGY.codice },
  { to: '/codice/mandatos', term: TERMINOLOGY.mandatos },
  { to: '/codice/ofrendas', term: TERMINOLOGY.ofrendas },
  { to: '/codice/tecnomilagros', term: TERMINOLOGY.tecnomilagros },
  { to: '/codice/arcas-estelares', term: TERMINOLOGY.arcasEstelares },
  { to: '/codice/armamentos', term: TERMINOLOGY.armamentos },
  { to: '/codice/modulos', term: TERMINOLOGY.modulos },
];

const OPERACIONES_ITEMS: readonly NavGroupItem[] = [
  { to: '/nexo', term: TERMINOLOGY.nexo },
  { to: '/datavelo', term: TERMINOLOGY.datavelo },
];

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

function handleDropdownKeyDown(
  e: React.KeyboardEvent,
  menuRef: React.RefObject<HTMLDivElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  isOpen: boolean,
  onOpen: () => void,
  onClose: () => void,
) {
  if (e.key === 'Escape') {
    if (isOpen) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      triggerRef.current?.focus();
    }
    return;
  }

  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const key = e.key;
  e.preventDefault();

  if (!isOpen) {
    onOpen();
    window.requestAnimationFrame(() => {
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
      if (!items || items.length === 0) return;
      if (key === 'ArrowDown') items[0].focus();
      else items[items.length - 1].focus();
    });
    return;
  }

  const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  if (items.length === 0) return;
  const activeIdx = items.indexOf(document.activeElement as HTMLElement);
  if (key === 'ArrowDown') {
    const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % items.length : 0;
    items[nextIdx].focus();
  } else {
    const prevIdx = activeIdx > 0 ? activeIdx - 1 : items.length - 1;
    items[prevIdx].focus();
  }
}

interface NavDropdownGroupProps {
  id: Exclude<DropdownId, 'user'>;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  items: readonly NavGroupItem[];
  isActiveGroup: boolean;
  openDropdown: DropdownId | null;
  setOpenDropdown: React.Dispatch<React.SetStateAction<DropdownId | null>>;
  expanded: boolean;
  onExpandSidebar: () => void;
  onNavigate: () => void;
}

const NavDropdownGroup: React.FC<NavDropdownGroupProps> = ({
  id,
  label,
  subtitle,
  icon,
  items,
  isActiveGroup,
  openDropdown,
  setOpenDropdown,
  expanded,
  onExpandSidebar,
  onNavigate,
}) => {
  const { pathname } = useLocation();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isOpen = openDropdown === id && expanded;
  const menuId = `nav-menu-${id}`;

  return (
    <div
      className={`sidebar-group ${isOpen ? 'open' : ''}`}
      onKeyDown={(e) =>
        handleDropdownKeyDown(
          e,
          menuRef,
          triggerRef,
          isOpen,
          () => {
            onExpandSidebar();
            setOpenDropdown(id);
          },
          () => setOpenDropdown(null),
        )
      }
    >
      <button
        ref={triggerRef}
        type="button"
        className={`sidebar-item ${isActiveGroup ? 'active' : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
        title={label}
        onClick={() => {
          if (!expanded) {
            onExpandSidebar();
            setOpenDropdown(id);
          } else {
            setOpenDropdown((prev) => (prev === id ? null : id));
          }
        }}
      >
        <span className="sidebar-item-icon">{icon}</span>
        <span className="sidebar-item-text">
          <span className="sidebar-item-title">{label}</span>
          <span className="sidebar-item-sub">{subtitle}</span>
        </span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className="sidebar-chevron"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {isOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={label}
          className="sidebar-submenu"
        >
          {items.map((item) => {
            const itemActive =
              item.to === '/codice'
                ? pathname === '/codice'
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                role="menuitem"
                className={`sidebar-subitem ${itemActive ? 'active' : ''}`}
                onClick={onNavigate}
              >
                <DualLabel sacred={item.term.sacred} tactical={item.term.tactical} size="sm" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

const NavCartBadge: React.FC<{ closeMenu: () => void; expanded: boolean }> = ({ closeMenu, expanded }) => {
  const { cart } = useAltar();
  const total = cart.reduce((acc, item) => acc + item.quantity, 0);
  return (
    <NavLink
      to="/altar"
      className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}
      title={`ALTAR [${total}] — Crafting`}
      onClick={closeMenu}
    >
      <span className="sidebar-item-icon" style={{ position: 'relative' }}>
        <Flame size={19} aria-hidden="true" style={{ color: 'var(--secondary)' }} />
        {!expanded && total > 0 && (
          <span className="sidebar-mini-badge tabular-nums">{total}</span>
        )}
      </span>
      <span className="sidebar-item-text">
        <span className="sidebar-item-title tabular-nums" style={{ color: 'var(--secondary)' }}>
          ALTAR [{total}]
        </span>
        <span className="sidebar-item-sub">Crafting</span>
      </span>
    </NavLink>
  );
};

interface UserNavSectionProps {
  onOpenAuth: () => void;
  openDropdown: DropdownId | null;
  setOpenDropdown: React.Dispatch<React.SetStateAction<DropdownId | null>>;
  expanded: boolean;
  onExpandSidebar: () => void;
  onNavigate: () => void;
}

const UserNavSection: React.FC<UserNavSectionProps> = ({
  onOpenAuth,
  openDropdown,
  setOpenDropdown,
  expanded,
  onExpandSidebar,
  onNavigate,
}) => {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [pendingCount, setPendingCount] = useState<number>(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const canAccessCouncil =
    Boolean(user) &&
    user!.status === 'approved' &&
    (user!.role === 'admin' || user!.role === 'consejo');

  useEffect(() => {
    if (!canAccessCouncil) {
      let active = true;
      Promise.resolve().then(() => {
        if (active) setPendingCount(0);
      });
      return () => {
        active = false;
      };
    }

    let cancelled = false;
    getCouncilUsers('pending')
      .then((res) => {
        if (!cancelled) {
          setPendingCount(res.pending_count);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPendingCount(0);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canAccessCouncil, pathname]);

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => {
          onNavigate();
          onOpenAuth();
        }}
        className="btn-primary sidebar-auth-btn"
        title={TERMINOLOGY.cruzarUmbral.tactical}
      >
        <Sparkles size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
        {expanded && <span>{TERMINOLOGY.cruzarUmbral.sacred.toUpperCase()}</span>}
      </button>
    );
  }

  const rankColor = user.rank?.color || 'var(--secondary)';
  const isOpen = openDropdown === 'user' && expanded;
  const menuId = 'nav-menu-user';

  return (
    <div
      className={`sidebar-group ${isOpen ? 'open' : ''}`}
      onKeyDown={(e) =>
        handleDropdownKeyDown(
          e,
          menuRef,
          triggerRef,
          isOpen,
          () => {
            onExpandSidebar();
            setOpenDropdown('user');
          },
          () => setOpenDropdown(null),
        )
      }
    >
      <button
        ref={triggerRef}
        type="button"
        className="sidebar-item sidebar-user-trigger"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
        aria-label={`Menú de ${user.display_name}`}
        title={user.display_name}
        onClick={() => {
          if (!expanded) {
            onExpandSidebar();
            setOpenDropdown('user');
          } else {
            setOpenDropdown((prev) => (prev === 'user' ? null : 'user'));
          }
        }}
      >
        <span className="sidebar-item-icon" style={{ position: 'relative' }}>
          <CharacterPortrait
            src={user.avatar_url || user.discord_avatar}
            alt={user.display_name}
            size={30}
            borderColor={rankColor}
          />
          {canAccessCouncil && pendingCount > 0 && !expanded && (
            <span className="sidebar-mini-badge tabular-nums">{pendingCount}</span>
          )}
        </span>

        <span className="sidebar-item-text">
          <span className="sidebar-item-title" style={{ color: 'var(--text-main)' }}>
            {user.display_name}
          </span>
          <span
            className="sidebar-item-sub"
            style={{ color: rankColor, fontFamily: 'var(--cinzel-font)', opacity: 0.9 }}
          >
            {user.cargo || user.rank?.name}
          </span>
        </span>

        {canAccessCouncil && pendingCount > 0 && expanded && (
          <span
            className="tabular-nums"
            title={`${pendingCount} solicitudes pendientes en el Umbral`}
            style={{
              background: 'var(--primary)',
              color: '#fff',
              borderRadius: '999px',
              padding: '0.06rem 0.4rem',
              fontSize: '0.66rem',
              fontWeight: 700,
              border: '1px solid rgba(212, 175, 55, 0.5)',
              flexShrink: 0,
            }}
          >
            {pendingCount}
          </span>
        )}

        <ChevronDown
          size={14}
          aria-hidden="true"
          className="sidebar-chevron"
          style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>

      {isOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label="Opciones del Hermano"
          className="sidebar-submenu"
        >
          <Link
            to="/hermano"
            role="menuitem"
            className={`sidebar-subitem ${pathname === '/hermano' ? 'active' : ''}`}
            onClick={onNavigate}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <UserCheck size={14} aria-hidden="true" style={{ color: 'var(--secondary)', flexShrink: 0 }} />
              <DualLabel
                sacred={TERMINOLOGY.hermano.sacred}
                tactical={TERMINOLOGY.hermano.tactical}
                size="sm"
              />
            </span>
          </Link>

          {canAccessCouncil && (
            <Link
              to="/concilio"
              role="menuitem"
              className={`sidebar-subitem ${pathname === '/concilio' ? 'active' : ''}`}
              onClick={onNavigate}
            >
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', width: '100%' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                  <Shield size={14} aria-hidden="true" style={{ color: 'var(--accent-conclave)', flexShrink: 0 }} />
                  <DualLabel
                    sacred={TERMINOLOGY.concilio.sacred}
                    tactical={TERMINOLOGY.concilio.tactical}
                    size="sm"
                  />
                </span>
                {pendingCount > 0 && (
                  <span
                    className="tabular-nums"
                    style={{
                      background: 'var(--primary)',
                      color: '#fff',
                      borderRadius: '999px',
                      padding: '0.08rem 0.45rem',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {pendingCount}
                  </span>
                )}
              </span>
            </Link>
          )}

          <button
            type="button"
            role="menuitem"
            className="sidebar-subitem"
            onClick={() => {
              onNavigate();
              logout();
            }}
            style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: '0.2rem', paddingTop: '0.5rem' }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', color: '#fca5a5' }}>
              <LogOut size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
              <DualLabel
                sacred="CERRAR SESIÓN"
                tactical="Abandonar el Umbral"
                size="sm"
                sacredColor="#fca5a5"
              />
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

const ScrollToTop = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
};

const AppShell: React.FC = () => {
  const { pathname, search } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownId | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [gameVersion, setGameVersion] = useState<string>('4.7.0');
  const navRef = useRef<HTMLElement | null>(null);
  const isMobile = useIsMobileViewport();
  const expanded = isMobile ? menuOpen : sidebarPinned || sidebarHovered;

  useEffect(() => {
    let cancelled = false;
    getVersion()
      .then((res) => {
        if (!cancelled && res.version) {
          setGameVersion(res.version);
        }
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (gameVersion) {
      document.title = `Star Grimoire v${gameVersion} | Ancalagon Oblivion Fleet`;
    }
  }, [gameVersion]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        setOpenDropdown(null);
        setMenuOpen(false);
      }
    });
    return () => {
      active = false;
    };
  }, [pathname, search]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const handleGlobalKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleGlobalKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleGlobalKey);
    };
  }, []);

  const closeAllMenus = useCallback(() => {
    setOpenDropdown(null);
    setMenuOpen(false);
    setSidebarHovered(false);
  }, []);

  const isOrdenActive = ['/hermandad', '/edictos', '/conclave', '/divinitatus', '/lore', '/rituales'].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isCodiceActive = pathname === '/codice' || pathname.startsWith('/codice/');
  const isOperacionesActive = ['/nexo', '/datavelo', '/bovedas', '/wikelo'].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  return (
    <>
      <a href="#main-content" className="skip-link">
        Saltar al contenido principal
      </a>
      <ScrollToTop />
      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      {/* Botón flotante móvil (no ocupa altura vertical superior) */}
      {isMobile && (
        <button
          type="button"
          className="mobile-sidebar-fab"
          aria-label={menuOpen ? 'Cerrar menú de navegación' : 'Abrir menú de navegación'}
          aria-expanded={menuOpen}
          aria-controls="primary-sidebar-nav"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
        </button>
      )}

      {isMobile && menuOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* Menú vertical lateral desplegable */}
      <aside
        id="primary-sidebar-nav"
        ref={navRef}
        aria-label="Navegación principal"
        className={`sidebar-nav ${expanded ? 'expanded' : ''} ${isMobile && menuOpen ? 'mobile-open' : ''}`}
        onMouseEnter={() => {
          if (!isMobile) setSidebarHovered(true);
        }}
        onMouseLeave={() => {
          if (!isMobile) {
            setSidebarHovered(false);
            if (!sidebarPinned) setOpenDropdown(null);
          }
        }}
      >
        {/* Cabecera: Logo + Título + Pin */}
        <div className="sidebar-header">
          <Link
            to="/"
            onClick={closeAllMenus}
            className="sidebar-brand"
            title={`Star Grimoire v${gameVersion}`}
          >
            <img src={logo} alt="Star Grimoire" width={34} height={34} className="sidebar-logo" />
            <span className="sidebar-brand-text">
              <span className="sidebar-brand-name">
                Star <span className="accent-rsi">Grimoire</span>
              </span>
              <span className="sidebar-brand-ver tabular-nums">v{gameVersion}</span>
            </span>
          </Link>

          {!isMobile && expanded && (
            <button
              type="button"
              className="sidebar-pin-btn"
              title={sidebarPinned ? 'Colapsar menú' : 'Fijar menú abierto'}
              aria-label={sidebarPinned ? 'Colapsar menú' : 'Fijar menú abierto'}
              onClick={() => setSidebarPinned((prev) => !prev)}
            >
              {sidebarPinned ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            </button>
          )}
        </div>

        {/* Enlaces verticales principales */}
        <nav className="sidebar-links">
          <NavLink
            to="/"
            end
            className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}
            title="INICIO — Portada"
            onClick={closeAllMenus}
          >
            <span className="sidebar-item-icon">
              <HomeIcon size={19} aria-hidden="true" />
            </span>
            <span className="sidebar-item-text">
              <span className="sidebar-item-title">INICIO</span>
              <span className="sidebar-item-sub">Portada</span>
            </span>
          </NavLink>

          <NavDropdownGroup
            id="orden"
            label="LA ORDEN"
            subtitle="Org & Lore"
            icon={<Shield size={19} aria-hidden="true" />}
            items={ORDEN_ITEMS}
            isActiveGroup={isOrdenActive}
            openDropdown={openDropdown}
            setOpenDropdown={setOpenDropdown}
            expanded={expanded}
            onExpandSidebar={() => {
              if (!isMobile) setSidebarHovered(true);
            }}
            onNavigate={closeAllMenus}
          />

          <NavDropdownGroup
            id="codice"
            label="EL CÓDICE"
            subtitle="Guía Juego"
            icon={<BookOpen size={19} aria-hidden="true" />}
            items={CODICE_ITEMS}
            isActiveGroup={isCodiceActive}
            openDropdown={openDropdown}
            setOpenDropdown={setOpenDropdown}
            expanded={expanded}
            onExpandSidebar={() => {
              if (!isMobile) setSidebarHovered(true);
            }}
            onNavigate={closeAllMenus}
          />

          <NavDropdownGroup
            id="operaciones"
            label="OPERACIONES"
            subtitle="Mapa & Mercado"
            icon={<Compass size={19} aria-hidden="true" />}
            items={OPERACIONES_ITEMS}
            isActiveGroup={isOperacionesActive}
            openDropdown={openDropdown}
            setOpenDropdown={setOpenDropdown}
            expanded={expanded}
            onExpandSidebar={() => {
              if (!isMobile) setSidebarHovered(true);
            }}
            onNavigate={closeAllMenus}
          />

          <NavCartBadge closeMenu={closeAllMenus} expanded={expanded} />
        </nav>

        {/* Pie del sidebar: Perfil / Auth */}
        <div className="sidebar-footer">
          <UserNavSection
            onOpenAuth={() => setAuthModalOpen(true)}
            openDropdown={openDropdown}
            setOpenDropdown={setOpenDropdown}
            expanded={expanded}
            onExpandSidebar={() => {
              if (!isMobile) setSidebarHovered(true);
            }}
            onNavigate={closeAllMenus}
          />
        </div>
      </aside>

      <div className="app-shell-body">
        {pathname !== '/nexo' && <Breadcrumbs />}

        <main id="main-content" tabIndex={-1}>
        <Suspense
          fallback={
            <div
              style={{
                padding: '4rem 2rem',
                textAlign: 'center',
                fontFamily: 'var(--cinzel-font)',
                color: 'var(--secondary)',
                letterSpacing: '2px',
                fontSize: '0.88rem',
              }}
            >
              SINTONIZANDO EL VACÍO…
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/hermandad" element={<Hermandad />} />
            <Route path="/hermano/:handle" element={<Hermandad />} />
            <Route path="/edictos" element={<Edictos />} />
            <Route path="/conclave" element={<Conclave />} />
            <Route path="/hermano" element={<BrotherProfile />} />
            <Route path="/concilio" element={<ConcilioAdmin />} />

            {/* Códice Routes */}
            <Route path="/codice" element={<CodexIndex />} />
            <Route path="/codice/mandatos" element={<CodexMandates />} />
            <Route path="/codice/tecnomilagros" element={<Recipes />} />
            <Route path="/codice/ofrendas" element={<Resources />} />
            <Route path="/codice/arcas-estelares" element={<CodexShips />} />
            <Route path="/codice/armamentos" element={<CodexWeapons />} />
            <Route path="/codice/modulos" element={<CodexComponents />} />

            {/* Redirects for legacy and dead routes */}
            <Route path="/missions" element={<Navigate to="/codice/mandatos" replace />} />
            <Route path="/mapa" element={<Navigate to="/codice/ofrendas" replace />} />
            <Route path="/recipes" element={<Navigate to="/codice/tecnomilagros" replace />} />

            {/* Other Sections */}
            <Route path="/nexo" element={<StarMap />} />
            <Route path="/recurso/:id" element={<ResourceDetail />} />
            <Route path="/locacion/:system/:name" element={<LocationDetail />} />
            <Route path="/divinitatus" element={<LectitioDivinitatus />} />
            <Route path="/lore" element={<Lore />} />
            <Route path="/rituales" element={<Rituales />} />
            <Route path="/datavelo" element={<Datavelo />} />
            <Route path="/wikelo" element={<Wikelo />} />
            <Route path="/bovedas" element={<Bovedas />} />
            <Route path="/altar" element={<Altar />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      </div>
    </>
  );
};

const App: React.FC = () => {
  return (
    <MotionConfig reducedMotion="user">
      <AbyssalToastProvider>
        <AuthProvider>
          <AltarProvider>
            <Router>
              <AppShell />
            </Router>
          </AltarProvider>
        </AuthProvider>
      </AbyssalToastProvider>
    </MotionConfig>
  );
};

export default App;
