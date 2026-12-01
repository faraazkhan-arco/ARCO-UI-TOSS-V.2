import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../../../..');

/**
 * Compile and load SchedulerTab with minimal stubbed UI/hook/panel dependencies for SSR testing.
 */
async function loadSchedulerTab() {
  const entry = path.resolve(__dirname, '..', 'SchedulerTab.jsx');
  const stubPlugin = {
    name: 'scheduler-tab-test-stubs',
    setup(build) {
      build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: 'empty-css' }));
      build.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: '', loader: 'js' }));

      build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'stub-lucide', namespace: 'stub-ui' }));
      build.onLoad({ filter: /^stub-lucide$/, namespace: 'stub-ui' }, () => ({
        contents: `
          import React from 'react';
          const Icon = () => React.createElement('span', { 'aria-hidden': 'true' });
          export default new Proxy({}, { get: () => Icon });
          export const Calendar = Icon, Gauge = Icon, Plus = Icon, Server = Icon;
        `,
        loader: 'js',
      }));

      build.onResolve({ filter: /^@components\// }, (args) => ({
        path: args.path,
        namespace: 'stub-components',
      }));
      build.onLoad({ filter: /.*/, namespace: 'stub-components' }, () => ({
        contents: `
          import React from 'react';
          export function Button({ children, leadingIcon: _leadingIcon, variant: _variant, size: _size, isLoading: _isLoading, ...rest }) {
            return React.createElement('button', { type: 'button', ...rest }, children);
          }
          export function AdminModal({ children, isOpen }) {
            return isOpen ? React.createElement('div', null, children) : null;
          }
          export default function Select({ value, options = [] }) {
            return React.createElement('select', { value: value || '', readOnly: true },
              options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)),
            );
          }
        `,
        loader: 'js',
      }));

      build.onResolve({ filter: /^@hooks\/useAuth$/ }, () => ({ path: 'stub-auth', namespace: 'stub-hooks' }));
      build.onLoad({ filter: /^stub-auth$/, namespace: 'stub-hooks' }, () => ({
        contents: `export const useAuth = () => ({ hasPermission: () => true });`,
        loader: 'js',
      }));

      build.onResolve({ filter: /^@hooks\/useToast$/ }, () => ({ path: 'stub-toast', namespace: 'stub-hooks' }));
      build.onLoad({ filter: /^stub-toast$/, namespace: 'stub-hooks' }, () => ({
        contents: `export const useToast = () => ({ success() {}, error() {}, warning() {} });`,
        loader: 'js',
      }));

      build.onResolve({ filter: /^@services\/eodSchedulerService$/ }, () => ({
        path: 'stub-svc',
        namespace: 'stub-svc',
      }));
      build.onLoad({ filter: /^stub-svc$/, namespace: 'stub-svc' }, () => ({
        contents: `
          export const errorText = (e) => String(e?.message || e || 'Error');
          export const eodSchedulerService = {
            listEnvironments: async () => [{ code: 'TEST', name: 'TEST', enabled: true }],
            listRuns: async () => [],
            getWorkflow: async () => ({ loaded: false, files: [] }),
            listTargets: async () => ({ targets: [] }),
          };
        `,
        loader: 'js',
      }));

      build.onResolve({ filter: /^\.\/useResource$/ }, () => ({ path: 'stub-resource', namespace: 'stub-resource' }));
      build.onLoad({ filter: /^stub-resource$/, namespace: 'stub-resource' }, () => ({
        contents: `
          export function useResource(loader) {
            const key = String(loader);
            if (key.includes('listEnvironments')) {
              return {
                data: [{ code: 'TEST', name: 'TEST', enabled: true, configured: true, engine_running: true }],
                error: null,
                loading: false,
                reload: async () => {},
              };
            }
            return { data: [], error: null, loading: false, reload: async () => {} };
          }
          export function usePolling() {}
        `,
        loader: 'js',
      }));

      build.onResolve(
        {
          filter: /^\.\/components\/(RunsPanel|EnvironmentPanel|WorkflowPanel|SchedulerSkeletons)$|^\.\.\/cockpit\/CockpitTab$|^\.\.\/components\/SchedulesNewSection$/,
        },
        (args) => ({ path: args.path, namespace: 'stub-panels' }),
      );
      build.onLoad({ filter: /.*/, namespace: 'stub-panels' }, (args) => {
        if (args.path.endsWith('SchedulesNewSection')) {
          return {
            contents: `
              import React from 'react';
              export function SchedulesNewSection({ selectedEnv }) {
                return React.createElement(
                  'div',
                  { 'data-testid': 'schedules-new-section' },
                  'SCHEDULED RUNS · ' + selectedEnv + ' | EOD PROFILES | Add Schedule',
                );
              }
            `,
            loader: 'js',
          };
        }
        if (args.path.endsWith('SchedulerSkeletons')) {
          return {
            contents: `import React from 'react'; export const PageSkeleton = () => React.createElement('div', null, 'skeleton');`,
            loader: 'js',
          };
        }
        return {
          contents: `
            import React from 'react';
            const Stub = () => React.createElement('div');
            export const RunsPanel = Stub, EnvironmentPanel = Stub, WorkflowPanel = Stub, CockpitTab = Stub;
          `,
          loader: 'js',
        };
      });

      build.onResolve({ filter: /^@\// }, (args) => ({ path: path.join(srcRoot, args.path.slice(2)) }));
    },
  };

  const cacheDir = path.resolve(srcRoot, '../node_modules/.cache/eod-scheduler-tests');
  fs.mkdirSync(cacheDir, { recursive: true });
  const outFile = path.join(cacheDir, 'SchedulerTab.mjs');

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: outFile,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
    plugins: [stubPlugin],
  });

  return import(`${pathToFileURL(outFile).href}?t=${Date.now()}`);
}

/**
 * Compile and load SchedulesNewSection with minimal stubs for SSR empty-environment rendering tests.
 */
async function loadSchedulesNewSection() {
  const entry = path.resolve(__dirname, '../../components/SchedulesNewSection.jsx');
  const stubPlugin = {
    name: 'schedules-section-test-stubs',
    setup(build) {
      build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: 'empty-css' }));
      build.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: '', loader: 'js' }));

      build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'stub-lucide', namespace: 'stub-ui' }));
      build.onLoad({ filter: /^stub-lucide$/, namespace: 'stub-ui' }, () => ({
        contents: `
          import React from 'react';
          const Icon = () => React.createElement('span', { 'aria-hidden': 'true' });
          export default new Proxy({}, { get: () => Icon });
          export const Calendar = Icon, Clock = Icon, RefreshCw = Icon, Edit = Icon, Trash = Icon,
            AlertTriangle = Icon, Loader2 = Icon, Play = Icon, Pause = Icon, Square = Icon,
            Target = Icon, Layers = Icon, Repeat = Icon, Plus = Icon, ChevronDown = Icon,
            ChevronRight = Icon, Search = Icon, X = Icon;
        `,
        loader: 'js',
      }));

      build.onResolve(
        {
          filter: /^@components\/feedback\/(ErrorState\/ErrorState|EmptyState\/EmptyState)$|^@\/components\/feedback\/Skeleton\/Skeleton$|^@components\/ui\/AdminModal\/AdminModal$|^@hooks\/useAuth$|^@hooks\/useToast$|^@services\/eodSchedulerService$|^\.\/ScheduleFormModal$/,
        },
        (args) => ({ path: args.path, namespace: 'stub-deps' }),
      );
      build.onLoad({ filter: /.*/, namespace: 'stub-deps' }, (args) => {
        if (args.path.endsWith('EmptyState')) {
          return {
            contents: `
              import React from 'react';
              export function EmptyState({ title, description, action }) {
                return React.createElement('div', null, title, ' — ', description, action);
              }
            `,
            loader: 'js',
          };
        }
        if (args.path.endsWith('ErrorState')) {
          return {
            contents: `import React from 'react'; export const ErrorState = ({ title }) => React.createElement('div', null, title);`,
            loader: 'js',
          };
        }
        if (args.path.endsWith('Skeleton')) {
          return {
            contents: `import React from 'react'; export default function Skeleton() { return React.createElement('div'); }`,
            loader: 'js',
          };
        }
        if (args.path.endsWith('AdminModal')) {
          return {
            contents: `import React from 'react'; export const AdminModal = ({ isOpen, children }) => isOpen ? React.createElement('div', null, children) : null;`,
            loader: 'js',
          };
        }
        if (args.path.endsWith('useAuth')) {
          return { contents: `export const useAuth = () => ({ hasPermission: () => true });`, loader: 'js' };
        }
        if (args.path.endsWith('useToast')) {
          return {
            contents: `export const useToast = () => ({ success() {}, error() {}, warning() {} });`,
            loader: 'js',
          };
        }
        if (args.path.endsWith('eodSchedulerService')) {
          return {
            contents: `
              export const errorText = (e) => String(e?.message || e || 'Error');
              export const eodSchedulerService = {
                listSchedules: async () => [],
                listProfiles: async () => [],
              };
            `,
            loader: 'js',
          };
        }
        if (args.path.endsWith('ScheduleFormModal')) {
          return {
            contents: `import React from 'react'; export const ScheduleFormModal = () => null;`,
            loader: 'js',
          };
        }
        return { contents: '', loader: 'js' };
      });

      build.onResolve({ filter: /^@\// }, (args) => ({ path: path.join(srcRoot, args.path.slice(2)) }));
    },
  };

  const cacheDir = path.resolve(srcRoot, '../node_modules/.cache/eod-scheduler-tests');
  fs.mkdirSync(cacheDir, { recursive: true });
  const outFile = path.join(cacheDir, 'SchedulesNewSection.mjs');

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: outFile,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
    plugins: [stubPlugin],
  });

  return import(`${pathToFileURL(outFile).href}?t=${Date.now()}`);
}

test('SchedulerTab renders SchedulesNewSection directly in a new environment without blocking on files or targets', async () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key) => (key === 'toss.eodScheduler.environment' ? 'TEST' : null),
      setItem: () => {},
    },
  };
  try {
    const { SchedulerTab } = await loadSchedulerTab();
    const html = renderToStaticMarkup(React.createElement(SchedulerTab, { initialSection: 'schedule' }));
    assert.match(html, /SCHEDULED RUNS · TEST/);
    assert.match(html, /EOD PROFILES/);
    assert.match(html, /Add Schedule/);
    assert.doesNotMatch(html, /Schedule is not available yet/);
  } finally {
    globalThis.window = originalWindow;
  }
});

test('SchedulesNewSection renders profiles sidebar, Refresh, and Add Schedule action for a new empty environment', async () => {
  const { SchedulesNewSection } = await loadSchedulesNewSection();
  const html = renderToStaticMarkup(React.createElement(SchedulesNewSection, { selectedEnv: 'TEST' }));
  assert.match(html, /SCHEDULED RUNS · TEST/);
  assert.match(html, /EOD PROFILES/);
  assert.match(html, /Add Profile/);
  assert.match(html, /Refresh/);
  assert.match(html, /Add Schedule/);
  assert.match(html, /Daily EOD/);
});
