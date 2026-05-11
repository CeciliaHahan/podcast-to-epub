# Shownotes Asset Policy

Scope: images, charts, and other non-text assets referenced in shownotes.

This policy focuses on the current intended product direction for shownotes charts and images.

## Core Principle

Shownotes assets are optional supporting material, not default EPUB attachments.

The product should use them only when they clearly help the reader understand the section better.

## 1. Default Rule

Default behavior:

1. do not automatically insert shownotes assets into the EPUB
2. do not treat every shownotes image as meaningful evidence
3. prefer omission over decorative clutter

## 2. Highest-Value Use Cases

An asset is worth considering only when it is doing real explanatory work.

Strong candidates:

1. a chart or timeline that directly supports a section's core point
2. a figure repeatedly referenced in the discussion
3. a visual that significantly lowers reader confusion, such as:
   - timeline
   - relationship map
   - trend chart
   - comparison graphic

## 3. Low-Value Or Unsafe Cases

Default to not using:

1. posters
2. episode covers
3. promotional graphics
4. pure atmosphere images
5. dense screenshots that are unreadable on small screens
6. assets with unclear origin or copyright status
7. assets whose relevance the system cannot explain clearly

## 4. Preferred Use Order

### 4.1 First Choice: Captionized Absorption

Preferred current-stage behavior:

1. understand that the shownotes included a meaningful chart or figure
2. absorb that information into reader-facing prose conservatively

Example shape:

- `Shownotes 还附了一张关于技术周期的时间线图，用来说明……`

This is the safest current-stage capability because it preserves the information value without requiring the EPUB to carry the raw asset itself.

### 4.2 Second Choice: Appendix

If an asset has reference value but is not essential to the body flow, it may later belong in:

1. appendix
2. supporting materials
3. reference charts

This is lower-risk than forcing it into the middle of the main reading flow.

### 4.3 Third Choice: Inline Body Figure

Inline insertion should be rare.

Use only when all are true:

1. the figure is central to the section
2. the figure is readable in EPUB form
3. the source relationship is clear
4. the figure materially improves understanding

## 5. Reader-Facing Conservatism

Any prose derived from shownotes assets still counts as reader-facing prose.

That means:

1. do not over-interpret what the figure means
2. do not invent conclusions not clearly supported
3. if the system is unsure why the asset matters, omit it

## 6. Current Product Direction

For the current release phase:

1. do not build generalized auto-inserted image support yet
2. first build the ability to identify high-value shownotes charts
3. prefer conservative prose absorption over raw asset insertion

This keeps the scope aligned with the release goal:

1. stable quality
2. low trust risk
3. no decorative bloat

## 7. Evaluation Guidance

A change in this area should be considered `better` only if:

1. a shownotes asset helps the reader understand a core section better
2. the prose stays conservative
3. the book does not become visually cluttered
4. the system does not start inserting low-value or irrelevant images

A change should be considered `worse` if it:

1. turns shownotes images into default attachments
2. inserts decorative assets with little informational value
3. over-explains charts the system does not really understand
4. makes the EPUB heavier without a clear comprehension win
