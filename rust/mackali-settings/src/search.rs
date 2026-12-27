//! DSA-powered search engine for macKali Settings.
//!
//! Combines three classic data structures and algorithms:
//! 1. **Trie (Prefix Tree)** over tokenized setting titles, groups, pages, and aliases
//!    for O(L) prefix candidate retrieval.
//! 2. **Damerau-Levenshtein Edit Distance (DP)** supporting insertions, deletions,
//!    substitutions, and adjacent transpositions (e.g. "islnad" -> "island").
//! 3. **Ordered Subsequence Fuzzy Matching** (e.g. "dck" -> "dock", "fnt" -> "fonts")
//!    with weighted multi-token ranking and deterministic tie-breaking.

use std::collections::{HashMap, HashSet};

use gtk::prelude::*;

#[derive(Default)]
struct TrieNode {
    children: HashMap<char, TrieNode>,
    /// Indices of documents that contain a token passing through this prefix.
    docs: Vec<usize>,
}

#[derive(Default)]
struct PrefixTrie {
    root: TrieNode,
}

impl PrefixTrie {
    fn insert(&mut self, token: &str, doc_id: usize) {
        let mut node = &mut self.root;
        for ch in token.chars() {
            node = node.children.entry(ch).or_default();
            if node.docs.last().copied() != Some(doc_id) {
                node.docs.push(doc_id);
            }
        }
    }

    fn lookup_prefix(&self, prefix: &str) -> &[usize] {
        let mut node = &self.root;
        for ch in prefix.chars() {
            let Some(next) = node.children.get(&ch) else {
                return &[];
            };
            node = next;
        }
        &node.docs
    }
}

pub struct SearchItem {
    pub page: String,
    pub group: String,
    pub title: String,
    pub widget: Option<gtk::Widget>,
    title_lower: String,
    title_tokens: Vec<String>,
    meta_tokens: Vec<String>,
    keyword_tokens: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SearchHit {
    pub id: usize,
    pub page: String,
    pub group: String,
    pub title: String,
    pub score: i32,
}

#[derive(Default)]
pub struct SearchEngine {
    items: Vec<SearchItem>,
    trie: PrefixTrie,
}

impl SearchEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(
        &mut self,
        page: &str,
        group: &str,
        title: &str,
        keywords: &[&str],
        widget: Option<gtk::Widget>,
    ) {
        let id = self.items.len();
        let title_lower = title.to_lowercase();
        let title_tokens = tokenize(title);
        let mut meta_tokens = tokenize(page);
        meta_tokens.extend(tokenize(group));
        let mut keyword_tokens = Vec::new();
        for kw in keywords {
            keyword_tokens.extend(tokenize(kw));
        }

        // Insert every distinct token into the prefix trie for O(L) prefix lookup
        let mut seen = HashSet::new();
        for tok in title_tokens
            .iter()
            .chain(meta_tokens.iter())
            .chain(keyword_tokens.iter())
        {
            if seen.insert(tok.as_str()) {
                self.trie.insert(tok, id);
            }
        }

        self.items.push(SearchItem {
            page: page.to_string(),
            group: group.to_string(),
            title: title.to_string(),
            widget,
            title_lower,
            title_tokens,
            meta_tokens,
            keyword_tokens,
        });
    }

    pub fn item(&self, id: usize) -> Option<&SearchItem> {
        self.items.get(id)
    }

    /// Query the index and return ranked hits (highest relevance first).
    pub fn search(&self, query: &str) -> Vec<SearchHit> {
        let q_trimmed = query.trim().to_lowercase();
        if q_trimmed.is_empty() {
            return Vec::new();
        }
        let q_tokens = tokenize(&q_trimmed);
        if q_tokens.is_empty() {
            return Vec::new();
        }

        // Fast path: collect candidate IDs from the Trie first. If a token has no prefix hits
        // (e.g. a typo like "islnad" or subsequence like "dck"), evaluate all items for that token.
        let mut candidates: HashSet<usize> = HashSet::new();
        let mut need_fuzzy_scan = false;
        for tok in &q_tokens {
            let prefix_hits = self.trie.lookup_prefix(tok);
            if prefix_hits.is_empty() {
                need_fuzzy_scan = true;
            } else {
                candidates.extend(prefix_hits.iter().copied());
            }
        }

        let ids: Vec<usize> = if need_fuzzy_scan || candidates.is_empty() {
            (0..self.items.len()).collect()
        } else {
            candidates.into_iter().collect()
        };

        let mut hits = Vec::new();
        for id in ids {
            let item = &self.items[id];
            if let Some(score) = score_item(item, &q_trimmed, &q_tokens) {
                hits.push(SearchHit {
                    id,
                    page: item.page.clone(),
                    group: item.group.clone(),
                    title: item.title.clone(),
                    score,
                });
            }
        }

        hits.sort_by(|a, b| {
            b.score
                .cmp(&a.score)
                .then_with(|| a.title.len().cmp(&b.title.len()))
                .then_with(|| a.title.cmp(&b.title))
        });
        hits
    }

    pub fn focus_hit(&self, id: usize) {
        if let Some(w) = self.items.get(id).and_then(|it| it.widget.as_ref()) {
            w.grab_focus();
        }
    }
}

pub fn tokenize(input: &str) -> Vec<String> {
    input
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

fn score_item(item: &SearchItem, full_query: &str, q_tokens: &[String]) -> Option<i32> {
    let mut total = 0;

    // Whole-query bonuses on the setting title
    if item.title_lower == full_query {
        total += 250;
    } else if item.title_lower.starts_with(full_query) {
        total += 140;
    } else if item.title_lower.contains(full_query) {
        total += 80;
    }

    // Every query token must match somewhere (prefix, substring, edit-distance typo, or subsequence)
    for q in q_tokens {
        let best_title = best_token_score(q, &item.title_tokens, 100);
        let best_kw = best_token_score(q, &item.keyword_tokens, 75);
        let best_meta = best_token_score(q, &item.meta_tokens, 55);
        let best = best_title.max(best_kw).max(best_meta);
        if best <= 0 {
            return None;
        }
        total += best;
    }

    Some(total)
}

fn best_token_score(query: &str, tokens: &[String], base_weight: i32) -> i32 {
    let mut best = 0;
    let q_len = query.chars().count();

    for tok in tokens {
        if tok == query {
            return base_weight + 40;
        }
        if tok.starts_with(query) {
            best = best.max(base_weight + 20);
            continue;
        }
        if q_len >= 2 && tok.contains(query) {
            best = best.max(base_weight);
            continue;
        }
        // Damerau-Levenshtein typo tolerance for tokens of length >= 3
        if q_len >= 3 {
            let max_dist = if q_len >= 6 { 2 } else { 1 };
            let dist = damerau_levenshtein(query, tok);
            if dist <= max_dist {
                let typo_score = (base_weight - 20 - (dist as i32 * 18)).max(15);
                best = best.max(typo_score);
                continue;
            }
            // Also compare against token prefix of length q_len (e.g. "isln" vs "island")
            let t_len = tok.chars().count();
            if t_len > q_len {
                let prefix: String = tok.chars().take(q_len).collect();
                let pdist = damerau_levenshtein(query, &prefix);
                if pdist <= 1 {
                    let typo_score = (base_weight - 30).max(12);
                    best = best.max(typo_score);
                    continue;
                }
            }
        }
        // Ordered subsequence fuzzy match (e.g. "dck" -> "dock", "fnt" -> "fonts")
        if q_len >= 3 && is_subsequence(query, tok) {
            best = best.max((base_weight - 45).max(10));
        }
    }
    best
}

/// Optimal String Alignment (restricted Damerau-Levenshtein) DP edit distance.
/// Handles insertions, deletions, substitutions, and adjacent character transpositions.
pub fn damerau_levenshtein(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let (m, n) = (a.len(), b.len());
    if m == 0 {
        return n;
    }
    if n == 0 {
        return m;
    }
    // Quick length-difference lower bound pruning
    if m.abs_diff(n) > 3 {
        return m.abs_diff(n);
    }

    let mut dp = vec![vec![0usize; n + 1]; m + 1];
    for (i, row) in dp.iter_mut().enumerate().take(m + 1) {
        row[0] = i;
    }
    for (j, cell) in dp[0].iter_mut().enumerate().take(n + 1) {
        *cell = j;
    }

    for i in 1..=m {
        for j in 1..=n {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut val = (dp[i - 1][j] + 1)
                .min(dp[i][j - 1] + 1)
                .min(dp[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                val = val.min(dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = val;
        }
    }
    dp[m][n]
}

fn is_subsequence(needle: &str, haystack: &str) -> bool {
    let mut it = haystack.chars();
    for ch in needle.chars() {
        if !it.any(|h| h == ch) {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_engine() -> SearchEngine {
        let mut e = SearchEngine::new();
        e.add("Dynamic Island", "Dynamic Island", "Dynamic Island", &["notch", "pill", "status"], None);
        e.add("Widgets", "Desktop Widgets", "Desktop widgets", &["clock", "weather", "calendar"], None);
        e.add("Menu Bar", "Control Center", "Glass notifications", &["blur", "banner", "popup"], None);
        e.add("Appearance", "Look", "Traffic lights", &["window buttons", "red yellow green"], None);
        e.add("Dock", "Dock", "Magnify on hover", &["zoom", "scale", "glidedock"], None);
        e.add("Keyboard", "Keyboard Shortcuts", "Super as ⌘", &["cmd", "command", "keyd"], None);
        e.add("General", "macKali", "macKali", &["pause", "disable", "turn off", "toggle"], None);
        e
    }

    #[test]
    fn exact_and_prefix_ranking() {
        let e = sample_engine();
        let hits = e.search("isl");
        assert!(!hits.is_empty());
        assert_eq!(hits[0].title, "Dynamic Island");
    }

    #[test]
    fn multi_token_search_ranks_best_match_first() {
        let e = sample_engine();
        let hits = e.search("glass notif");
        assert!(!hits.is_empty());
        assert_eq!(hits[0].title, "Glass notifications");
    }

    #[test]
    fn damerau_levenshtein_handles_transpositions_and_typos() {
        assert_eq!(damerau_levenshtein("islnad", "island"), 1);
        assert_eq!(damerau_levenshtein("widgte", "widget"), 1);
        let e = sample_engine();
        assert_eq!(e.search("islnad")[0].title, "Dynamic Island");
        assert_eq!(e.search("widgte")[0].title, "Desktop widgets");
        assert_eq!(e.search("traffc")[0].title, "Traffic lights");
        assert_eq!(e.search("keyborad")[0].title, "Super as ⌘");
    }

    #[test]
    fn alias_and_subsequence_search_work() {
        let e = sample_engine();
        assert_eq!(e.search("pause")[0].title, "macKali");
        assert_eq!(e.search("cmd")[0].title, "Super as ⌘");
        assert!(e.search("dck").iter().any(|h| h.page == "Dock"));
        assert!(e.search("   ").is_empty());
    }
}
