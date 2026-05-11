# Local-Only Beta Release Note

Date: 2026-03-26  
Status: historical release note for the first bring-your-own-key public beta

## 1. What This Release Is

This document records the first public beta release, when the product was framed as a bring-your-own-key local path.

That means:

- users paste a transcript into the Chrome side panel
- users provide their own API key in local mode
- the extension generates:
  - normalized transcript
  - working notes
  - booklet draft
  - EPUB

That release did **not** promise a public hosted backend.

`hosted_beta` already existed in the repo, but it was not part of that first public release.

## 2. What Is Stable Enough To Ship

That first public beta could reasonably claim these things:

- the main local pipeline works end to end: `raw transcript -> normalized transcript -> working notes -> booklet draft -> EPUB`
- users can inspect transcript normalization before generation
- users can review notes and draft after generation
- users can return to editing and rerun from the side panel
- workspace state, restore behavior, and history behavior have guard coverage
- the recent sidepanel refactor has passed:
  - fast guards
  - preflight regression
  - targeted local regression on representative samples
  - real Chrome sidepanel smoke validation

## 3. Known Limitations We Explicitly Accept

These are not hidden bugs for this release. They are known scope limits.

- the public path at that time centered on `local` mode
- users must bring their own API key
- hosted rollout was not yet part of the public extension path
- this is still a beta, so output quality can vary by transcript style and model behavior
- this release is optimized for Chinese podcast transcripts and EPUB export, not for every transcript format or every output type

## 4. What We Should Not Touch Before Release

To keep this release a clean baseline, avoid changing these right before launch:

- no new product features
- no new launch modes
- no new sidepanel orchestration refactor
- no prompt tuning unless it fixes a clearly verified bug
- no backend-hosted promise in public-facing copy

If something must change before release, prefer:

- copy clarification
- bug fix with clear reproduction
- release-note or docs cleanup

## 5. Suggested Public Positioning

Use simple language like this:

> This beta turns a podcast transcript into a structured EPUB in one local workflow.  
> You paste the transcript, add your own API key, review the intermediate notes/draft if needed, and export the final EPUB.

If asked about hosted generation:

> Hosted generation was not part of this first public release.

## 6. Minimal Release Checklist

Before calling this beta live, confirm:

1. the unpacked extension opens correctly in Chrome
2. local mode settings save successfully
3. one real transcript can run from input to EPUB
4. the output EPUB downloads and opens normally
5. the release copy matches the first bring-your-own-key beta positioning

## 7. Post-Release Iteration Bucket

These are good candidates for the next phase after this beta is out:

- public hosted backend launch
- lower-friction onboarding for non-technical users
- clearer title-quality and draft-quality improvements
- more polished release packaging and onboarding docs
- feature ideas collected from real user friction, not only from internal guesses

## 8. Decision Rule

If the question is:

`Should we ship this version before adding new features?`

Current answer:

`Yes.`

Reason:

- the product now has a much cleaner stable baseline
- this note is useful as rollout history even after the product grows beyond that first public path
- WS7 and WS8 are done
- the current risks are easier to understand than they were before
- adding new features first would make the next round harder to evaluate
