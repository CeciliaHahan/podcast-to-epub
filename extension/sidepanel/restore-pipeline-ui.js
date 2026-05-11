export function derivePipelineStepUiState({
  stepKey = "",
  state = "",
  statusText = "",
  canView,
  hasProcessStages = false,
} = {}) {
  const normalizedState = String(state || "").trim();
  const hasViewButton = stepKey === "notes" || stepKey === "draft";
  const resolvedCanView = hasViewButton ? Boolean(canView ?? (normalizedState === "completed")) : false;

  return {
    state: normalizedState,
    statusText:
      statusText ||
      (normalizedState === "active"
        ? "处理中..."
        : normalizedState === "completed"
          ? "完成"
          : normalizedState === "error"
            ? "失败"
            : "等待中"),
    statusMode: normalizedState === "active" ? "spinner" : "text",
    canView: resolvedCanView,
    showViewButton: hasViewButton ? resolvedCanView : false,
    showProcessButton: Boolean(
      hasProcessStages &&
        (normalizedState === "completed" || normalizedState === "error") &&
        (!hasViewButton || resolvedCanView)
    ),
  };
}

export function deriveRestoredPipelineUi(
  { normalizedTranscript = null, workingNotes = null, bookletDraft = null, artifactSummary = null } = {},
  { sourceKind = "workspace" } = {},
) {
  const hasNormalized = Boolean(normalizedTranscript);
  const hasNotes = Boolean(workingNotes);
  const hasDraft = Boolean(bookletDraft);
  const hasArtifact = Boolean(artifactSummary);
  const labels =
    sourceKind === "history"
      ? {
          epubCompleted: "历史记录，需重新生成下载",
          artifactMessage: "历史记录里只保留了导出结果，下载需要重新生成",
        }
      : {
          epubCompleted: "上一次已导出，需重新生成下载",
          artifactMessage: "上一次已导出，重新生成后才能下载",
        };

  if (hasArtifact) {
    return {
      showPipeline: true,
      notes: derivePipelineStepUiState({
        stepKey: "notes",
        state: "completed",
        statusText: hasNotes || hasNormalized ? "完成" : "服务端已生成",
        canView: hasNotes,
      }),
      draft: derivePipelineStepUiState({
        stepKey: "draft",
        state: "completed",
        statusText: hasDraft ? "完成" : "服务端已生成",
        canView: hasDraft,
      }),
      epub: derivePipelineStepUiState({
        stepKey: "epub",
        state: "completed",
        statusText: labels.epubCompleted,
      }),
      artifactMessage: labels.artifactMessage,
      progress: {
        status: "已完成",
        stage: "完成",
        percentage: 100,
      },
    };
  }

  if (hasDraft) {
    return {
      showPipeline: true,
      notes: derivePipelineStepUiState({
        stepKey: "notes",
        state: "completed",
        statusText: "完成",
        canView: hasNotes,
      }),
      draft: derivePipelineStepUiState({
        stepKey: "draft",
        state: "completed",
        statusText: "完成",
        canView: true,
      }),
      epub: derivePipelineStepUiState({
        stepKey: "epub",
        state: "",
        statusText: "等待中",
      }),
      artifactMessage: null,
      progress: {
        status: "已恢复",
        stage: "电子书草稿已恢复，等待继续",
        percentage: 75,
      },
    };
  }

  if (hasNotes) {
    return {
      showPipeline: true,
      notes: derivePipelineStepUiState({
        stepKey: "notes",
        state: "completed",
        statusText: "完成",
        canView: true,
      }),
      draft: derivePipelineStepUiState({
        stepKey: "draft",
        state: "",
        statusText: "等待中",
        canView: false,
      }),
      epub: derivePipelineStepUiState({
        stepKey: "epub",
        state: "",
        statusText: "等待中",
      }),
      artifactMessage: null,
      progress: {
        status: "已恢复",
        stage: "内容要点已恢复，等待继续",
        percentage: 35,
      },
    };
  }

  if (hasNormalized) {
    return {
      showPipeline: true,
      notes: derivePipelineStepUiState({
        stepKey: "notes",
        state: "completed",
        statusText: "完成",
        canView: false,
      }),
      draft: derivePipelineStepUiState({
        stepKey: "draft",
        state: "",
        statusText: "等待中",
        canView: false,
      }),
      epub: derivePipelineStepUiState({
        stepKey: "epub",
        state: "",
        statusText: "等待中",
      }),
      artifactMessage: null,
      progress: {
        status: "已恢复",
        stage: "逐字稿已恢复，等待继续",
        percentage: 15,
      },
    };
  }

  return {
    showPipeline: false,
    notes: derivePipelineStepUiState({
      stepKey: "notes",
      state: "",
      statusText: "等待中",
      canView: false,
    }),
    draft: derivePipelineStepUiState({
      stepKey: "draft",
      state: "",
      statusText: "等待中",
      canView: false,
    }),
    epub: derivePipelineStepUiState({
      stepKey: "epub",
      state: "",
      statusText: "等待中",
    }),
    artifactMessage: null,
    progress: null,
  };
}
