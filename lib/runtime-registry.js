/**
 * Per-context registry for the runtime the composition root builds.
 *
 * Cordis treats a plugin's `apply()` return value as an effect: returning a
 * plain object fails the fiber with `TypeError: Invalid effect` (verified on
 * DeepSeek Harness 0.3.0-rc.1 / Cordis 4). `apply()` therefore returns nothing
 * and records the runtime here so repository tests and embedders that call
 * `apply()` directly can still receive it. Keys are Context objects, so the
 * registry never retains an instance after its Context is collected.
 */

const runtimes = new WeakMap();

/**
 * Record one plugin instance's runtime.
 *
 * @param {object} ctx - Context the plugin was applied to.
 * @param {object} runtime - Composition-root runtime object.
 * @returns {object} the recorded runtime, for convenient chaining.
 */
export function rememberRuntime(ctx, runtime) {
  if (ctx !== null && typeof ctx === "object") runtimes.set(ctx, runtime);
  return runtime;
}

/**
 * Read the runtime an earlier `apply(ctx, ...)` created for a Context.
 *
 * @param {object} ctx - Context passed to `apply()`.
 * @returns {object | undefined} the runtime, or undefined when this Context never applied the plugin.
 */
export function runtimeOf(ctx) {
  return ctx === null || typeof ctx !== "object" ? undefined : runtimes.get(ctx);
}
