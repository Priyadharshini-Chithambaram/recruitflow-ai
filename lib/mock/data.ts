// Backwards-compatible type/constant exports. The data itself now lives in ./seed.ts (initial
// dataset) and ./store.ts (live, reactive state). Do not add standalone mock arrays here —
// every page must read from the shared store so views stay consistent.
export type { Job, JobStatus, Stage, Candidate, Interview, Application } from "./types";
export { pipelineStages } from "./logic";
