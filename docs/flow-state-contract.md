# Flow State Contract

Scope: product behavior when the user leaves and re-enters the extension workspace.

This contract covers:

1. what should be restored
2. what should be reset
3. the difference between unfinished work and completed runs
4. how workspace state should behave across popup and sidepanel reopen

## Core Principle

Reopen behavior should match user intent:

1. unfinished work should feel resumable
2. completed work should feel complete

The product should not quietly reopen a completed run as if it were still an active workspace in progress.

## 1. State Categories

### 1.1 Resume

Use `resume` when the user has meaningful unfinished work.

Examples:

1. source link already entered
2. transcript already pasted
3. source metadata already imported
4. normalized transcript / working notes / draft already exists
5. no final artifact has been produced yet

### 1.2 Start Over

Use `start_over` when the current saved workspace represents a completed run.

The clearest signal is:

1. a saved `artifactSummary`

This means the current run has already produced an EPUB artifact and should not reopen as if the user is still mid-flow.

### 1.3 Idle

Use `idle` when there is no meaningful saved progress to restore.

## 2. Reopen Rule

### 2.1 In-Progress Reopen

If the saved workspace is unfinished, reopening should restore:

1. title override
2. source link
3. imported source metadata
4. transcript text
5. recoverable pipeline state such as normalized transcript / notes / draft

The user should not lose meaningful input just because they left the extension.

### 2.2 Completed Reopen

If the saved workspace already produced an EPUB, reopening should return to the flow start.

That means:

1. do not restore the completed run into the active workspace
2. do not reopen to an old result as if it were still editable
3. clear the persisted workspace draft for the completed run

The completed output should still live in history, but the next open should feel like a fresh start.

## 3. Popup vs Sidepanel Boundary

### 3.1 Popup

The popup decides whether a helper-flow workspace is resumable enough to jump directly into the sidepanel.

Completed helper work must not auto-resume from popup.

### 3.2 Sidepanel

The sidepanel decides whether a saved workspace should:

1. resume
2. start over
3. stay idle

This decision should be explicit and testable, not implicit in random startup state.

## 4. Persistence Rule

### 4.1 Saved Workspace Draft

The saved workspace draft is for unfinished work.

It should not become a hidden cache of completed runs.

### 4.2 Completion Cleanup

When a run completes:

1. persist what is needed for the final artifact / history path
2. clear the saved workspace draft
3. clear pending entry-mode hints that would wrongly reopen the old route
4. cancel any pending debounced workspace save that could resurrect the completed snapshot

This last point matters because delayed saves can silently recreate state the product already meant to discard.

## 5. History Rule

History restore is a separate, explicit action.

If the user chooses a history entry:

1. the product may restore it intentionally
2. stale checks still apply
3. this does not change the default reopen rule for the active workspace

In short:

1. passive reopen should respect `resume` vs `start_over`
2. explicit history restore is allowed to restore more

## 6. What This Contract Does Not Change

This contract does not redesign:

1. helper flow UI
2. entry page layout
3. history UI
4. pipeline content generation
5. import behavior

It only defines the product boundary for reopen and restore.

## 7. Evaluation Guidance

A change in this area should be considered `better` only if:

1. unfinished work restores correctly
2. completed work starts fresh on reopen
3. stale-result handling still works
4. popup and sidepanel no longer disagree about resumability

A change should be considered `worse` if it:

1. drops unfinished user input
2. reopens a completed run as if it were still active
3. hides failure by silently mixing old and new state
4. breaks explicit history restore

## 8. Implementation Guidance

Prefer:

1. an explicit reopen-mode rule
2. a small number of pure, testable state helpers
3. clear cleanup at completion

Avoid:

1. scattered startup conditionals
2. UI-driven restore behavior with no shared state contract
3. leaving debounced persistence alive after completion cleanup
