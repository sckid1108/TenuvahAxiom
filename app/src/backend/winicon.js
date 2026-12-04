// Windows only: give a secondary window (the user manual) the app's icon. TinyJS's app.icon() reaches the main
// window only (still so in 0.76.1: no per-window icon), and its windows' class has no icon, so the manual showed
// Windows' generic one.
// ponytail: user32 through txiki's FFI (WM_SETICON on the window found by its title); drop it once TinyJS can set
// a window's icon itself. dev\native-check.ps1 checks the result (the manual window has an icon).
import { dlopen, types } from 'tjs:ffi';

// txiki 26.11 (TinyJS 0.71+): dlopen replaced Lib/CFunction. The dlopen result is kept for the app's life (it owns the
// library handle); symbols are plain functions, every argument a C argument.
let user32 = null;
const fns = () => (user32 ??= dlopen('user32.dll', {
  FindWindowW: { args: [types.pointer, types.buffer], returns: types.pointer },
  LoadImageW: { args: [types.pointer, types.buffer, types.uint, types.sint, types.sint, types.uint], returns: types.pointer },
  SendMessageW: { args: [types.pointer, types.uint, types.size, types.pointer], returns: types.pointer },
})).symbols;
// A NUL-terminated UTF-16 string, as the W functions take.
const wide = (s) => new Uint8Array(Uint16Array.from(s + '\0', (c) => c.charCodeAt(0)).buffer); // little-endian, as Windows is

// An .ico holding one PNG image (Windows reads PNG-in-ICO since Vista): a 6-byte header + one 16-byte entry.
export function icoFromPng(png) {
  const head = new DataView(new ArrayBuffer(22));
  head.setUint16(2, 1, true); // type: icon
  head.setUint16(4, 1, true); // one image; width/height bytes stay 0 = 256 px
  head.setUint16(10, 1, true); // colour planes
  head.setUint16(12, 32, true); // bits per pixel
  head.setUint32(14, png.length, true);
  head.setUint32(18, 22, true); // the PNG starts right after this header
  const out = new Uint8Array(22 + png.length);
  out.set(new Uint8Array(head.buffer));
  out.set(png, 22);
  return out;
}

// Sets the window's big and small icons from an .ico file; false when the window isn't there (yet).
export function setWindowIcon(title, icoPath) {
  const { FindWindowW: find, LoadImageW: load, SendMessageW: send } = fns();
  const hwnd = find(null, wide(title));
  if (!hwnd) return false;
  const LR_LOADFROMFILE = 0x10, LR_DEFAULTSIZE = 0x40, IMAGE_ICON = 1, WM_SETICON = 0x80;
  for (const [which, size] of [[1, 0], [0, 16]]) { // ICON_BIG at the system size, ICON_SMALL 16 px
    const icon = load(null, wide(icoPath), IMAGE_ICON, size, size, LR_LOADFROMFILE | (size ? 0 : LR_DEFAULTSIZE));
    if (icon) send(hwnd, WM_SETICON, which, icon);
  }
  return true;
}
