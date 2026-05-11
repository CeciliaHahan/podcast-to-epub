# Quote And Dialogue Contract

Scope: grounded material that preserves the reader's sense of "what was actually said" without letting sections collapse into dry abstract summary.

This contract covers:

1. what counts as `quote`
2. what counts as `dialogue`
3. the boundary between reader-facing prose and grounded material
4. light spoken-language cleanup
5. the minimum material floor for sections

## Core Principle

Grounded material should stay source-near.

The product can summarize freely in reader-facing prose, but `quote` and `dialogue` should not quietly turn into polished paraphrase.

## 1. Quote Rule

### 1.1 Definition

`quote` is a source-near excerpt that still reads like something the speaker actually said.

Its job is:

1. preserve the energy of a real line
2. keep a sense of voice
3. give the section at least one real anchor back to the source material

### 1.2 What Quote Is Not

`quote` is not:

1. a rewritten summary sentence
2. a cleaner paraphrase that only sounds more quotable
3. a generic takeaway line fabricated from a claim

If the system substantially rewrites a line into a more polished sentence, it should become prose, not quote.

### 1.3 Cleanup Boundary

Quotes should be stricter than dialogue.

Allowed only in a very narrow sense:

1. remove obvious transcription noise
2. remove extremely low-information leading noise if it does not change the line's meaning
3. keep the sentence source-near

Not allowed:

1. rewriting into a cleaner thesis sentence
2. merging several weak lines into one "better" quote
3. deleting meaningful hedges, framing, or emphasis in a way that changes the voice

## 2. Dialogue Rule

### 2.1 Definition

`dialogue` means a real multi-speaker exchange.

Its job is:

1. preserve back-and-forth
2. show how the discussion moved
3. give the reader a stronger sense of the live conversation than prose alone can provide

### 2.2 Hard Rule

Single-speaker material must not surface as `dialogue`.

If only one person is speaking, it may still yield:

1. evidence
2. quote
3. prose support

But it should not be labeled `关键对话`.

### 2.3 Timestamp Rule

`dialogue` may display a start timestamp.

The timestamp is:

1. a source anchor
2. a navigation aid
3. not a sectioning rule

The timestamp should stay light and should not dominate the reading experience.

## 3. Spoken-Language Cleanup Rule

### 3.1 Product Decision

Spoken-language cleanup is allowed for `dialogue`, but much more cautiously than for prose.

The current target is `口癖`, meaning repeated low-information spoken habits such as:

1. `对对对`
2. `是是是`
3. `嗯嗯`
4. `就是`
5. `然后`
6. `怎么说呢`
7. `我觉得`
8. `其实`

### 3.2 Dialogue Cleanup Boundary

Allowed:

1. trim low-information leading filler
2. drop repeated lead-in habits that do not change the meaning
3. keep the speaker relationship and substantive point intact

Not allowed:

1. rewriting turns into clean summary prose
2. flattening disagreement or response structure
3. changing the speaker's core tone or meaning

### 3.3 Quote Cleanup Boundary

Quotes stay stricter.

Default rule:

1. do not actively clean `口癖` unless it is extremely low-information noise
2. do not let quote cleanup turn into paraphrase

## 4. Section Material Floor

### 4.1 Product Goal

The product does not need every section to be rich.

But a section should not collapse into:

1. `0 quote`
2. `0 dialogue`
3. dry summary only

when the upstream material already contains usable grounded evidence.

### 4.2 Floor Rule

If a section would otherwise end with `0 quote + 0 dialogue`, but working material still contains a strong grounded line, the system may recover:

1. one source-near quote

This is a floor rule, not a richness rule.

### 4.3 Recovery Order

Preferred order:

1. real multi-speaker dialogue when a valid dialogue window survives
2. otherwise one grounded source-near quote

Do not use floor recovery to make every section denser than the source supports.

## 5. Reader-Facing Prose Boundary

Reader-facing prose is allowed to be cleaner and more compressed than the source material.

This includes:

1. intro
2. section summary
3. claims
4. why
5. concept notes

But this flexibility does not transfer to grounded material.

The system must not:

1. write a polished line in prose
2. then present it as if it were a quote

## 6. Evaluation Guidance

A change in this area should be considered `better` only if:

1. no new fake quotes appear
2. single-speaker material stops surfacing as dialogue
3. dialogue becomes cleaner without becoming summary prose
4. sections are less likely to collapse into `0 quote + 0 dialogue`
5. real grounded material stays source-near

A change should be considered `worse` if it:

1. rewrites quote into paraphrase
2. turns monologue into fake dialogue
3. over-cleans dialogue until it loses conversational shape
4. increases section density by dumping transcript material

## 7. Implementation Guidance

When bugs appear here, prefer:

1. a stricter eligibility gate
2. a floor rule
3. a narrow cleanup rule

Do not default to:

1. broad stylistic rewriting
2. prompt-only wishful tuning
3. post-hoc cosmetic cleanup that hides source drift
