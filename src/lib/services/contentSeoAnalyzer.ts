import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import type {
  ContentActionItemDoc,
  ContentCategoryScoreDoc,
  ContentIssueDoc,
  ContentIssueSeverity,
  ContentMetricsDoc,
  ContentStrengthDoc,
  ContentSuggestionsDoc,
  ContentType,
  DetectedHeadingDoc,
  SearchIntent,
  SecondaryKeywordStatDoc,
} from '@/lib/models/ContentAnalysis';

export interface ContentAnalysisInput {
  title?: string | null;
  targetKeyword: string;
  secondaryKeywords?: string[];
  searchIntent?: SearchIntent | null;
  contentType: ContentType;
  contentText: string;
}

export interface ContentAnalysisOutput {
  contentHash: string;
  overallScore: number;
  scoringFormulaNote: string;
  categoryScores: ContentCategoryScoreDoc[];
  metrics: ContentMetricsDoc;
  strengths: ContentStrengthDoc[];
  issues: ContentIssueDoc[];
  actionPlan: ContentActionItemDoc[];
  suggestions: ContentSuggestionsDoc;
  summary: string;
  aiEnhanced: false;
  aiNote: string;
}

const SEVERITY_RANK: Record<ContentIssueSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  blog_post: 'blog post',
  article: 'article',
  landing_page: 'landing page',
  product_description: 'product description',
  guide: 'comprehensive guide',
  comparison: 'comparison page',
  other: 'page',
};

const CONTENT_TYPE_MIN_WORDS: Record<ContentType, { thin: number; recommended: number }> = {
  blog_post: { thin: 300, recommended: 700 },
  article: { thin: 350, recommended: 800 },
  guide: { thin: 600, recommended: 1200 },
  comparison: { thin: 400, recommended: 900 },
  landing_page: { thin: 180, recommended: 400 },
  product_description: { thin: 80, recommended: 180 },
  other: { thin: 200, recommended: 500 },
};

const INTENT_SIGNALS: Record<SearchIntent, { label: string; patterns: RegExp[]; missingHint: string }> = {
  informational: {
    label: 'Informational',
    patterns: [
      /\b(what is|how to|why|guide|steps?|tutorial|learn|explained|example|faq|meaning|tips?)\b/i,
      /\b(first|second|next|finally|summary|takeaway|in short)\b/i,
    ],
    missingHint: 'Add clear definitions, step-by-step explanations, concrete examples, or a short FAQ block answering follow-up reader questions.',
  },
  commercial: {
    label: 'Commercial investigation',
    patterns: [
      /\b(compare|comparison|vs\.?|versus|best|top|review|pros|cons|alternative|features?|criteria|pricing)\b/i,
      /\b(who is it for|worth it|recommend|benchmark|drawback|limitation)\b/i,
    ],
    missingHint: 'Include objective comparison criteria, clear pros and cons, and guidance on who each option fits best.',
  },
  transactional: {
    label: 'Transactional',
    patterns: [
      /\b(buy|order|pricing|price|plan|plans|free trial|sign up|get started|book|demo|checkout|download|subscribe|quote)\b/i,
      /\b(guarantee|refund|support|included|delivery|shipping|security|cta)\b/i,
    ],
    missingHint: 'Add clear next-step CTAs, key inclusions/benefits, pricing or offer context (only verified facts), and common buyer objections.',
  },
  navigational: {
    label: 'Navigational',
    patterns: [
      /\b(login|log in|sign in|dashboard|account|support|docs|documentation|contact|status|home|official)\b/i,
      /\b(help center|portal|app|resources)\b/i,
    ],
    missingHint: 'State clearly what destination/resource this page represents and signpost primary user actions near the top.',
  },
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function excerpt(text: string, maxLen = 140): string {
  const clean = normalizeWhitespace(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function slugify(value: string): string {
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 65)
    .replace(/-+$/, '');
  return clean || 'target-page-slug';
}

function countPhraseOccurrences(haystack: string, phrase: string): number {
  const normalizedPhrase = normalizeWhitespace(phrase).toLowerCase();
  if (!normalizedPhrase) return 0;
  const tokens = normalizedPhrase.split(' ').map(escapeRegex);
  const pattern = new RegExp(`(?<![a-z0-9])${tokens.join('\\s+')}(?![a-z0-9])`, 'gi');
  const matches = haystack.match(pattern);
  return matches ? matches.length : 0;
}

function containsKeywordLoose(haystack: string, phrase: string): boolean {
  return countPhraseOccurrences(haystack, phrase) > 0;
}

function estimateSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!cleaned) return 0;
  if (cleaned.length <= 3) return 1;
  const withoutSilent = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = withoutSilent.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

interface ParsedContent {
  plainText: string;
  paragraphs: string[];
  headings: DetectedHeadingDoc[];
  listCount: number;
  sections: Array<{ heading: DetectedHeadingDoc | null; text: string; wordCount: number }>;
  sentences: string[];
  words: string[];
}

function parseSubmittedContent(raw: string): ParsedContent {
  const hasHtmlTags = /<\/?(?:h[1-6]|p|li|ul|ol|div|section|article|br)\b/i.test(raw);
  const headings: DetectedHeadingDoc[] = [];
  let listCount = 0;
  let working = raw;

  if (hasHtmlTags) {
    const $ = cheerio.load(raw);
    $('script, style, noscript').remove();
    $('h1, h2, h3, h4, h5, h6').each((_idx, el) => {
      const level = Number(el.tagName.slice(1));
      const text = normalizeWhitespace($(el).text());
      if (text) headings.push({ level, text });
    });
    listCount = $('li').length;

    // Convert block boundaries into newlines so plainText extraction keeps paragraphs & headings.
    $('h1, h2, h3, h4, h5, h6').each((_idx, el) => {
      const level = Number(el.tagName.slice(1));
      const text = normalizeWhitespace($(el).text());
      $(el).replaceWith(`\n\n${'#'.repeat(level)} ${text}\n\n`);
    });
    $('li').each((_idx, el) => {
      const text = normalizeWhitespace($(el).text());
      $(el).replaceWith(`\n- ${text}`);
    });
    $('p, div, br, section, article').each((_idx, el) => {
      if (el.tagName.toLowerCase() === 'br') {
        $(el).replaceWith('\n');
      } else {
        $(el).append('\n\n');
      }
    });
    working = $.root().text();
  } else {
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const mdHeading = /^\s*(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (mdHeading && mdHeading[1] && mdHeading[2]) {
        headings.push({
          level: mdHeading[1].length,
          text: normalizeWhitespace(mdHeading[2]),
        });
      }
      if (/^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line)) {
        listCount += 1;
      }
    }
  }

  // Split into sections anchored by Markdown headings (HTML headings were normalized above).
  const rawLines = working.split(/\r?\n/);
  const sections: Array<{ heading: DetectedHeadingDoc | null; text: string; wordCount: number }> = [];
  let currentHeading: DetectedHeadingDoc | null = null;
  let currentBuffer: string[] = [];

  const flushSection = () => {
    const joined = normalizeWhitespace(currentBuffer.join(' '));
    if (joined || currentHeading) {
      const wc = joined ? joined.split(/\s+/).filter(Boolean).length : 0;
      sections.push({ heading: currentHeading, text: joined, wordCount: wc });
    }
    currentBuffer = [];
  };

  for (const line of rawLines) {
    const mdHeading = /^\s*(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (mdHeading && mdHeading[1] && mdHeading[2]) {
      flushSection();
      currentHeading = {
        level: mdHeading[1].length,
        text: normalizeWhitespace(mdHeading[2]),
      };
    } else {
      currentBuffer.push(line);
    }
  }
  flushSection();

  // Strip Markdown formatting markers for prose metrics (words, sentences, paragraphs).
  const stripped = working
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~>]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  const paragraphs = stripped
    .split(/\n\s*\n+/)
    .map((p) => normalizeWhitespace(p))
    .filter((p) => p.length > 0);

  const plainText = normalizeWhitespace(stripped);
  const words = plainText ? plainText.match(/[A-Za-z0-9'’-]+/g) ?? [] : [];
  const sentences = plainText
    ? plainText
        .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
        .map((s) => normalizeWhitespace(s))
        .filter((s) => s.split(/\s+/).length >= 3)
    : [];

  return {
    plainText,
    paragraphs,
    headings,
    listCount,
    sections,
    sentences,
    words,
  };
}

function findRepeatedSentences(sentences: string[]): string[] {
  const counts = new Map<string, { raw: string; count: number }>();
  for (const s of sentences) {
    const key = s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (key.split(/\s+/).length < 6) continue;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { raw: s, count: 1 });
    }
  }
  return [...counts.values()]
    .filter((entry) => entry.count >= 2)
    .map((entry) => entry.raw)
    .slice(0, 5);
}

function buildFaqOpportunities(keyword: string, contentType: ContentType): string[] {
  const kw = normalizeWhitespace(keyword);
  const base = [
    `What is ${kw} and why does it matter?`,
    `How do you get started with ${kw}?`,
    `What are the most common mistakes with ${kw}?`,
  ];
  if (contentType === 'comparison' || contentType === 'commercial' as string) {
    base.push(`How should you evaluate different options for ${kw}?`);
  } else if (contentType === 'product_description' || contentType === 'landing_page') {
    base.push(`Who is ${kw} best suited for?`);
  } else {
    base.push(`What results or limitations should readers expect from ${kw}?`);
  }
  return base;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function statusFromScore(score: number): 'good' | 'warn' | 'fail' {
  if (score >= 80) return 'good';
  if (score >= 55) return 'warn';
  return 'fail';
}

/**
 * Pure, deterministic + heuristic Content SEO Analysis Engine.
 * - Never executes HTML or invents internal URLs/facts.
 * - Does not enforce arbitrary universal keyword-density percentages.
 * - Clearly labels deterministic vs heuristic assessments.
 * - Scores missing optional inputs (e.g. search intent) as `unavailable`, never failure.
 */
export function analyzeContentSeo(input: ContentAnalysisInput): ContentAnalysisOutput {
  const title = input.title?.trim() || null;
  const targetKeyword = normalizeWhitespace(input.targetKeyword);
  const secondaryKeywords = (input.secondaryKeywords ?? [])
    .map((k) => normalizeWhitespace(k))
    .filter((k) => k.length > 0 && k.toLowerCase() !== targetKeyword.toLowerCase())
    .slice(0, 12);
  const searchIntent = input.searchIntent ?? null;
  const contentType = input.contentType;
  const rawText = input.contentText;
  const contentHash = crypto.createHash('sha256').update(rawText, 'utf8').digest('hex');

  const parsed = parseSubmittedContent(rawText);
  const wordCount = parsed.words.length;
  const characterCount = rawText.length;
  const sentenceCount = Math.max(parsed.sentences.length, wordCount > 0 ? 1 : 0);
  const paragraphCount = parsed.paragraphs.length;
  const avgSentenceWords = sentenceCount > 0 ? Number((wordCount / sentenceCount).toFixed(1)) : 0;
  const avgParagraphWords = paragraphCount > 0 ? Number((wordCount / paragraphCount).toFixed(1)) : 0;
  const estimatedReadingMinutes = wordCount > 0 ? Math.max(1, Math.round(wordCount / 220)) : 0;

  let fleschReadingEase: number | null = null;
  if (wordCount >= 30 && sentenceCount >= 1) {
    const syllables = parsed.words.reduce((sum, w) => sum + estimateSyllables(w), 0);
    const rawFlesch = 206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (syllables / wordCount);
    fleschReadingEase = Number(Math.max(0, Math.min(100, rawFlesch)).toFixed(1));
  }

  const introSlice = parsed.words.slice(0, 100).join(' ');
  const combinedHeadingsText = parsed.headings.map((h) => h.text).join(' | ');
  const primaryKeywordCount = countPhraseOccurrences(parsed.plainText, targetKeyword);
  const primaryKeywordInTitle = title ? containsKeywordLoose(title, targetKeyword) : null;
  const primaryKeywordInIntro = containsKeywordLoose(introSlice, targetKeyword);
  const primaryKeywordInHeadings = containsKeywordLoose(combinedHeadingsText, targetKeyword);

  // Content quarter distribution (4 slices across the text).
  const quarterSize = Math.max(1, Math.ceil(parsed.words.length / 4));
  const primaryKeywordQuarters: [boolean, boolean, boolean, boolean] = [
    containsKeywordLoose(parsed.words.slice(0, quarterSize).join(' '), targetKeyword),
    containsKeywordLoose(parsed.words.slice(quarterSize, quarterSize * 2).join(' '), targetKeyword),
    containsKeywordLoose(parsed.words.slice(quarterSize * 2, quarterSize * 3).join(' '), targetKeyword),
    containsKeywordLoose(parsed.words.slice(quarterSize * 3).join(' '), targetKeyword),
  ];

  const secondaryKeywordStats: SecondaryKeywordStatDoc[] = secondaryKeywords.map((kw) => ({
    keyword: kw,
    count: countPhraseOccurrences(parsed.plainText, kw),
    inTitle: title ? containsKeywordLoose(title, kw) : false,
    inHeadings: containsKeywordLoose(combinedHeadingsText, kw),
    inIntro: containsKeywordLoose(introSlice, kw),
  }));

  const h1Count = parsed.headings.filter((h) => h.level === 1).length;
  const h2Count = parsed.headings.filter((h) => h.level === 2).length;
  const h3Count = parsed.headings.filter((h) => h.level === 3).length;
  const firstParaWords = parsed.paragraphs[0]?.split(/\s+/).length ?? 0;
  const lastPara = parsed.paragraphs[parsed.paragraphs.length - 1] ?? '';
  const hasIntro = firstParaWords >= 18;
  const hasConclusion =
    paragraphCount >= 2 &&
    (/\b(conclusion|summary|final thoughts|next steps|key takeaway|wrap up|in short|to summarize|overall)\b/i.test(
      lastPara
    ) ||
      /\b(conclusion|summary|next steps|key takeaways|wrap up)\b/i.test(
        parsed.headings[parsed.headings.length - 1]?.text ?? ''
      ) ||
      lastPara.split(/\s+/).length >= 30);

  const strengths: ContentStrengthDoc[] = [];
  const issues: ContentIssueDoc[] = [];
  const addIssue = (item: ContentIssueDoc) => {
    issues.push(item);
  };
  const addStrength = (item: ContentStrengthDoc) => {
    strengths.push(item);
  };

  // --- 1. KEYWORD OPTIMIZATION (weight 25, deterministic) ---
  let kwScore = 100;
  const kwWords = Math.max(1, targetKeyword.split(/\s+/).length);
  const kwWordShare = wordCount > 0 ? (primaryKeywordCount * kwWords) / wordCount : 0;

  if (primaryKeywordCount === 0) {
    kwScore -= 65;
    addIssue({
      id: 'kw-missing',
      category: 'keyword_optimization',
      severity: 'critical',
      title: 'Target keyword does not appear in the body content',
      whyItMatters:
        'Readers and search engines rely on clear topical wording in the body to confirm the page actually addresses the target subject.',
      affectedText: parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null,
      recommendation: `Weave "${targetKeyword}" naturally into your opening section, at least one subheading, and body copy where it genuinely helps the reader.`,
      example: `"Understanding ${targetKeyword} starts with addressing the exact question your reader searched for."`,
      pointImpact: 65,
      method: 'deterministic',
    });
  } else {
    addStrength({
      category: 'keyword_optimization',
      title: 'Primary keyword present in body',
      detail: `"${targetKeyword}" appears ${primaryKeywordCount} time(s) across the submitted text.`,
      method: 'deterministic',
    });
  }

  if (title !== null && primaryKeywordInTitle === false) {
    kwScore -= 15;
    addIssue({
      id: 'kw-not-in-title',
      category: 'keyword_optimization',
      severity: 'high',
      title: 'Target keyword missing from content title',
      whyItMatters: 'The title is the strongest relevance cue for readers scanning search results.',
      affectedText: title,
      recommendation: `Include "${targetKeyword}" near the beginning of your title while keeping it readable and under ~60 characters.`,
      example: `${targetKeyword}: A Practical Guide`,
      pointImpact: 15,
      method: 'deterministic',
    });
  } else if (primaryKeywordInTitle === true) {
    addStrength({
      category: 'keyword_optimization',
      title: 'Target keyword appears in the title',
      detail: `Your title "${excerpt(title ?? '', 70)}" clearly signals the main topic.`,
      method: 'deterministic',
    });
  }

  if (!primaryKeywordInIntro && primaryKeywordCount > 0) {
    kwScore -= 10;
    addIssue({
      id: 'kw-not-in-intro',
      category: 'keyword_optimization',
      severity: 'medium',
      title: 'Target keyword missing from introduction',
      whyItMatters: 'Mentioning the topic within the opening ~100 words immediately confirms relevance to readers.',
      affectedText: parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null,
      recommendation: `Introduce "${targetKeyword}" naturally in your first or second sentence.`,
      example: `If you are working on ${targetKeyword}, this guide breaks down the essentials step by step.`,
      pointImpact: 10,
      method: 'deterministic',
    });
  } else if (primaryKeywordInIntro) {
    addStrength({
      category: 'keyword_optimization',
      title: 'Topic established in the opening',
      detail: `"${targetKeyword}" appears within the first 100 words.`,
      method: 'deterministic',
    });
  }

  if (parsed.headings.length > 0 && !primaryKeywordInHeadings && primaryKeywordCount > 0) {
    kwScore -= 8;
    addIssue({
      id: 'kw-not-in-headings',
      category: 'keyword_optimization',
      severity: 'low',
      title: 'Target keyword not used in any heading',
      whyItMatters: 'Clear headings help scanners and search engines map the structure of your page.',
      affectedText: parsed.headings.slice(0, 3).map((h) => `H${h.level}: ${h.text}`).join(' | '),
      recommendation: `Include "${targetKeyword}" (or a natural phrasing of it) in your main heading or a key H2.`,
      example: `## How ${targetKeyword} Works`,
      pointImpact: 8,
      method: 'deterministic',
    });
  }

  // Flag excessive unnatural repetition relative to prose length (NOT an arbitrary universal "ideal density").
  const isExcessiveRepetition =
    (wordCount >= 120 && kwWordShare > 0.06 && primaryKeywordCount >= 6) ||
    (wordCount >= 40 && wordCount < 120 && primaryKeywordCount >= 5);
  if (isExcessiveRepetition) {
    kwScore -= 25;
    addIssue({
      id: 'kw-stuffing',
      category: 'keyword_optimization',
      severity: 'high',
      title: 'Unnatural keyword repetition detected',
      whyItMatters:
        'Repeating the exact target phrase excessively hurts readability and can feel spammy to readers. There is no universal ideal density percentage—clarity comes first.',
      affectedText: `"${targetKeyword}" repeated ${primaryKeywordCount} times in ${wordCount} words.`,
      recommendation:
        'Replace redundant exact-match repeats with pronouns, natural synonyms, and concrete supporting explanations.',
      example: 'Swap repeated keyword phrases for specific benefits, examples, or terms like "this approach" / "it".',
      pointImpact: 25,
      method: 'deterministic',
    });
  }

  const quartersCovered = primaryKeywordQuarters.filter(Boolean).length;
  if (wordCount >= 350 && primaryKeywordCount >= 2 && quartersCovered === 1) {
    kwScore -= 7;
    addIssue({
      id: 'kw-clustered',
      category: 'keyword_optimization',
      severity: 'low',
      title: 'Target keyword is clustered in only one section',
      whyItMatters: 'If the main topic disappears across most of a long piece, sections can feel off-topic.',
      affectedText: `Found only in quarter ${primaryKeywordQuarters.findIndex(Boolean) + 1} of 4.`,
      recommendation: 'Reference the topic naturally where relevant in later sections—especially your wrap-up or key takeaways.',
      example: null,
      pointImpact: 7,
      method: 'deterministic',
    });
  }

  const missingSecondary = secondaryKeywordStats.filter((s) => s.count === 0);
  if (missingSecondary.length > 0) {
    const deduct = Math.min(10, missingSecondary.length * 4);
    kwScore -= deduct;
    addIssue({
      id: 'kw-secondary-missing',
      category: 'keyword_optimization',
      severity: 'low',
      title: `Missing ${missingSecondary.length} secondary keyword(s)`,
      whyItMatters: 'Supporting terms broaden topical coverage and address related sub-questions.',
      affectedText: missingSecondary.map((m) => m.keyword).join(', '),
      recommendation: 'Consider covering each missing secondary term in a dedicated subheading or short paragraph where relevant.',
      example: null,
      pointImpact: deduct,
      method: 'deterministic',
    });
  } else if (secondaryKeywords.length > 0) {
    addStrength({
      category: 'keyword_optimization',
      title: 'All secondary keywords covered',
      detail: `All ${secondaryKeywords.length} supplied secondary term(s) appear in the content.`,
      method: 'deterministic',
    });
  }

  kwScore = clampScore(kwScore);

  // --- 2. CONTENT STRUCTURE (weight 20, deterministic) ---
  let structScore = 100;
  if (parsed.headings.length === 0 && (wordCount >= 180 || (wordCount < 60 && contentType !== 'product_description'))) {
    const deduct = wordCount < 60 ? 45 : 30;
    structScore -= deduct;
    addIssue({
      id: 'struct-no-headings',
      category: 'content_structure',
      severity: 'high',
      title: 'No headings detected in the content',
      whyItMatters: 'Long blocks of plain text or unstructured stubs are hard to scan and organize.',
      affectedText: parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null,
      recommendation: 'Add one clear H1 heading and break major sections under descriptive H2 subheadings (Markdown `# / ##` or HTML `<h1> / <h2>`).',
      example: `## Key Steps for ${targetKeyword}`,
      pointImpact: deduct,
      method: 'deterministic',
    });
  } else if (parsed.headings.length > 0) {
    if (h1Count > 1) {
      structScore -= 12;
      addIssue({
        id: 'struct-multiple-h1',
        category: 'content_structure',
        severity: 'medium',
        title: `Multiple H1 headings detected (${h1Count})`,
        whyItMatters: 'A single H1 clarifies the primary topic; subsequent major sections should use H2.',
        affectedText: parsed.headings.filter((h) => h.level === 1).map((h) => h.text).join(' | '),
        recommendation: 'Keep one H1 as the main page heading and demote the rest to H2.',
        example: null,
        pointImpact: 12,
        method: 'deterministic',
      });
    } else if (h1Count === 1) {
      addStrength({
        category: 'content_structure',
        title: 'Single clear H1 heading',
        detail: `H1: "${excerpt(parsed.headings.find((h) => h.level === 1)?.text ?? '', 80)}"`,
        method: 'deterministic',
      });
    }

    if (wordCount >= 350 && h2Count === 0) {
      structScore -= 15;
      addIssue({
        id: 'struct-no-h2',
        category: 'content_structure',
        severity: 'medium',
        title: 'No H2 subheadings for a multi-section draft',
        whyItMatters: 'H2 subheadings help readers jump straight to the answers they need.',
        affectedText: null,
        recommendation: 'Split your draft into 3–5 logical sections using descriptive H2 headings.',
        example: `## Benefits of ${targetKeyword}\n## Common Mistakes to Avoid`,
        pointImpact: 15,
        method: 'deterministic',
      });
    }

    // Check skipped heading levels (e.g., H1 -> H3 or H2 -> H4)
    for (let i = 1; i < parsed.headings.length; i += 1) {
      const prev = parsed.headings[i - 1]!;
      const curr = parsed.headings[i]!;
      if (curr.level - prev.level > 1) {
        structScore -= 8;
        addIssue({
          id: `struct-skip-${i}`,
          category: 'content_structure',
          severity: 'low',
          title: `Heading hierarchy jumps from H${prev.level} to H${curr.level}`,
          whyItMatters: 'Consistent nesting helps accessibility tools and keeps outlines logical.',
          affectedText: `H${prev.level}: "${prev.text}" → H${curr.level}: "${curr.text}"`,
          recommendation: `Change "${curr.text}" to H${prev.level + 1} or insert an intermediate H${prev.level + 1} section.`,
          example: null,
          pointImpact: 8,
          method: 'deterministic',
        });
        break;
      }
    }
  }

  const longParagraphs = parsed.paragraphs.filter((p) => p.split(/\s+/).length > 130);
  if (longParagraphs.length > 0) {
    const deduct = Math.min(18, longParagraphs.length * 8);
    structScore -= deduct;
    addIssue({
      id: 'struct-long-paragraphs',
      category: 'content_structure',
      severity: 'medium',
      title: `${longParagraphs.length} overly long paragraph(s) (>130 words)`,
      whyItMatters: 'Walls of text increase reader fatigue, especially on smaller mobile screens.',
      affectedText: excerpt(longParagraphs[0] ?? ''),
      recommendation: 'Split paragraphs longer than 3–4 sentences into shorter blocks or bullet points.',
      example: null,
      pointImpact: deduct,
      method: 'deterministic',
    });
  }

  if (wordCount >= 350 && parsed.listCount === 0) {
    structScore -= 8;
    addIssue({
      id: 'struct-no-lists',
      category: 'content_structure',
      severity: 'low',
      title: 'No bullet points or numbered lists detected',
      whyItMatters: 'Scannable lists highlight key steps, takeaways, or comparisons cleanly.',
      affectedText: null,
      recommendation: 'Convert steps, features, or multi-item lists into bullet points or numbered lists.',
      example: '- Step 1: Define the reader goal\n- Step 2: Draft clear subheadings',
      pointImpact: 8,
      method: 'deterministic',
    });
  } else if (parsed.listCount > 0) {
    addStrength({
      category: 'content_structure',
      title: 'Scannable list formatting used',
      detail: `Detected ${parsed.listCount} bullet/numbered list item(s).`,
      method: 'deterministic',
    });
  }

  structScore = clampScore(structScore);

  // --- 3. SEARCH INTENT ALIGNMENT (weight 15, heuristic — unavailable if unset!) ---
  let intentScore: number | null = null;
  let intentStatus: 'good' | 'warn' | 'fail' | 'unavailable' = 'unavailable';
  let intentSummary = 'No search intent was specified (marked unavailable rather than penalized).';

  if (searchIntent) {
    const cfg = INTENT_SIGNALS[searchIntent];
    let matches = 0;
    for (const pattern of cfg.patterns) {
      if (pattern.test(parsed.plainText) || (title && pattern.test(title))) {
        matches += 1;
      }
    }
    if (matches >= 2) {
      intentScore = 92;
      intentStatus = 'good';
      intentSummary = `Heuristic signals align well with ${cfg.label} intent.`;
      addStrength({
        category: 'search_intent_alignment',
        title: `Aligned with ${cfg.label} search intent`,
        detail: 'Language and structure reflect the declared reader intent (heuristic check).',
        method: 'heuristic',
      });
    } else if (matches === 1) {
      intentScore = 68;
      intentStatus = 'warn';
      intentSummary = `Partial heuristic alignment with ${cfg.label} intent.`;
      addIssue({
        id: 'intent-partial',
        category: 'search_intent_alignment',
        severity: 'medium',
        title: `Partial alignment with ${cfg.label} search intent`,
        whyItMatters:
          'Pages that match what readers expect to accomplish right away earn stronger engagement.',
        affectedText: title ?? (parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null),
        recommendation: cfg.missingHint,
        example: null,
        pointImpact: 32,
        method: 'heuristic',
      });
    } else {
      intentScore = 38;
      intentStatus = 'fail';
      intentSummary = `Limited heuristic signals for ${cfg.label} intent.`;
      addIssue({
        id: 'intent-mismatch',
        category: 'search_intent_alignment',
        severity: 'high',
        title: `Weak alignment with declared ${cfg.label} intent`,
        whyItMatters:
          'If readers expecting a comparison, guide, or purchase path land on mismatched framing, they leave quickly.',
        affectedText: title ?? (parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null),
        recommendation: cfg.missingHint,
        example: null,
        pointImpact: 62,
        method: 'heuristic',
      });
    }
  }

  // --- 4. READABILITY (weight 15, deterministic) ---
  let readScore = 100;
  const longSentences = parsed.sentences.filter((s) => s.split(/\s+/).length > 28);
  const longSentenceRatio = parsed.sentences.length > 0 ? longSentences.length / parsed.sentences.length : 0;

  if (avgSentenceWords > 24) {
    const deduct = Math.min(25, Math.round((avgSentenceWords - 22) * 3));
    readScore -= deduct;
    addIssue({
      id: 'read-avg-sentence',
      category: 'readability',
      severity: 'medium',
      title: `Average sentence length is high (${avgSentenceWords} words)`,
      whyItMatters: 'Shorter, direct sentences are faster to comprehend—especially for technical or mobile readers.',
      affectedText: longSentences[0] ? excerpt(longSentences[0]) : null,
      recommendation: 'Break complex multi-clause sentences into two crisp sentences (aim roughly for 14–20 words on average).',
      example: null,
      pointImpact: deduct,
      method: 'deterministic',
    });
  } else if (wordCount >= 50) {
    addStrength({
      category: 'readability',
      title: 'Clear sentence pacing',
      detail: `Average sentence length is ${avgSentenceWords} words.`,
      method: 'deterministic',
    });
  }

  if (longSentenceRatio > 0.25 && longSentences.length >= 2) {
    readScore -= 15;
    addIssue({
      id: 'read-long-sentences',
      category: 'readability',
      severity: 'low',
      title: `${longSentences.length} sentence(s) exceed 28 words`,
      whyItMatters: 'Long sentences bury key ideas and slow comprehension.',
      affectedText: excerpt(longSentences[0] ?? ''),
      recommendation: 'Split each 28+ word sentence around commas, conjunctions ("and", "which"), or semicolons.',
      example: null,
      pointImpact: 15,
      method: 'deterministic',
    });
  }

  if (fleschReadingEase !== null && fleschReadingEase < 40) {
    readScore -= 18;
    addIssue({
      id: 'read-flesch-low',
      category: 'readability',
      severity: 'medium',
      title: `Dense reading level (Flesch Reading Ease: ${fleschReadingEase})`,
      whyItMatters: 'Overly dense prose makes content harder for general audiences to finish.',
      affectedText: parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null,
      recommendation: 'Use simpler active phrasing, define jargon on first mention, and shorten long sentences.',
      example: null,
      pointImpact: 18,
      method: 'deterministic',
    });
  }

  readScore = clampScore(readScore);

  // --- 5. CONTENT COMPLETENESS (weight 15, heuristic) ---
  let compScore = 100;
  const depthCfg = CONTENT_TYPE_MIN_WORDS[contentType];
  if (wordCount < depthCfg.thin) {
    const deduct = wordCount < 60 ? 70 : 45;
    compScore -= deduct;
    addIssue({
      id: 'comp-thin',
      category: 'content_completeness',
      severity: 'critical',
      title: `Content appears thin for a ${CONTENT_TYPE_LABELS[contentType]} (${wordCount} words)`,
      whyItMatters: `Short drafts often skip definitions, examples, and nuance needed to genuinely satisfy reader questions (typical baseline: ~${depthCfg.recommended}+ words, though quality beats length).`,
      affectedText: `Submitted word count: ${wordCount} words.`,
      recommendation: `Expand key sections with concrete examples, clear explanations, and answers to common follow-up questions around "${targetKeyword}".`,
      example: null,
      pointImpact: deduct,
      method: 'heuristic',
    });
  } else if (wordCount < depthCfg.recommended) {
    compScore -= 18;
    addIssue({
      id: 'comp-moderate-depth',
      category: 'content_completeness',
      severity: 'medium',
      title: `Moderate length for a ${CONTENT_TYPE_LABELS[contentType]} (${wordCount} words)`,
      whyItMatters: 'Adding practical examples, comparisons, or edge cases can make the page more useful without adding fluff.',
      affectedText: `Submitted word count: ${wordCount} words.`,
      recommendation: 'Review whether a reader can fully act on your guidance without needing another page.',
      example: null,
      pointImpact: 18,
      method: 'heuristic',
    });
  } else {
    addStrength({
      category: 'content_completeness',
      title: `Substantive depth (${wordCount} words)`,
      detail: `Length is healthy for a ${CONTENT_TYPE_LABELS[contentType]}. Automated checks cannot verify factual accuracy, originality, or expertise.`,
      method: 'heuristic',
    });
  }

  if (!hasIntro) {
    compScore -= 12;
    addIssue({
      id: 'comp-weak-intro',
      category: 'content_completeness',
      severity: 'medium',
      title: 'Opening introduction is very brief',
      whyItMatters: 'Readers decide within seconds whether the page solves their problem.',
      affectedText: parsed.paragraphs[0] ? excerpt(parsed.paragraphs[0]) : null,
      recommendation: 'Write a 2–3 sentence opening explaining who the content is for and what it covers.',
      example: null,
      pointImpact: 12,
      method: 'heuristic',
    });
  }

  if (wordCount >= 250 && !hasConclusion) {
    compScore -= 10;
    addIssue({
      id: 'comp-weak-conclusion',
      category: 'content_completeness',
      severity: 'low',
      title: 'No clear conclusion or next-step summary',
      whyItMatters: 'A concise wrap-up reinforces takeaways and guides what the reader should do next.',
      affectedText: lastPara ? excerpt(lastPara) : null,
      recommendation: 'Add a short summary or "Next steps" closing paragraph tying back to the main goal.',
      example: null,
      pointImpact: 10,
      method: 'heuristic',
    });
  }

  const thinSections = parsed.sections.filter((s) => s.heading && s.wordCount > 0 && s.wordCount < 35);
  if (thinSections.length > 0) {
    const deduct = Math.min(15, thinSections.length * 6);
    compScore -= deduct;
    addIssue({
      id: 'comp-thin-sections',
      category: 'content_completeness',
      severity: 'low',
      title: `${thinSections.length} underdeveloped section(s) (<35 words)`,
      whyItMatters: 'Headings with only one short sentence can feel incomplete.',
      affectedText: thinSections.slice(0, 3).map((s) => `"${s.heading?.text}" (${s.wordCount}w)`).join(', '),
      recommendation: 'Expand each brief section with a clear example, detail, or actionable point—or merge it into a neighboring section.',
      example: null,
      pointImpact: deduct,
      method: 'heuristic',
    });
  }

  const repeatedSentences = findRepeatedSentences(parsed.sentences);
  if (repeatedSentences.length > 0) {
    const deduct = Math.min(15, repeatedSentences.length * 7);
    compScore -= deduct;
    addIssue({
      id: 'comp-redundancy',
      category: 'content_completeness',
      severity: 'medium',
      title: `Detected ${repeatedSentences.length} repeated sentence(s)`,
      whyItMatters: 'Redundant lines dilute value and frustrate readers.',
      affectedText: excerpt(repeatedSentences[0] ?? ''),
      recommendation: 'Remove or rewrite duplicated lines so each paragraph contributes new information.',
      example: null,
      pointImpact: deduct,
      method: 'deterministic',
    });
  }

  compScore = clampScore(compScore);

  // --- 6. ON-PAGE OPTIMIZATION (weight 10, deterministic) ---
  let onPageScore = 100;
  if (!title) {
    onPageScore -= 30;
    addIssue({
      id: 'onpage-no-title',
      category: 'on_page_optimization',
      severity: 'medium',
      title: 'No content title provided',
      whyItMatters: 'A clear, compelling title is needed to evaluate title length and snippet appeal.',
      affectedText: null,
      recommendation: `Add a descriptive title (roughly 45–60 characters) containing "${targetKeyword}".`,
      example: `${targetKeyword} — Practical Checklist & Tips`,
      pointImpact: 30,
      method: 'deterministic',
    });
  } else if (title.length < 30 || title.length > 65) {
    onPageScore -= 15;
    addIssue({
      id: 'onpage-title-len',
      category: 'on_page_optimization',
      severity: 'low',
      title: title.length < 30 ? `Title may be too short (${title.length} chars)` : `Title may truncate in search results (${title.length} chars)`,
      whyItMatters: 'Titles roughly between 40–60 characters usually communicate value without cutting off mid-thought.',
      affectedText: title,
      recommendation:
        title.length < 30
          ? 'Add a clear benefit or modifier so readers know what makes this page worth clicking.'
          : 'Trim filler words so the primary topic and core benefit stay within ~60 characters.',
      example: `${targetKeyword}: Key Steps & Best Practices`.slice(0, 60),
      pointImpact: 15,
      method: 'deterministic',
    });
  } else {
    addStrength({
      category: 'on_page_optimization',
      title: 'Well-sized content title',
      detail: `Title length is ${title.length} characters (clean snippet range).`,
      method: 'deterministic',
    });
  }

  const hasFaqHeading = parsed.headings.some((h) => /\bfaq|frequently asked|questions\b/i.test(h.text));
  if (!hasFaqHeading && wordCount >= 400) {
    onPageScore -= 10;
    addIssue({
      id: 'onpage-no-faq',
      category: 'on_page_optimization',
      severity: 'low',
      title: 'No FAQ section detected',
      whyItMatters: 'A short FAQ captures long-tail reader questions concisely.',
      affectedText: null,
      recommendation: 'Add 3–4 genuinely helpful Q&As addressing common follow-up questions about your topic.',
      example: `### What is ${targetKeyword}?\nProvide a direct 2–3 sentence answer.`,
      pointImpact: 10,
      method: 'deterministic',
    });
  }

  onPageScore = clampScore(onPageScore);

  const categoryScores: ContentCategoryScoreDoc[] = [
    {
      id: 'keyword_optimization',
      label: 'Keyword Optimization',
      weight: 25,
      score: kwScore,
      status: statusFromScore(kwScore),
      method: 'deterministic',
      summary: `Primary keyword appears ${primaryKeywordCount}x (title: ${primaryKeywordInTitle === null ? 'n/a' : primaryKeywordInTitle ? 'yes' : 'no'}, intro: ${primaryKeywordInIntro ? 'yes' : 'no'}, headings: ${primaryKeywordInHeadings ? 'yes' : 'no'}).`,
    },
    {
      id: 'content_structure',
      label: 'Content Structure',
      weight: 20,
      score: structScore,
      status: statusFromScore(structScore),
      method: 'deterministic',
      summary: `${parsed.headings.length} heading(s) (H1: ${h1Count}, H2: ${h2Count}, H3: ${h3Count}), ${paragraphCount} paragraph(s), ${parsed.listCount} list item(s).`,
    },
    {
      id: 'search_intent_alignment',
      label: 'Search Intent Alignment',
      weight: 15,
      score: intentScore,
      status: intentStatus,
      method: 'heuristic',
      summary: intentSummary,
    },
    {
      id: 'readability',
      label: 'Readability',
      weight: 15,
      score: wordCount >= 30 ? readScore : null,
      status: wordCount >= 30 ? statusFromScore(readScore) : 'unavailable',
      method: 'deterministic',
      summary:
        fleschReadingEase !== null
          ? `Flesch Reading Ease: ${fleschReadingEase}; average sentence: ${avgSentenceWords} words.`
          : `Requires at least 30 words for reliable readability scoring (submitted: ${wordCount} words).`,
    },
    {
      id: 'content_completeness',
      label: 'Content Completeness',
      weight: 15,
      score: compScore,
      status: statusFromScore(compScore),
      method: 'heuristic',
      summary: `${wordCount} words (~${estimatedReadingMinutes} min read). Heuristic check—cannot verify factual accuracy, originality, or lived expertise.`,
    },
    {
      id: 'on_page_optimization',
      label: 'On-Page Optimization',
      weight: 10,
      score: onPageScore,
      status: statusFromScore(onPageScore),
      method: 'deterministic',
      summary: `Title: ${title ? `${title.length} chars` : 'not provided'}; FAQ section: ${hasFaqHeading ? 'present' : 'not detected'}.`,
    },
  ];

  // Weighted average over available categories ONLY (missing optional intent is never penalized!).
  const availableCats = categoryScores.filter((c) => c.score !== null);
  const weightSum = availableCats.reduce((sum, c) => sum + c.weight, 0);
  const overallScore =
    weightSum > 0
      ? Math.round(
          availableCats.reduce((sum, c) => sum + (c.score ?? 0) * c.weight, 0) / weightSum
        )
      : 0;

  // Sort issues by severity then point impact.
  issues.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.pointImpact - a.pointImpact;
  });

  const actionPlan: ContentActionItemDoc[] = issues.slice(0, 8).map((iss, idx) => ({
    priority: idx + 1,
    severity: iss.severity,
    action: iss.recommendation,
    expectedBenefit: iss.title,
  }));

  // Content improvement suggestions (never modifies user's original content automatically!).
  const kwCap = targetKeyword.charAt(0).toUpperCase() + targetKeyword.slice(1);
  const suggestions: ContentSuggestionsDoc = {
    improvedTitles: [
      `${kwCap}: Complete Practical Guide`,
      `How to Approach ${kwCap} (Step by Step)`,
      `${kwCap} Explained: Key Considerations & Tips`,
    ].map((t) => (t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t)),
    improvedMetaDescriptions: [
      `Learn how ${targetKeyword} works with clear steps, practical examples, and common mistakes to avoid.`.slice(0, 158),
      `Explore a structured breakdown of ${targetKeyword} covering essentials, structure, and actionable next steps.`.slice(0, 158),
    ],
    suggestedSlug: slugify(title ? `${targetKeyword} ${title}`.split(' ').slice(0, 6).join(' ') : targetKeyword),
    headingImprovements:
      parsed.headings.length === 0
        ? [
            `# ${kwCap}: Practical Guide`,
            `## What Is ${kwCap}?`,
            `## Key Steps to Follow`,
            `## Common Mistakes to Avoid`,
            `## Frequently Asked Questions`,
          ]
        : [
            !primaryKeywordInHeadings ? `Add "${targetKeyword}" naturally to your H1 or a primary H2.` : 'Your headings already include the target keyword.',
            ...(h2Count < 2 ? [`Break the body into clear H2 sections (e.g., "## How ${kwCap} Works", "## Practical Examples").`] : []),
          ],
    introImprovements: !primaryKeywordInIntro
      ? [
          `Open with the reader's problem and mention "${targetKeyword}" in the first 1–2 sentences.`,
          'Preview what the reader will be able to do after finishing the page.',
        ]
      : ['Your opening already establishes the target topic. Consider tightening long opening sentences if needed.'],
    weakSectionExpansions:
      thinSections.length > 0
        ? thinSections.map((s) => `Expand "${s.heading?.text}" (currently ${s.wordCount} words) with a concrete example or explanation.`)
        : wordCount < depthCfg.recommended
          ? [`Add a practical example, checklist, or edge-case section addressing "${targetKeyword}".`]
          : [],
    repetitionCleanup:
      repeatedSentences.length > 0
        ? repeatedSentences.map((s) => `Remove or merge repeated sentence: "${excerpt(s, 110)}"`)
        : isExcessiveRepetition
          ? [`Reduce exact-match repeats of "${targetKeyword}" (${primaryKeywordCount}x) using natural pronouns and synonyms.`]
          : [],
    faqOpportunities: buildFaqOpportunities(targetKeyword, contentType),
    keywordPlacementSuggestions: [
      ...(!primaryKeywordInIntro ? [`Mention "${targetKeyword}" naturally in the introduction.`] : []),
      ...(title !== null && primaryKeywordInTitle === false ? [`Include "${targetKeyword}" in your title tag.`] : []),
      ...(!primaryKeywordInHeadings ? [`Use "${targetKeyword}" (or a natural variant) in at least one heading.`] : []),
      ...missingSecondary.map((m) => `Work secondary term "${m.keyword}" into a relevant subheading or paragraph.`),
    ],
    internalLinkOpportunities: [
      'Link from this draft to closely related guides or category pages on your own site (use descriptive anchor text—no URLs have been invented here).',
      'If this page covers a broad topic, link out to deeper sub-topic pages you already maintain.',
    ],
    externalCitationOpportunities: [
      'Cite primary documentation, official specifications, or original research whenever stating statistics or technical claims.',
      'Avoid unverified claims; verify dates, figures, and attributions before publishing.',
    ],
    imageAltRecommendations: [
      `Include at least one helpful visual (diagram, screenshot, or example) supporting "${targetKeyword}" with concise descriptive alt text describing what is actually shown.`,
      'Do not stuff keywords into image alt text—write for accessibility first.',
    ],
  };

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const highCount = issues.filter((i) => i.severity === 'high').length;
  const summary =
    overallScore >= 80
      ? `Strong ${CONTENT_TYPE_LABELS[contentType]} foundation (${overallScore}/100) with ${issues.length} minor/optional improvement(s).`
      : overallScore >= 55
        ? `Solid draft (${overallScore}/100) with ${issues.length} improvement(s) identified (${criticalCount} critical, ${highCount} high priority).`
        : `Needs substantial revision (${overallScore}/100): ${issues.length} issue(s) identified (${criticalCount} critical, ${highCount} high priority).`;

  return {
    contentHash,
    overallScore,
    scoringFormulaNote:
      'SEO Doctor weighted score across available categories (Keyword 25%, Structure 20%, Intent 15%, Readability 15%, Completeness 15%, On-Page 10%). Missing optional inputs are marked Unavailable and excluded from the denominator. This is a diagnostic content score—not a Google ranking prediction. Automated text checks cannot verify factual accuracy, originality, or lived expertise.',
    categoryScores,
    metrics: {
      wordCount,
      characterCount,
      sentenceCount,
      paragraphCount,
      avgSentenceWords,
      avgParagraphWords,
      estimatedReadingMinutes,
      fleschReadingEase,
      primaryKeywordCount,
      primaryKeywordInTitle,
      primaryKeywordInIntro,
      primaryKeywordInHeadings,
      primaryKeywordQuarters,
      secondaryKeywordStats,
      headings: parsed.headings,
      h1Count,
      h2Count,
      h3Count,
      listCount: parsed.listCount,
      hasIntro,
      hasConclusion,
    },
    strengths,
    issues,
    actionPlan,
    suggestions,
    summary,
    aiEnhanced: false,
    aiNote:
      'Analysis uses deterministic and transparent heuristic rules only (no external AI calls or surprise token charges).',
  };
}
