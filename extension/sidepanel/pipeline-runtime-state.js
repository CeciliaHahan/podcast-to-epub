function createEmptyStepStages() {
  return { notes: [], draft: [], epub: [] };
}

function normalizeStepStages(stepStages = {}) {
  return {
    notes: Array.isArray(stepStages?.notes) ? [...stepStages.notes] : [],
    draft: Array.isArray(stepStages?.draft) ? [...stepStages.draft] : [],
    epub: Array.isArray(stepStages?.epub) ? [...stepStages.epub] : [],
  };
}

function normalizePipelineRuntimeState(nextState = {}) {
  return {
    normalizedTranscript: nextState.normalizedTranscript || null,
    workingNotes: nextState.workingNotes || null,
    bookletDraft: nextState.bookletDraft || null,
    stepStages: normalizeStepStages(nextState.stepStages),
    artifactSummary: nextState.artifactSummary || null,
    derivedSourceFingerprint: String(nextState.derivedSourceFingerprint || ""),
  };
}

function readDerivedTitles(state) {
  return [state.bookletDraft?.title, state.workingNotes?.title]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

export function createPipelineRuntimeState(initialState = {}) {
  let currentState = normalizePipelineRuntimeState(initialState);

  return {
    read() {
      return normalizePipelineRuntimeState(currentState);
    },
    apply(nextState = {}) {
      currentState = normalizePipelineRuntimeState(nextState);
      return this.read();
    },
    reset() {
      currentState = normalizePipelineRuntimeState();
      return this.read();
    },
    hasDerivedState() {
      return Boolean(
        currentState.normalizedTranscript ||
          currentState.workingNotes ||
          currentState.bookletDraft ||
          currentState.artifactSummary
      );
    },
    getDerivedTitles() {
      return readDerivedTitles(currentState);
    },
    getNormalizedTranscript() {
      return currentState.normalizedTranscript;
    },
    setNormalizedTranscript(value) {
      currentState.normalizedTranscript = value || null;
      return currentState.normalizedTranscript;
    },
    getWorkingNotes() {
      return currentState.workingNotes;
    },
    setWorkingNotes(value) {
      currentState.workingNotes = value || null;
      return currentState.workingNotes;
    },
    getBookletDraft() {
      return currentState.bookletDraft;
    },
    setBookletDraft(value) {
      currentState.bookletDraft = value || null;
      return currentState.bookletDraft;
    },
    getStepStages() {
      return normalizeStepStages(currentState.stepStages);
    },
    setStepStages(value) {
      currentState.stepStages = normalizeStepStages(value);
      return this.getStepStages();
    },
    setStepStagesFor(stepKey, stages) {
      currentState.stepStages = {
        ...currentState.stepStages,
        [stepKey]: Array.isArray(stages) ? [...stages] : [],
      };
      return [...currentState.stepStages[stepKey]];
    },
    clearDraftAndEpubOutputs() {
      currentState.bookletDraft = null;
      currentState.stepStages = {
        ...currentState.stepStages,
        draft: [],
        epub: [],
      };
      currentState.artifactSummary = null;
      return this.read();
    },
    clearEpubOutputs() {
      currentState.stepStages = {
        ...currentState.stepStages,
        epub: [],
      };
      currentState.artifactSummary = null;
      return this.read();
    },
    getArtifactSummary() {
      return currentState.artifactSummary;
    },
    setArtifactSummary(value) {
      currentState.artifactSummary = value || null;
      return currentState.artifactSummary;
    },
    getDerivedSourceFingerprint() {
      return currentState.derivedSourceFingerprint;
    },
    setDerivedSourceFingerprint(value) {
      currentState.derivedSourceFingerprint = String(value || "");
      return currentState.derivedSourceFingerprint;
    },
    clearDerivedSourceFingerprint() {
      currentState.derivedSourceFingerprint = "";
      return currentState.derivedSourceFingerprint;
    },
    createEmptyStepStages,
  };
}

export { createEmptyStepStages };
