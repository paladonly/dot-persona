const { buildSync } = require('esbuild');
const { runInNewContext } = require('node:vm');

function compile(...modules) {
  const { outputFiles } = buildSync({
    stdin: {
      contents: modules.map((name) => `export * from './ui/${name}'`).join(';'),
      resolveDir: process.cwd(),
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  return (globals = {}) => {
    const target = {};
    runInNewContext(outputFiles[0].text, {
      module: target,
      console,
      URL,
      performance,
      window: globalThis,
      ArrayBuffer,
      setTimeout,
      clearTimeout,
      structuredClone,
      ...globals,
    });
    return target.exports;
  };
}

module.exports = { compile };
