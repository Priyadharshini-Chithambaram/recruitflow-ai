// Thin read-only facade kept for older modules (smart resume upload pages).
// Writes go through the action objects in ./store.ts so every view updates together.
import { getState, sel } from "./store";

export const jobService = {
  list: () => getState().jobs,
  get: (id: string) => sel.job(getState(), id),
};

export const candidateService = {
  list: () => getState().candidates,
  get: (id: string) => sel.candidate(getState(), id),
};

export const jobTitle = (id: string) => sel.jobTitle(getState(), id);
export const candidateName = (id: string) => sel.candidateName(getState(), id);
