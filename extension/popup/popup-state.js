export function hasResumableHelperWorkspace(workspace) {
  if (!workspace || workspace.entryMode !== "transcript_missing" || workspace.artifactSummary) {
    return false;
  }
  return Boolean(
    String(workspace.episodeUrl || "").trim() ||
      String(workspace.transcriptText || "").trim() ||
      workspace.sourceImport,
  );
}
