# Identity And Title Contract

Scope: trust-bearing metadata that directly shapes the reader's first impression or factual trust.

This contract covers:

1. ebook title
2. participant display (`本期人物`)
3. speaker identity when it surfaces in reader-facing metadata
4. work titles when the system names a specific work in reader-facing prose

## Core Principle

Identity-bearing fields require stronger evidence than normal prose.

Reader-facing metadata is not a place to "take a good guess." If confidence is insufficient, omit rather than guess.

## 1. Title Rule

### 1.1 Source Authority

If `source title` exists and is not an obvious placeholder value, use it as the ebook title.

Examples of placeholder values:

1. date-only values
2. generic placeholders like `keywords` or `transcript`
3. generic speaker labels such as `speaker 1` / `发言人 1`
4. obvious greeting-like junk such as `大家好`

### 1.2 What Not To Do

Do not replace a valid `source title` just because:

1. it looks conversational
2. it ends with a question mark
3. it feels less "book-like" than a rewritten summary title

## 2. Participant Display Rule

### 2.1 Product Goal

`本期人物` should be more conservative than the internal speaker registry.

The speaker registry can remain a working-layer structure for organizing the transcript. `本期人物` is reader-facing metadata and must clear a stricter gate.

### 2.2 Evidence Order

Use this evidence order for participant display:

1. source-backed explicit names from title or shownotes
2. stabilized speaker names that remain high-confidence after normalization
3. transcript opening or addressed-name signals only as supplementary support
4. otherwise omit

### 2.3 Source-Backed Display Chunks

When shownotes describe a guest in one sentence, prefer the first display chunk rather than the full descriptive tail.

Example:

`顾问甲@研究室，项目研究员，圆桌半个主播`

Safe reader-facing participant display:

`顾问甲@研究室`

Do not automatically promote the full descriptive tail into `本期人物`.

### 2.4 Omission Rule

If the system does not have a high-confidence participant display name, do not render `本期人物`.

This is preferable to displaying:

1. transcript fragments
2. role descriptions
3. filler phrases
4. mixed bio strings that the system has not cleanly resolved

## 3. Reader-Facing Prose vs Grounded Material

Reader-facing prose should be more conservative than grounded source material.

That means:

1. intro metadata
2. section intros
3. concept notes
4. claims / why / summary prose

must clear a higher confidence bar than:

1. quotes
2. dialogue windows
3. source-near evidence lines

The system should not turn weak or ambiguous identity signals into confident prose.

## 4. Work Title Rule

When the system names a specific work in reader-facing prose:

1. prefer source-backed naming when available
2. prefer the safer, clearer known title over a speculative alternative
3. if identity is uncertain, use a more generic description or omit

Do not invent stronger work-identity claims than the source supports.

## 5. Implementation Guidance

When a bug appears in trust-bearing metadata, do not default to one-off string patches.

Prefer:

1. a confidence gate
2. a source-priority rule
3. a reader-facing omission rule

before adding a case-specific blacklist.

## 6. Validation Guidance

A change in this area should be considered `better` only if:

1. no new fatal trust-breaking errors appear
2. participant display becomes more conservative, not more speculative
3. source-backed names still survive correctly
4. reader-facing prose does not become more aggressive than the source supports

If a round causes `same` or `worse`, revert the product behavior and keep the eval record.
