import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  ChevronDown,
  FileCode2,
  Handshake,
  HelpCircle,
  History,
  Info,
  LayoutDashboard,
  Library,
  Mail,
  Menu,
  Newspaper,
  ShieldCheck,
  X,
} from 'lucide-react';
import { prefersReducedMotion } from '../../lib/gsapAnimations.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import { ThemeToggleButton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface PublicNavbarProps {
  currentRoute: PublicRoute;
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

interface DropdownMenuItem {
  route: PublicRoute;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const RESOURCES_ITEMS: DropdownMenuItem[] = [
  {
    route: '/documentation',
    label: 'Documentation',
    description: 'Platform quickstart & guides for all 8 scanners',
    icon: BookOpen,
  },
  {
    route: '/blog',
    label: 'Blog',
    description: 'Security, DNS, and web performance insights',
    icon: Newspaper,
  },
  {
    route: '/guides',
    label: 'Guides & Tutorials',
    description: 'Step-by-step operational walkthroughs',
    icon: Library,
  },
  {
    route: '/help',
    label: 'Help Centre',
    description: 'Searchable knowledge base & FAQs',
    icon: HelpCircle,
  },
  {
    route: '/documentation#api',
    label: 'API Documentation',
    description: 'Authenticated scan & report endpoints',
    icon: FileCode2,
  },
  {
    route: '/changelog',
    label: 'Changelog',
    description: 'Platform updates & release notes',
    icon: History,
  },
];

const COMPANY_ITEMS: DropdownMenuItem[] = [
  {
    route: '/about',
    label: 'About Us',
    description: 'Our mission and platform capabilities',
    icon: Info,
  },
  {
    route: '/careers',
    label: 'Careers',
    description: 'Engineering & product opportunities',
    icon: Briefcase,
  },
  {
    route: '/partners',
    label: 'Partner Program',
    description: 'Agency, reseller & integration partners',
    icon: Handshake,
  },
  {
    route: '/security',
    label: 'Security',
    description: 'Controls, privacy & responsible disclosure',
    icon: ShieldCheck,
  },
  {
    route: '/contact',
    label: 'Contact Us',
    description: 'Reach product, billing, or support teams',
    icon: Mail,
  },
];

export function PublicNavbar({ currentRoute, user, onNavigate }: PublicNavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'resources' | 'company' | null>(null);
  const [mobileResourcesOpen, setMobileResourcesOpen] = useState(false);
  const [mobileCompanyOpen, setMobileCompanyOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y: -10 },
        { opacity: 1, y: 0, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    }, el);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleLink = (route: PublicRoute) => {
    setMobileOpen(false);
    setOpenDropdown(null);
    onNavigate(route);
  };

  const isResourcesActive =
    currentRoute === '/docs' ||
    currentRoute === '/documentation' ||
    currentRoute === '/documentation#api' ||
    currentRoute === '/api-docs' ||
    currentRoute === '/resources' ||
    currentRoute === '/guides' ||
    currentRoute.startsWith('/guides/') ||
    currentRoute === '/blog' ||
    currentRoute.startsWith('/blog/') ||
    currentRoute === '/help' ||
    currentRoute === '/faq' ||
    currentRoute === '/support' ||
    currentRoute === '/changelog';

  const isCompanyActive =
    currentRoute === '/about' ||
    currentRoute === '/careers' ||
    currentRoute === '/partners' ||
    currentRoute === '/security' ||
    currentRoute === '/security/report' ||
    currentRoute === '/contact';

  const isHeroTransparent = currentRoute === '/' && !scrolled && !openDropdown && !mobileOpen;

  const navLinkClass = (active: boolean) =>
    `px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] ${
      active
        ? 'text-[#172033] dark:text-[#F8FAFC] bg-[#F0F2FA] dark:bg-[#1B2740] font-semibold'
        : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA]/80 dark:hover:bg-[#151F35]'
    }`;

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 z-40 transition-all duration-200 ${
        isHeroTransparent
          ? 'bg-[#F7F8FC]/80 dark:bg-[#0B1020]/80 backdrop-blur-md border-b border-transparent'
          : 'bg-white/95 dark:bg-[#0B1020]/95 backdrop-blur-md border-b border-[#E4E8F0] dark:border-[#293650]'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        {/* Left: Brand Lockup */}
        <button
          type="button"
          onClick={() => handleLink('/')}
          className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] rounded-lg"
        >
          <div className="w-8 h-8 rounded-lg bg-[#10182B] dark:bg-[#151F35] border border-[#293650] overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC] whitespace-nowrap">
            MeshPilot
          </span>
        </button>

        {/* Center: Navigation Links */}
        <nav aria-label="Public Website Navigation" className="hidden lg:flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleLink('/')}
            className={navLinkClass(currentRoute === '/')}
          >
            Home
          </button>

          <button
            type="button"
            onClick={() => handleLink('/features')}
            className={navLinkClass(currentRoute === '/features')}
          >
            Platform
          </button>

          <button
            type="button"
            onClick={() => handleLink('/solutions')}
            className={navLinkClass(currentRoute === '/solutions')}
          >
            Solutions
          </button>

          {/* Resources Dropdown */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openDropdown === 'resources'}
              onClick={() =>
                setOpenDropdown((prev) => (prev === 'resources' ? null : 'resources'))
              }
              className={`inline-flex items-center gap-1 ${navLinkClass(
                isResourcesActive || openDropdown === 'resources'
              )}`}
            >
              <span>Resources</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openDropdown === 'resources' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openDropdown === 'resources' && (
              <div className="mp-dropdown-enter absolute left-0 top-full mt-2 w-80 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] shadow-[0_20px_50px_rgba(11,16,32,0.14)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.6)] p-2 grid grid-cols-1 gap-1 z-50">
                {RESOURCES_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors flex items-start gap-3 group cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center shrink-0 text-[#7C3AED] dark:text-[#8B5CF6] group-hover:bg-[#7C3AED] dark:group-hover:bg-[#8B5CF6] group-hover:text-white group-hover:border-[#7C3AED] dark:group-hover:border-[#8B5CF6] transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5] leading-snug mt-0.5">
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleLink('/pricing')}
            className={navLinkClass(currentRoute === '/pricing')}
          >
            Pricing
          </button>

          {/* Company Dropdown */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openDropdown === 'company'}
              onClick={() =>
                setOpenDropdown((prev) => (prev === 'company' ? null : 'company'))
              }
              className={`inline-flex items-center gap-1 ${navLinkClass(
                isCompanyActive || openDropdown === 'company'
              )}`}
            >
              <span>Company</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openDropdown === 'company' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openDropdown === 'company' && (
              <div className="mp-dropdown-enter absolute right-0 top-full mt-2 w-80 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] shadow-[0_20px_50px_rgba(11,16,32,0.14)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.6)] p-2 grid grid-cols-1 gap-1 z-50">
                {COMPANY_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors flex items-start gap-3 group cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center shrink-0 text-[#0284C7] dark:text-[#38BDF8] group-hover:bg-[#7C3AED] dark:group-hover:bg-[#8B5CF6] group-hover:text-white group-hover:border-[#7C3AED] dark:group-hover:border-[#8B5CF6] transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5] leading-snug mt-0.5">
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Right: Theme Switcher + Auth Actions */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          <ThemeToggleButton compact />

          {user ? (
            <button
              type="button"
              onClick={() => handleLink('/dashboard')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_10px_rgba(124,58,237,0.25)]"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Dashboard</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="px-3.5 py-2 text-xs font-semibold text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-lg border border-[#E4E8F0] dark:border-[#293650] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => handleLink('/register')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_10px_rgba(124,58,237,0.25)]"
              >
                <span>Get Started</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Mobile Actions */}
        <div className="flex lg:hidden items-center gap-2">
          <ThemeToggleButton compact />
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="p-2 rounded-lg text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="mp-dropdown-enter lg:hidden border-t border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#10182B] px-4 py-4 space-y-2 max-h-[82vh] overflow-y-auto shadow-[0_20px_48px_rgba(11,16,32,0.16)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleLink('/')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/'
                  ? 'text-[#172033] dark:text-[#F8FAFC] bg-[#F0F2FA] dark:bg-[#1B2740] font-semibold'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => handleLink('/features')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/features'
                  ? 'text-[#172033] dark:text-[#F8FAFC] bg-[#F0F2FA] dark:bg-[#1B2740] font-semibold'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => handleLink('/solutions')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/solutions'
                  ? 'text-[#172033] dark:text-[#F8FAFC] bg-[#F0F2FA] dark:bg-[#1B2740] font-semibold'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              Solutions
            </button>

            <div className="rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#151F35]">
              <button
                type="button"
                onClick={() => setMobileResourcesOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-[#172033] dark:text-[#F8FAFC]"
              >
                <span>Resources</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#596579] dark:text-[#A7B1C5] transition-transform ${
                    mobileResourcesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {mobileResourcesOpen && (
                <div className="px-2 pb-2 space-y-1">
                  {RESOURCES_ITEMS.map((item) => (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left px-3 py-2 text-xs font-medium rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-white dark:hover:bg-[#1B2740]"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleLink('/pricing')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/pricing'
                  ? 'text-[#172033] dark:text-[#F8FAFC] bg-[#F0F2FA] dark:bg-[#1B2740] font-semibold'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              Pricing
            </button>

            <div className="rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#151F35]">
              <button
                type="button"
                onClick={() => setMobileCompanyOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-[#172033] dark:text-[#F8FAFC]"
              >
                <span>Company</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#596579] dark:text-[#A7B1C5] transition-transform ${
                    mobileCompanyOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {mobileCompanyOpen && (
                <div className="px-2 pb-2 space-y-1">
                  {COMPANY_ITEMS.map((item) => (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left px-3 py-2 text-xs font-medium rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-white dark:hover:bg-[#1B2740]"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] flex flex-col sm:flex-row gap-2">
            {user ? (
              <button
                type="button"
                onClick={() => handleLink('/dashboard')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Open Dashboard</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleLink('/login')}
                  className="w-full px-4 py-2.5 text-sm font-semibold rounded-lg border border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740]"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/register')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
