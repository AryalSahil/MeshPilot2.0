import { useEffect } from 'react';

interface SeoMeta {
  title: string;
  description: string;
  canonicalPath?: string;
  ogType?: 'website' | 'article';
  jsonLd?: Record<string, unknown> | null;
}

function upsertMeta(attr: 'name' | 'property', key: string, value: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', value);
}

function upsertCanonical(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function usePageSeo({
  title,
  description,
  canonicalPath,
  ogType = 'website',
  jsonLd = null,
}: SeoMeta) {
  const jsonLdSerialized = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    document.title = title;
    const cleanPath =
      canonicalPath ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://meshpilot.vercel.app';
    const canonicalUrl = `${origin}${cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`}`;

    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);
    upsertCanonical(canonicalUrl);

    const existingScript = document.getElementById('meshpilot-jsonld');
    if (jsonLdSerialized) {
      let script = existingScript as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = 'meshpilot-jsonld';
        script.type = 'application/ld+json';
        document.head.appendChild(script);
      }
      script.textContent = jsonLdSerialized;
    } else if (existingScript) {
      existingScript.remove();
    }
  }, [title, description, canonicalPath, ogType, jsonLdSerialized]);
}
