export type Strategy = "exact" | "form" | "prefix" | "fulltext" | "fuzzy" | "none";

export type SearchMode = "auto" | "fulltext";

export interface Example {
  text: string;
}

export interface Sense {
  no: number;
  gloss: string;
  tags: string[];
  examples: string[];
  translations: string[];
}

export interface Pronunciation {
  ipa: string | null;
  accent: string | null;
  audioUrl: string | null;
}

export interface Form {
  form: string;
  tags: string[];
}

export interface Translation {
  word: string;
  senseLabel: string | null;
  /** 1-based sense number within the entry when the translation comes from senses[].translations. */
  senseNo: number | null;
  tags: string[];
}

export interface Entry {
  id: number;
  lemma: string;
  pos: string;
  sourceUrl: string;
  pronunciations: Pronunciation[];
  senses: Sense[];
  forms: Form[];
  translations: string[];
  matchedForm?: string;
  snippetHtml?: string;
}

export interface SearchOptions {
  mode?: SearchMode;
  limit?: number;
  allowFuzzy?: boolean;
  allowPrefix?: boolean;
}

export interface SearchResult {
  query: string;
  normalized: string;
  strategy: Strategy;
  entries: Entry[];
  suggestions: string[];
  formOf: string | null;
  total: number;
  truncated: boolean;
  elapsedMs: number;
  error?: string;
}

/** A normalized record ready to be written into the database. */
export interface ParsedEntry {
  lemma: string;
  lemmaNorm: string;
  pos: string;
  sourceUrl: string;
  senses: ParsedSense[];
  pronunciations: { ipa: string | null; accent: string | null; audioUrl: string | null }[];
  forms: { form: string; formNorm: string; tags: string[] }[];
  translations: Translation[];
  searchText: string;
}

export interface ParsedSense {
  gloss: string;
  tags: string[];
  examples: string[];
}
