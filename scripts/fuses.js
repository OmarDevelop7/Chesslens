'use strict';
// F05: an Electron app is a runtime plus a folder of files, and by default that folder is editable
// in ways that matter. ELECTRON_RUN_AS_NODE turns the binary into a plain Node interpreter,
// NODE_OPTIONS injects code into the main process before a line of ours runs, --inspect opens a
// debugger that can evaluate in the main process, and the app itself may be loaded from anywhere on
// disk. Each one is a path from "can write to the install folder" to "runs code as the user".
//
// The fuses are switches inside the Electron binary itself: flipped at package time, they cannot be
// turned back on by whoever modifies the folder afterwards. This runs as electron-builder's afterPack
// hook, so every installer is built with them set, on every platform.
const path = require('path'),
  fs = require('fs');

// The executable electron-builder wrote: the product name, with the extension the platform uses.
function binaryFor(context) {
  const { appOutDir, packager, electronPlatformName } = context;
  const name = packager.appInfo.productFilename;
  if (electronPlatformName === 'darwin') return path.join(appOutDir, `${name}.app`, 'Contents', 'MacOS', name);
  if (electronPlatformName === 'win32') return path.join(appOutDir, `${name}.exe`);
  // Linux: electron-builder writes the product name in lower case. Fall back to a scan, because a
  // renamed executable must not silently skip the fuses - a build that cannot be hardened is a build
  // that should fail, not one that ships open.
  const lower = path.join(appOutDir, name.toLowerCase());
  if (fs.existsSync(lower)) return lower;
  const EXEC_BITS = 0o111,
    A_MEGABYTE = 1000000;
  const cand = fs
    .readdirSync(appOutDir)
    .map(f => path.join(appOutDir, f))
    .filter(f => {
      try {
        const st = fs.statSync(f);
        return st.isFile() && st.mode & EXEC_BITS && st.size > A_MEGABYTE;
      } catch (e) {
        return false;
      }
    });
  if (cand.length === 1) return cand[0];
  throw new Error('fuses: cannot find the Electron binary in ' + appOutDir);
}

exports.default = async function afterPack(context) {
  const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
  const bin = binaryFor(context);
  await flipFuses(bin, {
    version: FuseVersion.V1,
    // No plain Node: the binary only ever runs the app.
    [FuseV1Options.RunAsNode]: false,
    // No NODE_OPTIONS: the environment cannot inject code into the main process.
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    // No --inspect: a debugger cannot attach to the main process of a shipped build.
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // file:// gets no extra privileges; the page is served over http on loopback, not from disk.
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    // The two asar fuses are NOT on yet, and this is measured, not assumed. With electron-builder
    // 26.18 and both enabled, the packaged app launches but the smoke test that opens it never gets
    // a page: it hangs until the runner's timeout. The app serves its own files from inside the
    // asar (src/server/http/static.js reads them with fs), and that path is what stops answering.
    // Enabling them needs the static file layer moved out of the asar first - its own change, its
    // own proof - so they stay off here rather than shipping a build nobody can open.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: false
  });
  console.log('fuses: set on ' + bin);
};

exports.binaryFor = binaryFor;
