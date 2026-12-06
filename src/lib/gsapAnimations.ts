import { useEffect, useState, type RefObject } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

let pluginRegistered = false;

function ensureGsapPlugin(): void {
  if (typeof window !== 'undefined' && !pluginRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    pluginRegistered = true;
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isLowPowerViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) return true;
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) {
    return true;
  }
  return false;
}

/**
 * Registers clean GSAP entrance, stagger, and ScrollTrigger reveal animations
 * scoped to `containerRef` with deterministic cleanup via `gsap.context().revert()`.
 */
export function useGsapReveal(
  containerRef: RefObject<HTMLElement | null>,
  deps: ReadonlyArray<unknown> = []
): void {
  useEffect(() => {
    const root = containerRef.current;
    if (!root || prefersReducedMotion()) return;

    ensureGsapPlugin();
    const lowPower = isLowPowerViewport();

    const ctx = gsap.context(() => {
      const heroItems = root.querySelectorAll<HTMLElement>('[data-gsap="hero-stagger"]');
      if (heroItems.length > 0) {
        gsap.fromTo(
          heroItems,
          { opacity: 0, y: 18 },
          {
            opacity: 1,
            y: 0,
            duration: 0.62,
            stagger: 0.08,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }

      const heroVisuals = root.querySelectorAll<HTMLElement>('[data-gsap="hero-visual"]');
      if (heroVisuals.length > 0) {
        gsap.fromTo(
          heroVisuals,
          { opacity: 0, y: 24, scale: 0.985 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.72,
            delay: 0.14,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }

      if (!lowPower) {
        const scrollSections = root.querySelectorAll<HTMLElement>('[data-gsap="fade-up"]');
        scrollSections.forEach((el) => {
          gsap.fromTo(
            el,
            { opacity: 0, y: 20 },
            {
              opacity: 1,
              y: 0,
              duration: 0.56,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: el,
                start: 'top 88%',
                once: true,
              },
            }
          );
        });

        const staggerGroups = root.querySelectorAll<HTMLElement>('[data-gsap="stagger-group"]');
        staggerGroups.forEach((group) => {
          const items = group.querySelectorAll<HTMLElement>('[data-gsap="stagger-item"]');
          if (items.length === 0) return;
          gsap.fromTo(
            items,
            { opacity: 0, y: 16 },
            {
              opacity: 1,
              y: 0,
              duration: 0.46,
              stagger: Math.min(0.06, 0.44 / Math.max(items.length, 1)),
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: group,
                start: 'top 88%',
                once: true,
              },
            }
          );
        });

        const subtleShifts = root.querySelectorAll<HTMLElement>('[data-gsap="parallax-y"]');
        subtleShifts.forEach((el) => {
          gsap.fromTo(
            el,
            { y: 12 },
            {
              y: -12,
              ease: 'none',
              scrollTrigger: {
                trigger: el,
                start: 'top bottom',
                end: 'bottom top',
                scrub: 0.5,
              },
            }
          );
        });
      }
    }, root);

    return () => {
      ctx.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Lightweight mount transition for dashboard views and route switches.
 */
export function useGsapPageTransition(
  containerRef: RefObject<HTMLElement | null>,
  transitionKey: string
): void {
  useEffect(() => {
    const el = containerRef.current;
    if (!el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 8 },
        {
          opacity: 1,
          y: 0,
          duration: 0.26,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        }
      );

      const widgets = el.querySelectorAll<HTMLElement>('[data-gsap="widget"]');
      if (widgets.length > 0 && widgets.length <= 14) {
        gsap.fromTo(
          widgets,
          { opacity: 0, y: 10 },
          {
            opacity: 1,
            y: 0,
            duration: 0.34,
            stagger: 0.04,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      }
    }, el);

    return () => {
      ctx.revert();
    };
  }, [containerRef, transitionKey]);
}

/**
 * Animates chart bar elements using compositor-friendly scale transforms.
 */
export function useGsapBarReveal(
  containerRef: RefObject<HTMLElement | null>,
  deps: ReadonlyArray<unknown> = []
): void {
  useEffect(() => {
    const root = containerRef.current;
    if (!root || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const barsX = root.querySelectorAll<HTMLElement>('[data-gsap="bar-x"]');
      if (barsX.length > 0) {
        gsap.fromTo(
          barsX,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            duration: 0.52,
            stagger: 0.035,
            ease: 'power3.out',
            clearProps: 'transform',
          }
        );
      }

      const barsY = root.querySelectorAll<HTMLElement>('[data-gsap="bar-y"]');
      if (barsY.length > 0) {
        gsap.fromTo(
          barsY,
          { scaleY: 0, transformOrigin: 'bottom center' },
          {
            scaleY: 1,
            duration: 0.52,
            stagger: 0.03,
            ease: 'power3.out',
            clearProps: 'transform',
          }
        );
      }
    }, root);

    return () => {
      ctx.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Subtle scanning pulse animation using compositor transform & opacity only.
 */
export function useGsapScanningPulse(
  active: boolean,
  ringRef: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    const el = ringRef.current;
    if (!active || !el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { scale: 0.92, opacity: 0.75 },
        {
          scale: 1.35,
          opacity: 0,
          duration: 1.5,
          repeat: -1,
          ease: 'power2.out',
        }
      );
    }, el);

    return () => {
      ctx.revert();
    };
  }, [active, ringRef]);
}

/**
 * Animates a real numeric counter value cleanly on change.
 */
export function useGsapCountUp(targetValue: number | null, decimals = 0, duration = 0.65): string {
  const [display, setDisplay] = useState<string>(() => {
    if (targetValue === null || !Number.isFinite(targetValue)) return '—';
    return decimals > 0 ? targetValue.toFixed(decimals) : String(Math.round(targetValue));
  });

  useEffect(() => {
    if (targetValue === null || !Number.isFinite(targetValue)) {
      setDisplay('—');
      return;
    }
    if (prefersReducedMotion()) {
      setDisplay(decimals > 0 ? targetValue.toFixed(decimals) : String(Math.round(targetValue)));
      return;
    }

    const counter = { val: 0 };
    const tween = gsap.to(counter, {
      val: targetValue,
      duration,
      ease: 'power2.out',
      onUpdate: () => {
        setDisplay(decimals > 0 ? counter.val.toFixed(decimals) : String(Math.round(counter.val)));
      },
    });

    return () => {
      tween.kill();
    };
  }, [targetValue, decimals, duration]);

  return display;
}

/**
 * GSAP modal entrance animation with guaranteed context cleanup.
 */
export function useGsapModal(
  isOpen: boolean,
  backdropRef: RefObject<HTMLElement | null>,
  dialogRef: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    if (!isOpen || prefersReducedMotion()) return;
    const backdrop = backdropRef.current;
    const dialog = dialogRef.current;
    if (!backdrop && !dialog) return;

    const ctx = gsap.context(() => {
      if (backdrop) {
        gsap.fromTo(
          backdrop,
          { opacity: 0 },
          { opacity: 1, duration: 0.18, ease: 'power2.out', clearProps: 'opacity' }
        );
      }
      if (dialog) {
        gsap.fromTo(
          dialog,
          { opacity: 0, y: 12, scale: 0.98 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.22,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }
    });

    return () => {
      ctx.revert();
    };
  }, [isOpen, backdropRef, dialogRef]);
}
