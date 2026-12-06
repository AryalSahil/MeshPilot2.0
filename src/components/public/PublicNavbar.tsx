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
        { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' }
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

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 z-40 transition-all duration-200 ${
        isHeroTransparent
          ? 'bg-white/75 backdrop-blur-md border-b border-transparent'
          : 'bg-white/95 backdrop-blur-md border-b border-[#E5E5E5]'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Left: Brand Lockup */}
        <button
          type="button"
          onClick={() => handleLink('/')}
          className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-lg"
        >
          <div className="w-8 h-8 rounded-lg bg-black border border-black overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot"
              className="w-full h-full object-cover grayscale contrast-125"
            />
          </div>
          <span className="text-base font-bold tracking-tight text-black whitespace-nowrap">
            MeshPilot
          </span>
        </button>

        {/* Center: Navigation Links */}
        <nav aria-label="Public Website Navigation" className="hidden lg:flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleLink('/features')}
            className={`px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
              currentRoute === '/features'
                ? 'text-black bg-[#F7F7F7] font-semibold'
                : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]/70'
            }`}
          >
            Platform
          </button>

          <button
            type="button"
            onClick={() => handleLink('/solutions')}
            className={`px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
              currentRoute === '/solutions'
                ? 'text-black bg-[#F7F7F7] font-semibold'
                : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]/70'
            }`}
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
              className={`inline-flex items-center gap-1 px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
                isResourcesActive || openDropdown === 'resources'
                  ? 'text-black bg-[#F7F7F7] font-semibold'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]/70'
              }`}
            >
              <span>Resources</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openDropdown === 'resources' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openDropdown === 'resources' && (
              <div className="mp-dropdown-enter absolute left-0 top-full mt-2 w-80 rounded-xl bg-white border border-[#E5E5E5] shadow-[0_20px_50px_rgba(0,0,0,0.08)] p-2 grid grid-cols-1 gap-1 z-50">
                {RESOURCES_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-[#F7F7F7] transition-colors flex items-start gap-3 group cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center shrink-0 text-[#111111] group-hover:bg-black group-hover:text-white group-hover:border-black transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#111111]">{item.label}</div>
                        <div className="text-[11px] text-[#666666] leading-snug mt-0.5">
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
            className={`px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
              currentRoute === '/pricing'
                ? 'text-black bg-[#F7F7F7] font-semibold'
                : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]/70'
            }`}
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
              className={`inline-flex items-center gap-1 px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
                isCompanyActive || openDropdown === 'company'
                  ? 'text-black bg-[#F7F7F7] font-semibold'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]/70'
              }`}
            >
              <span>Company</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openDropdown === 'company' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openDropdown === 'company' && (
              <div className="mp-dropdown-enter absolute right-0 top-full mt-2 w-80 rounded-xl bg-white border border-[#E5E5E5] shadow-[0_20px_50px_rgba(0,0,0,0.08)] p-2 grid grid-cols-1 gap-1 z-50">
                {COMPANY_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleLink(item.route)}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-[#F7F7F7] transition-colors flex items-start gap-3 group cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center shrink-0 text-[#111111] group-hover:bg-black group-hover:text-white group-hover:border-black transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#111111]">{item.label}</div>
                        <div className="text-[11px] text-[#666666] leading-snug mt-0.5">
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

        {/* Right: Auth Actions */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleLink('/dashboard')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-black hover:bg-[#222222] text-white transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Dashboard</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#F7F7F7] rounded-lg border border-[#E5E5E5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => handleLink('/register')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-black hover:bg-[#222222] text-white transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Get Started</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Mobile Menu Trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="lg:hidden p-2 rounded-lg text-[#111111] hover:bg-[#F7F7F7] transition-colors cursor-pointer"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="mp-dropdown-enter lg:hidden border-t border-[#E5E5E5] bg-white px-4 py-4 space-y-2 max-h-[82vh] overflow-y-auto shadow-[0_16px_40px_rgba(0,0,0,0.08)]">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleLink('/features')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/features'
                  ? 'text-black bg-[#F7F7F7] font-semibold'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
              }`}
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => handleLink('/solutions')}
              className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                currentRoute === '/solutions'
                  ? 'text-black bg-[#F7F7F7] font-semibold'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
              }`}
            >
              Solutions
            </button>

            <div className="rounded-lg border border-[#E5E5E5] bg-[#F7F7F7]/50">
              <button
                type="button"
                onClick={() => setMobileResourcesOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-[#111111]"
              >
                <span>Resources</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#666666] transition-transform ${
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
                      className="w-full text-left px-3 py-2 text-xs font-medium rounded-lg text-[#666666] hover:text-black hover:bg-white"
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
                  ? 'text-black bg-[#F7F7F7] font-semibold'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
              }`}
            >
              Pricing
            </button>

            <div className="rounded-lg border border-[#E5E5E5] bg-[#F7F7F7]/50">
              <button
                type="button"
                onClick={() => setMobileCompanyOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-[#111111]"
              >
                <span>Company</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#666666] transition-transform ${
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
                      className="w-full text-left px-3 py-2 text-xs font-medium rounded-lg text-[#666666] hover:text-black hover:bg-white"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E5E5E5] flex flex-col sm:flex-row gap-2">
            {user ? (
              <button
                type="button"
                onClick={() => handleLink('/dashboard')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-black hover:bg-[#222222] text-white"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Open Dashboard</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleLink('/login')}
                  className="w-full px-4 py-2.5 text-sm font-semibold rounded-lg border border-[#E5E5E5] text-[#111111] hover:bg-[#F7F7F7]"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/register')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-lg bg-black hover:bg-[#222222] text-white"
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
