# Long Material Processing Spec

Scope: handling unusually long source material, with the current product target extending up to about 300 minutes.

## Core Principle

Long material should be processed in chunks, but published as one coherent book.

The product should not create several half-books and then stitch their final outputs together.

## 1. Product Goal

Target support:

1. roughly up to 300 minutes of source material

The purpose is not merely to avoid crashes.

The purpose is to preserve:

1. global identity consistency
2. coherent sectioning
3. quote/dialogue quality
4. one-book reading experience

## 2. What Not To Do

Do not:

1. split a long transcript into two parts
2. generate two independent final books
3. stitch the final artifacts together

That approach tends to cause:

1. duplicated themes
2. inconsistent naming
3. repeated or fragmented quotes
4. front-half / back-half style drift
5. weak global structure

## 3. Preferred Architecture

Use:

1. chunked intermediate processing
2. global merge
3. one final book generation pass

In short:

1. split the source for understanding
2. merge at the notes / evidence layer
3. export only once at the end

## 4. Recommended Processing Stages

### 4.1 Global Prepass

Before chunking, establish a global source context:

1. source title
2. source metadata
3. shownotes
4. participant candidates
5. initial speaker registry hints

This avoids each chunk inventing its own identity frame.

### 4.2 Chunking

Split the material into large chunks for intermediate processing.

Preferred strategy:

1. favor natural topic boundaries when possible
2. if needed, fall back to time-based chunking
3. include a small overlap between adjacent chunks

Suggested starting range:

1. about 90 to 150 minutes per chunk
2. small overlap near chunk boundaries

The overlap exists to reduce theme breakage at the edges.

### 4.3 Chunk-Level Intermediate Output

Each chunk should produce intermediate materials, not final sections.

Good chunk outputs:

1. working notes
2. section candidates
3. evidence candidates
4. sparks
5. dialogue windows
6. speaker observations

Bad chunk outputs:

1. fully independent final EPUB chapters
2. chunk-specific final front matter
3. chunk-specific final title logic

### 4.4 Global Merge

Merge chunk outputs into one global intermediate layer.

The merge stage should:

1. unify participant and speaker identity
2. dedupe repeated section candidates
3. remove overlapping quote/dialogue duplicates
4. combine evidence around the same theme
5. decide the final section order globally

This is the key stage that prevents the book from feeling like two stitched reports.

### 4.5 Final Draft And Export

Only after global merge:

1. build one final draft
2. run the normal export path once
3. generate one EPUB

## 5. Identity And Metadata Rules

Long-material support must still obey the same contracts as short material:

1. source title remains authoritative
2. participant display remains omission-first
3. work titles stay conservative
4. reader-facing prose remains more conservative than grounded material

Chunking is not an exception to trust-bearing metadata rules.

## 6. Quote And Dialogue Rules

Long material should not weaken grounded-material rules.

Still required:

1. no fake dialogue
2. no paraphrase-as-quote
3. no transcript dumping as a substitute for structure
4. section-level floor rules still apply after merge

## 7. Validation Strategy

A long-material round should validate:

1. chunk boundaries do not create duplicate sections
2. names stay consistent across chunks
3. quotes/dialogue are not duplicated by overlap
4. the final book still reads like one book, not stitched outputs

## 8. Current Product Direction

This capability is not yet a release-first blocker.

The recommended order is:

1. stabilize trust-bearing fields
2. stabilize quote/dialogue floor
3. stabilize flow state
4. then build long-material support on top of a stable mainline

## 9. Evaluation Guidance

A change in this area should be considered `better` only if:

1. long material becomes processable without obvious collapse
2. the final book still feels globally coherent
3. identity and title consistency survive chunking
4. overlap does not create visible duplication

A change should be considered `worse` if it:

1. produces stitched-feeling output
2. duplicates themes or quotes
3. causes name drift between halves
4. weakens existing short-material quality rules
