# IR and Prompt Spec

Date: 2026-04-01  
Scope: the current source-of-truth objects and prompt contracts for `transcript + optional source import -> normalized transcript -> working notes -> booklet draft -> EPUB`

## 1. Why This Doc Exists

This is the document to read if you care about:

- what the current IR really is
- what each stage is allowed to decide
- what each prompt sees
- where speaker identity and dialogue are supposed to come from

This doc is intentionally about the current pipeline shape, not older launch plans or experiment notes.

## 2. Current Canonical Flow

The current pipeline is:

`transcript + optional source import -> normalized transcript -> working notes -> booklet draft -> EPUB`

More precisely:

1. `raw transcript`
2. optional `imported source`
   - `sourceTitle`
   - `shownotesText`
   - `canonicalEpisodeUrl`
3. `normalized transcript`
   - `segments`
   - `speakerRegistry`
   - `dialogueWindows`
4. `working notes`
5. `booklet draft`
6. `EPUB export`

Important distinction:

- `normalized transcript` is the first stable intermediate representation
- optional source import is framing context, not evidence
- `working notes` and `draft` are derived materials on top of that IR
- export should package and lightly validate, not invent upstream structure
- explicit music cues (片头/片尾/BGM/主题曲/歌词) are filtered during normalization so they do not enter speaker registry or dialogue windows

## 3. Source Of Truth By Layer

### 3.1 Speaker Identity

Current source of truth:

- `normalizedTranscript.speakerRegistry`

Meaning:

- later stages should prefer the canonical names from the registry
- prompts receive speaker hints derived from that registry
- downstream stages should not freely invent alternate spellings if a canonical name already exists

Current registry shape:

```json
{
  "speaker_slot": "speaker4",
  "canonical_name": "小夏",
  "aliases": ["小霞"],
  "evidence": {
    "title_hits": 1,
    "speaker_label_hits": 12,
    "transcript_text_hits": 31,
    "turn_count": 14
  },
  "confidence": 0.92
}
```

### 3.2 Dialogue Selection

Current source of truth:

- `normalizedTranscript.dialogueWindows`

Meaning:

- prompt should select from existing windows
- prompt should not rewrite a new conversation from scratch
- export should materialize real turns from selected `window_id`

Current dialogue window shape:

```json
{
  "window_id": "dw_01",
  "speaker_slots": ["speaker2", "speaker4"],
  "segment_range": [23, 27],
  "cleaned_turns": [
    { "speaker_slot": "speaker2", "speaker": "主持甲", "text": "我印象中我们上一轮讨论过这个流程。" },
    { "speaker_slot": "speaker4", "speaker": "小夏", "text": "但那次我们没有把输出边界说清楚。" }
  ]
}
```

### 3.3 Source Context

Current source of truth:

- imported source metadata normalized by `source-import.js`

Meaning:

- imported source can influence title preference and section framing
- imported shownotes should not be treated as transcript evidence
- draft should not receive raw shownotes directly in this milestone

Current source context shape:

```json
{
  "sourceType": "xiaoyuzhou_episode",
  "canonicalEpisodeUrl": "https://www.xiaoyuzhoufm.com/episode/123",
  "trustedTitle": "示例标题",
  "shownotesText": "示例 shownotes"
}
```

## 4. Stage Contracts

### 4.1 Raw Transcript -> Normalized Transcript

Implemented in [local-pipeline.js](../extension/sidepanel/local-pipeline.js).

What this stage does:

- parse turns and timestamps
- assign `speaker_slot`
- build `speakerRegistry`
- extract `dialogueWindows`

What this stage should decide:

- where the transcript boundaries are
- what the best current canonical speaker name is
- which multi-turn exchanges are valid reusable dialogue windows

What this stage should not do:

- summarize themes
- invent polished chapter titles
- write prose

### 4.2 Normalized Transcript -> Working Notes

Prompt implementation lives in [prompts.js](../extension/sidepanel/prompts.js).

The working-notes prompt receives:

- normalized segment text
- speaker hints derived from `speakerRegistry`
- a dialogue window catalog derived from `dialogueWindows`
- optional source context derived from imported Xiaoyuzhou metadata
- contextual title and language

The working-notes prompt is allowed to decide:

- how to group material into sections
- section headings
- `gist`
- `claims`
- how optional source context influences framing and organization
- which evidence lines matter
- which dialogue windows belong to which section
- why a chosen window matters

The working-notes prompt is not allowed to decide:

- a new speaker canonicalization scheme
- a new dialogue window id
- quotes or evidence that exist only in shownotes
- rewritten dialogue text

Current working-notes output shape:

```json
{
  "title": "string",
  "summary": ["string"],
  "sections": [
    {
      "heading": "string",
      "gist": "string",
      "claims": ["string"],
      "evidence": [{ "speaker": "string", "text": "string" }],
      "dialogue_windows": [{ "window_id": "dw_01", "why": "string" }],
      "sparks": [{ "speaker": "string", "text": "string" }]
    }
  ]
}
```

### 4.3 Working Notes -> Booklet Draft

The draft prompt receives:

- normalized `working notes`
- each section's selected `dialogue_windows`
- canonical speaker names already applied where possible

The draft prompt is allowed to decide:

- final section ordering
- `intro`
- `conceptNote`
- `claims`
- `why`
- `butAlso`
- `quotes`
- which `dialogue_window_ids` survive into the final section

The draft prompt is not allowed to decide:

- new dialogue text
- new dialogue windows
- raw shownotes-based evidence that bypasses working notes
- cross-section window reuse that is not present in the input

Current draft output shape:

```json
{
  "title": "string",
  "sections": [
    {
      "id": "section_1",
      "heading": "string",
      "intro": "string",
      "conceptNote": "string",
      "claims": ["string"],
      "why": ["string"],
      "butAlso": ["string"],
      "quotes": [{ "speaker": "string", "text": "string" }],
      "dialogue_window_ids": ["dw_01"]
    }
  ]
}
```

### 4.4 Booklet Draft -> EPUB

Implemented in [local-epub.js](../extension/sidepanel/local-epub.js).

What export does today:

- validate title candidates
- apply last-mile canonical name cleanup
- materialize `dialogue_window_ids` back into real turns
- build EPUB navigation and XHTML files

What export should not become:

- the main place that repairs a broken IR
- the place that invents or restructures dialogue

## 5. Prompt Boundary Summary

One sentence version:

- normalization fixes identity and dialogue candidates
- optional source import provides framing context
- working notes organize the material
- draft edits the material into readable sections
- export packages and validates

If a bug is about:

- wrong canonical name: check normalization and registry first
- dirty dialogue opening: check dialogue window extraction first
- chapter grouping drift: check working-notes prompt first
- source-title or shownotes overreach: check source-context handling and working-notes prompt first
- section writing shape: check draft prompt first

## 6. Current Tension

The current code is already closer to this boundary than before, but not fully done.

The main remaining risk is:

- some final output quality problems still look like export bugs, but are really upstream IR or prompt-boundary bugs

That is why current debugging should start from:

1. `normalizedTranscript.speakerRegistry`
2. `normalizedTranscript.dialogueWindows`
3. `working_notes.dialogue_windows`
4. `booklet_draft.dialogue_window_ids`

not from the final EPUB alone.

## 7. Files To Read With This Doc

If you want the actual code after reading this spec:

- [local-pipeline.js](../extension/sidepanel/local-pipeline.js)
- [prompts.js](../extension/sidepanel/prompts.js)
- [local-epub.js](../extension/sidepanel/local-epub.js)
- [source-import.js](../extension/sidepanel/source-import.js)
- [hostedBetaPipeline.js](../backend/src/services/hostedBetaPipeline.js)
