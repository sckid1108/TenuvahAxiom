// Linux window probe (Tenuvah Axiom's window code under GTK/WSLg), with the window state after each step.
//   cd dev/linux/window-probe && ../../tinyjs-0.78.0-linux/tinyjs dev
// "at once" steps: the resize right after the menu bar change, as main.js would do without chromeSettled — the
// content size it lands on says whether GTK still drops it. "kill after exit" = main.js kill()'s try/catch.
// Found with it (2026-10-20): a resize made in the same moment as a menu bar change is dropped (main.js
// chromeSettled); always on top isn't reported under WSLg (no desktop window manager); setMinSize applies to the
// content here, not to the outer window as on Windows (app.js applyMinSize).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function init(app) {
  app.menu.set([{ title: 'File', items: [{ id: 'x', label: 'Item' }] }, { title: 'Help', items: [{ id: 'y', label: 'About' }] }]);
  (async () => {
    const main = app.window('main');
    const show = async (step, wait = 700) => {
      await sleep(wait);
      const s = await main.getState();
      console.log(`PROBE ${step.padEnd(40)} content ${s.width}x${s.height} outer ${s.outer.width}x${s.outer.height} top=${s.alwaysOnTop}`);
      return s;
    };
    await sleep(1500);
    await show('start (menu bar)');
    main.setMinSize(640, 480); main.setSize(500, 400); await show('setMinSize(640, 480), setSize(500, 400)');
    main.setChrome({ menu: false }); await sleep(300); main.setSize(500, 400); await show('menu off, setSize(500, 400)');
    main.setMinSize(260, 380); main.setSize(340, 540); await show('setMinSize(260, 380), setSize(340, 540)');
    main.setChrome({ menu: true }); await sleep(300); main.setSize(1280, 720); await show('menu on, setSize(1280, 720)');
    main.setChrome({ menu: false }); main.setMinSize(260, 380); main.setSize(340, 540); await show('at once: menu off + setSize(340, 540)');
    main.setChrome({ menu: true }); main.setMinSize(640, 480); main.setSize(1000, 680); await show('at once: menu on + setSize(1000, 680)');
    const c = tjs.spawn(['true'], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' }); await c.wait();
    try { c.kill(); console.log('PROBE kill after exit: no throw'); } catch (e) { console.log('PROBE kill after exit throws:', e?.message ?? e); }
    app.quit();
  })().catch((e) => { console.log('PROBE error', e?.message ?? e); app.quit(); });
}
