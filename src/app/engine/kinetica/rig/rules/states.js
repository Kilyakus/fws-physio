// Public Rephlexia state names. Studio can present these without owning the engine state machine.
export const REPHLEXIA_STATES = Object.freeze({
  BALANCED: 'BALANCED',
  STEPPING: 'STEPPING',
  PROTECTIVE_FALL: 'PROTECTIVE_FALL',
  RAGDOLL_FALL: 'RAGDOLL_FALL',
  GETTING_UP: 'GETTING_UP',
  LIMP: 'LIMP',
});

export const REPHLEXIA_STATE_VALUES = Object.freeze(Object.values(REPHLEXIA_STATES));
