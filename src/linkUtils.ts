import { DEFAULT_LINK_PREFIXES, type CustomLinkPrefix, type Task } from './types';

export interface ParsedLink {
  href: string;
  label: string;
  raw: string;
  isCustomPrefix?: boolean;
}

export interface TextSegment {
  type: 'text' | 'markdown-link';
  text: string;
  href?: string;
}

const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Strictly allows only http:, https:, and mailto: URLs to prevent javascript:/data: XSS.
 */
export const sanitizeSafeUrl = (rawUrl: string): string | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject explicit non-http(s)/mailto schemes (e.g. javascript:, data:, vbscript:)
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https' && scheme !== 'mailto') {
      return null;
    }
    return trimmed;
  }

  return `https://${trimmed}`;
};

/**
 * Resolves a raw target (full URL, www.*, or custom prefix like go/foo) to a navigable href.
 */
export const resolveLinkHref = (
  rawTarget: string,
  customPrefixes: CustomLinkPrefix[] = DEFAULT_LINK_PREFIXES
): { href: string; displayLabel: string; isCustomPrefix: boolean } | null => {
  const trimmed = rawTarget.trim();
  if (!trimmed) return null;

  // Standard http/https URL
  if (/^https?:\/\//i.test(trimmed)) {
    const cleanHost = trimmed.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
    return { href: trimmed, displayLabel: cleanHost || trimmed, isCustomPrefix: false };
  }

  // Custom link prefixes (e.g., go/design-doc -> https://go/design-doc)
  for (const item of customPrefixes) {
    const prefix = item.prefix.trim();
    if (!prefix) continue;
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase()) && trimmed.length > prefix.length) {
      const remainder = trimmed.slice(prefix.length);
      const base = item.baseUrl.trim();
      const rawHref = base.endsWith('/') || remainder.startsWith('/') ? `${base}${remainder}` : `${base}/${remainder}`;
      const safeHref = sanitizeSafeUrl(rawHref);
      if (!safeHref) return null;
      return { href: safeHref, displayLabel: trimmed, isCustomPrefix: true };
    }
  }

  // Domain-like URL starting with www.
  if (/^www\.[^\s]+\.[^\s]+/i.test(trimmed)) {
    return {
      href: `https://${trimmed}`,
      displayLabel: trimmed.replace(/^www\./i, '').split('/')[0],
      isCustomPrefix: false,
    };
  }

  return null;
};

/**
 * Parses task text for:
 * 1) Inline Markdown links: [Label](url or go/slug)
 * 2) Bare URLs (https?://...) and custom-prefix shortlinks (go/slug, b/123, etc.)
 *
 * Markdown links remain inline as clickable styled links; bare URLs & shortlinks
 * are extracted as clean chips underneath (or rendered directly if no other text exists).
 */
export const parseTaskContent = (
  text: string,
  customPrefixes: CustomLinkPrefix[] = DEFAULT_LINK_PREFIXES
): { segments: TextSegment[]; extractedLinks: ParsedLink[] } => {
  const validPrefixes = (customPrefixes || []).filter(p => p.prefix.trim().length > 0 && p.baseUrl.trim().length > 0);

  // Step 1: Parse Markdown links [label](target)
  const mdRegex = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const rawParts: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = mdRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      rawParts.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    const label = match[1];
    const target = match[2];
    const resolved = resolveLinkHref(target, validPrefixes);
    if (resolved) {
      rawParts.push({ type: 'markdown-link', text: label, href: resolved.href });
    } else {
      const safeHref = sanitizeSafeUrl(target);
      if (safeHref) {
        rawParts.push({ type: 'markdown-link', text: label, href: safeHref });
      } else {
        // Unsafe scheme (e.g., javascript:) — render as plain text instead of a link
        rawParts.push({ type: 'text', text: match[0] });
      }
    }
    lastIndex = mdRegex.lastIndex;
  }
  if (lastIndex < text.length) {
    rawParts.push({ type: 'text', text: text.slice(lastIndex) });
  }

  // Step 2: Inside plain text segments, extract bare http(s) URLs & custom prefix tokens
  const prefixAlts = validPrefixes
    .map(p => escapeRegex(p.prefix.trim()))
    .sort((a, b) => b.length - a.length);

  const tokenPattern = prefixAlts.length > 0
    ? `(https?:\\/\\/[^\\s]+|(?:${prefixAlts.join('|')})[^\\s,;)\\]]+)`
    : `(https?:\\/\\/[^\\s]+)`;
  const bareRegex = new RegExp(`(^|[\\s(\\[])(${tokenPattern})`, 'gi');

  const extractedLinks: ParsedLink[] = [];
  const finalSegments: TextSegment[] = [];

  for (const part of rawParts) {
    if (part.type !== 'text') {
      finalSegments.push(part);
      continue;
    }

    let cleaned = '';
    let cursor = 0;
    let bareMatch: RegExpExecArray | null;
    bareRegex.lastIndex = 0;

    while ((bareMatch = bareRegex.exec(part.text)) !== null) {
      const leading = bareMatch[1] || '';
      const rawToken = bareMatch[2];
      const tokenStart = bareMatch.index + leading.length;

      // Strip trailing punctuation often attached in prose
      const trimmedToken = rawToken.replace(/[.,!?;:]+$/, '');
      const trailingPunct = rawToken.slice(trimmedToken.length);

      const resolved = resolveLinkHref(trimmedToken, validPrefixes);
      if (resolved) {
        cleaned += part.text.slice(cursor, tokenStart);
        extractedLinks.push({
          href: resolved.href,
          label: resolved.displayLabel,
          raw: trimmedToken,
          isCustomPrefix: resolved.isCustomPrefix,
        });
        cleaned += trailingPunct;
        cursor = bareMatch.index + bareMatch[0].length;
      }
    }

    cleaned += part.text.slice(cursor);
    const normalized = cleaned.replace(/\s{2,}/g, ' ');
    if (normalized.trim().length > 0) {
      finalSegments.push({ type: 'text', text: normalized });
    }
  }

  return { segments: finalSegments, extractedLinks };
};

export const isTaskSnoozed = (task: Task, now: Date = new Date()): boolean => {
  if (task.completed) return false;
  if (task.isWaiting) return true;
  if (task.snoozedUntil) {
    const until = new Date(task.snoozedUntil);
    if (!isNaN(until.getTime()) && until.getTime() > now.getTime()) {
      return true;
    }
  }
  return false;
};

export const formatSnoozeLabel = (task: Task): string => {
  if (task.isWaiting) return 'Waiting';
  if (!task.snoozedUntil) return '';
  const until = new Date(task.snoozedUntil);
  if (isNaN(until.getTime())) return '';
  const now = new Date();
  const isSameDay =
    until.getFullYear() === now.getFullYear() &&
    until.getMonth() === now.getMonth() &&
    until.getDate() === now.getDate();

  if (isSameDay) {
    return `Until ${until.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  }
  return `Until ${until.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${until.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
};
