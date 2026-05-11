# Release Closeout Protocol

Scope: how product-quality rounds should be run, evaluated, recorded, and either kept or reverted.

This protocol covers:

1. execution workflow
2. validation discipline
3. experiment boundaries
4. atomic commit structure
5. release closeout expectations

## Core Principle

Release work should optimize for stability, auditability, and trust, not for novelty.

The default question is not:

- "Did this feel a bit better?"

The default questions are:

1. did this prevent a fatal error
2. did this preserve the floor
3. did this avoid collateral regression

## 1. Roles And Workflow

Each new problem should follow:

1. `Explorer`
2. `Planner`
3. `Generator`
4. `Evaluator`

### 1.1 Explorer

Explorer reads:

1. code
2. intermediate JSON
3. EPUB output
4. prior experiment records

Explorer should answer:

1. where the problem happens
2. which layer owns the failure
3. which layers should not be touched in this round

Explorer does not implement.

### 1.2 Planner

Planner defines one narrow round.

Planner must state:

1. what changes this round
2. what does not change
3. which samples validate it
4. success criteria
5. revert criteria

Planner should prefer single-variable rounds.

### 1.3 Generator

Generator only implements the planned mechanism.

Generator should:

1. avoid widening scope
2. add or adjust the minimum needed guards
3. run the smallest convincing validation
4. commit atomically

### 1.4 Evaluator

Evaluator does not implement.

Evaluator judges:

1. `better`
2. `same`
3. `worse`

Evaluator should check fatal blockers first, then overall quality.

## 2. Single-Variable Rule

One round should change one mechanism.

Examples of valid single mechanisms:

1. participant display gate
2. single-speaker dialogue gate
3. dialogue light cleanup
4. quote floor recovery
5. flow-state reopen routing

Examples of invalid mixing:

1. UI cleanup plus content-quality logic
2. import behavior plus title rules
3. speaker identity fixes plus quote styling

## 3. Validation Rule

Each round should validate at two levels:

1. deterministic guards
2. targeted artifact review

### 3.1 Deterministic Guards

Use the smallest set of guards that directly exercise the mechanism.

Then run the fast regression suite.

### 3.2 Targeted Artifact Review

At least one output review should check whether the product behavior actually improved, not just whether the tests stayed green.

## 4. Fatal Output Contract

These are release blockers:

1. participant names wrong in reader-facing metadata
2. work identity wrong in reader-facing prose
3. speaker attribution wrong in a trust-breaking way
4. paraphrase disguised as quote
5. single-speaker material surfaced as dialogue
6. invalid EPUB structure

The product can still be imperfect and pass.

It should not cross these trust boundaries.

## 5. Sample Strategy

Validation should mix:

1. fixed canary samples
2. unfamiliar samples

### 5.1 Fixed Samples

Use them to catch regressions in known weak areas.

### 5.2 Unfamiliar Samples

Use them to test whether a change generalizes.

The product should not only work on rehearsed examples.

## 6. Atomic Commit Rule

Each round should leave a clear audit trail.

Preferred commit structure:

1. product behavior commit
2. eval record or doc record commit
3. revert commit if needed

This should stay small and readable.

## 7. Keep Or Revert Rule

### 7.1 Keep

Keep the behavior if the result is:

1. `better`
2. no new fatal blocker
3. no unacceptable collateral regression

### 7.2 Revert

If the result is `same` or `worse`:

1. revert the behavior change
2. keep the eval record
3. continue the next round from stable mainline

Do not stack the next experiment on top of a failed behavior round.

## 8. Documentation Rule

Rules that keep getting reused should not live only in chat history.

Promote them into:

1. `AGENTS.md` for short permanent rules
2. `docs/` contracts for detailed behavior definitions
3. archive eval notes for round-by-round evidence

## 9. Release Closeout

Release closeout should answer:

1. what rules are now fixed
2. what samples were checked
3. what fatal blockers were prevented
4. what residual risks remain
5. what is intentionally deferred to a later round

The point of closeout is not to claim perfection.

It is to make the current release state explicit and reviewable.
