/**
 * DeepSeek Harness 0.3.0-rc.1 compatibility contract.
 *
 * Covers the two regressions fixed for 0.3.0-rc.1:
 *  1. `engines.dsh` used to be `>=0.2.1-rc.2 <0.3.0-0`, which the DSH
 *     compatibility check rejects on 0.3.0-rc.1 (the bundle then contributes
 *     no rows). The declared range must accept the running version, and since
 *     0.2.x is dropped the package major must move.
 *  2. `lib/client.js` must stay a valid factory-CJS bundle for the 0.3 client
 *     module system: register under the package name, materialize with
 *     `react`/`react-dom` from the shared module table, return
 *     `{ inject, apply }`, and register both slots through the 0.3 slot
 *     service without throwing.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const PACKAGE = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const CLIENT_SOURCE = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
const README_ZH = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const README_EN = readFileSync(new URL("../README-en.md", import.meta.url), "utf8");

/** Client services the running 0.3.0-rc.1 client exposes (cordis_inspect Client Service catalog). */
const CLIENT_03_SERVICES = ["layout", "locale", "sessions", "slots", "theme", "timer", "uiWorkspace", "workspaces"];

// ── minimal SemVer subset (no runtime dependency) ─────────────────────────

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value).trim());
  if (match === null) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split("."),
  };
}

function comparePrereleaseIdentifier(left, right) {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) return Number(left) - Number(right);
  if (leftNumeric) return -1;
  if (rightNumeric) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Compare two semantic versions; returns a negative, zero, or positive number. */
function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  assert.ok(a !== null && b !== null, `invalid version comparison: ${left} / ${right}`);
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    if (a.prerelease[index] === undefined) return -1;
    if (b.prerelease[index] === undefined) return 1;
    const result = comparePrereleaseIdentifier(a.prerelease[index], b.prerelease[index]);
    if (result !== 0) return result;
  }
  return 0;
}

/** Expand one comparator (`>=`, `<`, `^`, `~`, bare) into a lower and upper bound. */
function boundsOf(comparator) {
  const match = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(comparator);
  const operator = match?.[1] ?? "=";
  const target = match?.[2];
  if (operator === "^") {
    const version = parseVersion(target);
    assert.ok(version !== null, `invalid caret range ${comparator}`);
    return {
      lower: { version: target, inclusive: true },
      upper: {
        version: version.major > 0 ? `${version.major + 1}.0.0` : `0.${version.minor + 1}.0`,
        inclusive: false,
      },
    };
  }
  if (operator === "~") {
    const version = parseVersion(target);
    assert.ok(version !== null, `invalid tilde range ${comparator}`);
    return {
      lower: { version: target, inclusive: true },
      upper: {
        version: version.major > 0 ? `${version.major}.${version.minor + 1}.0` : `0.${version.minor + 1}.0`,
        inclusive: false,
      },
    };
  }
  if (operator === ">=") return { lower: { version: target, inclusive: true } };
  if (operator === ">") return { lower: { version: target, inclusive: false } };
  if (operator === "<=") return { upper: { version: target, inclusive: true } };
  if (operator === "<") return { upper: { version: target, inclusive: false } };
  return {
    lower: { version: target, inclusive: true },
    upper: { version: target, inclusive: true },
  };
}

/**
 * Evaluate a SemVer range the way DSH does (`semver.satisfies(..., { includePrerelease: true })`,
 * see dsh-app-boot `plugin-compatibility.ts`): prereleases participate, `||` joins comparator sets.
 */
function satisfies(version, range) {
  return String(range)
    .split("||")
    .map((set) => set.trim())
    .filter((set) => set !== "")
    .some((set) => set.split(/\s+/).every((comparator) => {
      const bounds = boundsOf(comparator);
      if (bounds.lower !== undefined) {
        const order = compareVersions(version, bounds.lower.version);
        if (order < 0 || (order === 0 && !bounds.lower.inclusive)) return false;
      }
      if (bounds.upper !== undefined) {
        const order = compareVersions(version, bounds.upper.version);
        if (order > 0 || (order === 0 && !bounds.upper.inclusive)) return false;
      }
      return true;
    }));
}

// ── client bundle smoke harness ───────────────────────────────────────────

function createStyleElement() {
  return {
    attributes: {},
    textContent: "",
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
  };
}

function createReactStub() {
  let hookIndex = 0;
  return {
    resetHooks() {
      hookIndex = 0;
    },
    Component: class {
      constructor(props) {
        this.props = props;
        this.state = {};
      }
      setState() {}
    },
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    memo: (component) => component,
    useState(initial) {
      hookIndex += 1;
      return [typeof initial === "function" ? initial() : initial, () => {}];
    },
    useCallback: (callback) => callback,
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useRef: (value) => ({ current: value }),
    useSyncExternalStore: () => null,
  };
}

/** Execute `lib/client.js` against a fake browser bootstrap and materialize its factory. */
function loadClientBundle() {
  let registration;
  const appendedStyles = [];
  const documentStub = {
    querySelector: () => null,
    createElement: (tag) => {
      assert.equal(tag, "style");
      return createStyleElement();
    },
    head: {
      appendChild(node) {
        appendedStyles.push(node);
      },
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  };
  const windowStub = {
    __ModuleLoader__: {
      load(value) {
        registration = value;
      },
    },
  };
  new Function("window", "document", CLIENT_SOURCE)(windowStub, documentStub);
  assert.ok(registration, "client bundle registers with window.__ModuleLoader__");

  const React = createReactStub();
  const ReactDOM = {
    createPortal(node, container) {
      return { type: "portal", node, container };
    },
  };
  const exports = registration.factory((specifier) => {
    if (specifier === "react") return React;
    if (specifier === "react-dom") return ReactDOM;
    throw new Error(`unexpected external module request: ${specifier}`);
  });
  return { registration, exports, React, appendedStyles };
}

/** Minimal 0.3 client Cordis surface the client half consumes. */
function createClientContext() {
  const dictionaries = [];
  const injected = [];
  const registrations = [];
  const effects = [];
  const locale = {
    register(namespace, dicts) {
      dictionaries.push({ namespace, dicts });
      return () => {};
    },
    bind: () => (key) => key,
    getLocale: () => ({ active: "zh" }),
  };
  const layout = {
    panelInfo: {
      getSnapshot: () => ({ activePanelId: null }),
      subscribe: () => () => {},
    },
    selectPanel() {},
    beginNavigation: () => new AbortController().signal,
    toggleSidebar() {},
    openRightbar() {},
    closeRightbar() {},
  };
  const slots = {
    inject(key, callback) {
      injected.push(key);
      const disposer = callback();
      assert.equal(typeof disposer, "function", `slots.inject(${key}) returns a disposer`);
      return () => disposer();
    },
    register(options, component) {
      assert.equal(typeof options, "object");
      assert.equal(typeof options.name, "string");
      if (options.name === "main") assert.equal(typeof options.key, "string", "keyed main registration carries its key");
      if (options.name === "sidebar.panellist") {
        assert.equal(typeof options.id, "string", "list panellist registration carries its id");
        assert.equal(typeof options.label, "function", "list panellist registration carries its label thunk");
      }
      assert.equal(typeof component, "function", `${options.name} registration carries a component`);
      registrations.push({ options, component });
      return () => {};
    },
    entries: () => [],
  };
  const services = { slots, locale, layout };
  const ctx = {
    get: (name) => services[name],
    effect(callback, label) {
      assert.equal(typeof label, "string");
      const disposer = callback();
      assert.equal(typeof disposer, "function");
      effects.push(disposer);
      return () => disposer();
    },
  };
  return { ctx, services, dictionaries, injected, registrations, effects, layout };
}

// ── engines.dsh and release metadata ─────────────────────────────────────

test("engines.dsh accepts the running 0.3.0-rc.1 and drops 0.2.x", () => {
  const range = PACKAGE.engines?.dsh;
  assert.equal(range, "^0.3.0-rc.1");
  assert.ok(satisfies("0.3.0-rc.1", range), "the exact running version is accepted");
  assert.ok(satisfies("0.3.0", range), "the 0.3.0 stable release is accepted");
  assert.ok(satisfies("0.3.1", range), "later 0.3.x releases are accepted");
  assert.ok(!satisfies("0.2.1-rc.2", range), "0.2.x is no longer supported");
  assert.ok(!satisfies("0.4.0", range), "0.4.x is not claimed");

  const version = parseVersion(PACKAGE.version);
  assert.ok(version !== null, "package version is a semantic version");
  assert.ok(version.major >= 2, "dropping 0.2.x support requires a major version");
});

test("documented target runtime matches the declared 0.3 floor", () => {
  assert.match(README_ZH, /目标运行时 \*\*DeepSeek Harness 0\.3\.0-rc\.1\+\*\*/);
  assert.match(README_EN, /Target runtime: \*\*DeepSeek Harness 0\.3\.0-rc\.1\+\*\*/);
  const patch = readFileSync(new URL("../cordis.patch.yml", import.meta.url), "utf8");
  assert.match(patch, /0\.3\.0-rc\.1\+/);
});

// ── client bundle smoke ──────────────────────────────────────────────────

test("client bundle registers under the package name and exposes inject/apply", () => {
  const { registration, exports, appendedStyles } = loadClientBundle();
  assert.equal(registration.id, PACKAGE.name, "module id equals the package name");
  assert.equal(typeof registration.factory, "function");
  assert.equal(typeof exports.apply, "function");
  assert.equal(typeof exports.name, "string");
  assert.deepEqual(exports.inject, ["slots", "locale", "layout"]);

  assert.equal(appendedStyles.length, 1, "factory materialization installs the plugin stylesheet");
  assert.equal(appendedStyles[0].attributes["data-plugin"], PACKAGE.name);
  assert.ok(appendedStyles[0].textContent.includes(".dsh-goldboard-page"), "stylesheet carries the page CSS");
});

test("client apply registers both 0.3 slots without throwing", () => {
  const { exports } = loadClientBundle();
  const harness = createClientContext();
  assert.doesNotThrow(() => exports.apply(harness.ctx));

  assert.deepEqual(harness.injected, ["main", "sidebar.panellist"]);
  assert.equal(harness.registrations.length, 2);

  const main = harness.registrations.find((entry) => entry.options.name === "main");
  assert.equal(main.options.key, "goldboard");
  assert.equal(main.options.locale, PACKAGE.name);

  const panellist = harness.registrations.find((entry) => entry.options.name === "sidebar.panellist");
  assert.equal(panellist.options.id, "goldboard");
  assert.equal(panellist.options.order, 20);
  assert.equal(panellist.options.locale, PACKAGE.name);
  assert.equal(panellist.options.label(), "panel");

  assert.equal(harness.dictionaries.length, 1);
  assert.equal(harness.dictionaries[0].namespace, PACKAGE.name);
  assert.deepEqual(Object.keys(harness.dictionaries[0].dicts).sort(), ["en", "zh"]);
});

test("client inject list names only services the 0.3 client provides", () => {
  const { exports } = loadClientBundle();
  for (const service of exports.inject) {
    assert.ok(CLIENT_03_SERVICES.includes(service), `${service} is a 0.3 client service`);
  }
  assert.ok(!CLIENT_SOURCE.includes("uiSession"), "the client half reads no uiSession sessionStatus without inject");
  assert.ok(!CLIENT_SOURCE.includes('ctx.get("theme")'), "the client half reads no private theme entry");
});

test("panellist icon accepts the 0.3 owner props (size) and renders", () => {
  const { exports, React } = loadClientBundle();
  const harness = createClientContext();
  exports.apply(harness.ctx);
  const icon = harness.registrations.find((entry) => entry.options.name === "sidebar.panellist").component;

  React.resetHooks();
  const rendered = icon({ size: 18, active: true, t: (key) => key, useTheme: () => ({}) });
  assert.equal(rendered.type, "span");
  assert.equal(rendered.props.className, "dsh-goldboard-side-glyph");
  const svg = rendered.children[0];
  assert.equal(svg.type, "svg");
  assert.equal(svg.props.width, 18);
  assert.equal(svg.props.height, 18);

  React.resetHooks();
  const fallback = icon({ t: (key) => key });
  assert.equal(fallback.children[0].props.width, 16, "default icon size stays 16px");
});
