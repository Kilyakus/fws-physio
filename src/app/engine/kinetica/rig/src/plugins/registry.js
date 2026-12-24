// Spring IK 2.1 contribution, with the array export Studio's registry expects.
export const SPRING_IK_PLUGIN_CONTRIBUTION = Object.freeze({engine:'spring-ik',plugins:Object.freeze([])});
export const plugins = SPRING_IK_PLUGIN_CONTRIBUTION.plugins;
export const PLUGINS = plugins;
export function registerEnginePlugins() { return []; }
export default PLUGINS;
