function cleanValue(input) {
  return String(input || "").replace(/\r\n/g, "\n").trim();
}

function hashString(input) {
  let hash = 2166136261;
  const text = String(input || "");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function buildSourceFingerprint({ transcriptText = "", episodeUrl = "", sourceImport = null } = {}) {
  const transcript = cleanValue(transcriptText);
  const episode = cleanValue(episodeUrl);
  const canonicalEpisodeUrl = cleanValue(sourceImport?.canonicalEpisodeUrl || sourceImport?.sourceUrl || "");
  const sourceTitle = cleanValue(sourceImport?.sourceTitle || "");
  const shownotesText = cleanValue(sourceImport?.shownotesText || "");
  return [
    `transcript:${transcript.length}:${transcript}`,
    `url:${episode}`,
    `source_url:${canonicalEpisodeUrl}`,
    `source_title:${sourceTitle}`,
    `source_notes:${shownotesText.length}:${hashString(shownotesText)}`,
  ].join("\n");
}

export function isDerivedStateStale({ currentSourceFingerprint = "", derivedSourceFingerprint = "" } = {}) {
  const current = cleanValue(currentSourceFingerprint);
  const derived = cleanValue(derivedSourceFingerprint);
  if (!current || !derived) {
    return false;
  }
  return current !== derived;
}

export function resolveRunTitleState({
  startStage = "notes",
  userTitle = "",
  generatedTitle = "",
  latestDraftTitle = "",
  latestWorkingNotesTitle = "",
} = {}) {
  const user = cleanValue(userTitle);
  const generated = cleanValue(generatedTitle);
  const latestDraft = cleanValue(latestDraftTitle);
  const latestNotes = cleanValue(latestWorkingNotesTitle);

  if (startStage === "notes") {
    const freshTitle = user || generated;
    return {
      currentTitle: freshTitle,
      titleHint: freshTitle || generated,
    };
  }

  const resumedTitle = user || latestDraft || latestNotes || generated;
  return {
    currentTitle: resumedTitle,
    titleHint: resumedTitle || generated,
  };
}

function createStepTransition(state, statusText, extra = {}) {
  return {
    state,
    statusText,
    ...extra,
  };
}

export function derivePipelineTransitionPlan({ phase = "", failedStep = "notes" } = {}) {
  switch (phase) {
    case "prepare_draft":
      return {
        steps: {
          notes: createStepTransition("completed"),
          draft: createStepTransition("", "等待中"),
          epub: createStepTransition("", "等待中"),
        },
        progress: {
          status: "处理中",
          stage: "准备重新生成电子书草稿",
          percentage: 40,
        },
      };
    case "prepare_epub":
      return {
        steps: {
          notes: createStepTransition("completed"),
          draft: createStepTransition("completed"),
          epub: createStepTransition("", "等待中"),
        },
        progress: {
          status: "处理中",
          stage: "准备重新导出电子书",
          percentage: 70,
        },
      };
    case "hosted_active":
      return {
        steps: {
          notes: createStepTransition("completed", "服务端一步生成", { canView: false }),
          draft: createStepTransition("completed", "服务端一步生成", { canView: false }),
          epub: createStepTransition("active", "服务端正在生成 EPUB..."),
        },
        progress: {
          status: "处理中",
          stage: "托管生成中",
          percentage: 55,
        },
      };
    case "hosted_completed":
      return {
        steps: {
          epub: createStepTransition("completed", "导出成功"),
        },
        progress: {
          status: "已完成",
          stage: "托管生成完成",
          percentage: 100,
        },
      };
    case "notes_active":
      return {
        steps: {
          notes: createStepTransition("active", "生成大纲底稿中 (约需1-2分钟)..."),
        },
        progress: {
          status: "处理中",
          stage: "模型请求 (1/2)",
          percentage: 10,
        },
      };
    case "notes_completed":
      return {
        steps: {
          notes: createStepTransition("completed"),
        },
        progress: {
          status: "处理中",
          stage: "内容要点完成",
          percentage: 30,
        },
      };
    case "draft_active":
      return {
        steps: {
          draft: createStepTransition("active", "撰写正文中 (约需2-3分钟)..."),
        },
        progress: {
          status: "处理中",
          stage: "模型请求 (2/2)",
          percentage: 50,
        },
      };
    case "draft_completed":
      return {
        steps: {
          draft: createStepTransition("completed"),
        },
        progress: {
          status: "处理中",
          stage: "电子书草稿完成",
          percentage: 75,
        },
      };
    case "epub_active":
      return {
        steps: {
          epub: createStepTransition("active", "打包 EPUB 文件中..."),
        },
        progress: {
          status: "处理中",
          stage: "EPUB 渲染",
          percentage: 90,
        },
      };
    case "epub_completed":
      return {
        steps: {
          epub: createStepTransition("completed", "导出成功"),
        },
        progress: {
          status: "已完成",
          stage: "完成",
          percentage: 100,
        },
      };
    case "pipeline_failed":
      return {
        steps: {
          [failedStep]: createStepTransition("error"),
        },
        progress: {
          status: "失败",
          stage: "遇到错误",
          percentage: 0,
        },
      };
    default:
      return null;
  }
}
